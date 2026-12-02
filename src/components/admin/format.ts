export function naira(minor: number): string {
  return `₦${(minor / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function shortDate(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const networkLabel = (name: string, id: number) =>
  name === "T2" || id === 3 ? "9mobile" : name || ["", "MTN", "Airtel", "9mobile", "Glo"][id] || `Network ${id}`;

export const typeLabel: Record<string, string> = {
  data: "Data purchase",
  airtime: "Airtime purchase",
  verification: "Verification slip",
  deposit: "Bank deposit",
  admin_credit: "Admin credit",
  admin_debit: "Admin debit",
};

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

export function newReference(prefix: string): string {
  return `${prefix}${crypto.randomUUID().replace(/-/g, "")}`;
}
