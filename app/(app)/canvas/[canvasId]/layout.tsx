/**
 * Onboarding note:
 * Canvas segment layout. Runs the auth redirect outside this segment's loading.tsx Suspense boundary so signed-out hard loads get a real redirect.
 */

import { redirect } from "next/navigation";

import { isAuthenticated } from "@/lib/auth-server";

export default async function CanvasLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!(await isAuthenticated())) {
    redirect("/auth/sign-in");
  }

  return children;
}
