"use client";

import Link from "next/link";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { FormEvent, KeyboardEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AddFab, AppNav } from "@/components/app-nav";
import { Button, Drawer, EmptyState, PageHeader, PageSkeleton, Toast } from "@/components/ui/primitives";
import { createChild, listCanteenDays, listChildren, setCanteenDay, type CanteenDay, type Child } from "@/lib/services/canteen";
import { getHouseholds } from "@/lib/services/households";
import { createClient } from "@/lib/supabase/browser";
import { createCalendarEvent, deleteCalendarEvent, listCalendarEvents, listDatedTasks, updateCalendarEvent, type CalendarEvent, type DatedTask } from "@/lib/services/calendar";
import { dateKey, dayRelation, isWeekend, monthCells, monthRange, weekdaysOf } from "@/lib/utils/calendar";

type Household = { id: string; name: string };
type ToastState = { message: string; tone: "success" | "error" | "info" } | null;
type EventForm = { title: string; description: string; startsAt: string; endsAt: string; allDay: boolean; taskId: string };
type CalendarMode = "calendar" | "canteen";

const madridZone = "Europe/Madrid";
const monthFormatter = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: madridZone });
const canteenMonthFormatter = new Intl.DateTimeFormat("es-ES", { month: "long", timeZone: madridZone });
const dateFormatter = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: madridZone });
const timeFormatter = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: madridZone });
const weekDays = ["L", "M", "X", "J", "V", "S", "D"];
const childColors = ["#2563eb", "#db2777", "#16a34a", "#9333ea", "#ea580c", "#0891b2"];

function todayKey() {
  return dateKey(new Date());
}

function dateKeyFromIso(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: madridZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function isoForMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1).toISOString();
}

function dateTimeLocalForIso(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function isoForDateTimeLocal(value: string) {
  return value ? new Date(value).toISOString() : null;
}

function emptyForm(selectedDate: string): EventForm {
  return { title: "", description: "", startsAt: `${selectedDate}T09:00`, endsAt: `${selectedDate}T10:00`, allDay: false, taskId: "" };
}

function monthLabel(date: Date) {
  const label = canteenMonthFormatter.format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function translateCanteenError(message: string) {
  const normalized = message.toLowerCase();
  if (normalized.includes("children_household_id_name") || (normalized.includes("duplicate") && normalized.includes("children"))) return "Ya existe un niño o niña con ese nombre.";
  if (normalized.includes("permission") || normalized.includes("policy") || normalized.includes("rls")) return "No tienes permiso para modificar el comedor.";
  return "No se ha podido actualizar el comedor. Inténtalo de nuevo.";
}

export function CalendarBoard() {
  const router = useRouter();
  const [household, setHousehold] = useState<Household | null>(null);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [mode, setMode] = useState<CalendarMode>("calendar");
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [tasks, setTasks] = useState<DatedTask[]>([]);
  const [children, setChildren] = useState<Child[]>([]);
  const [canteenDays, setCanteenDays] = useState<CanteenDay[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const [form, setForm] = useState<EventForm>(() => emptyForm(todayKey()));
  const [childName, setChildName] = useState("");
  const [childColor, setChildColor] = useState(childColors[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [childEditorOpen, setChildEditorOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingChild, setSavingChild] = useState(false);
  const [savingCanteen, setSavingCanteen] = useState(false);
  const [queryApplied, setQueryApplied] = useState(false);

  const monthKey = dateKey(month);
  const currentMonthRange = useMemo(() => monthRange(month), [monthKey]);
  const cells = useMemo(() => monthCells(month), [monthKey]);
  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    events.forEach((event) => map.set(dateKeyFromIso(event.starts_at), [...(map.get(dateKeyFromIso(event.starts_at)) ?? []), event]));
    return map;
  }, [events]);
  const tasksByDay = useMemo(() => {
    const map = new Map<string, DatedTask[]>();
    tasks.forEach((task) => { if (task.due_date) map.set(task.due_date, [...(map.get(task.due_date) ?? []), task]); });
    return map;
  }, [tasks]);
  const canteenByDay = useMemo(() => {
    const map = new Map<string, Child[]>();
    canteenDays.forEach((canteenDay) => {
      const child = children.find((candidate) => candidate.id === canteenDay.child_id);
      if (child) map.set(canteenDay.day, [...(map.get(canteenDay.day) ?? []), child]);
    });
    return map;
  }, [canteenDays, children]);
  const canteenDayKeys = useMemo(() => new Set(canteenDays.filter((canteenDay) => canteenDay.child_id === selectedChildId).map((canteenDay) => canteenDay.day)), [canteenDays, selectedChildId]);
  const selectedChild = children.find((child) => child.id === selectedChildId) ?? null;
  const selectedChildMonthCount = selectedChild ? canteenDays.filter((canteenDay) => canteenDay.child_id === selectedChild.id && canteenDay.day >= currentMonthRange.from && canteenDay.day < currentMonthRange.to).length : 0;
  const selectedEvents = eventsByDay.get(selectedDate) ?? [];
  const selectedTasks = tasksByDay.get(selectedDate) ?? [];

  async function refreshMonth(householdId: string, targetMonth: Date = month) {
    const fromDate = dateKey(targetMonth);
    const toDate = dateKey(new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 1));
    const [{ data: eventRows, error: eventError }, { data: taskRows, error: taskError }] = await Promise.all([
      listCalendarEvents(householdId, isoForMonth(targetMonth), isoForMonth(new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 1))),
      listDatedTasks(householdId, fromDate, toDate),
    ]);
    if (eventError) setError(eventError.message); else setEvents((eventRows ?? []) as CalendarEvent[]);
    if (taskError) setError(taskError.message); else setTasks((taskRows ?? []) as DatedTask[]);
  }

  async function refreshCanteen(householdId: string, targetMonth: Date = month) {
    const { from, to } = monthRange(targetMonth);
    const [{ data: childRows, error: childError }, { data: dayRows, error: dayError }] = await Promise.all([
      listChildren(householdId),
      listCanteenDays(householdId, from, to),
    ]);
    if (childError) setError(childError.message);
    else {
      const nextChildren = (childRows ?? []) as Child[];
      setChildren(nextChildren);
      setSelectedChildId((current) => current && nextChildren.some((child) => child.id === current) ? current : nextChildren[0]?.id ?? null);
    }
    if (dayError) setError(dayError.message); else setCanteenDays((dayRows ?? []) as CanteenDay[]);
  }

  async function loadData() {
    const [{ data: households, error: householdError }] = await Promise.all([getHouseholds()]);
    if (householdError) { setError(householdError.message); setLoading(false); return; }
    const active = (households as Household[] | null)?.[0] ?? null;
    if (!active) { router.replace("/onboarding"); return; }
    setHousehold(active);
    await Promise.all([refreshMonth(active.id), refreshCanteen(active.id)]);
    setLoading(false);
    if (!queryApplied && typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const queryDate = params.get("date");
      if (queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate)) setSelectedDate(queryDate);
      if (params.get("new") === "1") {
        const newDate = queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate) ? queryDate : selectedDate;
        setSelectedDate(newDate);
        setForm(emptyForm(newDate));
        setEditorOpen(true);
      }
      setQueryApplied(true);
    }
  }

  useEffect(() => { void loadData(); }, [router]);
  useEffect(() => {
    if (!household?.id) return;
    void refreshMonth(household.id, month);
    void refreshCanteen(household.id, month);
  }, [household?.id, monthKey]);
  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`calendar-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "events", filter: `household_id=eq.${household.id}` }, () => void refreshMonth(household.id, month))
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `household_id=eq.${household.id}` }, () => void refreshMonth(household.id, month))
      .on("postgres_changes", { event: "*", schema: "public", table: "canteen_days", filter: `household_id=eq.${household.id}` }, () => void refreshCanteen(household.id, month))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id, monthKey]);

  function selectDate(key: string) {
    setSelectedDate(key);
    if ((eventsByDay.get(key) ?? []).length === 0 && (tasksByDay.get(key) ?? []).length === 0) openCreate(key);
  }

  function handleCellKey(event: KeyboardEvent<HTMLDivElement>, key: string) {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectDate(key); }
  }

  function openCreate(date = selectedDate) {
    setEditingId(null); setForm(emptyForm(date)); setEditorOpen(true); setError(null);
  }

  function openChildCreate() {
    setChildName("");
    setChildColor(childColors[children.length % childColors.length]);
    setChildEditorOpen(true);
    setError(null);
  }

  async function handleCreateChild(event: FormEvent) {
    event.preventDefault();
    if (!household) return;
    const name = childName.trim();
    if (!name) { setError("Escribe el nombre del niño o niña."); return; }
    setSavingChild(true);
    setError(null);
    const { data, error: createError } = await createChild(household.id, name, childColor);
    if (createError) setError(translateCanteenError(createError.message));
    else {
      const child = data as Child;
      setChildren((current) => [...current, child]);
      setSelectedChildId(child.id);
      setChildEditorOpen(false);
      setToast({ message: "Niño o niña añadido.", tone: "success" });
    }
    setSavingChild(false);
  }

  function updateLocalCanteenDays(childId: string, days: string[], attended: boolean) {
    const daySet = new Set(days);
    setCanteenDays((current) => {
      if (attended) {
        const existing = new Set(current.filter((canteenDay) => canteenDay.child_id === childId).map((canteenDay) => canteenDay.day));
        const additions = days.filter((day) => !existing.has(day)).map((day) => ({
          id: `optimistic-${childId}-${day}`,
          household_id: household?.id ?? "",
          child_id: childId,
          day,
          created_by: null,
          created_at: new Date().toISOString(),
        }));
        return additions.length ? [...current, ...additions] : current;
      }
      return current.filter((canteenDay) => canteenDay.child_id !== childId || !daySet.has(canteenDay.day));
    });
  }

  async function toggleCanteenDay(dayISO: string) {
    if (!household || !selectedChildId || savingCanteen) return;
    const attended = !canteenDayKeys.has(dayISO);
    const previous = canteenDays;
    updateLocalCanteenDays(selectedChildId, [dayISO], attended);
    setSavingCanteen(true);
    const { error: saveError } = await setCanteenDay(selectedChildId, dayISO, attended);
    if (saveError) {
      setCanteenDays(previous);
      setToast({ message: translateCanteenError(saveError.message), tone: "error" });
    }
    setSavingCanteen(false);
  }

  async function markWeekdays() {
    if (!household || !selectedChildId || savingCanteen) return;
    const days = weekdaysOf(new Date()).map(dateKey);
    const missingDays = days.filter((day) => !canteenDayKeys.has(day));
    if (!missingDays.length) {
      setToast({ message: "Los días laborables de esta semana ya están marcados.", tone: "info" });
      return;
    }
    const previous = canteenDays;
    updateLocalCanteenDays(selectedChildId, missingDays, true);
    setSavingCanteen(true);
    const results = await Promise.all(missingDays.map((day) => setCanteenDay(selectedChildId, day, true)));
    const saveError = results.find((result) => result.error)?.error;
    if (saveError) {
      setCanteenDays(previous);
      setToast({ message: translateCanteenError(saveError.message), tone: "error" });
    } else {
      setToast({ message: "L-V de esta semana marcados.", tone: "success" });
    }
    setSavingCanteen(false);
  }

  function openEdit(event: CalendarEvent) {
    setEditingId(event.id); setForm({ title: event.title, description: event.description ?? "", startsAt: dateTimeLocalForIso(event.starts_at), endsAt: dateTimeLocalForIso(event.ends_at), allDay: event.all_day, taskId: event.task_id ?? "" }); setEditorOpen(true); setError(null);
  }

  async function handleSubmit(submitEvent: FormEvent) {
    submitEvent.preventDefault();
    if (!household) return;
    if (!form.title.trim()) { setError("El título del evento es obligatorio."); return; }
    if (!form.startsAt) { setError("Selecciona la fecha y hora de inicio."); return; }
    if (!form.allDay && form.endsAt && form.endsAt < form.startsAt) { setError("La fecha de fin debe ser posterior o igual al inicio."); return; }
    setSaving(true); setError(null);
    const startsAt = form.allDay ? isoForDateTimeLocal(`${form.startsAt.slice(0, 10)}T00:00`) : isoForDateTimeLocal(form.startsAt);
    const endsAt = form.allDay ? null : isoForDateTimeLocal(form.endsAt);
    const input = { householdId: household.id, title: form.title, description: form.description, startsAt: startsAt ?? "", endsAt, allDay: form.allDay, taskId: form.taskId || null };
    const result = editingId ? await updateCalendarEvent(editingId, input) : await createCalendarEvent(input);
    if (result.error) setError(result.error.message);
    else { setEditorOpen(false); setToast({ message: editingId ? "Evento actualizado." : "Evento creado.", tone: "success" }); await refreshMonth(household.id); }
    setSaving(false);
  }

  async function handleDelete(event: CalendarEvent) {
    if (!window.confirm(`¿Eliminar el evento «${event.title}»?`)) return;
    const { error: deleteError } = await deleteCalendarEvent(event.id);
    if (deleteError) setToast({ message: deleteError.message, tone: "error" });
    else { setToast({ message: "Evento eliminado.", tone: "success" }); setEvents((current) => current.filter((row) => row.id !== event.id)); }
  }

  function moveMonth(offset: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1);
    setMonth(next);
    setSelectedDate(dateKey(next));
  }

  if (loading) return <><AppNav /><PageSkeleton label="Cargando calendario…" /></>;

  return <><AppNav /><main className="shell page calendar-page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Calendario" description={mode === "canteen" ? "Organiza los días de comedor de los niños y niñas." : "Eventos y tareas con fecha en un solo lugar."} action={mode === "canteen" ? <Button onClick={openChildCreate}><Plus size={18} aria-hidden="true" /> Añadir niño/a</Button> : <Button onClick={() => openCreate()}><Plus size={18} aria-hidden="true" /> Nuevo evento</Button>} />
    {error && <div className="form-error calendar-error" role="alert">{error}</div>}
    <div className="calendar-mode-tabs" role="tablist" aria-label="Vista del calendario">
      <button type="button" role="tab" aria-selected={mode === "calendar"} className={mode === "calendar" ? "active" : ""} onClick={() => setMode("calendar")}>Calendario</button>
      <button type="button" role="tab" aria-selected={mode === "canteen"} className={mode === "canteen" ? "active" : ""} onClick={() => setMode("canteen")}>Comedor</button>
    </div>
    <div className="calendar-toolbar"><button className="button button-quiet icon-button" type="button" aria-label="Mes anterior" onClick={() => moveMonth(-1)}><ChevronLeft size={20} /></button><h2>{monthFormatter.format(month)}</h2><button className="button button-quiet icon-button" type="button" aria-label="Mes siguiente" onClick={() => moveMonth(1)}><ChevronRight size={20} /></button><button className="button button-secondary today-button" type="button" onClick={() => { const now = new Date(); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelectedDate(todayKey()); }}>Hoy</button></div>
    {mode === "calendar" ? <>
      <section className="calendar-grid-wrap"><div className="calendar-weekdays" role="row">{weekDays.map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-grid" role="grid">{cells.map((date, index) => { if (!date) return <div className="calendar-cell calendar-cell-empty" key={`empty-${index}`} />; const key = dateKey(date); const dayEvents = eventsByDay.get(key) ?? []; const dayTasks = tasksByDay.get(key) ?? []; const dayCanteenChildren = canteenByDay.get(key) ?? []; const isToday = key === todayKey(); return <div className={`calendar-cell ${key === selectedDate ? "selected" : ""} ${isToday ? "today" : ""}`} role="gridcell" aria-selected={key === selectedDate} tabIndex={0} key={key} onClick={() => selectDate(key)} onKeyDown={(event) => handleCellKey(event, key)}><button className="calendar-day-number" aria-current={isToday ? "date" : undefined} aria-label={dateFormatter.format(date)} type="button" onClick={(event) => { event.stopPropagation(); selectDate(key); }}>{date.getDate()}</button><div className="calendar-cell-items">{dayEvents.slice(0, 3).map((event) => <button className="calendar-event" type="button" key={event.id} onClick={(clickEvent) => { clickEvent.stopPropagation(); openEdit(event); }}><span className="calendar-event-dot" />{event.title}</button>)}{dayTasks.slice(0, 2).map((task) => <Link className="calendar-task" href="/tasks" key={task.id} onClick={(clickEvent) => clickEvent.stopPropagation()}><Check size={12} />{task.title}</Link>)}</div>{dayCanteenChildren.length > 0 && <div className="calendar-canteen-indicators" role="img" aria-label={`Comedor: ${dayCanteenChildren.map((child) => child.name).join(", ")}`}>{dayCanteenChildren.map((child) => <span className="canteen-indicator-dot" style={{ backgroundColor: child.color }} key={child.id} />)}</div>}<div className="calendar-mobile-dots" aria-hidden="true">{dayEvents.length > 0 && <span className="event-dot" />}{dayTasks.length > 0 && <span className="task-dot" />}{dayCanteenChildren.map((child) => <span className="canteen-dot" style={{ backgroundColor: child.color }} key={child.id} />)}</div></div>; })}</div></section>
      <section className="calendar-agenda"><div className="panel-header"><div><h2>Agenda del {dateFormatter.format(new Date(`${selectedDate}T12:00:00`))}</h2><p className="muted" style={{ marginBottom: 0 }}>{selectedEvents.length + selectedTasks.length} {selectedEvents.length + selectedTasks.length === 1 ? "elemento" : "elementos"}</p></div><Button variant="secondary" onClick={() => openCreate(selectedDate)}><Plus size={16} /> Añadir</Button></div>{selectedEvents.length === 0 && selectedTasks.length === 0 ? <EmptyState icon={<CalendarDays size={30} />} title="Día despejado" description="No hay eventos ni tareas con fecha para este día." action={<Button variant="secondary" onClick={() => openCreate(selectedDate)}>Añadir evento</Button>} /> : <div className="agenda-list">{selectedEvents.map((event) => <article className="agenda-item" key={event.id}><span className="agenda-icon event-agenda-icon"><CalendarDays size={17} /></span><div><strong>{event.title}</strong><span>{event.all_day ? "Todo el día" : timeFormatter.format(new Date(event.starts_at))}{event.description ? ` · ${event.description}` : ""}</span></div><div className="agenda-actions"><button className="button button-quiet icon-button" type="button" aria-label={`Editar ${event.title}`} onClick={() => openEdit(event)}><Pencil size={15} /></button><button className="button button-quiet icon-button danger-icon" type="button" aria-label={`Eliminar ${event.title}`} onClick={() => void handleDelete(event)}><Trash2 size={15} /></button></div></article>)}{selectedTasks.map((task) => <Link className="agenda-item task-agenda-item" href="/tasks" key={task.id}><span className="agenda-icon task-agenda-icon"><Check size={17} /></span><div><strong>{task.title}</strong><span>Tarea con fecha · {task.status === "done" ? "Completada" : "Pendiente"}</span></div><span className="link">Ver tarea</span></Link>)}</div>}</section>
      <AddFab href="/calendar?new=1" onClick={() => openCreate()} />
    </> : <section className="canteen-view">
      <section className="canteen-controls"><div className="panel-header canteen-panel-header"><div><h2>Comedor</h2><p className="muted">Selecciona un niño o niña para marcar sus días.</p></div>{children.length > 0 && <Button variant="secondary" onClick={openChildCreate}><Plus size={16} /> Añadir niño/a</Button>}</div>
        {children.length === 0 ? <EmptyState icon={<CalendarDays size={30} />} title="Aún no hay niños o niñas" description="Añade al menos uno para empezar a marcar el comedor." action={<Button onClick={openChildCreate}><Plus size={16} /> Añadir niño/a</Button>} /> : <>
          <div className="canteen-child-selector" role="group" aria-label="Seleccionar niño o niña">{children.map((child) => <button type="button" className={`canteen-child-chip ${selectedChildId === child.id ? "active" : ""}`} aria-pressed={selectedChildId === child.id} disabled={savingCanteen} key={child.id} onClick={() => setSelectedChildId(child.id)}><span className="canteen-child-color" style={{ backgroundColor: child.color }} />{child.name}</button>)}</div>
          {selectedChild && <><div className="canteen-summary"><strong>{monthLabel(month)}: {selectedChildMonthCount} días de comedor</strong><Button variant="secondary" loading={savingCanteen} onClick={() => void markWeekdays()}>Marcar L-V de esta semana</Button></div><div className="canteen-legend" aria-label="Leyenda del comedor"><span><i className="canteen-legend-swatch canteen-legend-past" /> Marcado: fue</span><span><i className="canteen-legend-swatch canteen-legend-future" /> Marcado: va</span><span className="canteen-weekend-legend">Los fines de semana se pueden marcar, pero aparecen atenuados.</span></div></>}
        </>}
      </section>
      {selectedChild && <section className="canteen-grid-wrap" aria-label={`Calendario de comedor de ${selectedChild.name}`}><div className="calendar-weekdays" role="row">{weekDays.map((day) => <span key={day}>{day}</span>)}</div><div className="canteen-grid" role="grid">{cells.map((date, index) => { if (!date) return <div className="canteen-day-cell canteen-day-cell-empty" key={`empty-${index}`} />; const key = dateKey(date); const attended = canteenDayKeys.has(key); const relation = dayRelation(key); const weekend = isWeekend(date); const status = relation === "past" ? "fue" : "va"; return <button type="button" className={`canteen-day-cell ${attended ? "attended" : ""} ${relation} ${weekend ? "weekend" : ""}`} aria-pressed={attended} aria-label={`${dateFormatter.format(date)}: ${attended ? status : "sin marcar"}${weekend ? ", fin de semana" : ""}`} disabled={savingCanteen} key={key} onClick={() => void toggleCanteenDay(key)}><span className="canteen-day-number">{date.getDate()}</span>{attended && <span className="canteen-day-status">{status}</span>}{weekend && <span className="canteen-weekend-note">Finde</span>}</button>; })}</div></section>}
    </section>}
    <Drawer open={editorOpen} title={editingId ? "Editar evento" : "Nuevo evento"} onClose={() => { if (!saving) setEditorOpen(false); }}><form className="calendar-form" onSubmit={handleSubmit}><div className="field"><label htmlFor="event-title">Título</label><input id="event-title" required maxLength={200} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="Ej. Reunión del hogar" /></div><div className="field"><label htmlFor="event-description">Descripción</label><textarea id="event-description" maxLength={2000} rows={3} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} placeholder="Detalles opcionales" /></div><label className="checkbox"><input type="checkbox" checked={form.allDay} onChange={(event) => setForm((current) => ({ ...current, allDay: event.target.checked }))} /><span>{form.allDay ? <Check size={14} /> : null}</span>Todo el día</label><div className="form-row"><div className="field"><label htmlFor="event-start">Inicio</label><input id="event-start" required type="datetime-local" value={form.startsAt} onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))} /></div><div className="field"><label htmlFor="event-end">Fin</label><input id="event-end" type="datetime-local" disabled={form.allDay} value={form.endsAt} onChange={(event) => setForm((current) => ({ ...current, endsAt: event.target.value }))} /></div></div><div className="field"><label htmlFor="event-task">Tarea enlazada <span className="muted">(opcional)</span></label><select id="event-task" value={form.taskId} onChange={(event) => setForm((current) => ({ ...current, taskId: event.target.value }))}><option value="">Sin tarea enlazada</option>{tasks.map((task) => <option value={task.id} key={task.id}>{task.title}</option>)}</select></div><div className="calendar-form-actions"><Button variant="ghost" type="button" onClick={() => setEditorOpen(false)}>Cancelar</Button><Button type="submit" loading={saving}>{editingId ? "Guardar cambios" : "Crear evento"}</Button></div></form></Drawer>
    <Drawer open={childEditorOpen} title="Añadir niño/a" onClose={() => { if (!savingChild) setChildEditorOpen(false); }}><form className="calendar-form" onSubmit={handleCreateChild}><div className="field"><label htmlFor="child-name">Nombre</label><input id="child-name" required maxLength={60} value={childName} onChange={(event) => setChildName(event.target.value)} placeholder="Ej. Lucía" />{error && <small className="form-error">{error}</small>}</div><div className="field"><span className="field-label">Color</span><div className="canteen-color-picker" role="group" aria-label="Color del niño o niña">{childColors.map((color, index) => <button type="button" className={`canteen-color-option ${childColor === color ? "active" : ""}`} aria-label={`Color ${index + 1}`} aria-pressed={childColor === color} style={{ backgroundColor: color }} key={color} onClick={() => setChildColor(color)} />)}</div></div><div className="calendar-form-actions"><Button variant="ghost" type="button" onClick={() => setChildEditorOpen(false)}>Cancelar</Button><Button type="submit" loading={savingChild}>Añadir niño/a</Button></div></form></Drawer>
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
