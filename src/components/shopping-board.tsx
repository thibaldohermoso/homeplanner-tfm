"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";
import { groupItemsByList, itemTotalCents, pendingCountsByStore } from "@/lib/utils/shopping-calculations";
import { AddFab, AppNav, focusSection } from "@/components/app-nav";
import { Button, Drawer, EmptyState, PageHeader, PageSkeleton, Toast } from "@/components/ui/primitives";
import { getHouseholds } from "@/lib/services/households";
import { centsToAmount, getExpenseForShoppingList } from "@/lib/services/expenses";
import {
  archiveShoppingList,
  createStore,
  createShoppingItem,
  createShoppingList,
  deleteShoppingItem,
  deleteStore,
  listItemSuggestions,
  listItemsByStore,
  listShoppingItems,
  listShoppingLists,
  listStores,
  renameShoppingList,
  renameStore,
  toggleShoppingItem,
  translateShoppingError,
  updateShoppingItem,
  type ShoppingItem,
  type ShoppingItemSuggestion,
  type ShoppingList,
  type ShoppingStore,
} from "@/lib/services/shopping";

type Household = { id: string; name: string };
type ToastState = { message: string; tone: "success" } | null;
type ShoppingView = "lists" | "stores";
type MarketItem = ShoppingItem & {
  shopping_lists?: { id: string; name: string; is_archived: boolean } | { id: string; name: string; is_archived: boolean }[] | null;
};
const NEW_STORE_OPTION = "__new_store__";

const currency = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

function formatPrice(value: number | null) {
  return value == null ? "Sin estimar" : currency.format(value);
}

function storeKey(name: string) {
  return name.trim().toLocaleLowerCase("es-ES");
}

function listFromMarketItem(item: MarketItem) {
  return Array.isArray(item.shopping_lists) ? item.shopping_lists[0] ?? null : item.shopping_lists ?? null;
}

export function ShoppingBoard() {
  const router = useRouter();
  const [household, setHousehold] = useState<Household | null>(null);
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [stores, setStores] = useState<ShoppingStore[]>([]);
  const [suggestions, setSuggestions] = useState<ShoppingItemSuggestion[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [marketItems, setMarketItems] = useState<MarketItem[]>([]);
  const [linkedExpenseId, setLinkedExpenseId] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [view, setView] = useState<ShoppingView>("lists");
  const [itemStoreFilter, setItemStoreFilter] = useState("all");
  const [marketViewStoreId, setMarketViewStoreId] = useState("none");
  const [listName, setListName] = useState("");
  const [itemName, setItemName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("");
  const [estimatedPrice, setEstimatedPrice] = useState("");
  const [itemStoreId, setItemStoreId] = useState("");
  const [editingName, setEditingName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [storeManagerOpen, setStoreManagerOpen] = useState(false);
  const [newStoreName, setNewStoreName] = useState("");
  const [editingStoreId, setEditingStoreId] = useState<string | null>(null);
  const [editingStoreName, setEditingStoreName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const selectedList = lists.find((list) => list.id === selectedListId) ?? null;
  const storeNames = useMemo(() => new Map(stores.map((store) => [store.id, store.name])), [stores]);
  const pendingCount = useMemo(() => items.filter((item) => !item.is_checked).length, [items]);
  const selectedItems = useMemo(() => { const checked = items.filter((item) => item.is_checked); return checked.length ? checked : items; }, [items]);
  const estimatedTotalCents = useMemo(() => selectedItems.reduce((total, item) => total + itemTotalCents(item.quantity, item.estimated_price), 0), [selectedItems]);
  const orderedItems = useMemo(() => items.filter((item) => itemStoreFilter === "all" || (itemStoreFilter === "none" ? !item.store_id : item.store_id === itemStoreFilter)).sort((a, b) => Number(a.is_checked) - Number(b.is_checked)), [itemStoreFilter, items]);
  const marketGroups = useMemo(() => groupItemsByList(marketItems).map(({ rows }) => ({ name: listFromMarketItem(rows[0])?.name ?? "Lista sin nombre", items: rows })), [marketItems]);
  const storeCounts = useMemo(() => pendingCountsByStore(items), [items]);
  const expenseLink = selectedList ? `/expenses?new=1&kind=expense&list=${encodeURIComponent(selectedList.id)}&description=${encodeURIComponent(`Compra: ${selectedList.name}`)}&amount=${encodeURIComponent(centsToAmount(estimatedTotalCents))}&category=${encodeURIComponent("Alimentación")}` : "/expenses";

  function storeName(storeId: string | null) {
    return storeId ? storeNames.get(storeId) ?? "Mercado" : "Sin mercado";
  }

  async function loadLists(preferredListId?: string | null) {
    const [{ data: households, error: householdError }] = await Promise.all([getHouseholds()]);
    if (householdError) { setError("No se han podido cargar las listas del hogar."); setLoading(false); return; }
    const active = (households as Household[] | null)?.[0] ?? null;
    if (!active) { router.replace("/onboarding"); return; }
    setHousehold(active);

    const [{ data: rows, error: listError }, { data: storeRows, error: storeError }, { data: suggestionRows, error: suggestionError }] = await Promise.all([
      listShoppingLists(active.id, includeArchived),
      listStores(active.id),
      listItemSuggestions(active.id),
    ]);
    if (listError) { setError(translateShoppingError(listError.message)); setLoading(false); return; }
    if (storeError) { setError(translateShoppingError(storeError.message)); setLoading(false); return; }
    if (suggestionError) setError(translateShoppingError(suggestionError.message));
    const nextStores = (storeRows ?? []) as ShoppingStore[];
    const nextLists = (rows ?? []) as ShoppingList[];
    setStores(nextStores);
    setSuggestions((suggestionRows ?? []) as ShoppingItemSuggestion[]);
    setLists(nextLists);
    setMarketViewStoreId((current) => current === "none" || nextStores.some((store) => store.id === current) ? current : nextStores[0]?.id ?? "none");
    setSelectedListId((current) => {
      const requested = preferredListId ?? current;
      return nextLists.some((list) => list.id === requested) ? requested : nextLists[0]?.id ?? null;
    });
    setLoading(false);
  }

  async function loadItems(listId: string | null) {
    if (!listId) { setItems([]); setLinkedExpenseId(null); return; }
    const [{ data: rows, error: itemError }, { data: linkedExpense, error: linkedExpenseError }] = await Promise.all([listShoppingItems(listId), getExpenseForShoppingList(listId)]);
    if (itemError) setError(translateShoppingError(itemError.message));
    if (linkedExpenseError) setError("No se ha podido comprobar si la lista ya tiene un gasto.");
    setLinkedExpenseId(linkedExpense?.id ?? null);
    setItems((rows ?? []) as ShoppingItem[]);
  }

  async function loadMarketItems(householdId: string, storeId: string) {
    const { data, error: marketError } = await listItemsByStore(householdId, storeId as string | "none");
    if (marketError) setError(translateShoppingError(marketError.message));
    else setMarketItems((data ?? []) as MarketItem[]);
  }

  useEffect(() => { void loadLists(); }, [includeArchived, router]);
  useEffect(() => { void loadItems(selectedListId); }, [selectedListId]);
  useEffect(() => {
    if (!view || !household?.id) return;
    void loadMarketItems(household.id, marketViewStoreId);
  }, [household?.id, marketViewStoreId, view]);
  useEffect(() => {
    if (!lists.length) {
      if (selectedListId) setSelectedListId(null);
    } else if (!selectedListId || !lists.some((list) => list.id === selectedListId)) {
      setSelectedListId(lists[0].id);
    }
  }, [lists, selectedListId]);
  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`shopping-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_lists", filter: `household_id=eq.${household.id}` }, () => void loadLists(selectedListId))
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_items", filter: `household_id=eq.${household.id}` }, () => {
        void loadItems(selectedListId);
        if (view === "stores") void loadMarketItems(household.id, marketViewStoreId);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "stores", filter: `household_id=eq.${household.id}` }, () => void loadLists(selectedListId))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id, selectedListId, marketViewStoreId, includeArchived, view]);

  async function handleCreateList(event: FormEvent) {
    event.preventDefault();
    if (!household || !listName.trim()) return;
    setSaving(true); setError(null);
    const { data, error: createError } = await createShoppingList(household.id, listName);
    if (createError) setError(translateShoppingError(createError.message));
    else { setListName(""); setToast({ message: "Lista creada.", tone: "success" }); await loadLists(data?.id); }
    setSaving(false);
  }

  async function createStoreFromName(name: string, onCreated?: (store: ShoppingStore) => void) {
    if (!household) return;
    const trimmedName = name.trim();
    if (!trimmedName) { setError("Indica un nombre de mercado."); return; }
    if (trimmedName.length > 60) { setError("El nombre del mercado no puede superar 60 caracteres."); return; }
    if (stores.some((store) => storeKey(store.name) === storeKey(trimmedName))) { setError("Ese mercado ya existe."); return; }
    setSaving(true); setError(null);
    const { data, error: createError } = await createStore(household.id, trimmedName);
    if (createError) setError(translateShoppingError(createError.message));
    else if (data) {
      const store = data as ShoppingStore;
      setStores((current) => [...current, store].sort((a, b) => a.name.localeCompare(b.name, "es")));
      onCreated?.(store);
      setToast({ message: "Mercado añadido.", tone: "success" });
    }
    setSaving(false);
  }

  async function handleStoreSelection(value: string) {
    if (value !== NEW_STORE_OPTION) { setItemStoreId(value); return; }
    const name = window.prompt("Nombre del mercado (máximo 60 caracteres)");
    if (name === null) return;
    await createStoreFromName(name, (store) => setItemStoreId(store.id));
  }

  function resetItemForm() {
    setEditingId(null);
    setItemName("");
    setQuantity("1");
    setUnit("");
    setEstimatedPrice("");
    setItemStoreId("");
  }

  function handleItemNameChange(value: string) {
    setItemName(value);
    const match = suggestions.find((suggestion) => suggestion.name.trim().toLocaleLowerCase("es-ES") === value.trim().toLocaleLowerCase("es-ES"));
    if (match) {
      setUnit(match.unit ?? "");
      setItemStoreId(match.store_id ?? "");
    }
  }

  function openEditItem(item: ShoppingItem) {
    setEditingId(item.id);
    setItemName(item.name);
    setQuantity(String(item.quantity));
    setUnit(item.unit ?? "");
    setEstimatedPrice(item.estimated_price == null ? "" : String(item.estimated_price));
    setItemStoreId(item.store_id ?? "");
    setError(null);
  }

  async function refreshItemViews() {
    await loadItems(selectedListId);
    if (household?.id && view === "stores") await loadMarketItems(household.id, marketViewStoreId);
    if (household?.id) {
      const { data } = await listItemSuggestions(household.id);
      setSuggestions((data ?? []) as ShoppingItemSuggestion[]);
    }
  }

  async function handleItemSubmit(event: FormEvent) {
    event.preventDefault();
    if (!household || !selectedList || selectedList.is_archived || !itemName.trim()) return;
    const parsedQuantity = Number(quantity.replace(",", "."));
    const parsedPrice = estimatedPrice.trim() ? Number(estimatedPrice.replace(",", ".")) : null;
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0 || (parsedPrice != null && (!Number.isFinite(parsedPrice) || parsedPrice < 0))) {
      setError("Indica una cantidad válida y un precio estimado igual o mayor que cero.");
      return;
    }
    setSaving(true); setError(null);
    const result = editingId
      ? await updateShoppingItem(editingId, { name: itemName, quantity: parsedQuantity, unit, estimatedPrice: parsedPrice, storeId: itemStoreId || null })
      : await createShoppingItem({ householdId: household.id, listId: selectedList.id, name: itemName, quantity: parsedQuantity, unit, estimatedPrice: parsedPrice, storeId: itemStoreId || null });
    if (result.error) setError(translateShoppingError(result.error.message));
    else {
      const wasEditing = Boolean(editingId);
      resetItemForm();
      setToast({ message: wasEditing ? "Artículo actualizado." : "Artículo añadido.", tone: "success" });
      await refreshItemViews();
    }
    setSaving(false);
  }

  async function handleRename(event: FormEvent) {
    event.preventDefault();
    if (!selectedList || !editingName.trim()) return;
    setSaving(true); setError(null);
    const { error: renameError } = await renameShoppingList(selectedList.id, editingName);
    if (renameError) setError(translateShoppingError(renameError.message));
    else { setEditingName(""); setToast({ message: "Lista actualizada.", tone: "success" }); await loadLists(selectedList.id); }
    setSaving(false);
  }

  function openEditList() {
    if (!selectedList) return;
    setEditingName(selectedList.name);
    setError(null);
  }

  function closeEditList() {
    setEditingName("");
  }

  async function handleArchive() {
    if (!selectedList) return;
    const action = selectedList.is_archived ? "reactivar" : "archivar";
    if (!window.confirm(`¿Quieres ${action} la lista «${selectedList.name}»?`)) return;
    setSaving(true); setError(null);
    const { error: archiveError } = await archiveShoppingList(selectedList.id, !selectedList.is_archived);
    if (archiveError) setError(translateShoppingError(archiveError.message));
    else await loadLists(null);
    setSaving(false);
  }

  async function handleToggle(item: ShoppingItem) {
    setError(null);
    const { error: updateError } = await toggleShoppingItem(item.id, !item.is_checked);
    if (updateError) setError(translateShoppingError(updateError.message)); else await refreshItemViews();
  }

  async function handleDelete(item: ShoppingItem) {
    if (!window.confirm(`¿Eliminar «${item.name}» de la lista?`)) return;
    const { error: deleteError } = await deleteShoppingItem(item.id);
    if (deleteError) setError(translateShoppingError(deleteError.message)); else { setItems((current) => current.filter((row) => row.id !== item.id)); if (household?.id && view === "stores") await loadMarketItems(household.id, marketViewStoreId); }
  }

  async function handleCreateManagedStore(event: FormEvent) {
    event.preventDefault();
    await createStoreFromName(newStoreName, (store) => {
      setNewStoreName("");
      setMarketViewStoreId(store.id);
    });
  }

  async function handleRenameManagedStore(store: ShoppingStore) {
    const trimmedName = editingStoreName.trim();
    if (!trimmedName) { setError("Indica un nombre de mercado."); return; }
    if (trimmedName.length > 60) { setError("El nombre del mercado no puede superar 60 caracteres."); return; }
    if (stores.some((current) => current.id !== store.id && storeKey(current.name) === storeKey(trimmedName))) { setError("Ese mercado ya existe."); return; }
    setSaving(true); setError(null);
    const { data, error: renameError } = await renameStore(store.id, trimmedName);
    if (renameError) setError(translateShoppingError(renameError.message));
    else if (data) {
      setStores((current) => current.map((item) => item.id === store.id ? data as ShoppingStore : item).sort((a, b) => a.name.localeCompare(b.name, "es")));
      setEditingStoreId(null); setEditingStoreName(""); setToast({ message: "Mercado renombrado.", tone: "success" });
    }
    setSaving(false);
  }

  async function handleDeleteStore(store: ShoppingStore) {
    if (!window.confirm(`¿Eliminar el mercado «${store.name}»? Sus artículos quedarán sin mercado.`)) return;
    setSaving(true); setError(null);
    const { error: deleteError } = await deleteStore(store.id);
    if (deleteError) setError(translateShoppingError(deleteError.message));
    else {
      setStores((current) => current.filter((item) => item.id !== store.id));
      if (itemStoreId === store.id) setItemStoreId("");
      if (itemStoreFilter === store.id) setItemStoreFilter("all");
      if (marketViewStoreId === store.id) setMarketViewStoreId(stores.find((item) => item.id !== store.id)?.id ?? "none");
      setToast({ message: "Mercado eliminado. Sus artículos están sin mercado.", tone: "success" });
      await refreshItemViews();
    }
    setSaving(false);
  }

  if (loading) return <><AppNav /><PageSkeleton label="Cargando compras…" /></>;
  const allChecked = items.length > 0 && pendingCount === 0;
  const storeFilterOptions = [{ id: "all", name: "Todos" }, ...stores.map((store) => ({ id: store.id, name: store.name })), { id: "none", name: "Sin mercado" }];

  return <><AppNav /><main className="shell page shopping-page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Lista de compras" description="Organiza la compra y marca lo que ya está en el carrito." action={<Link className="button button-primary" href="#shopping-list-name" onClick={() => setView("lists")}>Nueva lista</Link>} />
    {error && <div className="form-error shopping-error" role="alert">{error}</div>}
    <div className="shopping-view-tabs" role="tablist" aria-label="Vista de compras"><button className={`filter-chip ${view === "lists" ? "active" : ""}`} type="button" role="tab" aria-selected={view === "lists"} onClick={() => setView("lists")}>Mis listas</button><button className={`filter-chip ${view === "stores" ? "active" : ""}`} type="button" role="tab" aria-selected={view === "stores"} onClick={() => setView("stores")}>Por mercado</button><Button variant="ghost" onClick={() => setStoreManagerOpen(true)}><Pencil size={16} /> Gestionar mercados</Button></div>
    {view === "stores" ? <section id="shopping-market-view" className="panel shopping-market-view"><div className="panel-header"><div><h2>Por mercado</h2><p className="muted" style={{ marginBottom: 0 }}>Qué comprar en cada mercado, entre todas las listas activas.</p></div></div><div className="shopping-market-filters" aria-label="Elegir mercado">{stores.map((store) => <button type="button" className={`filter-chip ${marketViewStoreId === store.id ? "active" : ""}`} aria-pressed={marketViewStoreId === store.id} key={store.id} onClick={() => setMarketViewStoreId(store.id)}>{store.name}<span className="shopping-filter-count">{marketViewStoreId === store.id ? marketItems.length : ""}</span></button>)}<button type="button" className={`filter-chip ${marketViewStoreId === "none" ? "active" : ""}`} aria-pressed={marketViewStoreId === "none"} onClick={() => setMarketViewStoreId("none")}>Sin mercado<span className="shopping-filter-count">{marketViewStoreId === "none" ? marketItems.length : ""}</span></button></div>{marketGroups.length === 0 ? <EmptyState title="No hay artículos pendientes" description="Este mercado no tiene artículos en listas activas." /> : <div className="shopping-market-groups">{marketGroups.map((group) => <section className="shopping-market-group" key={group.items[0]?.list_id ?? group.name}><h3>{group.name}</h3><div className="shopping-items">{group.items.map((item) => <article className="shopping-item" key={item.id}><label className="shopping-check"><input type="checkbox" aria-label={`Marcar ${item.name}`} checked={item.is_checked} onChange={() => void handleToggle(item)} /><span className="checkmark" aria-hidden="true">✓</span></label><div className="shopping-item-main"><strong>{item.name}</strong><span>{item.quantity}{item.unit ? ` ${item.unit}` : ""}</span></div><span className="shopping-store-chip">{storeName(item.store_id)}</span><span className="shopping-price">{item.estimated_price == null ? "Sin estimar" : formatPrice(itemTotalCents(item.quantity, item.estimated_price) / 100)}</span></article>)}</div></section>)}</div>}</section> : <div className="shopping-layout">
      <aside className="panel shopping-sidebar"><div className="panel-header"><div><h2>Mis listas</h2><p className="muted" style={{ marginBottom: 0 }}>{lists.length} listas visibles.</p></div></div><form className="inline-form shopping-list-form" onSubmit={handleCreateList}><input id="shopping-list-name" aria-label="Nombre de la nueva lista" maxLength={100} value={listName} onChange={(event) => setListName(event.target.value)} placeholder="Nueva lista" /><button className="button button-primary" disabled={saving || !listName.trim()}>Crear</button></form><label className="checkbox switch-label"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} /><span aria-hidden="true">✓</span><em>Mostrar archivadas</em></label>{lists.length === 0 ? <p className="muted shopping-list-hint">Crea una lista para añadir artículos.</p> : <nav className="shopping-list-nav" aria-label="Listas de compras">{lists.map((list) => <button type="button" key={list.id} aria-pressed={list.id === selectedListId} className={`shopping-list-link ${list.id === selectedListId ? "active" : ""} ${list.is_archived ? "archived" : ""}`} onClick={() => setSelectedListId(list.id)}><span className="shopping-list-link-name">{list.name}</span><small>{list.is_archived ? "Archivada" : "Abrir"}</small></button>)}</nav>}</aside>
      <section className="panel shopping-content">{!selectedList ? <EmptyState title="Crea tu primera lista" description="Empieza con la compra semanal o una lista para el mercado." action={<Link className="button button-secondary" href="#shopping-list-name">Crear una lista</Link>} /> : <><div className="panel-header shopping-title"><h2>{selectedList.name}</h2><div className="shopping-title-actions"><button className="button button-quiet" type="button" onClick={openEditList}>Editar lista</button><button className="button button-quiet" type="button" onClick={() => void handleArchive()} disabled={saving}>{selectedList.is_archived ? "Reactivar" : "Archivar"}</button></div></div><div className="shopping-progress"><div><span>{items.length - pendingCount} de {items.length} artículos marcados</span><strong>{formatPrice(estimatedTotalCents / 100)} <small>estimados</small></strong></div><progress max={items.length || 1} value={items.length - pendingCount} aria-label="Progreso de la compra" /></div>{editingName && <form className="inline-form shopping-list-edit-form rename-form" onSubmit={handleRename}><input aria-label="Nuevo nombre de la lista" maxLength={100} value={editingName} onChange={(event) => setEditingName(event.target.value)} /><button className="button button-primary" disabled={saving}>Guardar</button><button className="button button-quiet" type="button" onClick={closeEditList}>Cancelar</button></form>}{selectedList.is_archived && <div className="archive-notice">Esta lista está archivada. Reactívala para añadir o modificar artículos.</div>}<div className="shopping-item-filter" aria-label="Filtrar artículos por mercado">{storeFilterOptions.map((option) => { const count = storeCounts[option.id] ?? 0; return <button type="button" className={`filter-chip ${itemStoreFilter === option.id ? "active" : ""}`} aria-pressed={itemStoreFilter === option.id} key={option.id} onClick={() => setItemStoreFilter(option.id)}>{option.name}<span className="shopping-filter-count">{count}</span></button>; })}</div><form className="shopping-item-form" onSubmit={handleItemSubmit}><div className="field"><label htmlFor="shopping-item">Artículo</label><input id="shopping-item" list="shopping-item-suggestions" required maxLength={150} disabled={selectedList.is_archived} value={itemName} onChange={(event) => handleItemNameChange(event.target.value)} placeholder="Ej. Leche" /><datalist id="shopping-item-suggestions">{suggestions.map((suggestion) => <option value={suggestion.name} key={suggestion.name.toLocaleLowerCase("es-ES")} />)}</datalist></div><div className="form-row"><div className="field"><label htmlFor="shopping-quantity">Cantidad</label><input id="shopping-quantity" type="number" min="0.01" step="0.01" disabled={selectedList.is_archived} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></div><div className="field"><label htmlFor="shopping-unit">Unidad</label><input id="shopping-unit" maxLength={30} disabled={selectedList.is_archived} value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="uds., kg…" /></div></div><div className="field"><label htmlFor="shopping-store">Mercado</label><select id="shopping-store" value={itemStoreId} disabled={selectedList.is_archived || saving} onChange={(event) => void handleStoreSelection(event.target.value)}><option value="">Sin mercado</option>{stores.map((store) => <option value={store.id} key={store.id}>{store.name}</option>)}<option value={NEW_STORE_OPTION}>Añadir otro mercado…</option></select></div><div className="field"><label htmlFor="shopping-price">Precio unitario estimado (€)</label><input id="shopping-price" type="number" min="0" step="0.01" disabled={selectedList.is_archived} value={estimatedPrice} onChange={(event) => setEstimatedPrice(event.target.value)} placeholder="Opcional" /></div><div className="shopping-item-form-actions"><button className="button button-primary" disabled={saving || selectedList.is_archived || !itemName.trim()}>{saving ? "Guardando…" : editingId ? "Guardar cambios" : "Añadir artículo"}</button>{editingId && <button className="button button-quiet" type="button" onClick={resetItemForm} disabled={saving}>Cancelar</button>}</div></form><div className="shopping-expense-link">{linkedExpenseId ? <><span className="badge badge-success">Gasto registrado</span><Link className="link" href={`/expenses?expense=${linkedExpenseId}`}>Ver gasto</Link></> : <Link className={`button button-${allChecked && estimatedTotalCents > 0 ? "primary" : "secondary"} ${estimatedTotalCents <= 0 ? "disabled-link" : ""}`} aria-disabled={estimatedTotalCents <= 0} href={estimatedTotalCents > 0 ? expenseLink : "#shopping-price"}><Receipt size={16} /> Registrar como gasto</Link>}</div>{items.length === 0 ? <EmptyState title="Esta lista está vacía" description={selectedList.is_archived ? "Reactiva la lista para añadir artículos." : "Añade el primer artículo para empezar la compra."} action={selectedList.is_archived ? undefined : <Link className="button button-secondary" href="#shopping-item">Añadir artículo</Link>} /> : <div className="shopping-items">{orderedItems.map((item) => <article className={`shopping-item ${item.is_checked ? "checked" : ""}`} key={item.id}><label className="shopping-check"><input type="checkbox" aria-label={`Marcar ${item.name}`} checked={item.is_checked} onChange={() => void handleToggle(item)} /><span className="checkmark" aria-hidden="true">✓</span></label><div className="shopping-item-main"><strong>{item.name}</strong><span>{item.quantity}{item.unit ? ` ${item.unit}` : ""}</span></div><span className="shopping-store-chip">{storeName(item.store_id)}</span><span className="shopping-price">{item.estimated_price == null ? "Sin estimar" : formatPrice(itemTotalCents(item.quantity, item.estimated_price) / 100)}</span><div className="shopping-item-actions"><button className="button button-quiet icon-button" type="button" aria-label="Editar artículo" onClick={() => openEditItem(item)} disabled={selectedList.is_archived}><Pencil size={16} /></button><button className="button button-quiet delete-button" type="button" onClick={() => void handleDelete(item)}>Eliminar</button></div></article>)}</div>}</>}</section>
    </div>}
    <AddFab href={view === "lists" ? "#shopping-item" : "#shopping-market-view"} onClick={() => focusSection(view === "lists" ? (document.getElementById("shopping-item") ? "shopping-item" : "shopping-list-name") : "shopping-market-view")} />
    <Drawer open={storeManagerOpen} title="Gestionar mercados" onClose={() => setStoreManagerOpen(false)}><div className="shopping-store-manager"><form className="shopping-store-create" onSubmit={handleCreateManagedStore}><div className="field"><label htmlFor="new-shopping-store">Nuevo mercado</label><input id="new-shopping-store" maxLength={60} value={newStoreName} onChange={(event) => setNewStoreName(event.target.value)} placeholder="Ej. Aldi" /></div><Button type="submit" loading={saving}><Plus size={16} /> Añadir</Button></form><div className="shopping-store-list">{stores.map((store) => <div className="shopping-store-row" key={store.id}>{editingStoreId === store.id ? <><input aria-label={`Nuevo nombre de ${store.name}`} maxLength={60} value={editingStoreName} onChange={(event) => setEditingStoreName(event.target.value)} /><Button variant="secondary" type="button" onClick={() => void handleRenameManagedStore(store)}>Guardar</Button><Button variant="ghost" type="button" onClick={() => setEditingStoreId(null)}>Cancelar</Button></> : <><span>{store.name}</span><button className="button button-quiet icon-button" type="button" aria-label={`Renombrar ${store.name}`} onClick={() => { setEditingStoreId(store.id); setEditingStoreName(store.name); }}><Pencil size={16} /></button><button className="button button-quiet icon-button danger-icon" type="button" aria-label={`Eliminar ${store.name}`} onClick={() => void handleDeleteStore(store)}><Trash2 size={16} /></button></>}</div>)}</div></div></Drawer>
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
