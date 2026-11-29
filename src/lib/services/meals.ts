import { createClient } from "@/lib/supabase/browser";

export type MealType = "breakfast" | "lunch" | "dinner" | "snack";

export type MealPlan = {
  id: string;
  household_id: string;
  plan_date: string;
  meal_type: MealType;
  title: string;
  notes: string | null;
  dish_id: string | null;
};

export type Dish = {
  id: string;
  household_id: string;
  title: string;
  notes: string | null;
  default_meal_type: MealType | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  usage_count?: number;
};

export type DishInput = {
  householdId: string;
  title: string;
  notes?: string;
  defaultMealType?: MealType | null;
};

export type MealPlanInput = {
  householdId: string;
  planDate: string;
  mealType: MealType;
  title: string;
  notes?: string;
  dishId?: string | null;
};

const mealPlanSelect = "id, household_id, plan_date, meal_type, title, notes, dish_id";
const dishSelect = "id, household_id, title, notes, default_meal_type, created_by, created_at, updated_at";

export async function listDishes(householdId: string) {
  const result = await createClient()
    .from("dishes")
    .select(`${dishSelect}, meal_plans(count)`)
    .eq("household_id", householdId)
    .order("updated_at", { ascending: false });
  if (result.error) return result;
  const data = ((result.data ?? []) as Array<Dish & { meal_plans?: { count: number }[] }>).map((dish) => ({
    ...dish,
    usage_count: dish.meal_plans?.[0]?.count ?? 0,
  }));
  return { ...result, data };
}

export function createDish(input: DishInput) {
  return createClient()
    .from("dishes")
    .insert({
      household_id: input.householdId,
      title: input.title.trim(),
      notes: input.notes?.trim() || null,
      default_meal_type: input.defaultMealType ?? null,
    })
    .select(dishSelect)
    .single();
}

export function updateDish(dishId: string, input: Omit<DishInput, "householdId">) {
  return createClient()
    .from("dishes")
    .update({ title: input.title.trim(), notes: input.notes?.trim() || null, default_meal_type: input.defaultMealType ?? null })
    .eq("id", dishId)
    .select(dishSelect)
    .single();
}

export function deleteDish(dishId: string) {
  return createClient().from("dishes").delete().eq("id", dishId);
}

export async function listMealPlans(householdId: string, from: string, to: string) {
  return createClient()
    .from("meal_plans")
    .select(mealPlanSelect)
    .eq("household_id", householdId)
    .gte("plan_date", from)
    .lt("plan_date", to)
    .order("plan_date", { ascending: true });
}

export function createMealPlan(input: MealPlanInput) {
  return createClient()
    .from("meal_plans")
    .insert({
      household_id: input.householdId,
      plan_date: input.planDate,
      meal_type: input.mealType,
      title: input.title.trim(),
      notes: input.notes?.trim() || null,
      dish_id: input.dishId ?? null,
    })
    .select(mealPlanSelect)
    .single();
}

export function updateMealPlan(mealPlanId: string, input: MealPlanInput) {
  return createClient()
    .from("meal_plans")
    .update({
      plan_date: input.planDate,
      meal_type: input.mealType,
      title: input.title.trim(),
      notes: input.notes?.trim() || null,
      dish_id: input.dishId ?? null,
    })
    .eq("id", mealPlanId)
    .eq("household_id", input.householdId)
    .select(mealPlanSelect)
    .single();
}

export function upsertMealPlan(input: MealPlanInput) {
  return createClient()
    .from("meal_plans")
    .upsert({
      household_id: input.householdId,
      plan_date: input.planDate,
      meal_type: input.mealType,
      title: input.title.trim(),
      notes: input.notes?.trim() || null,
      dish_id: input.dishId ?? null,
    }, { onConflict: "household_id,plan_date,meal_type" })
    .select(mealPlanSelect)
    .single();
}

export async function deleteMealPlan(mealPlanId: string) {
  return createClient().from("meal_plans").delete().eq("id", mealPlanId);
}
