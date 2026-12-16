import Link from "next/link";

export function Pagination({
  page,
  pageCount,
  total,
  hrefForPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  hrefForPage: (page: number) => string;
}) {
  const linkClass = "rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";
  const disabledClass = "rounded-md border border-zinc-200 px-3 py-1 text-zinc-400 dark:border-zinc-800 dark:text-zinc-600";

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between text-sm">
      <span className="text-zinc-600 dark:text-zinc-400">
        Page {page} of {pageCount} · {total} {total === 1 ? "order" : "orders"}
      </span>
      <span className="flex gap-2">
        {page > 1 ? (
          <Link href={hrefForPage(page - 1)} className={linkClass}>
            Previous
          </Link>
        ) : (
          <span className={disabledClass}>Previous</span>
        )}
        {page < pageCount ? (
          <Link href={hrefForPage(page + 1)} className={linkClass}>
            Next
          </Link>
        ) : (
          <span className={disabledClass}>Next</span>
        )}
      </span>
    </nav>
  );
}
