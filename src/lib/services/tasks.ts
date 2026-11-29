import { createClient } from "@/lib/supabase/browser";

export type TaskStatus = "pending" | "in_progress" | "done";
export type TaskPriority = "low" | "medium" | "high";

export type TaskTemplate = {
  id: string;
  household_id: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  assigned_to: string | null;
  weekdays: number[];
  starts_on: string;
  ends_on: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type TaskInput = {
  householdId: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  dueDate?: string;
  assignedTo?: string;
};

export type TaskTemplateInput = {
  householdId: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  assignedTo?: string;
  weekdays: number[];
  startsOn: string;
  endsOn?: string | null;
  isActive?: boolean;
};

const taskSelect = "id, household_id, title, description, status, priority, assigned_to, due_date, completed_at, created_at, template_id, profiles:assigned_to(display_name)";
const templateSelect = "id, household_id, title, description, priority, assigned_to, weekdays, starts_on, ends_on, is_active, created_at, updated_at";

export async function listTasks(householdId: string) {
  const supabase = createClient();
  return supabase
    .from("tasks")
    .select(taskSelect)
    .eq("household_id", householdId)
    .order("status", { ascending: true })
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
}

export async function listHouseholdMembers(householdId: string) {
  const supabase = createClient();
  return supabase
    .from("household_members")
    .select("user_id, role, profiles(display_name)")
    .eq("household_id", householdId)
    .order("joined_at", { ascending: true });
}

export async function createTask(input: TaskInput) {
  const supabase = createClient();
  return supabase.from("tasks").insert({
    household_id: input.householdId,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    priority: input.priority,
    due_date: input.dueDate || null,
    assigned_to: input.assignedTo || null,
  }).select().single();
}

export async function updateTaskStatus(taskId: string, status: TaskStatus) {
  const supabase = createClient();
  return supabase.from("tasks").update({ status }).eq("id", taskId).select().single();
}

export async function updateTask(taskId: string, input: TaskInput) {
  const supabase = createClient();
  return supabase.from("tasks").update({
    title: input.title.trim(),
    description: input.description?.trim() || null,
    priority: input.priority,
    due_date: input.dueDate || null,
    assigned_to: input.assignedTo || null,
  }).eq("id", taskId).select().single();
}

export async function deleteTask(taskId: string) {
  const supabase = createClient();
  return supabase.from("tasks").delete().eq("id", taskId);
}

export function listTaskTemplates(householdId: string) {
  return createClient()
    .from("task_templates")
    .select(templateSelect)
    .eq("household_id", householdId)
    .order("is_active", { ascending: false })
    .order("created_at", { ascending: false });
}

export function createTaskTemplate(input: TaskTemplateInput) {
  return createClient()
    .from("task_templates")
    .insert({
      household_id: input.householdId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      priority: input.priority,
      assigned_to: input.assignedTo || null,
      weekdays: input.weekdays,
      starts_on: input.startsOn,
      ends_on: input.endsOn || null,
      is_active: input.isActive ?? true,
    })
    .select(templateSelect)
    .single();
}

export function updateTaskTemplate(templateId: string, input: TaskTemplateInput) {
  return createClient()
    .from("task_templates")
    .update({
      title: input.title.trim(),
      description: input.description?.trim() || null,
      priority: input.priority,
      assigned_to: input.assignedTo || null,
      weekdays: input.weekdays,
      starts_on: input.startsOn,
      ends_on: input.endsOn || null,
      ...(input.isActive === undefined ? {} : { is_active: input.isActive }),
    })
    .eq("id", templateId)
    .select(templateSelect)
    .single();
}

export function setTaskTemplateActive(templateId: string, isActive: boolean) {
  return createClient()
    .from("task_templates")
    .update({ is_active: isActive })
    .eq("id", templateId)
    .select(templateSelect)
    .single();
}

export function deactivateTaskTemplate(templateId: string) {
  return setTaskTemplateActive(templateId, false);
}

export function deleteTaskTemplate(templateId: string) {
  return createClient().from("task_templates").delete().eq("id", templateId);
}

export function generateRecurringTasks(householdId: string, from: string, to: string) {
  return createClient().rpc("generate_recurring_tasks", { p_household: householdId, p_from: from, p_to: to });
}

export function translateTaskError(message: string) {
  const normalized = message.toLowerCase();
  if (normalized.includes("violates") && normalized.includes("check")) return "Revisa los datos de la tarea.";
  if (normalized.includes("permission") || normalized.includes("policy") || normalized.includes("rls")) return "No tienes permiso para modificar esta tarea.";
  return "No se ha podido guardar la tarea. Inténtalo de nuevo.";
}
