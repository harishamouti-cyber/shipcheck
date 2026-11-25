import type { Metadata } from "next";
import { AuthForm } from "@/components/forms/auth-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return <AuthForm mode="login" next={next} notice={error === "link" ? "That sign-in link has expired. Sign in with your password." : error === "confirmed" ? "If you just confirmed your email, you're done. Sign in with your password." : undefined} />;
}
