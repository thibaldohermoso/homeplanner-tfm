import { amountToCents } from "@/lib/utils/money";

export function quantityToHundredths(value: number | string) {
  const normalized = String(value).replace(",", ".");
  const [whole = "0", decimal = ""] = normalized.split(".");
  return Number(`${whole || "0"}${decimal.padEnd(2, "0").slice(0, 2)}`) || 0;
}

export function itemTotalCents(quantity: number | string, estimatedPrice: number | string | null | undefined) {
  if (estimatedPrice == null) return 0;
  return Math.round(amountToCents(estimatedPrice) * quantityToHundredths(quantity) / 100);
}

export type ShoppingSuggestionLike = {
  name: string;
  unit: string | null;
  store_id: string | null;
};

export function dedupeShoppingSuggestions<T extends ShoppingSuggestionLike>(rows: T[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = row.name.trim().toLocaleLowerCase("es-ES");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function pendingCountsByStore<T extends { store_id: string | null; is_checked: boolean }>(items: T[]) {
  const counts: Record<string, number> = { all: 0, none: 0 };
  items.forEach((item) => {
    if (item.is_checked) return;
    counts.all += 1;
    const key = item.store_id ?? "none";
    counts[key] = (counts[key] ?? 0) + 1;
  });
  return counts;
}

export function groupItemsByList<T extends { list_id: string }>(items: T[]) {
  const groups = new Map<string, T[]>();
  items.forEach((item) => groups.set(item.list_id, [...(groups.get(item.list_id) ?? []), item]));
  return [...groups.entries()].map(([listId, rows]) => ({ listId, rows }));
}
