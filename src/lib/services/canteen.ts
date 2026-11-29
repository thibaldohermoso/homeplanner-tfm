import { createClient } from "@/lib/supabase/browser";

export type Child = {
  id: string;
  household_id: string;
  name: string;
  color: string;
};

export type CanteenDay = {
  id: string;
  household_id: string;
  child_id: string;
  day: string;
  created_by: string | null;
  created_at: string;
};

const childSelect = "id, household_id, name, color";
const canteenDaySelect = "id, household_id, child_id, day, created_by, created_at";

export function listChildren(householdId: string) {
  return createClient()
    .from("children")
    .select(childSelect)
    .eq("household_id", householdId)
    .order("created_at", { ascending: true });
}

export function createChild(householdId: string, name: string, color?: string) {
  return createClient()
    .from("children")
    .insert({ household_id: householdId, name: name.trim(), color: color?.trim() || "#2563eb" })
    .select(childSelect)
    .single();
}

export function renameChild(childId: string, name: string) {
  return createClient()
    .from("children")
    .update({ name: name.trim() })
    .eq("id", childId)
    .select(childSelect)
    .single();
}

export function deleteChild(childId: string) {
  return createClient().from("children").delete().eq("id", childId);
}

export function listCanteenDays(householdId: string, fromISO: string, toISO: string) {
  return createClient()
    .from("canteen_days")
    .select(canteenDaySelect)
    .eq("household_id", householdId)
    .gte("day", fromISO)
    .lt("day", toISO)
    .order("day", { ascending: true });
}

export async function setCanteenDay(childId: string, dayISO: string, attended: boolean) {
  const supabase = createClient();

  if (!attended) {
    return supabase.from("canteen_days").delete().eq("child_id", childId).eq("day", dayISO);
  }

  const { data: child, error: childError } = await supabase
    .from("children")
    .select("household_id")
    .eq("id", childId)
    .single();

  if (childError) return { data: null, error: childError };

  return supabase
    .from("canteen_days")
    .upsert({ household_id: child.household_id, child_id: childId, day: dayISO }, { onConflict: "child_id,day" })
    .select(canteenDaySelect)
    .single();
}
