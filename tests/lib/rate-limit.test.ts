import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RATE_LIMIT_POLICIES,
  applyRateLimit,
  getClientSource,
  getRateLimitKey,
  rateLimitResponse,
} from "@/lib/rate-limit";

const redisMocks = vi.hoisted(() => ({
  eval: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  incr: vi.fn(),
  expire: vi.fn(),
  ttl: vi.fn(),
}));

vi.mock("@/lib/redis", () => ({
  redis: {
    eval: redisMocks.eval,
    incr: redisMocks.incr,
    expire: redisMocks.expire,
    ttl: redisMocks.ttl,
  },
}));

function requestWithHeaders(headers: Record<string, string>, url = "https://app.lemonspace.io/api/test") {
  return new Request(url, { headers });
}

describe("Redis rate limiting", () => {

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "production");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows requests under the policy limit and reports remaining quota", async () => {
    redisMocks.eval.mockResolvedValue([3, 42]);

    const decision = await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["auth:get"],
      request: requestWithHeaders({ "x-forwarded-for": "203.0.113.10" }),
    });

    expect(decision).toMatchObject({
      allowed: true,
      limited: false,
      limit: 60,
      remaining: 57,
      resetSeconds: 42,
      key: expect.stringMatching(/^rl:v1:auth:get:ip:/),
    });
  });

  it("uses a single redis call per check", async () => {
    redisMocks.eval.mockResolvedValue([1, 60]);

    await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["ai-stream:text"],
      request: requestWithHeaders({ "x-forwarded-for": "203.0.113.11" }),
      userId: "user-1",
    });

    expect(redisMocks.eval).toHaveBeenCalledTimes(1);
    expect(redisMocks.eval).toHaveBeenCalledWith(
      expect.stringContaining("INCR"),
      1,
      expect.stringContaining("rl:v1:ai-stream:text:user:"),
      60,
    );
    expect(redisMocks.incr).not.toHaveBeenCalled();
    expect(redisMocks.expire).not.toHaveBeenCalled();
    expect(redisMocks.ttl).not.toHaveBeenCalled();
  });

  it("repairs a key that has no TTL so it cannot lock the caller out forever", async () => {
    redisMocks.eval.mockResolvedValue([1, 60]);

    await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["ai-stream:text"],
      request: requestWithHeaders({ "x-forwarded-for": "203.0.113.12" }),
      userId: "user-1",
    });

    const script = String(redisMocks.eval.mock.calls[0]?.[0]);
    // A TTL of -1 means the key exists without an expiry (left by the old
    // non-atomic INCR/EXPIRE implementation); the script must set the window.
    expect(script).toMatch(/TTL/);
    expect(script).toMatch(/ttl\s*==\s*-1[\s\S]*EXPIRE/);
  });

  it("maps the script result to the decision", async () => {
    const policy = RATE_LIMIT_POLICIES["auth:get"];
    const request = requestWithHeaders({ "x-forwarded-for": "203.0.113.17" });

    redisMocks.eval.mockResolvedValueOnce([3, 42]);
    await expect(applyRateLimit({ policy, request })).resolves.toMatchObject({
      allowed: true,
      remaining: 57,
      resetSeconds: 42,
    });

    redisMocks.eval.mockResolvedValueOnce([61, 42]);
    await expect(applyRateLimit({ policy, request })).resolves.toMatchObject({
      limited: true,
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 42,
    });

    redisMocks.eval.mockResolvedValueOnce([2, -1]);
    await expect(applyRateLimit({ policy, request })).resolves.toMatchObject({
      resetSeconds: policy.windowSeconds,
    });
  });

  it("allows the request when the script returns an unexpected shape", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    for (const bad of ["OK", [1], [1, "x"], [Number.NaN, 5], null]) {
      redisMocks.eval.mockResolvedValueOnce(bad);
      const decision = await applyRateLimit({
        policy: RATE_LIMIT_POLICIES["auth:get"],
        request: requestWithHeaders({ "x-forwarded-for": "203.0.113.18" }),
      });
      expect(decision).toMatchObject({ allowed: true, limited: false, redisError: true });
    }
    warn.mockRestore();
  });

  it("rejects requests over the policy limit with retry metadata", async () => {
    redisMocks.eval.mockResolvedValue([21, 180]);

    const decision = await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["auth:post"],
      request: requestWithHeaders({ "cf-connecting-ip": "203.0.113.12" }),
    });

    expect(decision).toMatchObject({
      allowed: false,
      limited: true,
      limit: 20,
      remaining: 0,
      retryAfterSeconds: 180,
      resetSeconds: 180,
    });
  });

  it("prefers authenticated user identity over client source", () => {
    const key = getRateLimitKey({
      policy: RATE_LIMIT_POLICIES["ai-stream:agent"],
      request: requestWithHeaders({ "x-forwarded-for": "203.0.113.13" }),
      userId: "user-123",
    });

    expect(key.identityKind).toBe("user");
    expect(key.key).toMatch(/^rl:v1:ai-stream:agent:user:/);
    expect(key.key).not.toContain("user-123");
  });

  it("falls back to stable client source when unauthenticated", () => {
    const request = requestWithHeaders({ "x-forwarded-for": "203.0.113.14, 198.51.100.20" });
    const first = getRateLimitKey({ policy: RATE_LIMIT_POLICIES["auth:get"], request });
    const second = getRateLimitKey({ policy: RATE_LIMIT_POLICIES["auth:get"], request });

    expect(first.identityKind).toBe("ip");
    expect(first.key).toBe(second.key);
    expect(first.key).toMatch(/^rl:v1:auth:get:ip:/);
    expect(first.key).not.toContain("203.0.113.14");
  });

  it("uses client source header precedence", () => {
    expect(
      getClientSource(
        requestWithHeaders({
          "cf-connecting-ip": "203.0.113.20",
          "x-forwarded-for": "198.51.100.21",
          "x-real-ip": "192.0.2.22",
        }),
      ),
    ).toBe("203.0.113.20");

    expect(
      getClientSource(
        requestWithHeaders({
          "x-forwarded-for": "198.51.100.21, 192.0.2.22",
          "x-real-ip": "192.0.2.22",
        }),
      ),
    ).toBe("198.51.100.21");

    expect(getClientSource(requestWithHeaders({ "x-real-ip": "192.0.2.22" }))).toBe("192.0.2.22");
  });

  it("fails open when Redis throws and logs without leaking internals", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    redisMocks.eval.mockRejectedValue(new Error("redis password=secret timeout"));

    const decision = await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["pexels-video:get"],
      request: requestWithHeaders({ "x-forwarded-for": "203.0.113.15" }),
    });

    expect(decision).toMatchObject({
      allowed: true,
      limited: false,
      redisError: true,
    });
    expect(warn).toHaveBeenCalledWith("[RateLimit] Redis unavailable; allowing request", {
      policy: "pexels-video:get",
    });
    expect(String(warn.mock.calls)).not.toContain("secret");
    warn.mockRestore();
  });

  it("bypasses enforcement outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");

    const decision = await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["auth:post"],
      request: requestWithHeaders({ "x-forwarded-for": "203.0.113.16" }),
    });

    expect(decision).toMatchObject({
      allowed: true,
      limited: false,
      bypassed: true,
      bypassReason: "non-production",
    });
    expect(redisMocks.eval).not.toHaveBeenCalled();
  });

  it("bypasses enforcement for localhost even when running a production build locally", async () => {
    const decision = await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["auth:post"],
      request: requestWithHeaders({}, "http://localhost:3000/api/auth/sign-in"),
    });

    expect(decision).toMatchObject({
      allowed: true,
      limited: false,
      bypassed: true,
      bypassReason: "localhost",
    });
    expect(redisMocks.eval).not.toHaveBeenCalled();
  });

  it("bypasses enforcement for IPv6 localhost", async () => {
    const decision = await applyRateLimit({
      policy: RATE_LIMIT_POLICIES["auth:post"],
      request: requestWithHeaders({}, "http://[::1]:3000/api/auth/sign-in"),
    });

    expect(decision).toMatchObject({
      allowed: true,
      limited: false,
      bypassed: true,
      bypassReason: "localhost",
    });
    expect(redisMocks.eval).not.toHaveBeenCalled();
  });

  it("creates safe 429 responses without internal details", async () => {
    const response = rateLimitResponse({
      allowed: false,
      limited: true,
      policyName: "auth:post",
      limit: 20,
      remaining: 0,
      retryAfterSeconds: 180,
      resetSeconds: 180,
      key: "rl:v1:auth:post:ip:hidden",
      identityKind: "ip",
    });

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("180");
    expect(response.headers.get("X-RateLimit-Limit")).toBe("20");
    expect(response.headers.get("X-RateLimit-Remaining")).toBe("0");
    await expect(response.text()).resolves.toBe("Too many requests");
  });
});
