import { startSession } from "@/app/_lib/auth";
import { handle, ok, readJson } from "@/lib/http";
import { loginSchema } from "@/schemas/auth";
import { authenticate } from "@/services/authService";

export const POST = handle(async (req: Request) => {
  const { email, password } = loginSchema.parse(await readJson(req));
  const user = await authenticate(email, password);
  await startSession(user);
  return ok(user);
});
