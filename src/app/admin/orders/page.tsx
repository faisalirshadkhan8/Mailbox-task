import type { Metadata } from "next";
import { requirePageUser } from "@/app/_lib/auth";
import { OrderFilters } from "@/components/OrderFilters";
import { OrderTable } from "@/components/OrderTable";
import { Pagination } from "@/components/Pagination";
import { RefreshButton } from "@/components/RefreshButton";
import { orderListQuerySchema } from "@/schemas/orderList";
import { listOrders } from "@/services/orderService";

export const metadata: Metadata = { title: "All orders · Mailbox Order Manager" };

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  const admin = await requirePageUser("ADMIN");
  const query = orderListQuerySchema.parse(await searchParams);
  const result = await listOrders(admin, query);

  const hrefForPage = (page: number) => {
    const params = new URLSearchParams();
    if (query.status) params.set("status", query.status);
    if (query.provider) params.set("provider", query.provider);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return qs ? `/admin/orders?${qs}` : "/admin/orders";
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">All orders</h1>
        <RefreshButton />
      </div>
      <OrderFilters action="/admin/orders" status={query.status} provider={query.provider} />
      <OrderTable orders={result.items} showCustomer showRetry />
      <Pagination page={result.page} pageCount={result.pageCount} total={result.total} hrefForPage={hrefForPage} />
    </main>
  );
}
