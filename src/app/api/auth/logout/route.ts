import { endSession } from "@/app/_lib/auth";
import { handle, ok } from "@/lib/http";

export const POST = handle(async () => {
  await endSession();
  return ok({ signedOut: true });
});
