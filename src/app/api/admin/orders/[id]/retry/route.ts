import { requireApiUser } from "@/app/_lib/auth";
import { handle, ok } from "@/lib/http";
import { retryOrder } from "@/services/orderService";

export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/admin/orders/[id]/retry">) => {
  const user = await requireApiUser();
  const { id } = await ctx.params;
  return ok(await retryOrder(user, id));
});
