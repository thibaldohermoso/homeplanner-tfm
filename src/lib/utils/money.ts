export type TransactionKind = "expense" | "income";

export function amountToCents(value: number | string | null | undefined) {
  let normalized = String(value ?? "0").replace(/\s/g, "").replace(/[€$]/g, "").trim();
  const comma = normalized.lastIndexOf(",");
  const dot = normalized.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    normalized = comma > dot
      ? normalized.replace(/\./g, "").replace(",", ".")
      : normalized.replace(/,/g, "");
  } else {
    normalized = normalized.replace(",", ".");
  }
  const [whole = "0", decimal = ""] = normalized.split(".");
  const sign = whole.startsWith("-") ? -1 : 1;
  const absoluteWhole = whole.replace(/^-/, "");
  const cents = Number(`${absoluteWhole || "0"}${decimal.padEnd(2, "0").slice(0, 2)}`);
  return (Number.isFinite(cents) ? cents : 0) * sign;
}

export function centsToAmount(cents: number) {
  const safeCents = Math.max(0, Math.round(cents));
  return `${Math.floor(safeCents / 100)}.${String(safeCents % 100).padStart(2, "0")}`;
}

export function signedAmountCents(amount: number | string | null | undefined, kind: TransactionKind) {
  const cents = Math.abs(amountToCents(amount));
  return kind === "income" ? cents : -cents;
}

export function sumByKindCents<T extends { amount: number | string; kind: TransactionKind }>(rows: T[], kind: TransactionKind) {
  return rows.reduce((total, row) => total + Math.abs(amountToCents(row.amount)) * (row.kind === kind ? 1 : 0), 0);
}

export function balanceCents<T extends { amount: number | string; kind: TransactionKind }>(rows: T[]) {
  return rows.reduce((total, row) => total + signedAmountCents(row.amount, row.kind), 0);
}
