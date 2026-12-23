/**
 * Onboarding note:
 * Route-level loading state for the canvas editor. Server Component, a full-viewport surface with a toolbar-sized bar.
 */

export default function CanvasLoading() {
  return (
    <div className="relative h-screen w-full bg-background" aria-hidden>
      <div className="absolute top-4 left-4 h-10 w-72 max-w-[calc(100%-2rem)] animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
    </div>
  );
}
