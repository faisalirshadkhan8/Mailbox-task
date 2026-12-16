import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address" })),
  password: z.string({ error: "Enter your password" }).min(1, { error: "Enter your password" }),
});

export type LoginInput = z.infer<typeof loginSchema>;
