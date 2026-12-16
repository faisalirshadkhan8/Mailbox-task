import type { Metadata } from "next";
import { LoginForm } from "@/components/LoginForm";
import { safeRedirectPath } from "@/lib/safeRedirect";

export const metadata: Metadata = { title: "Sign in · Mailbox Order Manager" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const redirectTo = safeRedirectPath(typeof next === "string" ? next : undefined);

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <LoginForm redirectTo={redirectTo} />
    </main>
  );
}
