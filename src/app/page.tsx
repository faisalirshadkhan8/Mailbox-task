import { redirect } from "next/navigation";
import { requirePageUser } from "@/app/_lib/auth";

export default async function HomePage() {
  const user = await requirePageUser();
  if (user.role === "ADMIN") redirect("/admin/orders");

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-2 px-6 py-10">
      <h1 className="text-2xl font-semibold">Welcome, {user.email}</h1>
      <p className="text-zinc-600 dark:text-zinc-400">Your order screens are coming next.</p>
    </main>
  );
}
