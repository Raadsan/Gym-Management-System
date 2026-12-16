"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { AuthShell } from "@/components/auth/auth-shell";
import { RedirectIfAuthed } from "@/components/auth/redirect-if-authed";
import { PasswordField } from "@/components/auth/password-field";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { completeSignIn } from "@/lib/complete-sign-in";
import { getLastLoginEmail, saveLastLoginEmail } from "@/lib/auth-session";

const fieldClass =
  "h-14 rounded-xl border-[#E5E7EB] bg-[#F9FAFB] px-4 text-base focus-visible:border-[#062175] focus-visible:ring-[#062175]/25";

function safeNextPath(raw: string | null) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  return raw;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    const last = getLastLoginEmail();
    if (last) setEmail(last);
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Read from the form DOM so browser autofill is included even when
    // React controlled state did not receive onChange events.
    const formData = new FormData(event.currentTarget);
    const submittedEmail = String(
      formData.get("username") || formData.get("email") || email || ""
    ).trim();
    const submittedPassword = String(formData.get("password") || password || "");
    if (!submittedEmail || !submittedPassword) {
      toast.error("Email and password are required");
      return;
    }

    setSaving(true);
    setEmail(submittedEmail);
    setPassword(submittedPassword);
    try {
      await completeSignIn(submittedEmail, submittedPassword);
      saveLastLoginEmail(submittedEmail);
      toast.success("Signed in");
      router.push(safeNextPath(searchParams.get("next")));
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Login failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in with your email. An administrator creates staff accounts."
    >
      <form
        autoComplete="on"
        onSubmit={(event) => void submit(event)}
        className="grid gap-6"
      >
        <div className="grid gap-2">
          <Label htmlFor="login-email" className="text-[#374151]">
            Email
          </Label>
          <Input
            id="login-email"
            name="username"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@email.com"
            className={fieldClass}
            required
          />
        </div>
        <PasswordField
          id="login-password"
          name="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
        <Button
          type="submit"
          disabled={saving}
          className="mt-3 h-14 rounded-xl bg-[#062175] text-base text-white hover:bg-[#04175a]"
        >
          {saving ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <RedirectIfAuthed>
      <React.Suspense fallback={null}>
        <LoginForm />
      </React.Suspense>
      <Toaster richColors position="top-right" />
    </RedirectIfAuthed>
  );
}
