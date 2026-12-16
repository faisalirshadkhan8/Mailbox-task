import { execSync } from "node:child_process";

export function assertTestDatabase(url: string | undefined): string {
  if (!url || !new URL(url).pathname.endsWith("_test")) {
    throw new Error(`Refusing to run integration tests against "${url ?? "(unset)"}": the database name must end in _test`);
  }
  return url;
}

export function migrateTestDatabase(): void {
  const url = assertTestDatabase(process.env.DATABASE_URL_TEST);
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
