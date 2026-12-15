import { Compass } from "lucide-react";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 px-6 text-center">
      <Compass className="size-10 text-hint-light" />
      <h1 className="text-xl font-bold tracking-tight">Page not found</h1>
      <p className="text-[15px] text-hint">The page you're looking for doesn't exist or was moved.</p>
      <Link href="/" className="mt-2 inline-flex h-11 items-center rounded-xl bg-ink px-5 text-[15px] font-semibold text-white hover:bg-ink-hover">
        Back to dashboard
      </Link>
    </main>
  );
}
