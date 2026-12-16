import Link from "next/link";
import type { Role } from "@/domain/types";
import { LogoutButton } from "./LogoutButton";

export function SiteHeader({ user }: { user: { email: string; role: Role } | null }) {
  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3">
        <Link href="/" className="font-semibold">
          Mailbox Order Manager
        </Link>
        {user && (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-zinc-600 dark:text-zinc-400">
              {user.email} · {user.role === "ADMIN" ? "Admin" : "Customer"}
            </span>
            <LogoutButton />
          </div>
        )}
      </div>
    </header>
  );
}
