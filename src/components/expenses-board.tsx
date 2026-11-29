"use client";

import { ArrowDownCircle, ArrowUpCircle, BusFront, ChevronLeft, ChevronRight, House, Pencil, Plus, Receipt, Scale, ShoppingBasket, Ticket, Trash2, Upload, Wallet } from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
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
import { listHouseholdMembers } from "@/lib/services/tasks";
import { expenseImportKey, markDuplicateExpenseRows, parseExpenseCsv, type ExpenseImportError, type ExpenseImportRow } from "@/lib/utils/expense-import";
import { getProfileName } from "@/lib/utils/profiles";

type Household = { id: string; name: string };
type ToastState = { message: string; tone: "success" | "error" | "info" } | null;
type TransactionFilter = "all" | TransactionKind;
type ExpenseForm = {
  kind: TransactionKind;
  amount: string;
  spentOn: string;
  categoryId: string;
  description: string;
  paidBy: string;
  shoppingListId: string;
};
type ImportPreview = {
  fileName: string;
  rows: ExpenseImportRow[];
  errors: ExpenseImportError[];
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

function parseAmount(value: string) {
  const normalized = value.trim().replace(/\s/g, "").replace(/[€$]/g, "");
  if (!/^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)$/.test(normalized)) return null;
  const cents = amountToCents(normalized);
  return cents > 0 ? cents : null;
}

function formatMoney(cents: number) {
  return currency.format(cents / 100);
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

export function ExpensesBoard() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [household, setHousehold] = useState<Household | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [members, setMembers] = useState<ExpenseMember[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [shoppingLists, setShoppingLists] = useState<ExpenseShoppingList[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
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
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);
  const [renamingCategoryName, setRenamingCategoryName] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [queryApplied, setQueryApplied] = useState(false);

  const monthKey = monthStart(month);
  const formCategories = useMemo(() => categories.filter((category) => category.kind === form.kind), [categories, form.kind]);
  const managerCategories = useMemo(() => categories.filter((category) => category.kind === managerKind), [categories, managerKind]);

  async function refreshExpenses(householdId: string, targetMonth: Date = month) {
    const { data, error: expenseError } = await listExpenses(householdId, monthStart(targetMonth), nextMonthStart(targetMonth));
    if (expenseError) setError(translateExpenseError(expenseError.message));
    else setExpenses((data ?? []) as Expense[]);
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
    if (household?.id) void refreshExpenses(household.id, month);
  }, [household?.id, monthKey]);

  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`expenses-${household.id}`).on("postgres_changes", { event: "*", schema: "public", table: "expenses", filter: `household_id=eq.${household.id}` }, () => {
      void refreshExpenses(household.id, month);
    }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id, monthKey]);

  const incomeCents = useMemo(() => sumByKindCents(expenses, "income"), [expenses]);
  const expenseCents = useMemo(() => sumByKindCents(expenses, "expense"), [expenses]);
  const balance = useMemo(() => balanceCents(expenses), [expenses]);
  const visibleCategories = useMemo(() => transactionFilter === "all" ? categories : categories.filter((category) => category.kind === transactionFilter), [categories, transactionFilter]);
  const filteredExpenses = useMemo(() => expenses.filter((expense) => {
    const kindMatches = transactionFilter === "all" || expense.kind === transactionFilter;
    const categoryMatches = categoryFilter === "all" || expense.category_id === categoryFilter;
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
  const maxCategoryCents = categoryTotals[0]?.cents ?? 1;

  function changeMonth(offset: number) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
    setCategoryFilter("all");
  }

  function changeTransactionFilter(next: TransactionFilter) {
    setTransactionFilter(next);
    setCategoryFilter("all");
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
      setToast({ message: archiveError ? `${kindLabel(form.kind)} guardado, pero no se pudo archivar la lista: ${archiveError.message}` : editingId ? `${kindLabel(form.kind)} actualizado.` : `${kindLabel(form.kind)} añadido.`, tone: archiveError ? "error" : "success" });
      await refreshExpenses(household.id);
    }
    setSaving(false);
  }

  async function handleDelete(expense: Expense) {
    const label = kindLabel(expense.kind ?? "expense").toLowerCase();
    if (!window.confirm(`¿Eliminar el ${label} de ${formatMoney(Math.abs(amountToCents(expense.amount)))}?`)) return;
    const { error: deleteError } = await deleteExpense(expense.id);
    if (deleteError) setToast({ message: deleteError.message, tone: "error" });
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
    if (data) setCategories((current) => [...current, data as ExpenseCategory].sort((a, b) => a.name.localeCompare(b.name, "es")));
    setManagerCategoryName("");
    setToast({ message: `${kindLabel(managerKind)}: categoría añadida.`, tone: "success" });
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

  async function handleCsvFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const parsed = parseExpenseCsv(await file.text());
    let rows = parsed.rows;
    if (household && rows.length) {
      const { data, error: existingError } = await listExpenses(household.id);
      if (existingError) parsed.errors.push({ line: 1, message: "No se han podido comprobar los duplicados existentes." });
      else rows = markDuplicateExpenseRows(rows, (data ?? []) as { spent_on: string; description: string | null; amount: number | string }[]);
    }
    setImportPreview({ fileName: file.name, rows, errors: parsed.errors });
  }

  async function handleImportConfirm() {
    if (!household || !importPreview) return;
    const rowsToImport = importPreview.rows.filter((row) => !row.duplicate);
    if (!rowsToImport.length) { setError("No hay movimientos nuevos que importar."); return; }
    setImportBusy(true);
    setError(null);
    const { data: existingRows, error: existingError } = await listExpenses(household.id);
    if (existingError) { setError("No se han podido comprobar los duplicados existentes."); setImportBusy(false); return; }
    const existingKeys = new Set(((existingRows ?? []) as { spent_on: string; description: string | null; amount: number | string }[]).map((row) => expenseImportKey({ spentOn: row.spent_on, amountCents: amountToCents(row.amount), description: row.description ?? "" })));
    const importedKeys = new Set<string>();
    const categoryMap = new Map(categories.map((category) => [`${category.kind}:${categoryKey(category.name)}`, category]));
    let imported = 0;
    let skipped = 0;
    for (const row of rowsToImport) {
      const key = expenseImportKey(row);
      if (existingKeys.has(key) || importedKeys.has(key)) { skipped += 1; continue; }
      let category = categoryMap.get(`${row.kind}:${categoryKey(row.categoryName)}`);
      if (!category) {
        const created = await createExpenseCategory(household.id, row.categoryName, "#64748b", row.kind);
        if (created.error) {
          const refreshedCategories = await listExpenseCategories(household.id);
          category = ((refreshedCategories.data ?? []) as ExpenseCategory[]).find((item) => item.kind === row.kind && categoryKey(item.name) === categoryKey(row.categoryName));
          if (!category) { setError(`Fila ${row.line}: ${translateExpenseError(created.error.message)}`); setImportBusy(false); return; }
          setCategories((refreshedCategories.data ?? []) as ExpenseCategory[]);
        } else {
          category = created.data as ExpenseCategory;
          setCategories((current) => [...current, category as ExpenseCategory]);
        }
        categoryMap.set(`${row.kind}:${categoryKey(row.categoryName)}`, category);
      }
      const result = await createExpense({ householdId: household.id, kind: row.kind, categoryId: category.id, amount: centsToAmount(row.amountCents), description: row.description, spentOn: row.spentOn, paidBy: currentUserId });
      if (result.error) { setError(`Fila ${row.line}: ${translateExpenseError(result.error.message)}`); setImportBusy(false); return; }
      importedKeys.add(key);
      imported += 1;
    }
    setImportBusy(false);
    setImportOpen(false);
    setImportPreview(null);
    setToast({ message: `${imported} ${imported === 1 ? "movimiento importado" : "movimientos importados"}${skipped ? `; ${skipped} duplicado${skipped === 1 ? "" : "s"} omitido${skipped === 1 ? "" : "s"}.` : "."}`, tone: "success" });
    await refreshExpenses(household.id);
  }

  if (loading) return <><AppNav /><PageSkeleton label="Cargando movimientos…" /></>;

  return <><AppNav /><main className="shell page expenses-page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Gastos e ingresos" description="Consulta los movimientos del hogar y su balance mensual." action={<div className="expenses-header-actions"><Button variant="secondary" onClick={() => { setImportOpen(true); setError(null); }}><Upload size={17} aria-hidden="true" /> Importar CSV</Button><Button onClick={openCreate}><Plus size={18} aria-hidden="true" /> Añadir movimiento</Button></div>} />
    {error && <div className="form-error expenses-error" role="alert">{error}</div>}
    <section className="expenses-month-nav" aria-label="Navegador de mes"><button className="button button-quiet icon-button" type="button" aria-label="Mes anterior" onClick={() => changeMonth(-1)}><ChevronLeft size={20} /></button><div><strong>{monthFormatter.format(month)}</strong><input className="month-picker" type="month" aria-label="Seleccionar mes" value={monthKey.slice(0, 7)} onChange={(event) => { const [year, selectedMonth] = event.target.value.split("-").map(Number); if (year && selectedMonth) setMonth(new Date(year, selectedMonth - 1, 1)); }} /><button className="link current-month-button" type="button" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Mes actual</button></div><button className="button button-quiet icon-button" type="button" aria-label="Mes siguiente" onClick={() => changeMonth(1)}><ChevronRight size={20} /></button></section>
    <section className="expenses-summary-grid" aria-label="Resumen del mes"><Card className="finance-summary-card income-summary-card"><ArrowUpCircle size={22} aria-hidden="true" /><p className="stat-label">Ingresos</p><strong className="expense-total">{formatMoney(incomeCents)}</strong><span className="muted">Entradas registradas</span></Card><Card className="finance-summary-card expense-summary-card"><ArrowDownCircle size={22} aria-hidden="true" /><p className="stat-label">Gastos</p><strong className="expense-total">{formatMoney(expenseCents)}</strong><span className="muted">Salidas registradas</span></Card><Card className={`finance-summary-card balance-summary-card ${balance < 0 ? "negative" : "positive"}`}><Scale size={22} aria-hidden="true" /><p className="stat-label">Balance del mes</p><strong className="expense-total">{formatMoney(balance)}</strong><span className="muted">Ingresos − gastos</span></Card></section>
    <section className="expense-filters" aria-label="Filtrar movimientos"><button type="button" className={`filter-chip ${transactionFilter === "all" ? "active" : ""}`} aria-pressed={transactionFilter === "all"} onClick={() => changeTransactionFilter("all")}>Todos</button><button type="button" className={`filter-chip ${transactionFilter === "expense" ? "active" : ""}`} aria-pressed={transactionFilter === "expense"} onClick={() => changeTransactionFilter("expense")}>Gastos</button><button type="button" className={`filter-chip ${transactionFilter === "income" ? "active" : ""}`} aria-pressed={transactionFilter === "income"} onClick={() => changeTransactionFilter("income")}>Ingresos</button><span className="filter-divider" aria-hidden="true" />{visibleCategories.map((category) => <button type="button" className={`filter-chip ${categoryFilter === category.id ? "active" : ""}`} aria-pressed={categoryFilter === category.id} key={category.id} onClick={() => setCategoryFilter(category.id)}><span className="category-dot" style={{ background: category.color }} />{category.name}</button>)}<Button variant="ghost" onClick={() => { setCategoryManagerOpen(true); setManagerKind(transactionFilter === "income" ? "income" : "expense"); setError(null); }}>Gestionar categorías</Button></section>
    <section className="expenses-insights"><Card><div className="panel-header"><div><h2>Por categoría</h2><p className="muted" style={{ marginBottom: 0 }}>{analyticsKind === "income" ? "Distribución de ingresos." : "Distribución de gastos."}</p></div></div>{categoryTotals.length === 0 ? <p className="muted expense-summary-empty">Sin movimientos categorizados.</p> : <div className="category-bars">{categoryTotals.map(({ category, cents }) => <div className="category-bar-row" key={category.id}><div className="category-bar-label"><span className="category-dot" style={{ background: category.color }} /><span>{category.name}</span><strong>{formatMoney(cents)}</strong></div><div className="category-bar-track"><span style={{ width: `${(cents / maxCategoryCents) * 100}%`, background: category.color }} /></div></div>)}</div>}</Card><Card><div className="panel-header"><div><h2>{analyticsKind === "income" ? "Ingresado por" : "Pagado por"}</h2><p className="muted" style={{ marginBottom: 0 }}>Resumen por miembro.</p></div></div>{memberTotals.length === 0 ? <p className="muted expense-summary-empty">Sin movimientos registrados.</p> : <div className="member-totals">{memberTotals.map(({ member, cents }) => { const name = getProfileName(member.profiles); return <div className="member-total" key={member.user_id}><Avatar name={name} size="sm" /><span>{name}</span><strong>{formatMoney(cents)}</strong></div>; })}</div>}</Card></section>
    <section className="expense-list-panel"><div className="panel-header"><div><h2>Movimientos</h2><p className="muted" style={{ marginBottom: 0 }}>{filteredExpenses.length} {filteredExpenses.length === 1 ? "resultado" : "resultados"}</p></div></div>{filteredExpenses.length === 0 ? <EmptyState icon={<Receipt size={32} />} title="No hay movimientos en este periodo" description="Añade un gasto o un ingreso para empezar a controlar el balance." action={<Button onClick={openCreate}><Plus size={16} /> Añadir movimiento</Button>} /> : <div className="expense-table" role="table" aria-label="Movimientos del mes"><div className="expense-table-head" role="row"><span>Fecha</span><span>Concepto</span><span>Categoría</span><span>Persona</span><span className="expense-table-amount">Importe</span><span /></div>{filteredExpenses.map((expense) => { const category = categoryOf(expense); const CategoryIcon = categoryIcons.get(category?.name ?? "") ?? Receipt; const person = personOf(expense); const shoppingList = listOf(expense); const kind = expense.kind ?? "expense"; const amount = Math.abs(amountToCents(expense.amount)); return <article className="expense-table-row" role="row" key={expense.id}><div data-label="Fecha">{formatDay(expense.spent_on)}</div><div className="expense-row-title" data-label="Concepto"><span className="expense-category-icon" style={{ background: category?.color ?? "#64748b" }}><CategoryIcon size={16} aria-hidden="true" /></span><strong>{expense.description || category?.name || kindLabel(kind)}</strong>{shoppingList && <Badge tone="info">Compra: {shoppingList.name}</Badge>}</div><div data-label="Categoría">{category?.name ?? "Sin categoría"}</div><div className="expense-payer" data-label={kind === "income" ? "Ingresado por" : "Pagado por"}><Avatar name={person} size="sm" />{person}</div><strong className={`expense-table-amount ${kind === "income" ? "income-amount" : "expense-amount"}`} data-label="Importe">{kind === "income" ? "+" : "−"}{formatMoney(amount)}</strong><div className="expense-row-actions"><button className="button button-quiet icon-button" type="button" aria-label={`Editar ${kindLabel(kind).toLowerCase()} de ${formatMoney(amount)}`} onClick={() => openEdit(expense)}><Pencil size={16} /></button><button className="button button-quiet icon-button danger-icon" type="button" aria-label={`Eliminar ${kindLabel(kind).toLowerCase()} de ${formatMoney(amount)}`} onClick={() => void handleDelete(expense)}><Trash2 size={16} /></button></div></article>; })}</div>}</section>
    <AddFab href="/expenses?new=1" />
    <Drawer open={editorOpen} title={editingId ? `Editar ${kindLabel(form.kind).toLowerCase()}` : "Nuevo movimiento"} onClose={closeEditor}><form className="expense-form" onSubmit={handleSubmit}><div className="transaction-kind-toggle" role="group" aria-label="Tipo de movimiento"><button type="button" className={`filter-chip ${form.kind === "expense" ? "active" : ""}`} aria-pressed={form.kind === "expense"} onClick={() => toggleFormKind("expense")}>Gasto</button><button type="button" className={`filter-chip ${form.kind === "income" ? "active" : ""}`} aria-pressed={form.kind === "income"} onClick={() => toggleFormKind("income")}>Ingreso</button></div><div className="field"><label htmlFor="expense-amount">Importe (€)</label><input id="expense-amount" required inputMode="decimal" value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} placeholder="0,00" /></div><div className="form-row"><div className="field"><label htmlFor="expense-date">Fecha</label><input id="expense-date" required type="date" value={form.spentOn} onChange={(event) => setForm((current) => ({ ...current, spentOn: event.target.value }))} /></div><div className="field"><label htmlFor="expense-category">Categoría</label><select id="expense-category" value={form.categoryId} disabled={newCategoryOpen} onChange={(event) => setForm((current) => ({ ...current, categoryId: event.target.value }))}><option value="">Sin categoría</option>{formCategories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></div></div><div className="category-create-toggle"><button className="link" type="button" onClick={() => setNewCategoryOpen((current) => !current)}>{newCategoryOpen ? "Usar una categoría existente" : "+ Crear categoría nueva"}</button></div>{newCategoryOpen && <div className="new-category-fields"><div className="field"><label htmlFor="new-category-name">Nombre de categoría</label><input id="new-category-name" maxLength={60} value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} placeholder={form.kind === "income" ? "Ej. Dividendos" : "Ej. Mascotas"} /></div><div className="field"><label htmlFor="new-category-color">Color</label><input id="new-category-color" type="color" value={newCategoryColor} onChange={(event) => setNewCategoryColor(event.target.value)} /></div></div>}<div className="field"><label htmlFor="expense-description">Concepto</label><input id="expense-description" maxLength={200} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} placeholder={form.kind === "income" ? "Ej. Nómina de noviembre" : "Ej. Compra semanal"} /></div><div className="field"><label htmlFor="expense-paid-by">{form.kind === "income" ? "Ingresado por" : "Pagado por"}</label><select id="expense-paid-by" value={form.paidBy} onChange={(event) => setForm((current) => ({ ...current, paidBy: event.target.value }))}><option value="">Sin asignar</option>{members.map((member) => <option value={member.user_id} key={member.user_id}>{getProfileName(member.profiles)}</option>)}</select></div>{form.kind === "expense" && <div className="field"><label htmlFor="expense-shopping-list">Lista de compra <span className="muted">(opcional)</span></label><select id="expense-shopping-list" value={form.shoppingListId} onChange={(event) => setForm((current) => ({ ...current, shoppingListId: event.target.value }))}><option value="">Sin vincular</option>{shoppingLists.map((list) => <option value={list.id} key={list.id}>{list.name}</option>)}</select></div>}<div className="expense-form-actions"><Button variant="ghost" type="button" onClick={closeEditor}>Cancelar</Button><Button type="submit" loading={saving}>{editingId ? "Guardar cambios" : `Añadir ${form.kind === "income" ? "ingreso" : "gasto"}`}</Button></div></form></Drawer>
    <Drawer open={categoryManagerOpen} title="Gestionar categorías" onClose={() => setCategoryManagerOpen(false)}><div className="category-manager"><div className="transaction-kind-toggle" role="group" aria-label="Tipo de categoría"><button type="button" className={`filter-chip ${managerKind === "expense" ? "active" : ""}`} aria-pressed={managerKind === "expense"} onClick={() => setManagerKind("expense")}>Gastos</button><button type="button" className={`filter-chip ${managerKind === "income" ? "active" : ""}`} aria-pressed={managerKind === "income"} onClick={() => setManagerKind("income")}>Ingresos</button></div><form className="category-manager-create" onSubmit={handleCreateManagerCategory}><div className="field"><label htmlFor="manager-category-name">Nueva categoría de {managerKind === "income" ? "ingreso" : "gasto"}</label><input id="manager-category-name" maxLength={60} value={managerCategoryName} onChange={(event) => setManagerCategoryName(event.target.value)} /></div><div className="field"><label htmlFor="manager-category-color">Color</label><input id="manager-category-color" type="color" value={managerCategoryColor} onChange={(event) => setManagerCategoryColor(event.target.value)} /></div><Button type="submit"><Plus size={16} /> Añadir</Button></form><div className="category-manager-list">{managerCategories.map((category) => <div className="category-manager-row" key={category.id}><span className="category-dot" style={{ background: category.color }} />{renamingCategoryId === category.id ? <><input aria-label={`Nuevo nombre de ${category.name}`} value={renamingCategoryName} maxLength={60} onChange={(event) => setRenamingCategoryName(event.target.value)} /><Button variant="secondary" type="button" onClick={() => void handleRenameManagerCategory(category)}>Guardar</Button><Button variant="ghost" type="button" onClick={() => setRenamingCategoryId(null)}>Cancelar</Button></> : <><span>{category.name}</span><button className="button button-quiet icon-button" type="button" aria-label={`Renombrar ${category.name}`} onClick={() => { setRenamingCategoryId(category.id); setRenamingCategoryName(category.name); }}><Pencil size={16} /></button></>}</div>)}</div></div></Drawer>
    <Drawer open={importOpen} title="Importar CSV" onClose={() => { if (!importBusy) { setImportOpen(false); setImportPreview(null); } }}><div className="expense-import"><p className="muted">Columnas esperadas: fecha, concepto, categoría, importe y tipo. También se acepta un importe con signo: negativo para gasto y positivo para ingreso.</p><div className="field"><label htmlFor="expense-csv">Archivo CSV</label><input ref={fileInputRef} id="expense-csv" type="file" accept=".csv,text/csv" onChange={(event) => void handleCsvFile(event)} /></div>{importPreview && <><p className="import-file-name">{importPreview.fileName}</p><div className="import-preview-summary"><strong>{importPreview.rows.filter((row) => !row.duplicate).length} filas listas</strong><span>{importPreview.errors.length} con errores · {importPreview.rows.filter((row) => row.duplicate).length} duplicadas</span></div>{importPreview.errors.length > 0 && <div className="form-error" role="alert"><strong>Revisa estas filas:</strong><ul>{importPreview.errors.map((item) => <li key={`${item.line}-${item.message}`}>Fila {item.line}: {item.message}</li>)}</ul></div>}<div className="import-preview-list">{importPreview.rows.map((row) => <div className={`import-preview-row ${row.duplicate ? "is-duplicate" : ""}`} key={row.line}><span>Fila {row.line}</span><strong>{row.description}</strong><span>{row.spentOn}</span><span className={row.kind === "income" ? "income-amount" : "expense-amount"}>{row.kind === "income" ? "+" : "−"}{formatMoney(row.amountCents)}</span>{row.duplicate && <Badge tone="warning">Duplicado exacto</Badge>}</div>)}</div><div className="expense-form-actions"><Button variant="ghost" type="button" onClick={() => { setImportOpen(false); setImportPreview(null); }} disabled={importBusy}>Cancelar</Button><Button type="button" onClick={() => void handleImportConfirm()} loading={importBusy} disabled={!importPreview.rows.some((row) => !row.duplicate)}>Confirmar importación</Button></div></>}</div></Drawer>
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
