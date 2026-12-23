/**
 * Onboarding note:
 * Next.js App Router module for layout. Keep SSR auth, redirects, and client/server component boundaries explicit.
 */

import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";

import { InitUser } from "@/components/init-user";
import { AppProviders } from "@/components/providers";
import { getAuthUser, getToken, isAuthenticated } from "@/lib/auth-server";

function isRecoverableAuthLookupError(error: unknown): boolean {
  const message = String(error);
  return message.includes("NoAuthProvider") || message.includes("Unauthenticated");
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Redirect here, outside the segment's loading.tsx Suspense boundary, so signed-out
  // hard loads still get a real redirect status instead of a streamed meta redirect.
  if (!(await isAuthenticated())) {
    redirect("/auth/sign-in");
  }

  const initialToken = await getToken();
  let user: Awaited<ReturnType<typeof getAuthUser>> = null;
  try {
    user = await getAuthUser();
  } catch (error) {
    if (!isRecoverableAuthLookupError(error)) {
      throw error;
    }
    console.warn("[dashboard/layout] SSR auth user lookup failed; continuing without Sentry user", {
      error: String(error),
    });
  }

  if (user) {
    const id = user.userId ?? String(user._id);
    Sentry.setUser({
      id,
      email: user.email ?? undefined,
    });
  } else {
    Sentry.setUser(null);
  }

  return (
    <AppProviders initialToken={initialToken}>
      <InitUser />
      {children}
    </AppProviders>
  );
}
