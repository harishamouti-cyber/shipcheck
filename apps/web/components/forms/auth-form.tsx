"use client";
import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { signIn, signUp, type FormState } from "@/lib/actions";

export function AuthForm({ mode, next, notice }: { mode: "login" | "signup"; next?: string; notice?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(mode === "login" ? signIn : signUp, undefined);
  if (state?.ok) {
    return (
      <div role="status" className="rounded-[6px] border border-rule bg-sheet p-6">
        <h1 className="font-display text-[30px] font-extrabold tracking-[-0.02em]">Check your email</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{state.ok}</p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-5" noValidate={false}>
      <div>
        <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.02em]">
          {mode === "login" ? "Sign in" : "Create your account"}
        </h1>
        <p className="mt-3 text-[15px] text-ink-2">
          {mode === "login" ? "See every app's scans in one place." : "Free while you set up. No card needed."}
        </p>
      </div>
      {notice && <p className="rounded-[6px] border border-amber bg-amber-tint px-3 py-2 text-[14px] text-amber-text">{notice}</p>}
      <input type="hidden" name="next" value={next ?? ""} />
      <div>
        <Label htmlFor="email">Work email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@studio.com" />
      </div>
      <div>
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={mode === "signup" ? 8 : undefined}
          aria-describedby={mode === "signup" ? "pw-hint" : undefined}
        />
        {mode === "signup" && (
          <p id="pw-hint" className="mt-1.5 text-[13px] text-ink-3">
            At least 8 characters.
          </p>
        )}
      </div>
      {state?.error && (
        <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">
          {state.error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        {mode === "login" ? "Sign in" : "Create account"}
      </Button>
      <p className="text-center text-[14px] text-ink-2">
        {mode === "login" ? (
          <>
            New to ShipCheck? <Link href="/signup" className="font-medium text-ink underline">Create an account</Link>
          </>
        ) : (
          <>
            Already have an account? <Link href="/login" className="font-medium text-ink underline">Sign in</Link>
          </>
        )}
      </p>
    </form>
  );
}
