import { createClient } from "@/lib/supabase/browser";
import { amountToCents } from "@/lib/utils/money";
import { parseAmountExpression } from "@/lib/utils/budget";

export type CategoryBudget = {
  id: string;
  household_id: string;
  category_id: string;
  month: string;
  amount: number | string;
  created_at?: string;
  updated_at?: string;
};

export type MonthBalance = {
  household_id: string;
  month: string;
  opening_balance: number | string;
  updated_at?: string;
};

const budgetSelect = "id, household_id, category_id, month, amount, created_at, updated_at";
const balanceSelect = "household_id, month, opening_balance, updated_at";

function numericAmount(cents: number) {
  const safeCents = Math.trunc(cents);
  const sign = safeCents < 0 ? "-" : "";
  const absolute = Math.abs(safeCents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function toCents(value: number | string) {
  if (typeof value === "string") {
    const parsed = parseAmountExpression(value);
    if (parsed != null) return amountToCents(parsed.toFixed(2));
  }
  return amountToCents(value);
}

export async function listCategoryBudgets(householdId: string, month: string) {
  return createClient()
    .from("category_budgets")
    .select(budgetSelect)
    .eq("household_id", householdId)
    .eq("month", month)
    .order("category_id", { ascending: true });
}

export async function upsertCategoryBudget(householdId: string, categoryId: string, month: string, amount: number | string) {
  const cents = toCents(amount);
  if (cents < 0) return { data: null, error: { message: "El presupuesto no puede ser negativo." } };
  return createClient()
    .from("category_budgets")
    .upsert({ household_id: householdId, category_id: categoryId, month, amount: numericAmount(cents) }, { onConflict: "category_id,month" })
    .select(budgetSelect)
    .single();
}

export async function getMonthBalance(householdId: string, month: string) {
  return createClient()
    .from("month_balances")
    .select(balanceSelect)
    .eq("household_id", householdId)
    .eq("month", month)
    .maybeSingle();
}

export async function upsertMonthBalance(householdId: string, month: string, openingBalance: number | string) {
  return createClient()
    .from("month_balances")
    .upsert({ household_id: householdId, month, opening_balance: numericAmount(toCents(openingBalance)) })
    .select(balanceSelect)
    .single();
}

export async function copyBudgetFromPreviousMonth(householdId: string, month: string) {
  return createClient().rpc("copy_budget_from_previous_month", { p_household: householdId, p_month: month });
}

export async function setCategoryResponsible(categoryId: string, userId: string | null) {
  return createClient()
    .from("expense_categories")
    .update({ responsible_id: userId })
    .eq("id", categoryId)
    .select("id, household_id, name, color, kind, responsible_id")
    .single();
}
