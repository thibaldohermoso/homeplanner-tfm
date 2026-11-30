import { createClient } from "@/lib/supabase/browser";
import type { Profile } from "@/lib/utils/profiles";
import type { TransactionKind } from "@/lib/utils/money";

export type { TransactionKind } from "@/lib/utils/money";

export type ExpenseCategory = {
  id: string;
  household_id: string;
  name: string;
  color: string;
  kind: TransactionKind;
  responsible_id: string | null;
};

export type ExpenseMember = {
  user_id: string;
  role: "owner" | "member";
  profiles?: Profile | Profile[] | null;
};

export type ExpenseShoppingList = {
  id: string;
  name: string;
};

export type Expense = {
  id: string;
  household_id: string;
  kind: TransactionKind;
  category_id: string | null;
  amount: number | string;
  description: string | null;
  spent_on: string;
  paid_by: string | null;
  shopping_list_id: string | null;
  created_at: string;
  updated_at: string;
  expense_categories?: ExpenseCategory | ExpenseCategory[] | null;
  profiles?: Profile | Profile[] | null;
  shopping_lists?: ExpenseShoppingList | ExpenseShoppingList[] | null;
};

export type ExpenseInput = {
  householdId: string;
  kind?: TransactionKind;
  categoryId?: string | null;
  amount: string;
  description?: string;
  spentOn: string;
  paidBy?: string | null;
  shoppingListId?: string | null;
};

export async function listExpenses(householdId: string, from?: string, to?: string) {
  let query = createClient()
    .from("expenses")
    .select("id, household_id, kind, category_id, amount, description, spent_on, paid_by, shopping_list_id, created_at, updated_at, expense_categories:category_id(id, household_id, name, color, kind, responsible_id), profiles:paid_by(id, display_name), shopping_lists:shopping_list_id(id, name)")
    .eq("household_id", householdId)
    .order("spent_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (from) query = query.gte("spent_on", from);
  if (to) query = query.lt("spent_on", to);
  return query;
}

export async function listExpenseCategories(householdId: string, kind?: TransactionKind) {
  let query = createClient()
    .from("expense_categories")
    .select("id, household_id, name, color, kind, responsible_id")
    .eq("household_id", householdId)
    .order("name", { ascending: true });
  if (kind) query = query.eq("kind", kind);
  return query;
}

export async function listExpenseShoppingLists(householdId: string) {
  return createClient()
    .from("shopping_lists")
    .select("id, name")
    .eq("household_id", householdId)
    .eq("is_archived", false)
    .order("created_at", { ascending: true });
}

export async function createExpense(input: ExpenseInput) {
  return createClient()
    .from("expenses")
    .insert({
      household_id: input.householdId,
      kind: input.kind ?? "expense",
      category_id: input.categoryId || null,
      amount: input.amount,
      description: input.description?.trim() || null,
      spent_on: input.spentOn,
      paid_by: input.paidBy || null,
      shopping_list_id: input.shoppingListId || null,
    })
    .select("id, household_id, kind, category_id, amount, description, spent_on, paid_by, shopping_list_id, created_at, updated_at")
    .single();
}

export async function updateExpense(expenseId: string, input: ExpenseInput) {
  return createClient()
    .from("expenses")
    .update({
      category_id: input.categoryId || null,
      kind: input.kind ?? "expense",
      amount: input.amount,
      description: input.description?.trim() || null,
      spent_on: input.spentOn,
      paid_by: input.paidBy || null,
      shopping_list_id: input.shoppingListId || null,
    })
    .eq("id", expenseId)
    .eq("household_id", input.householdId)
    .select("id, household_id, kind, category_id, amount, description, spent_on, paid_by, shopping_list_id, created_at, updated_at")
    .single();
}

export async function deleteExpense(expenseId: string) {
  return createClient().from("expenses").delete().eq("id", expenseId);
}

export async function getExpenseForShoppingList(shoppingListId: string) {
  return createClient()
    .from("expenses")
    .select("id")
    .eq("shopping_list_id", shoppingListId)
    .eq("kind", "expense")
    .limit(1)
    .maybeSingle();
}

export function translateExpenseError(message: string) {
  const normalized = message.toLowerCase();
  if (normalized.includes("shopping_list_id")) return "Esta lista de compras ya tiene un gasto registrado.";
  if (normalized.includes("categoría") && normalized.includes("tipo")) return "La categoría no coincide con el tipo de movimiento.";
  if (normalized.includes("responsable") && normalized.includes("hogar")) return "El responsable debe pertenecer al hogar.";
  if (normalized.includes("mes") && normalized.includes("día 1")) return "El mes debe ser el primer día del mes.";
  if (normalized.includes("presupuesto") && normalized.includes("negativo")) return "El presupuesto no puede ser negativo.";
  if (normalized.includes("duplicate") || normalized.includes("unique")) return "Esa categoría ya existe.";
  if (normalized.includes("permission") || normalized.includes("policy") || normalized.includes("rls")) return "No tienes permiso para modificar este movimiento.";
  return "No se ha podido guardar el movimiento. Inténtalo de nuevo.";
}

export async function createExpenseCategory(householdId: string, name: string, color: string, kind: TransactionKind = "expense") {
  return createClient()
    .from("expense_categories")
    .insert({ household_id: householdId, name: name.trim(), color, kind })
    .select("id, household_id, name, color, kind, responsible_id")
    .single();
}

export async function renameExpenseCategory(categoryId: string, householdId: string, name: string) {
  return createClient()
    .from("expense_categories")
    .update({ name: name.trim() })
    .eq("id", categoryId)
    .eq("household_id", householdId)
    .select("id, household_id, name, color, kind, responsible_id")
    .single();
}

export { amountToCents, balanceCents, centsToAmount, signedAmountCents, sumByKindCents } from "@/lib/utils/money";
