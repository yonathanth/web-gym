"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 px-6 text-center">
      <TriangleAlert className="size-10 text-hint-light" />
      <h1 className="text-xl font-bold tracking-tight">Something went wrong</h1>
      <p className="text-[15px] text-hint">Try again. If it keeps happening, share this code with an administrator.</p>
      {error.digest && <code className="rounded-lg bg-pill px-2 py-1 font-mono text-xs text-hint">{error.digest}</code>}
      <Button className="mt-2" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
