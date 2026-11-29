"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { Pencil, Receipt } from "lucide-react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";
import { itemTotalCents } from "@/lib/utils/shopping-calculations";
import { AddFab, AppNav } from "@/components/app-nav";
import { EmptyState, PageHeader, PageSkeleton, Toast } from "@/components/ui/primitives";
import { getHouseholds } from "@/lib/services/households";
import { centsToAmount, getExpenseForShoppingList } from "@/lib/services/expenses";
import {
  archiveShoppingList,
  createStore,
  createShoppingItem,
  createShoppingList,
  deleteShoppingItem,
  listShoppingItems,
  listShoppingLists,
  listStores,
  renameShoppingList,
  toggleShoppingItem,
  translateShoppingError,
  updateShoppingItem,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingStore,
} from "@/lib/services/shopping";

type Household = { id: string; name: string };
type ToastState = { message: string; tone: "success" } | null;
const NEW_STORE_OPTION = "__new_store__";

const currency = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

function formatPrice(value: number | null) {
  return value == null ? "Sin estimar" : currency.format(value);
}

export function ShoppingBoard() {
  const router = useRouter();
  const [household, setHousehold] = useState<Household | null>(null);
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [stores, setStores] = useState<ShoppingStore[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [linkedExpenseId, setLinkedExpenseId] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [storeFilter, setStoreFilter] = useState("all");
  const [listName, setListName] = useState("");
  const [listStoreId, setListStoreId] = useState("");
  const [itemName, setItemName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("");
  const [estimatedPrice, setEstimatedPrice] = useState("");
  const [editingName, setEditingName] = useState("");
  const [editingStoreId, setEditingStoreId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const selectedList = lists.find((list) => list.id === selectedListId) ?? null;
  const storeNames = useMemo(() => new Map(stores.map((store) => [store.id, store.name])), [stores]);
  const visibleLists = useMemo(() => {
    if (storeFilter === "all") return lists;
    if (storeFilter === "none") return lists.filter((list) => !list.store_id);
    return lists.filter((list) => list.store_id === storeFilter);
  }, [lists, storeFilter]);
  const pendingCount = useMemo(() => items.filter((item) => !item.is_checked).length, [items]);
  const selectedItems = useMemo(() => { const checked = items.filter((item) => item.is_checked); return checked.length ? checked : items; }, [items]);
  const estimatedTotalCents = useMemo(() => selectedItems.reduce((total, item) => total + itemTotalCents(item.quantity, item.estimated_price), 0), [selectedItems]);
  const expenseLink = selectedList ? `/expenses?new=1&kind=expense&list=${encodeURIComponent(selectedList.id)}&description=${encodeURIComponent(`Compra: ${selectedList.name}`)}&amount=${encodeURIComponent(centsToAmount(estimatedTotalCents))}&category=${encodeURIComponent("Alimentación")}` : "/expenses";

  async function loadLists(preferredListId?: string | null) {
    const [{ data: households, error: householdError }] = await Promise.all([getHouseholds()]);
    if (householdError) { setError("No se han podido cargar las listas del hogar."); setLoading(false); return; }
    const active = (households as Household[] | null)?.[0] ?? null;
    if (!active) { router.replace("/onboarding"); return; }
    setHousehold(active);

    const [{ data: rows, error: listError }, { data: storeRows, error: storeError }] = await Promise.all([
      listShoppingLists(active.id, includeArchived),
      listStores(active.id),
    ]);
    if (listError) { setError(translateShoppingError(listError.message)); setLoading(false); return; }
    if (storeError) { setError(translateShoppingError(storeError.message)); setLoading(false); return; }
    const nextLists = (rows ?? []) as ShoppingList[];
    setStores((storeRows ?? []) as ShoppingStore[]);
    setLists(nextLists);
    setSelectedListId((current) => {
      const requested = preferredListId ?? current;
      return nextLists.some((list) => list.id === requested) ? requested : nextLists[0]?.id ?? null;
    });
    setLoading(false);
  }

  async function loadItems(listId: string | null) {
    if (!listId) { setItems([]); return; }
    const [{ data: rows, error: itemError }, { data: linkedExpense, error: linkedExpenseError }] = await Promise.all([listShoppingItems(listId), getExpenseForShoppingList(listId)]);
    if (itemError) setError(translateShoppingError(itemError.message));
    if (linkedExpenseError) setError("No se ha podido comprobar si la lista ya tiene un gasto.");
    setLinkedExpenseId(linkedExpense?.id ?? null);
    setItems((rows ?? []) as ShoppingItem[]);
  }

  useEffect(() => { void loadLists(); }, [includeArchived, router]);
  useEffect(() => { void loadItems(selectedListId); }, [selectedListId]);
  useEffect(() => {
    if (!visibleLists.length) {
      if (selectedListId) setSelectedListId(null);
    } else if (!selectedListId || !visibleLists.some((list) => list.id === selectedListId)) {
      setSelectedListId(visibleLists[0].id);
    }
  }, [selectedListId, visibleLists]);
  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`shopping-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_lists", filter: `household_id=eq.${household.id}` }, () => void loadLists(selectedListId))
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_items", filter: `household_id=eq.${household.id}` }, () => void loadItems(selectedListId))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id, selectedListId, includeArchived]);

  async function handleCreateList(event: FormEvent) {
    event.preventDefault();
    if (!household || !listName.trim()) return;
    setSaving(true); setError(null);
    const { data, error: createError } = await createShoppingList(household.id, listName, listStoreId || null);
    if (createError) setError(translateShoppingError(createError.message));
    else { setListName(""); setListStoreId(""); setToast({ message: "Lista creada.", tone: "success" }); await loadLists(data?.id); }
    setSaving(false);
  }

  async function handleStoreSelection(value: string, setStoreId: (storeId: string) => void) {
    if (value !== NEW_STORE_OPTION) { setStoreId(value); return; }
    if (!household) return;
    const name = window.prompt("Nombre del mercado (máximo 60 caracteres)");
    if (name === null) return;
    const trimmedName = name.trim();
    if (!trimmedName) { setError("Indica un nombre de mercado."); return; }
    if (trimmedName.length > 60) { setError("El nombre del mercado no puede superar 60 caracteres."); return; }
    setSaving(true); setError(null);
    const { data, error: createError } = await createStore(household.id, trimmedName);
    if (createError) setError(translateShoppingError(createError.message));
    else if (data) {
      const store = data as ShoppingStore;
      setStores((current) => [...current, store].sort((a, b) => a.name.localeCompare(b.name, "es")));
      setStoreId(store.id);
      setToast({ message: "Mercado añadido.", tone: "success" });
    }
    setSaving(false);
  }

  function resetItemForm() {
    setEditingId(null);
    setItemName("");
    setQuantity("1");
    setUnit("");
    setEstimatedPrice("");
  }

  function openEditItem(item: ShoppingItem) {
    setEditingId(item.id);
    setItemName(item.name);
    setQuantity(String(item.quantity));
    setUnit(item.unit ?? "");
    setEstimatedPrice(item.estimated_price == null ? "" : String(item.estimated_price));
    setError(null);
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
      ? await updateShoppingItem(editingId, { name: itemName, quantity: parsedQuantity, unit, estimatedPrice: parsedPrice })
      : await createShoppingItem({ householdId: household.id, listId: selectedList.id, name: itemName, quantity: parsedQuantity, unit, estimatedPrice: parsedPrice });
    if (result.error) setError(translateShoppingError(result.error.message));
    else {
      const wasEditing = Boolean(editingId);
      resetItemForm();
      setToast({ message: wasEditing ? "Artículo actualizado." : "Artículo añadido.", tone: "success" });
      await loadItems(selectedList.id);
    }
    setSaving(false);
  }

  async function handleRename(event: FormEvent) {
    event.preventDefault();
    if (!selectedList || !editingName.trim()) return;
    setSaving(true); setError(null);
    const { error: renameError } = await renameShoppingList(selectedList.id, editingName, editingStoreId || null);
    if (renameError) setError(translateShoppingError(renameError.message));
    else { setEditingName(""); setEditingStoreId(""); setToast({ message: "Lista actualizada.", tone: "success" }); await loadLists(selectedList.id); }
    setSaving(false);
  }

  function openEditList() {
    if (!selectedList) return;
    setEditingName(selectedList.name);
    setEditingStoreId(selectedList.store_id ?? "");
    setError(null);
  }

  function closeEditList() {
    setEditingName("");
    setEditingStoreId("");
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
    if (updateError) setError(translateShoppingError(updateError.message)); else await loadItems(selectedListId);
  }

  async function handleDelete(item: ShoppingItem) {
    if (!window.confirm(`¿Eliminar «${item.name}» de la lista?`)) return;
    const { error: deleteError } = await deleteShoppingItem(item.id);
    if (deleteError) setError(translateShoppingError(deleteError.message)); else setItems((current) => current.filter((row) => row.id !== item.id));
  }

  if (loading) return <><AppNav /><PageSkeleton label="Cargando compras…" /></>;
  const orderedItems = [...items].sort((a, b) => Number(a.is_checked) - Number(b.is_checked));
  const allChecked = items.length > 0 && pendingCount === 0;

  return <><AppNav /><main className="shell page shopping-page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Lista de compras" description="Organiza la compra y marca lo que ya está en el carrito." action={<Link className="button button-primary" href={selectedList && !selectedList.is_archived ? "#shopping-item" : "#shopping-list-name"}>{selectedList && !selectedList.is_archived ? "Añadir artículo" : "Nueva lista"}</Link>} />
    {error && <div className="form-error shopping-error" role="alert">{error}</div>}
    <div className="shopping-layout">
      <aside className="panel shopping-sidebar">
        <div className="panel-header"><div><h2>Mis listas</h2><p className="muted" style={{ marginBottom: 0 }}>{visibleLists.length} listas visibles.</p></div></div>
        <form className="inline-form shopping-list-form" onSubmit={handleCreateList}><input id="shopping-list-name" aria-label="Nombre de la nueva lista" maxLength={100} value={listName} onChange={(event) => setListName(event.target.value)} placeholder="Nueva lista" /><select aria-label="Mercado de la nueva lista" value={listStoreId} disabled={saving} onChange={(event) => void handleStoreSelection(event.target.value, setListStoreId)}><option value="">Sin mercado</option>{stores.map((store) => <option value={store.id} key={store.id}>{store.name}</option>)}<option value={NEW_STORE_OPTION}>Añadir otro mercado…</option></select><button className="button button-primary" disabled={saving || !listName.trim()}>Crear</button></form>
        <label className="checkbox switch-label"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} /><span aria-hidden="true">✓</span><em>Mostrar archivadas</em></label>
        {stores.length > 1 && <label className="shopping-store-filter"><span>Filtrar por mercado</span><select aria-label="Filtrar listas por mercado" value={storeFilter} onChange={(event) => setStoreFilter(event.target.value)}><option value="all">Todos los mercados</option>{stores.map((store) => <option value={store.id} key={store.id}>{store.name}</option>)}<option value="none">Sin mercado</option></select></label>}
        {visibleLists.length === 0 ? <p className="muted shopping-list-hint">{lists.length === 0 ? "Crea una lista para añadir artículos." : "No hay listas para este mercado."}</p> : <nav className="shopping-list-nav" aria-label="Listas de compras">{visibleLists.map((list) => <button type="button" key={list.id} aria-pressed={list.id === selectedListId} className={`shopping-list-link ${list.id === selectedListId ? "active" : ""} ${list.is_archived ? "archived" : ""}`} onClick={() => setSelectedListId(list.id)}><span className="shopping-list-link-main"><span className="shopping-list-link-name">{list.name}</span>{list.store_id && storeNames.get(list.store_id) && <span className="shopping-store-chip">{storeNames.get(list.store_id)}</span>}</span><small>{list.is_archived ? "Archivada" : "Abrir"}</small></button>)}</nav>}
      </aside>
      <section className="panel shopping-content">
        {!selectedList ? <EmptyState title="Crea tu primera lista" description="Empieza con la compra semanal o una lista para el mercado." action={<Link className="button button-secondary" href="#shopping-list-name">Crear una lista</Link>} /> : <>
          <div className="panel-header shopping-title"><div><h2>{selectedList.name}</h2>{selectedList.store_id && storeNames.get(selectedList.store_id) && <span className="shopping-store-chip shopping-title-store">{storeNames.get(selectedList.store_id)}</span>}</div><div className="shopping-title-actions"><button className="button button-quiet" type="button" onClick={openEditList}>Editar lista</button><button className="button button-quiet" type="button" onClick={() => void handleArchive()} disabled={saving}>{selectedList.is_archived ? "Reactivar" : "Archivar"}</button></div></div>
          <div className="shopping-progress">
            <div><span>{items.length - pendingCount} de {items.length} artículos marcados</span><strong>{formatPrice(estimatedTotalCents / 100)} <small>estimados</small></strong></div>
            <progress max={items.length || 1} value={items.length - pendingCount} aria-label="Progreso de la compra" />
          </div>
          {editingName && <form className="inline-form shopping-list-edit-form rename-form" onSubmit={handleRename}><input aria-label="Nuevo nombre de la lista" maxLength={100} value={editingName} onChange={(event) => setEditingName(event.target.value)} /><select aria-label="Mercado de la lista" value={editingStoreId} disabled={saving} onChange={(event) => void handleStoreSelection(event.target.value, setEditingStoreId)}><option value="">Sin mercado</option>{stores.map((store) => <option value={store.id} key={store.id}>{store.name}</option>)}<option value={NEW_STORE_OPTION}>Añadir otro mercado…</option></select><button className="button button-primary" disabled={saving}>Guardar</button><button className="button button-quiet" type="button" onClick={closeEditList}>Cancelar</button></form>}
          {selectedList.is_archived && <div className="archive-notice">Esta lista está archivada. Reactívala para añadir o modificar artículos.</div>}
          <form className="shopping-item-form" onSubmit={handleItemSubmit}><div className="field"><label htmlFor="shopping-item">Artículo</label><input id="shopping-item" required maxLength={150} disabled={selectedList.is_archived} value={itemName} onChange={(event) => setItemName(event.target.value)} placeholder="Ej. Leche" /></div><div className="form-row"><div className="field"><label htmlFor="shopping-quantity">Cantidad</label><input id="shopping-quantity" type="number" min="0.01" step="0.01" disabled={selectedList.is_archived} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></div><div className="field"><label htmlFor="shopping-unit">Unidad</label><input id="shopping-unit" maxLength={30} disabled={selectedList.is_archived} value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="uds., kg…" /></div></div><div className="field"><label htmlFor="shopping-price">Precio unitario estimado (€)</label><input id="shopping-price" type="number" min="0" step="0.01" disabled={selectedList.is_archived} value={estimatedPrice} onChange={(event) => setEstimatedPrice(event.target.value)} placeholder="Opcional" /></div><div className="shopping-item-form-actions"><button className="button button-primary" disabled={saving || selectedList.is_archived || !itemName.trim()}>{saving ? "Guardando…" : editingId ? "Guardar cambios" : "Añadir artículo"}</button>{editingId && <button className="button button-quiet" type="button" onClick={resetItemForm} disabled={saving}>Cancelar</button>}</div></form>
          <div className="shopping-expense-link">{linkedExpenseId ? <><span className="badge badge-success">Gasto registrado</span><Link className="link" href={`/expenses?expense=${linkedExpenseId}`}>Ver gasto</Link></> : <Link className={`button button-${allChecked && estimatedTotalCents > 0 ? "primary" : "secondary"} ${estimatedTotalCents <= 0 ? "disabled-link" : ""}`} aria-disabled={estimatedTotalCents <= 0} href={estimatedTotalCents > 0 ? expenseLink : "#shopping-price"}><Receipt size={16} /> Registrar como gasto</Link>}</div>
          {items.length === 0 ? <EmptyState title="Esta lista está vacía" description={selectedList.is_archived ? "Reactiva la lista para añadir artículos." : "Añade el primer artículo para empezar la compra."} action={selectedList.is_archived ? undefined : <Link className="button button-secondary" href="#shopping-item">Añadir artículo</Link>} /> : <div className="shopping-items">{orderedItems.map((item) => <article className={`shopping-item ${item.is_checked ? "checked" : ""}`} key={item.id}><label className="shopping-check"><input type="checkbox" aria-label={`Marcar ${item.name}`} checked={item.is_checked} onChange={() => void handleToggle(item)} /><span className="checkmark" aria-hidden="true">✓</span></label><div className="shopping-item-main"><strong>{item.name}</strong><span>{item.quantity}{item.unit ? ` ${item.unit}` : ""}</span></div><span className="shopping-price">{item.estimated_price == null ? "Sin estimar" : formatPrice(itemTotalCents(item.quantity, item.estimated_price) / 100)}</span><div className="shopping-item-actions"><button className="button button-quiet icon-button" type="button" aria-label="Editar artículo" onClick={() => openEditItem(item)} disabled={selectedList.is_archived}><Pencil size={16} /></button><button className="button button-quiet delete-button" type="button" onClick={() => void handleDelete(item)}>Eliminar</button></div></article>)}</div>}
        </>}
      </section>
    </div><AddFab href="#shopping-item" />
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
