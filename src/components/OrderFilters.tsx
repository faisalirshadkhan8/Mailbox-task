import Link from "next/link";
import { ORDER_STATUSES, PROVIDERS, type OrderStatus, type ProviderName } from "@/domain/types";

export function OrderFilters({
  action,
  status,
  provider,
}: {
  action: string;
  status?: OrderStatus;
  provider?: ProviderName;
}) {
  const selectClass = "rounded-md border border-zinc-300 px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";

  return (
    <form method="get" action={action} className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
        Status
        <select name="status" defaultValue={status ?? ""} className={selectClass}>
          <option value="">All</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
        Provider
        <select name="provider" defaultValue={provider ?? ""} className={selectClass}>
          <option value="">All</option>
          {PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
      >
        Apply
      </button>
      {(status || provider) && (
        <Link href={action} className="py-1.5 text-sm text-blue-700 hover:underline dark:text-blue-400">
          Clear
        </Link>
      )}
    </form>
  );
}
