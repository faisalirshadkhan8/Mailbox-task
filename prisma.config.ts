import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Not env(): it throws without a .env, and postinstall runs `prisma generate` before one exists.
    url: process.env["DATABASE_URL"],
  },
});
