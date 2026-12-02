import { amountToCents, type TransactionKind } from "@/lib/utils/money";

type Rational = { numerator: bigint; denominator: bigint };

export type BudgetCategoryLike = {
  id: string;
  name: string;
  kind: TransactionKind;
  responsible_id?: string | null;
  responsible_name?: string | null;
};

export type BudgetLike = {
  category_id: string;
  month?: string;
  amount: number | string;
};

export type BudgetMovementLike = {
  category_id: string | null;
  kind: TransactionKind;
  amount: number | string;
  spent_on: string;
};

export type BudgetSummaryRow = {
  category: Omit<BudgetCategoryLike, "id"> & { id: string | null };
  planned: number;
  actual: number;
  difference: number;
};

export type BudgetTotals = {
  planned: number;
  actual: number;
  difference: number;
};

export type BudgetSubtotal = BudgetTotals & {
  responsibleId: string | null;
  label: string;
};

export type BudgetSummary = {
  rows: BudgetSummaryRow[];
  totals: BudgetTotals;
  subtotals: BudgetSubtotal[];
};

export type SummarizeBudgetInput = {
  categories: BudgetCategoryLike[];
  budgets: BudgetLike[];
  movements: BudgetMovementLike[];
  kind: TransactionKind;
  month?: string;
};

export type MemberBalance = {
  userId: string;
  displayName: string;
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
};

export function summarizeMemberBalances(
  members: { userId: string; displayName: string }[],
  movements: { kind: "expense" | "income"; paid_by: string | null; amount: number | string }[],
): MemberBalance[] {
  const balances = new Map<string, MemberBalance>(members.map((member) => [member.userId, {
    userId: member.userId,
    displayName: member.displayName,
    incomeCents: 0,
    expenseCents: 0,
    balanceCents: 0,
  }]));

  movements.forEach((movement) => {
    if (!movement.paid_by) return;
    const balance = balances.get(movement.paid_by);
    if (!balance) return;
    const cents = Math.abs(amountToCents(movement.amount));
    if (movement.kind === "income") balance.incomeCents += cents;
    else balance.expenseCents += cents;
    balance.balanceCents = balance.incomeCents - balance.expenseCents;
  });

  return [...balances.values()]
    .filter((balance) => balance.incomeCents > 0 || balance.expenseCents > 0)
    .sort((left, right) => right.balanceCents - left.balanceCents);
}

function gcd(a: bigint, b: bigint): bigint {
  let left = a < BigInt(0) ? -a : a;
  let right = b < BigInt(0) ? -b : b;
  while (right !== BigInt(0)) {
    const remainder = left % right;
    left = right;
    right = remainder;
  }
  return left || BigInt(1);
}

function normalizeRational(value: Rational): Rational {
  if (value.denominator === BigInt(0)) throw new Error("division by zero");
  const sign = value.denominator < BigInt(0) ? BigInt(-1) : BigInt(1);
  const numerator = value.numerator * sign;
  const denominator = value.denominator * sign;
  const divisor = gcd(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}

function add(left: Rational, right: Rational): Rational {
  return normalizeRational({
    numerator: left.numerator * right.denominator + right.numerator * left.denominator,
    denominator: left.denominator * right.denominator,
  });
}

function subtract(left: Rational, right: Rational): Rational {
  return add(left, { numerator: -right.numerator, denominator: right.denominator });
}

function multiply(left: Rational, right: Rational): Rational {
  return normalizeRational({ numerator: left.numerator * right.numerator, denominator: left.denominator * right.denominator });
}

function divide(left: Rational, right: Rational): Rational {
  if (right.numerator === BigInt(0)) throw new Error("division by zero");
  return normalizeRational({ numerator: left.numerator * right.denominator, denominator: left.denominator * right.numerator });
}

function rationalFromLiteral(literal: string): Rational {
  const normalized = literal.replace(",", ".");
  const [whole, decimal = ""] = normalized.split(".");
  const digits = `${whole}${decimal}`;
  return normalizeRational({ numerator: BigInt(digits), denominator: BigInt(10) ** BigInt(decimal.length) });
}

function roundRationalToCents(value: Rational) {
  const scaledNumerator = value.numerator * BigInt(100);
  const sign = scaledNumerator < BigInt(0) ? BigInt(-1) : BigInt(1);
  const absoluteNumerator = scaledNumerator < BigInt(0) ? -scaledNumerator : scaledNumerator;
  const quotient = absoluteNumerator / value.denominator;
  const remainder = absoluteNumerator % value.denominator;
  const rounded = quotient + (remainder * BigInt(2) >= value.denominator ? BigInt(1) : BigInt(0));
  const cents = rounded * sign;
  const result = Number(cents);
  return Number.isSafeInteger(result) ? result : null;
}

class ExpressionParser {
  private position = 0;

  constructor(private readonly source: string) {}

  parse(): Rational {
    const value = this.parseExpression();
    if (this.position !== this.source.length) throw new Error("unexpected token");
    return value;
  }

  private parseExpression(): Rational {
    let value = this.parseTerm();
    while (this.position < this.source.length) {
      const operator = this.source[this.position];
      if (operator !== "+" && operator !== "-") break;
      this.position += 1;
      const right = this.parseTerm();
      value = operator === "+" ? add(value, right) : subtract(value, right);
    }
    return value;
  }

  private parseTerm(): Rational {
    let value = this.parseUnary();
    while (this.position < this.source.length) {
      const operator = this.source[this.position];
      if (!["*", "/"].includes(operator)) break;
      this.position += 1;
      const right = this.parseUnary();
      value = operator === "*" ? multiply(value, right) : divide(value, right);
    }
    return value;
  }

  private parseUnary(): Rational {
    const operator = this.source[this.position];
    if (operator === "+" || operator === "-") {
      this.position += 1;
      const value = this.parseUnary();
      return operator === "-" ? { numerator: -value.numerator, denominator: value.denominator } : value;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Rational {
    if (this.source[this.position] === "(") {
      this.position += 1;
      const value = this.parseExpression();
      if (this.source[this.position] !== ")") throw new Error("missing parenthesis");
      this.position += 1;
      return value;
    }

    const match = this.source.slice(this.position).match(/^\d+(?:[.,]\d+)?/);
    if (!match) throw new Error("expected number");
    this.position += match[0].length;
    return rationalFromLiteral(match[0]);
  }
}

/** Parses a safe money expression without eval/new Function. The result is rounded to cents. */
export function parseAmountExpression(value: string): number | null {
  let source = value.trim().replace(/\s/g, "").replace(/^=/, "").replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
  if (!source || source.length > 200 || !/^[0-9+\-*/().,]+$/.test(source)) return null;
  try {
    const cents = roundRationalToCents(new ExpressionParser(source).parse());
    return cents == null ? null : cents / 100;
  } catch {
    return null;
  }
}

function monthKey(value: string) {
  return value.slice(0, 7);
}

function responsibleKey(category: { responsible_id?: string | null }) {
  return category.responsible_id ?? "both";
}

function responsibleLabel(category: { responsible_id?: string | null; responsible_name?: string | null }) {
  return category.responsible_id ? category.responsible_name?.trim() || category.responsible_id : "Ambos";
}

function emptyTotals(): BudgetTotals {
  return { planned: 0, actual: 0, difference: 0 };
}

function moneyToCents(value: number | string) {
  if (typeof value === "string") {
    const parsed = parseAmountExpression(value);
    if (parsed != null) return amountToCents(parsed.toFixed(2));
  }
  return amountToCents(value);
}

export function summarizeBudget({ categories, budgets, movements, kind, month }: SummarizeBudgetInput): BudgetSummary {
  const targetMonth = month ? monthKey(month) : budgets.find((budget) => budget.month)?.month ? monthKey(budgets.find((budget) => budget.month)?.month ?? "") : movements[0]?.spent_on ? monthKey(movements[0].spent_on) : null;
  const categoryRows = categories.filter((category) => category.kind === kind);
  const relevantBudgets = budgets.filter((budget) => !targetMonth || !budget.month || monthKey(budget.month) === targetMonth);
  const plannedByCategory = new Map(relevantBudgets.map((budget) => [budget.category_id, Math.max(0, Math.abs(moneyToCents(budget.amount)))]));
  const actualByCategory = new Map<string | null, number>();
  movements.forEach((movement) => {
    if (movement.kind !== kind || (targetMonth && monthKey(movement.spent_on) !== targetMonth)) return;
    const categoryId = movement.category_id ?? null;
    actualByCategory.set(categoryId, (actualByCategory.get(categoryId) ?? 0) + Math.abs(moneyToCents(movement.amount)));
  });

  const rows: BudgetSummaryRow[] = categoryRows.map((category) => {
    const planned = plannedByCategory.get(category.id) ?? 0;
    const actual = actualByCategory.get(category.id) ?? 0;
    return { category: { ...category }, planned, actual, difference: kind === "expense" ? planned - actual : actual - planned };
  });
  if (actualByCategory.has(null)) {
    const planned = 0;
    const actual = actualByCategory.get(null) ?? 0;
    rows.push({ category: { id: null, name: "Sin categoría", kind, responsible_id: null }, planned, actual, difference: kind === "expense" ? planned - actual : actual - planned });
  }

  const totals = rows.reduce<BudgetTotals>((result, row) => ({
    planned: result.planned + row.planned,
    actual: result.actual + row.actual,
    difference: result.difference + row.difference,
  }), emptyTotals());
  const subtotalMap = new Map<string, BudgetSubtotal>();
  rows.forEach((row) => {
    const key = responsibleKey(row.category);
    const current = subtotalMap.get(key) ?? { responsibleId: row.category.responsible_id ?? null, label: responsibleLabel(row.category), ...emptyTotals() };
    current.planned += row.planned;
    current.actual += row.actual;
    current.difference += row.difference;
    subtotalMap.set(key, current);
  });

  return { rows, totals, subtotals: [...subtotalMap.values()] };
}

export function closingBalance(openingBalanceCents: number, incomeActualCents: number, expenseActualCents: number) {
  return openingBalanceCents + incomeActualCents - expenseActualCents;
}

export function monthDelta(closingBalanceCents: number, openingBalanceCents: number) {
  return closingBalanceCents - openingBalanceCents;
}

export function variationPercent(deltaCents: number, openingBalanceCents: number) {
  return openingBalanceCents === 0 ? null : (deltaCents / Math.abs(openingBalanceCents)) * 100;
}

export function summarizeBalance(input: { openingBalanceCents: number; incomeActualCents: number; expenseActualCents: number }) {
  const closing = closingBalance(input.openingBalanceCents, input.incomeActualCents, input.expenseActualCents);
  const delta = monthDelta(closing, input.openingBalanceCents);
  return { closingBalance: closing, monthDelta: delta, variationPercent: variationPercent(delta, input.openingBalanceCents) };
}
