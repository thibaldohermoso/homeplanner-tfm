"use client";

import { ArrowDownCircle, ArrowUpCircle, BusFront, ChevronLeft, ChevronRight, House, Pencil, Plus, Receipt, Scale, ShoppingBasket, Ticket, Trash2, Wallet } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AddFab, AppNav } from "@/components/app-nav";
import { Avatar, Badge, Button, Card, Drawer, EmptyState, PageHeader, PageSkeleton, Toast } from "@/components/ui/primitives";
import { getHouseholds } from "@/lib/services/households";
import { archiveShoppingList } from "@/lib/services/shopping";
import { createClient } from "@/lib/supabase/browser";
import {
  amountToCents,
  balanceCents,
  centsToAmount,
  createExpense,
  createExpenseCategory,
  deleteExpense,
  listExpenseCategories,
  listExpenseShoppingLists,
  listExpenses,
  renameExpenseCategory,
  sumByKindCents,
  translateExpenseError,
  updateExpense,
  type Expense,
  type ExpenseCategory,
  type ExpenseMember,
  type ExpenseShoppingList,
  type TransactionKind,
} from "@/lib/services/expenses";
import {
  copyBudgetFromPreviousMonth,
  getMonthBalance,
  listCategoryBudgets,
  setCategoryResponsible,
  upsertCategoryBudget,
  upsertMonthBalance,
  type CategoryBudget,
  type MonthBalance,
} from "@/lib/services/budget";
import { listHouseholdMembers } from "@/lib/services/tasks";
import { getProfileName } from "@/lib/utils/profiles";
import { closingBalance, parseAmountExpression, summarizeBalance, summarizeBudget, summarizeMemberBalances, type BudgetSummary, type BudgetSummaryRow } from "@/lib/utils/budget";

type Household = { id: string; name: string };
type ToastState = { message: string; tone: "success" | "error" | "info" } | null;
type TransactionFilter = "all" | TransactionKind;
type ExpensesView = "summary" | "movements";
type ExpenseForm = {
  kind: TransactionKind;
  amount: string;
  spentOn: string;
  categoryId: string;
  description: string;
  paidBy: string;
  shoppingListId: string;
};
const currency = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const monthFormatter = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric" });
const dayFormatter = new Intl.DateTimeFormat("es-ES", { weekday: "short", day: "numeric", month: "short" });

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthStart(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}

function nextMonthStart(date: Date) {
  const next = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  return monthStart(next);
}

function previousMonthStart(date: Date) {
  return monthStart(new Date(date.getFullYear(), date.getMonth() - 1, 1));
}

function parseAmount(value: string) {
  const normalized = value.trim().replace(/\s/g, "").replace(/[€$]/g, "");
  if (!/^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)$/.test(normalized)) return null;
  const cents = amountToCents(normalized);
  return cents > 0 ? cents : null;
}

function formatMoney(cents: number) {
  return currency.format(cents / 100);
}

function formatSignedAmount(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function formatPercent(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 1 }).format(value / 100);
}

function expressionToCents(value: string) {
  const parsed = parseAmountExpression(value);
  return parsed == null ? null : amountToCents(parsed.toFixed(2));
}

function formatDay(date: string) {
  return dayFormatter.format(new Date(`${date}T12:00:00`));
}

function kindLabel(kind: TransactionKind) {
  return kind === "income" ? "Ingreso" : "Gasto";
}

function categoryKey(name: string) {
  return name.trim().toLocaleLowerCase("es-ES").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

const categoryIcons = new Map([
  ["Alimentación", ShoppingBasket],
  ["Hogar", House],
  ["Facturas", Receipt],
  ["Transporte", BusFront],
  ["Ocio", Ticket],
  ["Otros", Wallet],
]);

function categoryOf(expense: Expense) {
  return Array.isArray(expense.expense_categories) ? expense.expense_categories[0] ?? null : expense.expense_categories ?? null;
}

function personOf(expense: Expense) {
  return getProfileName(expense.profiles, "Sin asignar");
}

function listOf(expense: Expense) {
  return Array.isArray(expense.shopping_lists) ? expense.shopping_lists[0] ?? null : expense.shopping_lists ?? null;
}

function emptyForm(currentUserId: string | null, categories: ExpenseCategory[], kind: TransactionKind = "expense"): ExpenseForm {
  return {
    kind,
    amount: "",
    spentOn: today(),
    categoryId: categories.find((category) => category.kind === kind)?.id ?? "",
    description: "",
    paidBy: currentUserId ?? "",
    shoppingListId: "",
  };
}

type BudgetTableProps = {
  kind: TransactionKind;
  summary: BudgetSummary;
  budgetDrafts: Record<string, string>;
  onDraftChange: (categoryId: string, value: string) => void;
  onSaveBudget: (categoryId: string) => void;
  onCategoryClick: (row: BudgetSummaryRow) => void;
};

function BudgetTable({ kind, summary, budgetDrafts, onDraftChange, onSaveBudget, onCategoryClick }: BudgetTableProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const plannedDisplay = (categoryId: string) => { const draft = budgetDrafts[categoryId] ?? "0.00"; if (editingId === categoryId) return draft; const cents = expressionToCents(draft); return cents == null ? draft : formatMoney(cents); };
  const groups = [...new Set(summary.rows.map((row) => row.category.responsible_id ?? "both"))];
  const label = kind === "income" ? "INGRESOS" : "GASTOS";
  return <section className="panel budget-table-panel" aria-labelledby={`budget-${kind}-title`}>
    <div className="panel-header"><h2 id={`budget-${kind}-title`}>{label}</h2><span className="muted">Categoría · Responsable · Previsto · Real · Diferencia</span></div>
    <div className="budget-table" role="table" aria-label={`Resumen de ${label.toLowerCase()}`}>
      <div className="budget-table-head" role="row"><span>Categoría</span><span>Responsable</span><span>Previsto</span><span>Real</span><span>Diferencia</span></div>
      {groups.map((group) => {
        const rows = summary.rows.filter((row) => (row.category.responsible_id ?? "both") === group);
        const subtotal = summary.subtotals.find((item) => (item.responsibleId ?? "both") === group);
        const groupLabel = subtotal?.label ?? "Ambos";
        return <div className="budget-responsible-group" key={group}>
          <h3>{groupLabel}</h3>
          {rows.map((row) => {
            const categoryId = row.category.id;
            const responsible = row.category.responsible_id ? row.category.responsible_name ?? row.category.responsible_id : "Ambos";
            return <article className="budget-table-row" role="row" tabIndex={0} key={categoryId ?? "uncategorized"} onClick={() => onCategoryClick(row)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") onCategoryClick(row); }}>
              <button className="budget-category-button" type="button" onClick={(event) => { event.stopPropagation(); onCategoryClick(row); }}>{row.category.name}</button>
              <span className="budget-responsible" data-label="Responsable">{responsible}</span>
              <span className="budget-number budget-planned" data-label="Previsto">{categoryId ? <input aria-label={`Previsto de ${row.category.name}`} inputMode="decimal" value={plannedDisplay(categoryId)} onFocus={(event) => { setEditingId(categoryId); event.currentTarget.select(); }} onClick={(event) => event.stopPropagation()} onChange={(event) => onDraftChange(categoryId, event.target.value)} onBlur={() => { setEditingId(null); onSaveBudget(categoryId); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /> : formatMoney(row.planned)}</span>
              <span className="budget-number" data-label="Real">{formatMoney(row.actual)}</span>
              <strong className={`budget-number ${row.difference < 0 ? "negative" : "positive"}`} data-label="Diferencia">{formatMoney(row.difference)}</strong>
            </article>;
          })}
          {subtotal && <div className="budget-subtotal"><span>Total {groupLabel}</span><strong>{formatMoney(subtotal.planned)}</strong><strong>{formatMoney(subtotal.actual)}</strong><strong className={subtotal.difference < 0 ? "negative" : "positive"}>{formatMoney(subtotal.difference)}</strong></div>}
        </div>;
      })}
      <div className="budget-total"><span>Totales</span><strong>{formatMoney(summary.totals.planned)}</strong><strong>{formatMoney(summary.totals.actual)}</strong><strong className={summary.totals.difference < 0 ? "negative" : "positive"}>{formatMoney(summary.totals.difference)}</strong></div>
    </div>
  </section>;
}

export function ExpensesBoard() {
  const router = useRouter();
  const [household, setHousehold] = useState<Household | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [members, setMembers] = useState<ExpenseMember[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [shoppingLists, setShoppingLists] = useState<ExpenseShoppingList[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categoryBudgets, setCategoryBudgets] = useState<CategoryBudget[]>([]);
  const [previousCategoryBudgets, setPreviousCategoryBudgets] = useState<CategoryBudget[]>([]);
  const [monthBalance, setMonthBalance] = useState<MonthBalance | null>(null);
  const [openingBalanceInput, setOpeningBalanceInput] = useState("0.00");
  const [budgetDrafts, setBudgetDrafts] = useState<Record<string, string>>({});
  const [view, setView] = useState<ExpensesView>("summary");
  const [copyingBudget, setCopyingBudget] = useState(false);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [transactionFilter, setTransactionFilter] = useState<TransactionFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [form, setForm] = useState<ExpenseForm>(() => emptyForm(null, []));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("#64748b");
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [managerKind, setManagerKind] = useState<TransactionKind>("expense");
  const [managerCategoryName, setManagerCategoryName] = useState("");
  const [managerCategoryColor, setManagerCategoryColor] = useState("#64748b");
  const [managerResponsibleId, setManagerResponsibleId] = useState("");
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);
  const [renamingCategoryName, setRenamingCategoryName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [queryApplied, setQueryApplied] = useState(false);

  const monthKey = monthStart(month);
  const formCategories = useMemo(() => categories.filter((category) => category.kind === form.kind), [categories, form.kind]);
  const managerCategories = useMemo(() => categories.filter((category) => category.kind === managerKind), [categories, managerKind]);
  const budgetCategories = useMemo(() => categories.map((category) => ({
    ...category,
    responsible_name: category.responsible_id ? getProfileName(members.find((member) => member.user_id === category.responsible_id)?.profiles, category.responsible_id) : null,
  })), [categories, members]);

  async function refreshExpenses(householdId: string, targetMonth: Date = month) {
    const { data, error: expenseError } = await listExpenses(householdId, monthStart(targetMonth), nextMonthStart(targetMonth));
    if (expenseError) setError(translateExpenseError(expenseError.message));
    else setExpenses((data ?? []) as Expense[]);
  }

  async function loadBudgetData(householdId: string, targetMonth: Date = month) {
    const currentMonth = monthStart(targetMonth);
    const previousMonth = previousMonthStart(targetMonth);
    const [{ data: currentBudgets, error: currentBudgetError }, { data: previousBudgets, error: previousBudgetError }, { data: currentBalance, error: currentBalanceError }, { data: previousBalance, error: previousBalanceError }, { data: previousRows, error: previousExpenseError }] = await Promise.all([
      listCategoryBudgets(householdId, currentMonth),
      listCategoryBudgets(householdId, previousMonth),
      getMonthBalance(householdId, currentMonth),
      getMonthBalance(householdId, previousMonth),
      listExpenses(householdId, previousMonth, currentMonth),
    ]);
    if (currentBudgetError || previousBudgetError || currentBalanceError || previousBalanceError || previousExpenseError) {
      const firstError = currentBudgetError ?? previousBudgetError ?? currentBalanceError ?? previousBalanceError ?? previousExpenseError;
      setError(translateExpenseError(firstError?.message ?? ""));
      return;
    }
    const nextCurrentBudgets = (currentBudgets ?? []) as CategoryBudget[];
    const nextPreviousBudgets = (previousBudgets ?? []) as CategoryBudget[];
    const nextCurrentBalance = (currentBalance as MonthBalance | null) ?? null;
    const nextPreviousBalance = (previousBalance as MonthBalance | null) ?? null;
    const nextPreviousExpenses = (previousRows ?? []) as Expense[];
    setCategoryBudgets(nextCurrentBudgets);
    setPreviousCategoryBudgets(nextPreviousBudgets);
    setMonthBalance(nextCurrentBalance);
    setBudgetDrafts(Object.fromEntries(nextCurrentBudgets.map((budget) => [budget.category_id, centsToAmount(Math.max(0, Math.abs(amountToCents(budget.amount))))])));

    const previousOpening = nextPreviousBalance ? amountToCents(nextPreviousBalance.opening_balance) : 0;
    const previousClosing = nextPreviousBalance ? closingBalance(previousOpening, sumByKindCents(nextPreviousExpenses, "income"), sumByKindCents(nextPreviousExpenses, "expense")) : null;
    const openingCents = nextCurrentBalance ? amountToCents(nextCurrentBalance.opening_balance) : previousClosing ?? 0;
    setOpeningBalanceInput(formatSignedAmount(openingCents));
  }

  async function loadData() {
    const supabase = createClient();
    const [{ data: households, error: householdError }, { data: userData }] = await Promise.all([getHouseholds(), supabase.auth.getUser()]);
    if (householdError) { setError("No se han podido cargar los movimientos del hogar."); setLoading(false); return; }
    const active = (households as Household[] | null)?.[0] ?? null;
    if (!active) { router.replace("/onboarding"); return; }

    setHousehold(active);
    setCurrentUserId(userData.user?.id ?? null);
    const [{ data: memberRows, error: memberError }, { data: categoryRows, error: categoryError }, { data: listRows, error: listError }] = await Promise.all([
      listHouseholdMembers(active.id),
      listExpenseCategories(active.id),
      listExpenseShoppingLists(active.id),
    ]);
    if (memberError) setError("No se han podido cargar los miembros del hogar.");
    if (categoryError) setError("No se han podido cargar las categorías.");
    if (listError) setError("No se han podido cargar las listas de compra.");
    const nextCategories = (categoryRows ?? []) as ExpenseCategory[];
    setMembers((memberRows ?? []) as ExpenseMember[]);
    setCategories(nextCategories);
    setShoppingLists((listRows ?? []) as ExpenseShoppingList[]);
    setForm((current) => ({ ...emptyForm(userData.user?.id ?? null, nextCategories), ...current, paidBy: current.paidBy || userData.user?.id || "" }));
    await refreshExpenses(active.id);
    await loadBudgetData(active.id);
    setLoading(false);

    if (!queryApplied && typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("new") === "1") {
        const queryKind: TransactionKind = params.get("kind") === "income" ? "income" : "expense";
        const queryCategory = params.get("category") ?? "";
        const matchingCategory = nextCategories.find((category) => category.kind === queryKind && (category.id === queryCategory || category.name.toLowerCase() === queryCategory.toLowerCase()));
        setForm((current) => ({
          ...current,
          kind: queryKind,
          amount: params.get("amount") ?? current.amount,
          description: params.get("description") ?? current.description,
          categoryId: matchingCategory?.id ?? nextCategories.find((category) => category.kind === queryKind)?.id ?? "",
          shoppingListId: queryKind === "expense" ? params.get("list") ?? current.shoppingListId : "",
        }));
        setEditorOpen(true);
      }
      setQueryApplied(true);
    }
  }

  useEffect(() => { void loadData(); }, [router]);

  useEffect(() => {
    if (household?.id) {
      void refreshExpenses(household.id, month);
      void loadBudgetData(household.id, month);
    }
  }, [household?.id, monthKey]);

  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`expenses-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "expenses", filter: `household_id=eq.${household.id}` }, () => {
        void refreshExpenses(household.id, month);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "category_budgets", filter: `household_id=eq.${household.id}` }, () => {
        void loadBudgetData(household.id, month);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "month_balances", filter: `household_id=eq.${household.id}` }, () => {
        void loadBudgetData(household.id, month);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "expense_categories", filter: `household_id=eq.${household.id}` }, () => {
        void loadData();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id, monthKey]);

  const incomeCents = useMemo(() => sumByKindCents(expenses, "income"), [expenses]);
  const expenseCents = useMemo(() => sumByKindCents(expenses, "expense"), [expenses]);
  const balance = useMemo(() => balanceCents(expenses), [expenses]);
  const expenseBudgetSummary = useMemo(() => summarizeBudget({ categories: budgetCategories, budgets: categoryBudgets, movements: expenses, kind: "expense", month: monthKey }), [budgetCategories, categoryBudgets, expenses, monthKey]);
  const incomeBudgetSummary = useMemo(() => summarizeBudget({ categories: budgetCategories, budgets: categoryBudgets, movements: expenses, kind: "income", month: monthKey }), [budgetCategories, categoryBudgets, expenses, monthKey]);
  const openingBalanceCents = expressionToCents(openingBalanceInput) ?? 0;
  const balanceSummary = useMemo(() => summarizeBalance({ openingBalanceCents, incomeActualCents: incomeBudgetSummary.totals.actual, expenseActualCents: expenseBudgetSummary.totals.actual }), [expenseBudgetSummary.totals.actual, incomeBudgetSummary.totals.actual, openingBalanceCents]);
  const shouldOfferBudgetCopy = categoryBudgets.length === 0 && previousCategoryBudgets.length > 0;
  const visibleCategories = useMemo(() => transactionFilter === "all" ? categories : categories.filter((category) => category.kind === transactionFilter), [categories, transactionFilter]);
  const filteredExpenses = useMemo(() => expenses.filter((expense) => {
    const kindMatches = transactionFilter === "all" || expense.kind === transactionFilter;
    const categoryMatches = categoryFilter === "all" || (categoryFilter === "uncategorized" ? expense.category_id === null : expense.category_id === categoryFilter);
    return kindMatches && categoryMatches;
  }), [categoryFilter, expenses, transactionFilter]);
  const analyticsKind: TransactionKind = transactionFilter === "income" ? "income" : "expense";
  const categoryTotals = useMemo(() => categories.filter((category) => category.kind === analyticsKind).map((category) => ({
    category,
    cents: expenses.filter((expense) => expense.kind === analyticsKind && expense.category_id === category.id).reduce((sum, expense) => sum + Math.abs(amountToCents(expense.amount)), 0),
  })).filter((row) => row.cents > 0).sort((a, b) => b.cents - a.cents), [analyticsKind, categories, expenses]);
  const memberTotals = useMemo(() => members.map((member) => ({
    member,
    cents: expenses.filter((expense) => expense.kind === analyticsKind && expense.paid_by === member.user_id).reduce((sum, expense) => sum + Math.abs(amountToCents(expense.amount)), 0),
  })).filter((row) => row.cents > 0).sort((a, b) => b.cents - a.cents), [analyticsKind, expenses, members]);
  const memberBalances = useMemo(() => summarizeMemberBalances(
    members.map((member) => ({ userId: member.user_id, displayName: getProfileName(member.profiles) })),
    expenses.map((expense) => ({ kind: expense.kind, paid_by: expense.paid_by, amount: expense.amount })),
  ), [expenses, members]);
  const maxCategoryCents = categoryTotals[0]?.cents ?? 1;

  function changeMonth(offset: number) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
    setCategoryFilter("all");
  }

  function changeTransactionFilter(next: TransactionFilter) {
    setTransactionFilter(next);
    setCategoryFilter("all");
  }

  function openBudgetCategory(row: BudgetSummaryRow, kind: TransactionKind) {
    setView("movements");
    setTransactionFilter(kind);
    setCategoryFilter(row.category.id ?? "uncategorized");
    window.requestAnimationFrame(() => document.getElementById("expense-movements")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function saveOpeningBalance() {
    if (!household) return;
    const cents = expressionToCents(openingBalanceInput);
    if (cents == null) { setError("Introduce un saldo inicial válido."); return; }
    const savedCents = monthBalance ? amountToCents(monthBalance.opening_balance) : null;
    if (savedCents === cents) return;
    setSaving(true); setError(null);
    const { data, error: balanceError } = await upsertMonthBalance(household.id, monthKey, formatSignedAmount(cents));
    if (balanceError) setError(translateExpenseError(balanceError.message));
    else {
      setMonthBalance((data ?? { household_id: household.id, month: monthKey, opening_balance: formatSignedAmount(cents) }) as MonthBalance);
      setOpeningBalanceInput(formatSignedAmount(cents));
      setToast({ message: "Saldo inicial actualizado.", tone: "success" });
    }
    setSaving(false);
  }

  function updateBudgetDraft(categoryId: string, value: string) {
    setBudgetDrafts((current) => ({ ...current, [categoryId]: value }));
  }

  async function saveBudget(categoryId: string) {
    if (!household) return;
    const cents = expressionToCents(budgetDrafts[categoryId] ?? "0");
    if (cents == null || cents < 0) { setError("Introduce un presupuesto válido, igual o mayor que cero."); return; }
    const current = categoryBudgets.find((budget) => budget.category_id === categoryId);
    if (current && amountToCents(current.amount) === cents) {
      setBudgetDrafts((drafts) => ({ ...drafts, [categoryId]: centsToAmount(cents) }));
      return;
    }
    setSaving(true); setError(null);
    const { data, error: budgetError } = await upsertCategoryBudget(household.id, categoryId, monthKey, formatSignedAmount(cents));
    if (budgetError) setError(translateExpenseError(budgetError.message));
    else if (data) {
      setCategoryBudgets((currentBudgets) => [...currentBudgets.filter((budget) => budget.category_id !== categoryId), data as CategoryBudget]);
      setBudgetDrafts((drafts) => ({ ...drafts, [categoryId]: centsToAmount(cents) }));
      setToast({ message: "Presupuesto actualizado.", tone: "success" });
    }
    setSaving(false);
  }

  async function handleCopyBudget() {
    if (!household) return;
    setCopyingBudget(true); setError(null);
    const { error: copyError } = await copyBudgetFromPreviousMonth(household.id, monthKey);
    if (copyError) setError(translateExpenseError(copyError.message));
    else {
      setToast({ message: "Presupuesto copiado del mes anterior.", tone: "success" });
      await loadBudgetData(household.id, month);
    }
    setCopyingBudget(false);
  }

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm(currentUserId, categories, "expense"));
    setNewCategoryOpen(false);
    setNewCategoryName("");
    setEditorOpen(true);
    setError(null);
  }

  function openEdit(expense: Expense) {
    const kind = expense.kind ?? "expense";
    setEditingId(expense.id);
    setForm({ kind, amount: centsToAmount(Math.abs(amountToCents(expense.amount))), spentOn: expense.spent_on, categoryId: expense.category_id ?? "", description: expense.description ?? "", paidBy: expense.paid_by ?? currentUserId ?? "", shoppingListId: expense.shopping_list_id ?? "" });
    setNewCategoryOpen(false);
    setEditorOpen(true);
    setError(null);
  }

  function closeEditor() {
    if (!saving) setEditorOpen(false);
  }

  function toggleFormKind(kind: TransactionKind) {
    setForm((current) => ({ ...current, kind, categoryId: categories.find((category) => category.kind === kind)?.id ?? "", shoppingListId: kind === "income" ? "" : current.shoppingListId }));
    setNewCategoryOpen(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!household) return;
    const amountCents = parseAmount(form.amount);
    if (!amountCents) { setError("Introduce un importe válido mayor que cero, con hasta dos decimales."); return; }
    if (!form.spentOn) { setError("Selecciona una fecha."); return; }
    setSaving(true); setError(null);
    let categoryId = form.categoryId || null;
    if (newCategoryOpen) {
      if (!newCategoryName.trim()) { setError("Indica el nombre de la nueva categoría."); setSaving(false); return; }
      const { data: category, error: categoryError } = await createExpenseCategory(household.id, newCategoryName, newCategoryColor, form.kind);
      if (categoryError) { setError(translateExpenseError(categoryError.message)); setSaving(false); return; }
      if (category) {
        categoryId = category.id;
        setCategories((current) => [...current, category as ExpenseCategory].sort((a, b) => a.name.localeCompare(b.name, "es")));
      }
    }
    const input = { householdId: household.id, kind: form.kind, categoryId, amount: centsToAmount(amountCents), description: form.description, spentOn: form.spentOn, paidBy: form.paidBy || currentUserId, shoppingListId: form.kind === "expense" ? form.shoppingListId || null : null };
    const result = editingId ? await updateExpense(editingId, input) : await createExpense(input);
    if (result.error) setError(translateExpenseError(result.error.message));
    else {
      let archiveError: { message: string } | null = null;
      if (form.kind === "expense" && form.shoppingListId) {
        const archiveResult = await archiveShoppingList(form.shoppingListId, true);
        archiveError = archiveResult.error ? { message: archiveResult.error.message } : null;
      }
      setEditorOpen(false);
      setToast({ message: archiveError ? `${kindLabel(form.kind)} guardado, pero no se pudo archivar la lista: ${translateExpenseError(archiveError.message)}` : editingId ? `${kindLabel(form.kind)} actualizado.` : `${kindLabel(form.kind)} añadido.`, tone: archiveError ? "error" : "success" });
      await refreshExpenses(household.id);
    }
    setSaving(false);
  }

  async function handleDelete(expense: Expense) {
    const label = kindLabel(expense.kind ?? "expense").toLowerCase();
    if (!window.confirm(`¿Eliminar el ${label} de ${formatMoney(Math.abs(amountToCents(expense.amount)))}?`)) return;
    const { error: deleteError } = await deleteExpense(expense.id);
    if (deleteError) setToast({ message: translateExpenseError(deleteError.message), tone: "error" });
    else { setToast({ message: `${kindLabel(expense.kind ?? "expense")} eliminado.`, tone: "success" }); setExpenses((current) => current.filter((row) => row.id !== expense.id)); }
  }

  async function handleCreateManagerCategory(event: FormEvent) {
    event.preventDefault();
    if (!household) return;
    const name = managerCategoryName.trim();
    if (!name) { setError("Indica el nombre de la categoría."); return; }
    if (managerCategories.some((category) => categoryKey(category.name) === categoryKey(name))) { setError("Esa categoría ya existe."); return; }
    const { data, error: categoryError } = await createExpenseCategory(household.id, name, managerCategoryColor, managerKind);
    if (categoryError) { setError(translateExpenseError(categoryError.message)); return; }
    if (data) {
      let savedCategory = data as ExpenseCategory;
      if (managerResponsibleId) {
        const { data: responsibleCategory, error: responsibleError } = await setCategoryResponsible(savedCategory.id, managerResponsibleId);
        if (responsibleError) { setError(translateExpenseError(responsibleError.message)); return; }
        if (responsibleCategory) savedCategory = responsibleCategory as ExpenseCategory;
      }
      setCategories((current) => [...current, savedCategory].sort((a, b) => a.name.localeCompare(b.name, "es")));
    }
    setManagerCategoryName("");
    setManagerResponsibleId("");
    setToast({ message: `${kindLabel(managerKind)}: categoría añadida.`, tone: "success" });
  }

  async function handleSetCategoryResponsible(category: ExpenseCategory, userId: string | null) {
    setSaving(true); setError(null);
    const { data, error: responsibleError } = await setCategoryResponsible(category.id, userId);
    if (responsibleError) setError(translateExpenseError(responsibleError.message));
    else if (data) {
      setCategories((current) => current.map((item) => item.id === category.id ? data as ExpenseCategory : item));
      setToast({ message: "Responsable actualizado.", tone: "success" });
    }
    setSaving(false);
  }

  async function handleRenameManagerCategory(category: ExpenseCategory) {
    if (!household) return;
    const name = renamingCategoryName.trim();
    if (!name) { setError("Indica el nombre de la categoría."); return; }
    if (managerCategories.some((current) => current.id !== category.id && categoryKey(current.name) === categoryKey(name))) { setError("Esa categoría ya existe."); return; }
    const { data, error: categoryError } = await renameExpenseCategory(category.id, household.id, name);
    if (categoryError) { setError(translateExpenseError(categoryError.message)); return; }
    if (data) setCategories((current) => current.map((item) => item.id === category.id ? data as ExpenseCategory : item));
    setRenamingCategoryId(null);
    setRenamingCategoryName("");
    setToast({ message: "Categoría renombrada.", tone: "success" });
    await refreshExpenses(household.id);
  }

  const expenseProgress = expenseBudgetSummary.totals.planned > 0 ? Math.min(100, (expenseBudgetSummary.totals.actual / expenseBudgetSummary.totals.planned) * 100) : expenseBudgetSummary.totals.actual > 0 ? 100 : 0;
  const incomeProgress = incomeBudgetSummary.totals.planned > 0 ? Math.min(100, (incomeBudgetSummary.totals.actual / incomeBudgetSummary.totals.planned) * 100) : incomeBudgetSummary.totals.actual > 0 ? 100 : 0;
  const previousMonthLabel = monthFormatter.format(new Date(`${previousMonthStart(month)}T12:00:00`));

  if (loading) return <><AppNav /><PageSkeleton label="Cargando movimientos…" /></>;

  return <><AppNav /><main className="shell page expenses-page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Gastos e ingresos" description="Consulta los movimientos del hogar y su balance mensual." action={<Button onClick={openCreate}><Plus size={18} aria-hidden="true" /> Añadir movimiento</Button>} />
    {error && <div className="form-error expenses-error" role="alert">{error}</div>}
    <section className="expenses-month-nav" aria-label="Navegador de mes"><button className="button button-quiet icon-button" type="button" aria-label="Mes anterior" onClick={() => changeMonth(-1)}><ChevronLeft size={20} /></button><div><strong>{monthFormatter.format(month)}</strong><input className="month-picker" type="month" aria-label="Seleccionar mes" value={monthKey.slice(0, 7)} onChange={(event) => { const [year, selectedMonth] = event.target.value.split("-").map(Number); if (year && selectedMonth) setMonth(new Date(year, selectedMonth - 1, 1)); }} /><button className="link current-month-button" type="button" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Mes actual</button></div><button className="button button-quiet icon-button" type="button" aria-label="Mes siguiente" onClick={() => changeMonth(1)}><ChevronRight size={20} /></button></section>
    <section className="expenses-view-tabs" role="tablist" aria-label="Vista de gastos"><button type="button" role="tab" aria-selected={view === "summary"} className={`filter-chip ${view === "summary" ? "active" : ""}`} onClick={() => setView("summary")}>Resumen</button><button type="button" role="tab" aria-selected={view === "movements"} className={`filter-chip ${view === "movements" ? "active" : ""}`} onClick={() => setView("movements")}>Movimientos</button></section>
    {view === "summary" ? <>
      <section className="budget-balance-header" aria-label="Saldos del mes"><Card className="budget-opening-card"><div><p className="stat-label">Saldo inicial</p><input className="budget-opening-input" aria-label="Saldo inicial" inputMode="decimal" value={openingBalanceInput} onChange={(event) => setOpeningBalanceInput(event.target.value)} onBlur={() => void saveOpeningBalance()} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /><small className="muted">Se guarda al editar</small></div></Card><Card className={`budget-closing-card ${balanceSummary.closingBalance < 0 ? "negative" : "positive"}`}><p className="stat-label">Saldo final</p><strong>{formatMoney(balanceSummary.closingBalance)}</strong><span className="muted">{balanceSummary.monthDelta >= 0 ? `Has ahorrado ${formatMoney(balanceSummary.monthDelta)} este mes` : `Has gastado ${formatMoney(Math.abs(balanceSummary.monthDelta))} de más este mes`} · {formatPercent(balanceSummary.variationPercent)}</span></Card></section>
      <section className="budget-overview-cards" aria-label="Previsto y real"><Card className={`budget-overview-card ${expenseBudgetSummary.totals.actual > expenseBudgetSummary.totals.planned ? "over-budget" : ""}`}><div className="budget-card-heading"><div><p className="stat-label">Gastos</p><strong>{formatMoney(expenseBudgetSummary.totals.actual)}</strong></div><ArrowDownCircle size={22} aria-hidden="true" /></div><div className="budget-card-values"><span>Previsto <strong>{formatMoney(expenseBudgetSummary.totals.planned)}</strong></span><span>Diferencia <strong>{formatMoney(expenseBudgetSummary.totals.difference)}</strong></span></div><div className="budget-progress" aria-label="Progreso de gastos"><span style={{ width: `${expenseProgress}%` }} /></div><small className="muted">Real frente al presupuesto</small></Card><Card className="budget-overview-card income-budget-card"><div className="budget-card-heading"><div><p className="stat-label">Ingresos</p><strong>{formatMoney(incomeBudgetSummary.totals.actual)}</strong></div><ArrowUpCircle size={22} aria-hidden="true" /></div><div className="budget-card-values"><span>Previsto <strong>{formatMoney(incomeBudgetSummary.totals.planned)}</strong></span><span>Diferencia <strong>{formatMoney(incomeBudgetSummary.totals.difference)}</strong></span></div><div className="budget-progress"><span style={{ width: `${incomeProgress}%` }} /></div><small className="muted">Real frente al previsto</small></Card></section>
      {members.length > 1 && <Card className="member-balance-card">
        <div className="panel-header"><h2 id="member-balance-title">Balance por miembro <span className="member-balance-separator" aria-hidden="true">·</span> <span className="member-balance-month">{monthFormatter.format(month)}</span></h2></div>
        {memberBalances.length === 0 ? <p className="muted">Sin movimientos registrados este mes.</p> : <div className="member-balance-table" role="table" aria-labelledby="member-balance-title">
          <div className="member-balance-table-head" role="row"><span role="columnheader">Miembro</span><span role="columnheader">Ingresos</span><span role="columnheader">Gastos</span><span role="columnheader">Resultado</span></div>
          {memberBalances.map((member) => {
            const resultLabel = `Ingresos menos gastos registrados este mes a nombre de ${member.displayName}`;
            const resultMeaning = member.balanceCents > 0 ? `le quedan ${formatMoney(member.balanceCents)}` : member.balanceCents < 0 ? `ha gastado ${formatMoney(Math.abs(member.balanceCents))} de más` : "resultado neutro";
            const resultSign = member.balanceCents > 0 ? "+" : member.balanceCents < 0 ? "−" : "";
            return <div className="member-balance-row" role="row" key={member.userId}>
              <div className="member-balance-member" role="cell"><Avatar name={member.displayName} size="sm" /><strong>{member.displayName}</strong></div>
              <div className="member-balance-values" role="presentation">
                <div className="member-balance-cell" data-label="Ingresos" role="cell"><strong>{formatMoney(member.incomeCents)}</strong></div>
                <div className="member-balance-cell" data-label="Gastos" role="cell"><strong>{formatMoney(member.expenseCents)}</strong></div>
                <div className={`member-balance-cell member-balance-result ${member.balanceCents > 0 ? "positive" : member.balanceCents < 0 ? "negative" : "neutral"}`} data-label="Resultado" role="cell" title={resultLabel} aria-label={`${resultLabel}: ${resultMeaning}`}><strong>{resultSign}{formatMoney(Math.abs(member.balanceCents))}</strong><span className="visually-hidden">{resultMeaning}</span></div>
              </div>
            </div>;
          })}
        </div>}
      </Card>}
      <BudgetTable kind="expense" summary={expenseBudgetSummary} budgetDrafts={budgetDrafts} onDraftChange={updateBudgetDraft} onSaveBudget={(categoryId) => void saveBudget(categoryId)} onCategoryClick={(row) => openBudgetCategory(row, "expense")} />
      <BudgetTable kind="income" summary={incomeBudgetSummary} budgetDrafts={budgetDrafts} onDraftChange={updateBudgetDraft} onSaveBudget={(categoryId) => void saveBudget(categoryId)} onCategoryClick={(row) => openBudgetCategory(row, "income")} />
      {shouldOfferBudgetCopy && <div className="budget-copy-banner"><div><strong>Este mes aún no tiene presupuesto.</strong><span> Puedes copiar el del mes anterior ({previousMonthLabel}).</span></div><Button variant="secondary" loading={copyingBudget} onClick={() => void handleCopyBudget()}>Copiar presupuesto</Button></div>}
    </> : <>
    <section className="expenses-summary-grid" aria-label="Resumen del mes"><Card className="finance-summary-card income-summary-card"><ArrowUpCircle size={22} aria-hidden="true" /><p className="stat-label">Ingresos</p><strong className="expense-total">{formatMoney(incomeCents)}</strong><span className="muted">Entradas registradas</span></Card><Card className="finance-summary-card expense-summary-card"><ArrowDownCircle size={22} aria-hidden="true" /><p className="stat-label">Gastos</p><strong className="expense-total">{formatMoney(expenseCents)}</strong><span className="muted">Salidas registradas</span></Card><Card className={`finance-summary-card balance-summary-card ${balance < 0 ? "negative" : "positive"}`}><Scale size={22} aria-hidden="true" /><p className="stat-label">Balance del mes</p><strong className="expense-total">{formatMoney(balance)}</strong><span className="muted">Ingresos − gastos</span></Card></section>
    <section className="expense-filters" aria-label="Filtrar movimientos"><button type="button" className={`filter-chip ${transactionFilter === "all" ? "active" : ""}`} aria-pressed={transactionFilter === "all"} onClick={() => changeTransactionFilter("all")}>Todos</button><button type="button" className={`filter-chip ${transactionFilter === "expense" ? "active" : ""}`} aria-pressed={transactionFilter === "expense"} onClick={() => changeTransactionFilter("expense")}>Gastos</button><button type="button" className={`filter-chip ${transactionFilter === "income" ? "active" : ""}`} aria-pressed={transactionFilter === "income"} onClick={() => changeTransactionFilter("income")}>Ingresos</button><span className="filter-divider" aria-hidden="true" />{visibleCategories.map((category) => <button type="button" className={`filter-chip ${categoryFilter === category.id ? "active" : ""}`} aria-pressed={categoryFilter === category.id} key={category.id} onClick={() => setCategoryFilter(category.id)}><span className="category-dot" style={{ background: category.color }} />{category.name}</button>)}{expenses.some((expense) => expense.category_id === null) && <button type="button" className={`filter-chip ${categoryFilter === "uncategorized" ? "active" : ""}`} aria-pressed={categoryFilter === "uncategorized"} onClick={() => setCategoryFilter("uncategorized")}>Sin categoría</button>}<Button variant="ghost" onClick={() => { setCategoryManagerOpen(true); setManagerKind(transactionFilter === "income" ? "income" : "expense"); setError(null); }}>Gestionar categorías</Button></section>
    <section className="expenses-insights"><Card><div className="panel-header"><div><h2>Por categoría</h2><p className="muted" style={{ marginBottom: 0 }}>{analyticsKind === "income" ? "Distribución de ingresos." : "Distribución de gastos."}</p></div></div>{categoryTotals.length === 0 ? <p className="muted expense-summary-empty">Sin movimientos categorizados.</p> : <div className="category-bars">{categoryTotals.map(({ category, cents }) => <div className="category-bar-row" key={category.id}><div className="category-bar-label"><span className="category-dot" style={{ background: category.color }} /><span>{category.name}</span><strong>{formatMoney(cents)}</strong></div><div className="category-bar-track"><span style={{ width: `${(cents / maxCategoryCents) * 100}%`, background: category.color }} /></div></div>)}</div>}</Card><Card><div className="panel-header"><div><h2>{analyticsKind === "income" ? "Ingresado por" : "Pagado por"}</h2><p className="muted" style={{ marginBottom: 0 }}>Resumen por miembro.</p></div></div>{memberTotals.length === 0 ? <p className="muted expense-summary-empty">Sin movimientos registrados.</p> : <div className="member-totals">{memberTotals.map(({ member, cents }) => { const name = getProfileName(member.profiles); return <div className="member-total" key={member.user_id}><Avatar name={name} size="sm" /><span>{name}</span><strong>{formatMoney(cents)}</strong></div>; })}</div>}</Card></section>
    <section id="expense-movements" className="expense-list-panel"><div className="panel-header"><div><h2>Movimientos</h2><p className="muted" style={{ marginBottom: 0 }}>{filteredExpenses.length} {filteredExpenses.length === 1 ? "resultado" : "resultados"}</p></div></div>{filteredExpenses.length === 0 ? <EmptyState icon={<Receipt size={32} />} title="No hay movimientos en este periodo" description="Añade un gasto o un ingreso para empezar a controlar el balance." action={<Button onClick={openCreate}><Plus size={16} /> Añadir movimiento</Button>} /> : <div className="expense-table" role="table" aria-label="Movimientos del mes"><div className="expense-table-head" role="row"><span>Fecha</span><span>Concepto</span><span>Categoría</span><span>Persona</span><span className="expense-table-amount">Importe</span><span /></div>{filteredExpenses.map((expense) => { const category = categoryOf(expense); const CategoryIcon = categoryIcons.get(category?.name ?? "") ?? Receipt; const person = personOf(expense); const shoppingList = listOf(expense); const kind = expense.kind ?? "expense"; const amount = Math.abs(amountToCents(expense.amount)); return <article className="expense-table-row" role="row" key={expense.id}><div data-label="Fecha">{formatDay(expense.spent_on)}</div><div className="expense-row-title" data-label="Concepto"><span className="expense-category-icon" style={{ background: category?.color ?? "#64748b" }}><CategoryIcon size={16} aria-hidden="true" /></span><strong>{expense.description || category?.name || kindLabel(kind)}</strong>{shoppingList && <Badge tone="info">Compra: {shoppingList.name}</Badge>}</div><div data-label="Categoría">{category?.name ?? "Sin categoría"}</div><div className="expense-payer" data-label={kind === "income" ? "Ingresado por" : "Pagado por"}><Avatar name={person} size="sm" />{person}</div><strong className={`expense-table-amount ${kind === "income" ? "income-amount" : "expense-amount"}`} data-label="Importe">{kind === "income" ? "+" : "−"}{formatMoney(amount)}</strong><div className="expense-row-actions"><button className="button button-quiet icon-button" type="button" aria-label={`Editar ${kindLabel(kind).toLowerCase()} de ${formatMoney(amount)}`} onClick={() => openEdit(expense)}><Pencil size={16} /></button><button className="button button-quiet icon-button danger-icon" type="button" aria-label={`Eliminar ${kindLabel(kind).toLowerCase()} de ${formatMoney(amount)}`} onClick={() => void handleDelete(expense)}><Trash2 size={16} /></button></div></article>; })}</div>}</section>
    </>}
    <AddFab href="/expenses?new=1" onClick={openCreate} />
    <Drawer open={editorOpen} title={editingId ? `Editar ${kindLabel(form.kind).toLowerCase()}` : "Nuevo movimiento"} onClose={closeEditor}><form className="expense-form" onSubmit={handleSubmit}><div className="transaction-kind-toggle" role="group" aria-label="Tipo de movimiento"><button type="button" className={`filter-chip ${form.kind === "expense" ? "active" : ""}`} aria-pressed={form.kind === "expense"} onClick={() => toggleFormKind("expense")}>Gasto</button><button type="button" className={`filter-chip ${form.kind === "income" ? "active" : ""}`} aria-pressed={form.kind === "income"} onClick={() => toggleFormKind("income")}>Ingreso</button></div><div className="field"><label htmlFor="expense-amount">Importe (€)</label><input id="expense-amount" required inputMode="decimal" value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} placeholder="0,00" /></div><div className="form-row"><div className="field"><label htmlFor="expense-date">Fecha</label><input id="expense-date" required type="date" value={form.spentOn} onChange={(event) => setForm((current) => ({ ...current, spentOn: event.target.value }))} /></div><div className="field"><label htmlFor="expense-category">Categoría</label><select id="expense-category" value={form.categoryId} disabled={newCategoryOpen} onChange={(event) => setForm((current) => ({ ...current, categoryId: event.target.value }))}><option value="">Sin categoría</option>{formCategories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></div></div><div className="category-create-toggle"><button className="link" type="button" onClick={() => setNewCategoryOpen((current) => !current)}>{newCategoryOpen ? "Usar una categoría existente" : "+ Crear categoría nueva"}</button></div>{newCategoryOpen && <div className="new-category-fields"><div className="field"><label htmlFor="new-category-name">Nombre de categoría</label><input id="new-category-name" maxLength={60} value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} placeholder={form.kind === "income" ? "Ej. Dividendos" : "Ej. Mascotas"} /></div><div className="field"><label htmlFor="new-category-color">Color</label><input id="new-category-color" type="color" value={newCategoryColor} onChange={(event) => setNewCategoryColor(event.target.value)} /></div></div>}<div className="field"><label htmlFor="expense-description">Concepto</label><input id="expense-description" maxLength={200} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} placeholder={form.kind === "income" ? "Ej. Nómina de noviembre" : "Ej. Compra semanal"} /></div><div className="field"><label htmlFor="expense-paid-by">{form.kind === "income" ? "Ingresado por" : "Pagado por"}</label><select id="expense-paid-by" value={form.paidBy} onChange={(event) => setForm((current) => ({ ...current, paidBy: event.target.value }))}><option value="">Sin asignar</option>{members.map((member) => <option value={member.user_id} key={member.user_id}>{getProfileName(member.profiles)}</option>)}</select></div>{form.kind === "expense" && <div className="field"><label htmlFor="expense-shopping-list">Lista de compra <span className="muted">(opcional)</span></label><select id="expense-shopping-list" value={form.shoppingListId} onChange={(event) => setForm((current) => ({ ...current, shoppingListId: event.target.value }))}><option value="">Sin vincular</option>{shoppingLists.map((list) => <option value={list.id} key={list.id}>{list.name}</option>)}</select></div>}<div className="expense-form-actions"><Button variant="ghost" type="button" onClick={closeEditor}>Cancelar</Button><Button type="submit" loading={saving}>{editingId ? "Guardar cambios" : `Añadir ${form.kind === "income" ? "ingreso" : "gasto"}`}</Button></div></form></Drawer>
    <Drawer open={categoryManagerOpen} title="Gestionar categorías" onClose={() => setCategoryManagerOpen(false)}><div className="category-manager"><div className="transaction-kind-toggle" role="group" aria-label="Tipo de categoría"><button type="button" className={`filter-chip ${managerKind === "expense" ? "active" : ""}`} aria-pressed={managerKind === "expense"} onClick={() => setManagerKind("expense")}>Gastos</button><button type="button" className={`filter-chip ${managerKind === "income" ? "active" : ""}`} aria-pressed={managerKind === "income"} onClick={() => setManagerKind("income")}>Ingresos</button></div><form className="category-manager-create" onSubmit={handleCreateManagerCategory}><div className="field"><label htmlFor="manager-category-name">Nueva categoría de {managerKind === "income" ? "ingreso" : "gasto"}</label><input id="manager-category-name" maxLength={60} value={managerCategoryName} onChange={(event) => setManagerCategoryName(event.target.value)} /></div><div className="field"><label htmlFor="manager-category-color">Color</label><input id="manager-category-color" type="color" value={managerCategoryColor} onChange={(event) => setManagerCategoryColor(event.target.value)} /></div><div className="field"><label htmlFor="manager-category-responsible">Responsable</label><select id="manager-category-responsible" value={managerResponsibleId} onChange={(event) => setManagerResponsibleId(event.target.value)}><option value="">Ambos</option>{members.map((member) => <option value={member.user_id} key={member.user_id}>{getProfileName(member.profiles)}</option>)}</select></div><Button type="submit"><Plus size={16} /> Añadir</Button></form><div className="category-manager-list">{managerCategories.map((category) => <div className="category-manager-row" key={category.id}><span className="category-dot" style={{ background: category.color }} />{renamingCategoryId === category.id ? <><input aria-label={`Nuevo nombre de ${category.name}`} value={renamingCategoryName} maxLength={60} onChange={(event) => setRenamingCategoryName(event.target.value)} /><Button variant="secondary" type="button" onClick={() => void handleRenameManagerCategory(category)}>Guardar</Button><Button variant="ghost" type="button" onClick={() => setRenamingCategoryId(null)}>Cancelar</Button></> : <><span>{category.name}</span><select className="category-responsible-select" aria-label={`Responsable de ${category.name}`} value={category.responsible_id ?? ""} disabled={saving} onChange={(event) => void handleSetCategoryResponsible(category, event.target.value || null)}><option value="">Ambos</option>{members.map((member) => <option value={member.user_id} key={member.user_id}>{getProfileName(member.profiles)}</option>)}</select><button className="button button-quiet icon-button" type="button" aria-label={`Renombrar ${category.name}`} onClick={() => { setRenamingCategoryId(category.id); setRenamingCategoryName(category.name); }}><Pencil size={16} /></button></>}</div>)}</div></div></Drawer>
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
