/**
 * Onboarding note:
 * Route-level loading state for /dashboard. Server Component, muted skeleton blocks only (no copy, no spinner).
 */

export default function DashboardLoading() {
  return (
    <div className="min-h-full bg-background" aria-hidden>
      <div className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-6">
          <div className="h-5 w-28 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        </div>
      </div>

      <main className="mx-auto max-w-5xl px-6 pt-10 pb-16">
        <div className="mb-10 space-y-2.5">
          <div className="h-7 w-64 animate-pulse rounded bg-muted motion-reduce:animate-none" />
          <div className="h-4 w-96 max-w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
        </div>

        <div className="mb-12 grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="h-20 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
            />
          ))}
        </div>

        <div className="space-y-2">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className="h-12 animate-pulse rounded-lg bg-muted/70 motion-reduce:animate-none"
            />
          ))}
        </div>
      </main>
    </div>
  );
}
