import Link from "next/link";
import type { Role } from "@/domain/types";
import { LogoutButton } from "./LogoutButton";

export function SiteHeader({ user }: { user: { email: string; role: Role } | null }) {
  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
        <nav className="flex items-center gap-5">
          <Link href="/" className="font-semibold">
            Mailbox Order Manager
          </Link>
          {user?.role === "ADMIN" && (
            <Link href="/admin/orders" className="text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
              All orders
            </Link>
          )}
          {user?.role === "CUSTOMER" && (
            <>
              <Link href="/orders" className="text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
                My orders
              </Link>
              <Link href="/orders/new" className="text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
                New order
              </Link>
            </>
          )}
        </nav>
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
