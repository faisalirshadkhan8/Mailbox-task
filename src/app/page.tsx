import { redirect } from "next/navigation";
import { requirePageUser } from "@/app/_lib/auth";

export default async function HomePage() {
  const user = await requirePageUser();
  redirect(user.role === "ADMIN" ? "/admin/orders" : "/orders");
}
