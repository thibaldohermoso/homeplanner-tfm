import { describe, expect, it } from "vitest";
import { closingBalance, monthDelta, parseAmountExpression, summarizeBalance, summarizeBudget, summarizeMemberBalances, variationPercent } from "@/lib/utils/budget";

describe("parser de expresiones de presupuesto", () => {
  it("acepta fórmulas del Excel, coma decimal y operadores", () => {
    expect(parseAmountExpression("140+92")).toBe(232);
    expect(parseAmountExpression("=312+322+40")).toBe(674);
    expect(parseAmountExpression("10,50 + 2.25")).toBe(12.75);
    expect(parseAmountExpression("2×(3+4)")).toBe(14);
    expect(parseAmountExpression("20÷4-1")).toBe(4);
    expect(parseAmountExpression("-10+3")).toBe(-7);
  });

  it("respeta la precedencia y redondea el resultado a céntimos", () => {
    expect(parseAmountExpression("2+3*4")).toBe(14);
    expect(parseAmountExpression("(2+3)*4")).toBe(20);
    expect(parseAmountExpression("1/3")).toBe(0.33);
    expect(parseAmountExpression("((12,50))")).toBe(12.5);
  });

  it("rechaza entradas incompletas, división por cero y código", () => {
    expect(parseAmountExpression("")).toBeNull();
    expect(parseAmountExpression("=140+")).toBeNull();
    expect(parseAmountExpression("1/0")).toBeNull();
    expect(parseAmountExpression("2**3")).toBeNull();
    expect(parseAmountExpression("1+alert(1)")).toBeNull();
    expect(parseAmountExpression("new Function(1)")).toBeNull();
    expect(parseAmountExpression("1,2,3")).toBeNull();
  });
});

describe("resumen mensual de presupuesto", () => {
  const categories = [
    { id: "food", name: "Alimentación", kind: "expense" as const, responsible_id: "leo", responsible_name: "Leo" },
    { id: "home", name: "Hogar", kind: "expense" as const, responsible_id: null },
    { id: "salary", name: "Nómina", kind: "income" as const, responsible_id: "leo", responsible_name: "Leo" },
    { id: "extra", name: "Extras", kind: "income" as const, responsible_id: null },
  ];
  const movements = [
    { category_id: "food", kind: "expense" as const, amount: "80,00", spent_on: "2026-11-04" },
    { category_id: "food", kind: "expense" as const, amount: "20.50", spent_on: "2026-11-30" },
    { category_id: "home", kind: "expense" as const, amount: "60", spent_on: "2026-10-31" },
    { category_id: null, kind: "expense" as const, amount: 10, spent_on: "2026-11-12" },
    { category_id: "salary", kind: "income" as const, amount: "1500", spent_on: "2026-11-01" },
    { category_id: "extra", kind: "income" as const, amount: 100, spent_on: "2026-10-20" },
  ];

  it("filtra por mes, suma en céntimos y crea Sin categoría", () => {
    const summary = summarizeBudget({
      categories,
      budgets: [{ category_id: "food", month: "2026-11-01", amount: "140+92" }, { category_id: "home", month: "2026-11-01", amount: 50 }],
      movements,
      kind: "expense",
      month: "2026-11-01",
    });
    expect(summary.rows.map((row) => [row.category.name, row.planned, row.actual, row.difference])).toEqual([
      ["Alimentación", 23200, 10050, 13150],
      ["Hogar", 5000, 0, 5000],
      ["Sin categoría", 0, 1000, -1000],
    ]);
    expect(summary.totals).toEqual({ planned: 28200, actual: 11050, difference: 17150 });
    expect(summary.subtotals).toEqual([
      { responsibleId: "leo", label: "Leo", planned: 23200, actual: 10050, difference: 13150 },
      { responsibleId: null, label: "Ambos", planned: 5000, actual: 1000, difference: 4000 },
    ]);
  });

  it("calcula ingresos como real menos previsto", () => {
    const summary = summarizeBudget({ categories, budgets: [{ category_id: "salary", amount: 1400, month: "2026-11-01" }], movements, kind: "income", month: "2026-11-01" });
    expect(summary.rows.map((row) => [row.category.name, row.planned, row.actual, row.difference])).toEqual([
      ["Nómina", 140000, 150000, 10000],
      ["Extras", 0, 0, 0],
    ]);
  });
});

describe("saldos mensuales", () => {
  it("calcula saldo final, variación y porcentaje sin floats monetarios", () => {
    expect(closingBalance(100000, 25000, 12000)).toBe(113000);
    expect(monthDelta(113000, 100000)).toBe(13000);
    expect(variationPercent(13000, 100000)).toBe(13);
    expect(variationPercent(13000, 0)).toBeNull();
    expect(summarizeBalance({ openingBalanceCents: 100000, incomeActualCents: 25000, expenseActualCents: 12000 })).toEqual({ closingBalance: 113000, monthDelta: 13000, variationPercent: 13 });
  });
});

describe("balance mensual por miembro", () => {
  const members = [
    { userId: "thibal", displayName: "Thibal" },
    { userId: "leo", displayName: "Leo" },
  ];

  it("suma ingresos y gastos y calcula el balance en céntimos", () => {
    const balances = summarizeMemberBalances(members, [
      { kind: "income", paid_by: "thibal", amount: "1000,00" },
      { kind: "expense", paid_by: "thibal", amount: "800.00" },
    ]);

    expect(balances).toEqual([{ userId: "thibal", displayName: "Thibal", incomeCents: 100000, expenseCents: 80000, balanceCents: 20000 }]);
  });

  it("omite miembros sin movimientos", () => {
    const balances = summarizeMemberBalances(members, [{ kind: "income", paid_by: "thibal", amount: 100 }]);

    expect(balances.map((balance) => balance.userId)).toEqual(["thibal"]);
  });

  it("ignora movimientos sin miembro asignado", () => {
    const balances = summarizeMemberBalances(members, [{ kind: "expense", paid_by: null, amount: 100 }]);

    expect(balances).toEqual([]);
  });

  it("ordena de mayor a menor balance", () => {
    const balances = summarizeMemberBalances(members, [
      { kind: "income", paid_by: "thibal", amount: 1000 },
      { kind: "expense", paid_by: "thibal", amount: 800 },
      { kind: "income", paid_by: "leo", amount: 1300 },
      { kind: "expense", paid_by: "leo", amount: 450 },
    ]);

    expect(balances.map((balance) => [balance.userId, balance.balanceCents])).toEqual([
      ["leo", 85000],
      ["thibal", 20000],
    ]);
  });
});
