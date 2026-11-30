import { describe, expect, it } from "vitest";
import { dedupeShoppingSuggestions, groupItemsByList, itemTotalCents, pendingCountsByStore, quantityToHundredths } from "@/lib/utils/shopping-calculations";

describe("totales de compra", () => {
  it("calcula cantidades decimales por precio en céntimos", () => {
    expect(quantityToHundredths("1,5")).toBe(150);
    expect(itemTotalCents("2,5", "1,20")).toBe(300);
    expect(itemTotalCents(3, 0.99)).toBe(297);
    expect(itemTotalCents(2, null)).toBe(0);
  });

  it("cuenta artículos pendientes por mercado y agrupa la vista de compra", () => {
    const items = [
      { id: "a", list_id: "lista-1", store_id: "mercadona", is_checked: false },
      { id: "b", list_id: "lista-1", store_id: null, is_checked: false },
      { id: "c", list_id: "lista-2", store_id: "mercadona", is_checked: true },
    ];
    expect(pendingCountsByStore(items)).toEqual({ all: 2, none: 1, mercadona: 1 });
    expect(groupItemsByList(items).map((group) => [group.listId, group.rows.map((row) => row.id)])).toEqual([
      ["lista-1", ["a", "b"]],
      ["lista-2", ["c"]],
    ]);
  });

  it("deduplica sugerencias conservando la primera, que es la más reciente", () => {
    const suggestions = dedupeShoppingSuggestions([
      { name: "Sacarina", unit: "caja", store_id: "mercadona" },
      { name: "sacarina", unit: "uds.", store_id: "lidl" },
      { name: "Leche", unit: "litro", store_id: null },
    ]);
    expect(suggestions).toEqual([
      { name: "Sacarina", unit: "caja", store_id: "mercadona" },
      { name: "Leche", unit: "litro", store_id: null },
    ]);
  });
});
