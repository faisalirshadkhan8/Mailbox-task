import type { Metadata } from "next";
import Link from "next/link";
import { requirePageUser } from "@/app/_lib/auth";
import { CreateOrderForm } from "@/components/CreateOrderForm";

export const metadata: Metadata = { title: "New order · Mailbox Order Manager" };

export default async function NewOrderPage() {
  await requirePageUser("CUSTOMER");

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-6 py-8">
      <Link href="/orders" className="text-sm text-blue-700 hover:underline dark:text-blue-400">
        ← My orders
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">New order</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Mailboxes are created in the background. You can follow progress on the order page.
        </p>
      </div>
      <CreateOrderForm />
    </main>
  );
}
