"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckSquare, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { AddFab, AppNav, focusSection } from "@/components/app-nav";
import { Avatar, Badge, Button, ConfirmDialog, Drawer, EmptyState, Modal, PageHeader, PageSkeleton, Toast } from "@/components/ui/primitives";
import { getHouseholds } from "@/lib/services/households";
import { createClient } from "@/lib/supabase/browser";
import { createTask, createTaskTemplate, deleteTask, deleteTaskTemplate, generateRecurringTasks, listHouseholdMembers, listTaskTemplates, listTasks, setTaskTemplateActive, translateTaskError, updateTask, updateTaskStatus, updateTaskTemplate, type TaskPriority, type TaskStatus, type TaskTemplate } from "@/lib/services/tasks";
import { getProfileName, type Profile } from "@/lib/utils/profiles";
import { localDateKey } from "@/lib/utils/dates";
import { ISO_WEEKDAYS, isoWeekday, normalizeWeekdays } from "@/lib/utils/task-recurrence";

type Household = { id: string; name: string };
type Member = { user_id: string; profiles?: Profile | Profile[] | null };
type Task = { id: string; title: string; description: string | null; status: TaskStatus; priority: TaskPriority; assigned_to: string | null; due_date: string | null; template_id: string | null; profiles?: Profile | Profile[] | null };
type TaskForm = { title: string; description: string; priority: TaskPriority; dueDate: string; assignedTo: string };
type TemplateForm = { title: string; description: string; priority: TaskPriority; assignedTo: string; weekdays: number[]; startsOn: string; endsOn: string };
type RepeatMode = "none" | "weekly";
type ToastState = { message: string; tone: "success" | "error" | "info" } | null;

const priorityLabels: Record<TaskPriority, string> = { low: "Baja", medium: "Media", high: "Alta" };
const priorityTone = { low: "success", medium: "warning", high: "danger" } as const;
const taskFilters = [
  { value: "all", label: "Todas" },
  { value: "pending", label: "Pendientes" },
  { value: "in_progress", label: "En curso" },
  { value: "done", label: "Completadas" },
] as const;
const weekdayLabels = ["L", "M", "X", "J", "V", "S", "D"];

function formatDate(date: string | null) {
  if (!date) return "Sin fecha";
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T12:00:00`));
}

function taskForm(task: Task): TaskForm {
  return { title: task.title, description: task.description ?? "", priority: task.priority, dueDate: task.due_date ?? "", assignedTo: task.assigned_to ?? "" };
}

function templateForm(template: TaskTemplate): TemplateForm {
  return { title: template.title, description: template.description ?? "", priority: template.priority, assignedTo: template.assigned_to ?? "", weekdays: template.weekdays, startsOn: template.starts_on, endsOn: template.ends_on ?? "" };
}

function dateAfterDays(date: Date, days: number) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + days);
  return localDateKey(result);
}

function weekdayLabel(weekday: number) {
  return weekdayLabels[weekday - 1] ?? String(weekday);
}

export function TaskBoard() {
  const router = useRouter();
  const [household, setHousehold] = useState<Household | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [filter, setFilter] = useState<"all" | TaskStatus>("all");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("none");
  const [weekdays, setWeekdays] = useState<number[]>([isoWeekday(new Date())]);
  const [startsOn, setStartsOn] = useState(localDateKey(new Date()));
  const [endsOn, setEndsOn] = useState("");
  const [editForm, setEditForm] = useState<TaskForm>({ title: "", description: "", priority: "medium", dueDate: "", assignedTo: "" });
  const [templateEditForm, setTemplateEditForm] = useState<TemplateForm>({ title: "", description: "", priority: "medium", assignedTo: "", weekdays: [isoWeekday(new Date())], startsOn: localDateKey(new Date()), endsOn: "" });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templateEditTask, setTemplateEditTask] = useState<Task | null>(null);
  const [templateDeleteTask, setTemplateDeleteTask] = useState<Task | null>(null);
  const [confirmTemplate, setConfirmTemplate] = useState<TaskTemplate | null>(null);
  const [confirmTask, setConfirmTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function refreshTasks(householdId: string) {
    const { data, error: taskError } = await listTasks(householdId);
    if (taskError) setError(translateTaskError(taskError.message));
    else setTasks((data ?? []) as Task[]);
  }

  async function refreshTemplates(householdId: string) {
    const { data, error: templateError } = await listTaskTemplates(householdId);
    if (templateError) setError(translateTaskError(templateError.message));
    else setTemplates((data ?? []) as TaskTemplate[]);
  }

  async function generateUpcomingTasks(householdId: string) {
    const from = localDateKey(new Date());
    const to = dateAfterDays(new Date(), 14);
    const { error: generationError } = await generateRecurringTasks(householdId, from, to);
    if (generationError) setError(translateTaskError(generationError.message));
  }

  async function loadData() {
    const [{ data: households, error: householdError }] = await Promise.all([getHouseholds()]);
    if (householdError) { setError("No se han podido cargar las tareas del hogar."); setLoading(false); return; }
    const active = (households as Household[] | null)?.[0] ?? null;
    if (!active) { router.replace("/onboarding"); return; }
    setHousehold(active);
    await generateUpcomingTasks(active.id);
    const [{ data: taskRows, error: taskError }, { data: memberRows, error: memberError }, { data: templateRows, error: templateError }] = await Promise.all([listTasks(active.id), listHouseholdMembers(active.id), listTaskTemplates(active.id)]);
    if (taskError) setError(translateTaskError(taskError.message));
    if (memberError) setError("No se han podido cargar los miembros del hogar.");
    if (templateError) setError(translateTaskError(templateError.message));
    setTasks((taskRows ?? []) as Task[]);
    setMembers((memberRows ?? []) as Member[]);
    setTemplates((templateRows ?? []) as TaskTemplate[]);
    setLoading(false);
  }

  useEffect(() => { void loadData(); }, [router]);

  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`tasks-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `household_id=eq.${household.id}` }, () => void refreshTasks(household.id))
      .on("postgres_changes", { event: "*", schema: "public", table: "task_templates", filter: `household_id=eq.${household.id}` }, () => void refreshTemplates(household.id))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id]);

  const visibleTasks = useMemo(() => filter === "all" ? tasks : tasks.filter((task) => task.status === filter), [filter, tasks]);

  function toggleWeekday(day: number) {
    setWeekdays((current) => current.includes(day) ? current.filter((value) => value !== day) : normalizeWeekdays([...current, day]));
  }

  function toggleTemplateWeekday(day: number) {
    setTemplateEditForm((current) => ({ ...current, weekdays: current.weekdays.includes(day) ? current.weekdays.filter((value) => value !== day) : normalizeWeekdays([...current.weekdays, day]) }));
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!household || !title.trim()) return;
    const selectedWeekdays = normalizeWeekdays(weekdays);
    const templateStart = startsOn || localDateKey(new Date());
    if (repeatMode === "weekly" && !selectedWeekdays.length) { setError("Selecciona al menos un día de la semana."); return; }
    if (repeatMode === "weekly" && endsOn && endsOn < templateStart) { setError("La fecha de fin debe ser posterior o igual al inicio."); return; }
    setSaving(true); setError(null);
    const result = repeatMode === "weekly"
      ? await createTaskTemplate({ householdId: household.id, title, description, priority, assignedTo, weekdays: selectedWeekdays, startsOn: templateStart, endsOn: endsOn || null })
      : await createTask({ householdId: household.id, title, description, priority, dueDate, assignedTo });
    if (result.error) setError(translateTaskError(result.error.message));
    else {
      setTitle(""); setDescription(""); setPriority("medium"); setDueDate(""); setAssignedTo(""); setRepeatMode("none"); setWeekdays([isoWeekday(new Date())]); setStartsOn(localDateKey(new Date())); setEndsOn("");
      if (repeatMode === "weekly") { await generateUpcomingTasks(household.id); await refreshTemplates(household.id); }
      await refreshTasks(household.id);
      setToast({ message: repeatMode === "weekly" ? "Tarea semanal creada." : "Tarea creada.", tone: "success" });
    }
    setSaving(false);
  }

  function openTaskEditor(task: Task) {
    setEditingId(task.id);
    setEditForm(taskForm(task));
    setError(null);
  }

  function requestTaskEdit(task: Task) {
    if (task.template_id) setTemplateEditTask(task);
    else openTaskEditor(task);
  }

  function openTemplateEditor(template: TaskTemplate) {
    setEditingTemplateId(template.id);
    setTemplateEditForm(templateForm(template));
    setError(null);
  }

  function chooseTemplateEdit(scope: "instance" | "template") {
    const task = templateEditTask;
    setTemplateEditTask(null);
    if (!task) return;
    if (scope === "instance") { openTaskEditor(task); return; }
    const template = templates.find((candidate) => candidate.id === task.template_id);
    if (template) openTemplateEditor(template);
    else setError("No se ha podido cargar la plantilla de esta tarea.");
  }

  async function handleEdit(event: FormEvent) {
    event.preventDefault();
    if (!household || !editingId || !editForm.title.trim()) return;
    setSaving(true); setError(null);
    const { error: updateError } = await updateTask(editingId, { householdId: household.id, title: editForm.title, description: editForm.description, priority: editForm.priority, dueDate: editForm.dueDate, assignedTo: editForm.assignedTo });
    if (updateError) setError(translateTaskError(updateError.message));
    else { setEditingId(null); await refreshTasks(household.id); setToast({ message: "Tarea actualizada.", tone: "success" }); }
    setSaving(false);
  }

  async function handleTemplateEdit(event: FormEvent) {
    event.preventDefault();
    if (!editingTemplateId || !templateEditForm.title.trim()) return;
    const selectedWeekdays = normalizeWeekdays(templateEditForm.weekdays);
    if (!selectedWeekdays.length) { setError("Selecciona al menos un día de la semana."); return; }
    if (templateEditForm.endsOn && templateEditForm.endsOn < templateEditForm.startsOn) { setError("La fecha de fin debe ser posterior o igual al inicio."); return; }
    setSaving(true); setError(null);
    const { error: updateError } = await updateTaskTemplate(editingTemplateId, { householdId: household?.id ?? "", title: templateEditForm.title, description: templateEditForm.description, priority: templateEditForm.priority, assignedTo: templateEditForm.assignedTo, weekdays: selectedWeekdays, startsOn: templateEditForm.startsOn, endsOn: templateEditForm.endsOn || null });
    if (updateError) setError(translateTaskError(updateError.message));
    else { setEditingTemplateId(null); await refreshTemplates(household!.id); await refreshTasks(household!.id); setToast({ message: "Tarea semanal actualizada.", tone: "success" }); }
    setSaving(false);
  }

  async function handleStatus(taskId: string, status: TaskStatus) {
    setError(null);
    const { error: updateError } = await updateTaskStatus(taskId, status);
    if (updateError) setError(translateTaskError(updateError.message));
    else if (household) await refreshTasks(household.id);
  }

  async function handleDeleteConfirmed() {
    if (!confirmTask) return;
    setDeleting(true);
    const { error: deleteError } = await deleteTask(confirmTask.id);
    if (deleteError) setError(translateTaskError(deleteError.message));
    else { setTasks((current) => current.filter((row) => row.id !== confirmTask.id)); setToast({ message: "Tarea eliminada.", tone: "success" }); }
    setDeleting(false);
    setConfirmTask(null);
  }

  async function handleDeleteGeneratedOnly() {
    if (!templateDeleteTask) return;
    setDeleting(true);
    // Limitación conocida: una instancia generada borrada volvería a crearse en la siguiente RPC.
    // Por eso “Borrar solo esta” conserva la fila y la marca como completada.
    const { error: updateError } = await updateTaskStatus(templateDeleteTask.id, "done");
    if (updateError) setError(translateTaskError(updateError.message));
    else { setTasks((current) => current.map((row) => row.id === templateDeleteTask.id ? { ...row, status: "done" } : row)); setToast({ message: "Instancia marcada como completada.", tone: "success" }); }
    setDeleting(false);
    setTemplateDeleteTask(null);
  }

  async function handleToggleTemplate(template: TaskTemplate) {
    setSaving(true); setError(null);
    const { data, error: updateError } = await setTaskTemplateActive(template.id, !template.is_active);
    if (updateError) setError(translateTaskError(updateError.message));
    else { setTemplates((current) => current.map((row) => row.id === template.id ? (data as TaskTemplate) : row)); await generateUpcomingTasks(household!.id); await refreshTasks(household!.id); setToast({ message: template.is_active ? "Tarea semanal pausada." : "Tarea semanal reactivada.", tone: "success" }); }
    setSaving(false);
  }

  async function handleDeleteTemplate() {
    if (!confirmTemplate) return;
    setDeleting(true);
    const { error: deleteError } = await deleteTaskTemplate(confirmTemplate.id);
    if (deleteError) setError(translateTaskError(deleteError.message));
    else { setTemplates((current) => current.filter((row) => row.id !== confirmTemplate.id)); if (household) await refreshTasks(household.id); setToast({ message: "Tarea semanal eliminada.", tone: "success" }); }
    setDeleting(false);
    setConfirmTemplate(null);
  }

  function requestTaskDelete(task: Task) {
    if (task.template_id) setTemplateDeleteTask(task);
    else setConfirmTask(task);
  }

  if (loading) return <><AppNav /><PageSkeleton label="Cargando tareas…" /></>;
  const today = localDateKey(new Date());

  return <><AppNav /><main className="shell page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Tareas" description="Reparte las responsabilidades y consulta sus vencimientos." action={<Link className="button button-primary" href="#task-title"><Plus size={18} aria-hidden="true" /> Nueva tarea</Link>} />
    {error && <div className="form-error task-error" role="alert">{error}</div>}
    <div className="task-layout">
      <section className="panel">
        <div className="panel-header"><div><h2>Nueva tarea</h2><p className="muted" style={{ marginBottom: 0 }}>Añade una responsabilidad para el hogar.</p></div></div>
        <form className="form" onSubmit={handleCreate}>
          <div className="field"><label htmlFor="task-title">Título</label><input id="task-title" required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ej. Limpiar la cocina" /></div>
          <div className="field"><label htmlFor="task-description">Descripción</label><textarea id="task-description" maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Detalles opcionales" rows={3} /></div>
          <div className="field"><label htmlFor="task-repeat">Repetir</label><select id="task-repeat" value={repeatMode} onChange={(event) => setRepeatMode(event.target.value as RepeatMode)}><option value="none">No</option><option value="weekly">Semanal</option></select></div>
          {repeatMode === "weekly" && <div className="field"><span className="field-label">Días de la semana</span><div className="weekday-selector" role="group" aria-label="Días de repetición">{ISO_WEEKDAYS.map((day) => <button className={weekdays.includes(day) ? "active" : ""} type="button" aria-pressed={weekdays.includes(day)} key={day} onClick={() => toggleWeekday(day)}>{weekdayLabel(day)}</button>)}</div></div>}
          <div className="form-row"><div className="field"><label htmlFor="task-priority">Prioridad</label><select id="task-priority" value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></div><div className="field"><label htmlFor="task-assignee">Asignar a</label><select id="task-assignee" value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)}><option value="">Sin asignar</option>{members.map((member) => <option key={member.user_id} value={member.user_id}>{getProfileName(member.profiles)}</option>)}</select></div></div>
          {repeatMode === "weekly" ? <div className="form-row"><div className="field"><label htmlFor="task-starts-on">Fecha de inicio</label><input id="task-starts-on" type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} /></div><div className="field"><label htmlFor="task-ends-on">Fecha de fin <span className="muted">(opcional)</span></label><input id="task-ends-on" type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} /></div></div> : <div className="field"><label htmlFor="task-date">Fecha límite</label><input id="task-date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></div>}
          <button className="button button-primary" disabled={saving}>{saving ? "Guardando…" : repeatMode === "weekly" ? "Crear tarea semanal" : "Añadir tarea"}</button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-header"><h2>Tareas del hogar</h2></div>
        <div className="filter-row" role="group" aria-label="Filtrar tareas">{taskFilters.map(({ value, label }) => <button className="filter-chip" type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
        {visibleTasks.length === 0 ? <EmptyState icon={<CheckSquare size={26} />} title={tasks.length ? "Sin tareas en este estado" : "Aún no hay tareas"} description={tasks.length ? "Prueba con otro filtro." : "Añade una responsabilidad para empezar."} action={tasks.length ? <Button variant="secondary" onClick={() => setFilter("all")}>Ver todas</Button> : <Link className="button button-secondary" href="#task-title">Crear tarea</Link>} /> : <div className="task-list">{visibleTasks.map((task) => {
          const name = getProfileName(task.profiles);
          const overdue = Boolean(task.due_date && task.due_date < today && task.status !== "done");
          return <article className={`task-item priority-${task.priority} status-${task.status}`} key={task.id}>
            <div className="task-main"><div className="task-title-row"><h3>{task.title}</h3>{task.template_id && <span className="task-repeat-icon" title="Tarea generada desde una tarea semanal"><Repeat size={15} aria-hidden="true" /><span className="visually-hidden">Tarea repetida</span></span>}<Badge tone={priorityTone[task.priority]}>{priorityLabels[task.priority]}</Badge></div>{task.description && <p>{task.description}</p>}<div className="task-meta"><span className={overdue ? "overdue" : undefined}><CalendarClock size={15} aria-hidden="true" />{overdue ? "Vencida · " : ""}{formatDate(task.due_date)}</span>{task.assigned_to && <span><Avatar name={name} size="sm" />{name}</span>}</div></div>
            <div className="task-actions"><select aria-label={`Estado de ${task.title}`} value={task.status} onChange={(event) => void handleStatus(task.id, event.target.value as TaskStatus)}><option value="pending">Pendiente</option><option value="in_progress">En curso</option><option value="done">Completada</option></select><div className="task-action-buttons"><Button variant="ghost" className="icon-button" type="button" onClick={() => requestTaskEdit(task)} aria-label={`Editar ${task.title}`}><Pencil size={17} /></Button><Button variant="ghost" className="icon-button danger-icon" type="button" onClick={() => requestTaskDelete(task)} aria-label={`Eliminar ${task.title}`}><Trash2 size={17} /></Button></div></div>
          </article>;
        })}</div>}
      </section>
    </div>
    <section className="panel weekly-templates"><div className="panel-header"><div><h2>Tareas semanales</h2><p className="muted" style={{ marginBottom: 0 }}>Plantillas activas y pausadas del hogar.</p></div></div>{templates.length === 0 ? <EmptyState icon={<Repeat size={26} />} title="Sin tareas semanales" description="Las tareas creadas con repetición aparecerán aquí." /> : <div className="weekly-template-list">{templates.map((template) => <article className={`weekly-template ${template.is_active ? "" : "paused"}`} key={template.id}><div className="weekly-template-main"><div className="task-title-row"><h3>{template.title}</h3><Badge tone={template.is_active ? "success" : "neutral"}>{template.is_active ? "Activa" : "Pausada"}</Badge></div>{template.description && <p>{template.description}</p>}<div className="task-meta"><span><Repeat size={15} aria-hidden="true" />{template.weekdays.map(weekdayLabel).join(" · ")}</span><span>{formatDate(template.starts_on)}{template.ends_on ? ` – ${formatDate(template.ends_on)}` : " · Sin fecha de fin"}</span></div></div><div className="weekly-template-actions"><Button variant="ghost" className="icon-button" type="button" aria-label={`Editar plantilla ${template.title}`} onClick={() => openTemplateEditor(template)}><Pencil size={16} /></Button><Button variant="secondary" type="button" onClick={() => void handleToggleTemplate(template)} disabled={saving}>{template.is_active ? "Pausar" : "Activar"}</Button><Button variant="ghost" className="icon-button danger-icon" type="button" aria-label={`Borrar plantilla ${template.title}`} onClick={() => setConfirmTemplate(template)}><Trash2 size={16} /></Button></div></article>)}</div>}</section>
    <AddFab href="#task-title" onClick={() => focusSection("task-title")} />
    <Drawer open={Boolean(editingId)} title="Editar tarea" onClose={() => { if (!saving) setEditingId(null); }}><form className="form task-edit-form" onSubmit={handleEdit}><div className="field"><label htmlFor="edit-task-title">Título</label><input id="edit-task-title" required maxLength={200} value={editForm.title} onChange={(event) => setEditForm((current) => ({ ...current, title: event.target.value }))} /></div><div className="field"><label htmlFor="edit-task-description">Descripción</label><textarea id="edit-task-description" maxLength={2000} rows={3} value={editForm.description} onChange={(event) => setEditForm((current) => ({ ...current, description: event.target.value }))} /></div><div className="form-row"><div className="field"><label htmlFor="edit-task-priority">Prioridad</label><select id="edit-task-priority" value={editForm.priority} onChange={(event) => setEditForm((current) => ({ ...current, priority: event.target.value as TaskPriority }))}><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></div><div className="field"><label htmlFor="edit-task-date">Fecha límite</label><input id="edit-task-date" type="date" value={editForm.dueDate} onChange={(event) => setEditForm((current) => ({ ...current, dueDate: event.target.value }))} /></div></div><div className="field"><label htmlFor="edit-task-assignee">Asignar a</label><select id="edit-task-assignee" value={editForm.assignedTo} onChange={(event) => setEditForm((current) => ({ ...current, assignedTo: event.target.value }))}><option value="">Sin asignar</option>{members.map((member) => <option key={member.user_id} value={member.user_id}>{getProfileName(member.profiles)}</option>)}</select></div><div className="task-edit-actions"><Button type="button" variant="ghost" onClick={() => setEditingId(null)} disabled={saving}>Cancelar</Button><Button type="submit" loading={saving}>Guardar cambios</Button></div></form></Drawer>
    <Drawer open={Boolean(editingTemplateId)} title="Editar tarea semanal" onClose={() => { if (!saving) setEditingTemplateId(null); }}><form className="form task-edit-form" onSubmit={handleTemplateEdit}><div className="field"><label htmlFor="edit-template-title">Título</label><input id="edit-template-title" required maxLength={200} value={templateEditForm.title} onChange={(event) => setTemplateEditForm((current) => ({ ...current, title: event.target.value }))} /></div><div className="field"><label htmlFor="edit-template-description">Descripción</label><textarea id="edit-template-description" maxLength={2000} rows={3} value={templateEditForm.description} onChange={(event) => setTemplateEditForm((current) => ({ ...current, description: event.target.value }))} /></div><div className="field"><span className="field-label">Días de la semana</span><div className="weekday-selector" role="group" aria-label="Días de repetición de la plantilla">{ISO_WEEKDAYS.map((day) => <button className={templateEditForm.weekdays.includes(day) ? "active" : ""} type="button" aria-pressed={templateEditForm.weekdays.includes(day)} key={day} onClick={() => toggleTemplateWeekday(day)}>{weekdayLabel(day)}</button>)}</div></div><div className="form-row"><div className="field"><label htmlFor="edit-template-priority">Prioridad</label><select id="edit-template-priority" value={templateEditForm.priority} onChange={(event) => setTemplateEditForm((current) => ({ ...current, priority: event.target.value as TaskPriority }))}><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></div><div className="field"><label htmlFor="edit-template-assignee">Asignar a</label><select id="edit-template-assignee" value={templateEditForm.assignedTo} onChange={(event) => setTemplateEditForm((current) => ({ ...current, assignedTo: event.target.value }))}><option value="">Sin asignar</option>{members.map((member) => <option key={member.user_id} value={member.user_id}>{getProfileName(member.profiles)}</option>)}</select></div></div><div className="form-row"><div className="field"><label htmlFor="edit-template-starts-on">Fecha de inicio</label><input id="edit-template-starts-on" type="date" required value={templateEditForm.startsOn} onChange={(event) => setTemplateEditForm((current) => ({ ...current, startsOn: event.target.value }))} /></div><div className="field"><label htmlFor="edit-template-ends-on">Fecha de fin <span className="muted">(opcional)</span></label><input id="edit-template-ends-on" type="date" value={templateEditForm.endsOn} onChange={(event) => setTemplateEditForm((current) => ({ ...current, endsOn: event.target.value }))} /></div></div><div className="task-edit-actions"><Button type="button" variant="ghost" onClick={() => setEditingTemplateId(null)} disabled={saving}>Cancelar</Button><Button type="submit" loading={saving}>Guardar cambios</Button></div></form></Drawer>
    <Modal open={Boolean(templateEditTask)} title="Editar tarea repetida" onClose={() => setTemplateEditTask(null)}><p className="confirm-message">¿Quieres cambiar solo esta instancia o todas las futuras desde su plantilla?</p><div className="template-choice-actions"><Button type="button" variant="ghost" onClick={() => chooseTemplateEdit("instance")}>Solo esta</Button><Button type="button" onClick={() => chooseTemplateEdit("template")}>Todas las futuras</Button></div></Modal>
    <ConfirmDialog open={Boolean(templateDeleteTask)} title="Borrar instancia repetida" message="Las instancias generadas se volverían a crear. «Borrar solo esta» la marca como completada para que no reaparezca." confirmLabel="Borrar solo esta" onClose={() => setTemplateDeleteTask(null)} onConfirm={() => void handleDeleteGeneratedOnly()} loading={deleting} />
    <ConfirmDialog open={Boolean(confirmTask)} title="Eliminar tarea" message={confirmTask ? `¿Quieres eliminar «${confirmTask.title}»? Esta acción no se puede deshacer.` : ""} confirmLabel="Eliminar" onClose={() => setConfirmTask(null)} onConfirm={() => void handleDeleteConfirmed()} loading={deleting} />
    <ConfirmDialog open={Boolean(confirmTemplate)} title="Borrar tarea semanal" message={confirmTemplate ? `¿Quieres borrar la plantilla «${confirmTemplate.title}»? Las instancias ya generadas se conservarán.` : ""} confirmLabel="Borrar plantilla" onClose={() => setConfirmTemplate(null)} onConfirm={() => void handleDeleteTemplate()} loading={deleting} />
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
