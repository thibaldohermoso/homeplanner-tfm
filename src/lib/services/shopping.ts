import { createClient } from "@/lib/supabase/browser";
import { dedupeShoppingSuggestions } from "@/lib/utils/shopping-calculations";

export type ShoppingList = {
  id: string;
  household_id: string;
  name: string;
  is_archived: boolean;
  created_at: string;
};

export type ShoppingStore = {
  id: string;
  household_id: string;
  name: string;
  created_at: string;
};

export type ShoppingItem = {
  id: string;
  list_id: string;
  household_id: string;
  name: string;
  quantity: number;
  unit: string | null;
  estimated_price: number | null;
  store_id: string | null;
  is_checked: boolean;
  checked_by: string | null;
};

export type ShoppingItemSuggestion = {
  name: string;
  unit: string | null;
  store_id: string | null;
};

export async function listShoppingLists(householdId: string, includeArchived = false) {
  let query = createClient()
    .from("shopping_lists")
    .select("id, household_id, name, is_archived, created_at")
    .eq("household_id", householdId)
    .order("is_archived", { ascending: true })
    .order("created_at", { ascending: true });

  if (!includeArchived) query = query.eq("is_archived", false);
  return query;
}

export async function createShoppingList(householdId: string, name: string) {
  return createClient()
    .from("shopping_lists")
    .insert({ household_id: householdId, name: name.trim() })
    .select("id, household_id, name, is_archived, created_at")
    .single();
}

export async function renameShoppingList(listId: string, name: string) {
  return createClient()
    .from("shopping_lists")
    .update({ name: name.trim() })
    .eq("id", listId)
    .select("id, household_id, name, is_archived, created_at")
    .single();
}

export async function archiveShoppingList(listId: string, archived: boolean) {
  return createClient()
    .from("shopping_lists")
    .update({ is_archived: archived })
    .eq("id", listId)
    .select("id, household_id, name, is_archived, created_at")
    .single();
}

export async function listStores(householdId: string) {
  return createClient()
    .from("stores")
    .select("id, household_id, name, created_at")
    .eq("household_id", householdId)
    .order("name", { ascending: true });
}

export async function createStore(householdId: string, name: string) {
  return createClient()
    .from("stores")
    .insert({ household_id: householdId, name: name.trim() })
    .select("id, household_id, name, created_at")
    .single();
}

export async function renameStore(storeId: string, name: string) {
  return createClient()
    .from("stores")
    .update({ name: name.trim() })
    .eq("id", storeId)
    .select("id, household_id, name, created_at")
    .single();
}

export async function deleteStore(storeId: string) {
  return createClient().from("stores").delete().eq("id", storeId);
}

export async function listShoppingItems(listId: string) {
  return createClient()
    .from("shopping_items")
    .select("id, list_id, household_id, name, quantity, unit, estimated_price, store_id, is_checked, checked_by")
    .eq("list_id", listId)
    .order("is_checked", { ascending: true })
    .order("created_at", { ascending: true });
}

export async function createShoppingItem(input: {
  householdId: string;
  listId: string;
  name: string;
  quantity: number;
  unit?: string;
  estimatedPrice?: number | null;
  storeId?: string | null;
}) {
  return createClient()
    .from("shopping_items")
    .insert({
      household_id: input.householdId,
      list_id: input.listId,
      name: input.name.trim(),
      quantity: input.quantity,
      unit: input.unit?.trim() || null,
      estimated_price: input.estimatedPrice ?? null,
      store_id: input.storeId ?? null,
    })
    .select("id, list_id, household_id, name, quantity, unit, estimated_price, store_id, is_checked, checked_by")
    .single();
}

export async function updateShoppingItem(itemId: string, input: {
  name: string;
  quantity: number;
  unit?: string;
  estimatedPrice?: number | null;
  storeId?: string | null;
}) {
  return createClient()
    .from("shopping_items")
    .update({
      name: input.name.trim(),
      quantity: input.quantity,
      unit: input.unit?.trim() || null,
      estimated_price: input.estimatedPrice ?? null,
      store_id: input.storeId ?? null,
    })
    .eq("id", itemId)
    .select("id, list_id, household_id, name, quantity, unit, estimated_price, store_id, is_checked, checked_by")
    .single();
}

export async function toggleShoppingItem(itemId: string, checked: boolean) {
  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  return supabase
    .from("shopping_items")
    .update({ is_checked: checked, checked_by: checked ? userData.user?.id ?? null : null })
    .eq("id", itemId)
    .select("id, list_id, household_id, name, quantity, unit, estimated_price, store_id, is_checked, checked_by")
    .single();
}

export async function listItemsByStore(householdId: string, storeId: string | "none") {
  let query = createClient()
    .from("shopping_items")
    .select("id, list_id, household_id, name, quantity, unit, estimated_price, store_id, is_checked, checked_by, shopping_lists:list_id!inner(id, name, is_archived)")
    .eq("household_id", householdId)
    .eq("is_checked", false)
    .eq("shopping_lists.is_archived", false)
    .order("created_at", { ascending: true });
  query = storeId === "none" ? query.is("store_id", null) : query.eq("store_id", storeId);
  return query;
}

export async function listItemSuggestions(householdId: string) {
  const { data, error } = await createClient()
    .from("shopping_items")
    .select("name, unit, store_id, created_at")
    .eq("household_id", householdId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return { data: null, error };
  return { data: dedupeShoppingSuggestions((data ?? []) as ShoppingItemSuggestion[]), error: null };
}

export function translateShoppingError(message: string) {
  const normalized = message.toLowerCase();
  if ((normalized.includes("duplicate") || normalized.includes("unique")) && normalized.includes("store")) return "Ese mercado ya existe.";
  if (normalized.includes("mercado") && normalized.includes("hogar")) return "Ese mercado no pertenece a este hogar.";
  if (normalized.includes("permission") || normalized.includes("policy") || normalized.includes("rls")) return "No tienes permiso para modificar esta lista.";
  if (normalized.includes("check") || normalized.includes("quantity") || normalized.includes("estimated_price")) return "Revisa la cantidad y el precio del artículo.";
  return "No se ha podido actualizar la lista. Inténtalo de nuevo.";
}

export async function deleteShoppingItem(itemId: string) {
  return createClient().from("shopping_items").delete().eq("id", itemId);
}
