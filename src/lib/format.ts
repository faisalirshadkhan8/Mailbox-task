const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function formatDateTime(date: Date): string {
  return dateTime.format(date);
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}
