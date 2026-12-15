import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { getPublicSettings } from "@/lib/server-api";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  const { businessName } = await getPublicSettings();
  return (
    <AuthFrame businessName={businessName} title="Sign in" subtitle="Staff access only. Every sign-in is recorded.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
