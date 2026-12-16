import { requireApiUser } from "@/app/_lib/auth";
import { handle, ok, readJson } from "@/lib/http";
import { createOrderSchema, idempotencyHeaderSchema } from "@/schemas/order";
import { createOrder } from "@/services/orderService";

export const POST = handle(async (req: Request) => {
  const actor = await requireApiUser();
  const { "Idempotency-Key": key } = idempotencyHeaderSchema.parse({
    "Idempotency-Key": req.headers.get("idempotency-key") ?? undefined,
  });
  const input = createOrderSchema.parse(await readJson(req));

  const { order, replayed } = await createOrder(actor, input, key);
  return replayed
    ? ok(order, { status: 200, headers: { "Idempotent-Replay": "true" } })
    : ok(order, { status: 201 });
});
