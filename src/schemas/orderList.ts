import { z } from "zod";
import { ORDER_STATUSES, PROVIDERS } from "@/domain/types";

const firstValue = (v: unknown) => (Array.isArray(v) ? v[0] : v);
const blankToUndefined = (v: unknown) => (v === "" ? undefined : v);

export const orderListQuerySchema = z.object({
  status: z.preprocess((v) => blankToUndefined(firstValue(v)), z.enum(ORDER_STATUSES).optional()).catch(undefined),
  provider: z.preprocess((v) => blankToUndefined(firstValue(v)), z.enum(PROVIDERS).optional()).catch(undefined),
  page: z.preprocess(firstValue, z.coerce.number().int().min(1)).catch(1),
});

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
