import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <div data-login-page="true">
      <Suspense
        fallback={
          <main className="flex min-h-dvh items-center justify-center bg-canvas px-4">
            <div className="text-sm text-muted">Loading…</div>
          </main>
        }
      >
        <LoginForm />
      </Suspense>
    </div>
  );
}
