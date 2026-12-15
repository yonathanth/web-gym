"use client";

import { Dumbbell } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { SessionProvider, useMeQuery, useSignOut } from "@/lib/session";
import { Button } from "../ui/button";
import { Alert } from "../ui/feedback";
import { AuthFrame } from "./auth-frame";
import { ChangePasswordForm } from "./change-password-form";
import { MfaSetup } from "./mfa-setup";

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <span className="grid size-12 animate-pulse place-items-center rounded-2xl bg-brand text-brand-text">
        <Dumbbell className="size-6" />
      </span>
    </div>
  );
}

export function SessionGate({ businessName, children }: { businessName: string; children: ReactNode }) {
  const { data: me, error, refetch } = useMeQuery();
  const router = useRouter();
  const pathname = usePathname();
  const signOut = useSignOut();
  const unauthenticated = error instanceof ApiError && error.status === 401;

  useEffect(() => {
    if (unauthenticated) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [unauthenticated, pathname, router]);

  if (error && !unauthenticated) {
    return (
      <AuthFrame businessName={businessName} title="Can't reach the server">
        <Alert tone="danger">{error instanceof ApiError ? error.message : "Check your connection and try again."}</Alert>
        <Button className="mt-4" onClick={() => refetch()}>
          Try again
        </Button>
      </AuthFrame>
    );
  }
  if (!me) return <Splash />;

  const signOutLink = (
    <button type="button" onClick={signOut} className="mt-6 text-sm text-hint hover:text-text">
      Sign out
    </button>
  );

  if (me.restrictions.includes("password_change")) {
    return (
      <AuthFrame businessName={businessName} title="Choose a new password" subtitle="Your password was set by an administrator. Replace it with one only you know.">
        <ChangePasswordForm me={me} submitLabel="Save and continue" />
        {signOutLink}
      </AuthFrame>
    );
  }

  if (me.restrictions.includes("mfa_setup")) {
    return (
      <AuthFrame
        wide
        businessName={businessName}
        title="Set up two-step sign-in"
        subtitle="Your role can manage users, roles, settings or the audit log, so a code from your phone is required at every sign-in."
      >
        <MfaSetup account={me.email} onDone={() => undefined} />
        {signOutLink}
      </AuthFrame>
    );
  }

  return <SessionProvider me={me}>{children}</SessionProvider>;
}
