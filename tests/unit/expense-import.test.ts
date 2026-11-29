import { describe, expect, it } from "vitest";
import { markDuplicateExpenseRows, parseExpenseCsv } from "@/lib/utils/expense-import";

describe("importación de movimientos CSV", () => {
  it("lee fechas españolas, importes europeos y deduce el tipo por el signo", () => {
    const result = parseExpenseCsv("fecha;concepto;categoría;importe\n28/11/2026;Supermercado;Alimentación;-1.234,56\n");
    expect(result.errors).toHaveLength(0);
    expect(result.rows[0]).toMatchObject({ spentOn: "2026-11-28", description: "Supermercado", amountCents: 123456, kind: "expense" });
  });

  it("respeta el tipo explícito y devuelve errores por fila", () => {
    const result = parseExpenseCsv("fecha,concepto,categoria,importe,tipo\n2026-11-28,Nómina,Nómina,1500,ingreso\nno, , ,x,gasto\n");
    expect(result.rows[0].kind).toBe("income");
    expect(result.errors).toEqual([{ line: 3, message: "fecha no válida; concepto vacío; categoría vacía; importe no válido o igual a cero" }]);
  });

  it("marca duplicados existentes y repetidos en el propio archivo", () => {
    const parsed = parseExpenseCsv("fecha,concepto,categoria,importe,tipo\n2026-11-28,Café,Ocio,2,expense\n2026-11-28,Café,Ocio,2,expense\n");
    const rows = markDuplicateExpenseRows(parsed.rows, [{ spent_on: "2026-11-27", description: "Otro", amount: "1.00" }]);
    expect(rows.map((row) => row.duplicate)).toEqual([false, true]);
    expect(markDuplicateExpenseRows(rows, [{ spent_on: "2026-11-28", description: "Café", amount: "2.00" }])[0].duplicate).toBe(true);
  });
});
