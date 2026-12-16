import { migrateTestDatabase } from "./testDatabase";

export default function setup(): void {
  migrateTestDatabase();
}
