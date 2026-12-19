"use client";

import { BookOpen, ChevronLeft, ChevronRight, Coffee, Cookie, Moon, Pencil, Plus, Search, Sun, Trash2, Utensils } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AddFab, AppNav } from "@/components/app-nav";
import { Button, Drawer, EmptyState, PageHeader, PageSkeleton, Toast } from "@/components/ui/primitives";
import { getHouseholds } from "@/lib/services/households";
import { createClient } from "@/lib/supabase/browser";
import { createDish, createMealPlan, deleteDish, deleteMealPlan, listDishes, listMealPlans, updateDish, updateMealPlan, upsertMealPlan, type Dish, type MealPlan, type MealType } from "@/lib/services/meals";
import { dateKey, mondayOf, weekDates } from "@/lib/utils/calendar";

type Household = { id: string; name: string };
type ToastState = { message: string; tone: "success" | "error" | "info" } | null;
type MealForm = { title: string; notes: string; planDate: string; mealType: MealType; dishId: string | null; saveToRepository: boolean };
type DishForm = { title: string; notes: string; defaultMealType: MealType | "" };
type QuickPicker = { date: string; mealType: MealType } | null;

const mealTypes: { type: MealType; label: string; icon: typeof Coffee }[] = [
  { type: "breakfast", label: "Desayuno", icon: Coffee },
  { type: "lunch", label: "Almuerzo", icon: Sun },
  { type: "dinner", label: "Cena", icon: Moon },
  { type: "snack", label: "Merienda", icon: Cookie },
];
const dayFormatter = new Intl.DateTimeFormat("es-ES", { weekday: "short", day: "numeric", month: "short" });
const weekFormatter = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric" });

function todayKey() { return dateKey(new Date()); }

function emptyForm(date: string, mealType: MealType = "breakfast"): MealForm {
  return { title: "", notes: "", planDate: date, mealType, dishId: null, saveToRepository: true };
}

function emptyDishForm(): DishForm {
  return { title: "", notes: "", defaultMealType: "" };
}

function mealLabel(type: MealType) { return mealTypes.find((meal) => meal.type === type)?.label ?? type; }

function isDuplicateDishError(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("dishes_household_title_uniq") || (normalized.includes("duplicate key") && normalized.includes("dishes"));
}

function dishErrorMessage(message: string) {
  if (isDuplicateDishError(message)) return "Ese plato ya existe en el repositorio.";
  if (message.toLowerCase().includes("permission") || message.toLowerCase().includes("policy") || message.toLowerCase().includes("rls")) return "No tienes permiso para modificar el repositorio.";
  return "No se ha podido guardar el plato. Inténtalo de nuevo.";
}

export function MealsBoard() {
  const router = useRouter();
  const [household, setHousehold] = useState<Household | null>(null);
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [plans, setPlans] = useState<MealPlan[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [form, setForm] = useState<MealForm>(() => emptyForm(todayKey()));
  const [dishSearch, setDishSearch] = useState("");
  const [dishPickerOpen, setDishPickerOpen] = useState(false);
  const [quickPicker, setQuickPicker] = useState<QuickPicker>(null);
  const [repositoryOpen, setRepositoryOpen] = useState(false);
  const [dishForm, setDishForm] = useState<DishForm>(emptyDishForm);
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dishSaving, setDishSaving] = useState(false);
  const [queryApplied, setQueryApplied] = useState(false);

  const dates = useMemo(() => weekDates(week), [dateKey(week)]);
  const weekKey = dateKey(week);
  const plansByKey = useMemo(() => new Map(plans.map((plan) => [`${plan.plan_date}:${plan.meal_type}`, plan])), [plans]);
  const selectedPlans = mealTypes.map(({ type }) => plansByKey.get(`${selectedDate}:${type}`) ?? null);
  const filteredDishes = useMemo(() => dishes.filter((dish) => `${dish.title} ${dish.notes ?? ""}`.toLowerCase().includes(dishSearch.trim().toLowerCase())).slice(0, 8), [dishSearch, dishes]);
  const quickDishes = useMemo(() => [...dishes].sort((left, right) => (right.usage_count ?? 0) - (left.usage_count ?? 0) || right.updated_at.localeCompare(left.updated_at)).slice(0, 8), [dishes]);

  async function refreshWeek(householdId: string, targetWeek: Date = week) {
    const from = dateKey(targetWeek);
    const to = dateKey(new Date(targetWeek.getFullYear(), targetWeek.getMonth(), targetWeek.getDate() + 7));
    const { data, error: planError } = await listMealPlans(householdId, from, to);
    if (planError) setError(planError.message); else setPlans((data ?? []) as MealPlan[]);
  }

  async function refreshDishes(householdId: string) {
    const { data, error: dishError } = await listDishes(householdId);
    if (dishError) setError(dishError.message); else setDishes((data ?? []) as Dish[]);
  }

  async function loadData() {
    const [{ data: households, error: householdError }] = await Promise.all([getHouseholds()]);
    if (householdError) { setError(householdError.message); setLoading(false); return; }
    const active = (households as Household[] | null)?.[0] ?? null;
    if (!active) { router.replace("/onboarding"); return; }
    setHousehold(active);
    await Promise.all([refreshWeek(active.id), refreshDishes(active.id)]);
    setLoading(false);
    if (!queryApplied && typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const queryDate = params.get("date");
      const queryMeal = params.get("meal") as MealType | null;
      if (queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate)) setSelectedDate(queryDate);
      if (params.get("new") === "1") {
        const newDate = queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate) ? queryDate : selectedDate;
        const newMeal = queryMeal && mealTypes.some((meal) => meal.type === queryMeal) ? queryMeal : "breakfast";
        setSelectedDate(newDate); setForm(emptyForm(newDate, newMeal)); setEditorOpen(true);
      }
      setQueryApplied(true);
    }
  }

  useEffect(() => { void loadData(); }, [router]);
  useEffect(() => { if (household?.id) void refreshWeek(household.id, week); }, [household?.id, weekKey]);
  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`meals-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "meal_plans", filter: `household_id=eq.${household.id}` }, () => { void refreshWeek(household.id, week); void refreshDishes(household.id); })
      .on("postgres_changes", { event: "*", schema: "public", table: "dishes", filter: `household_id=eq.${household.id}` }, () => void refreshDishes(household.id))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id, weekKey]);

  function openCreate(date = selectedDate, mealType: MealType = "breakfast", preferQuickPicker = false) {
    if (preferQuickPicker && dishes.length > 0) { setQuickPicker({ date, mealType }); return; }
    setQuickPicker(null); setEditingId(null); setForm(emptyForm(date, mealType)); setDishSearch(""); setDishPickerOpen(false); setEditorOpen(true); setError(null);
  }

  function openEdit(plan: MealPlan) {
    setEditingId(plan.id); setForm({ title: plan.title, notes: plan.notes ?? "", planDate: plan.plan_date, mealType: plan.meal_type, dishId: plan.dish_id, saveToRepository: false }); setDishSearch(plan.dish_id ? dishes.find((dish) => dish.id === plan.dish_id)?.title ?? "" : ""); setDishPickerOpen(false); setEditorOpen(true); setError(null);
  }

  function chooseDish(dish: Dish) {
    setForm((current) => ({ ...current, title: dish.title, notes: dish.notes ?? "", dishId: dish.id, saveToRepository: false }));
    setDishSearch(dish.title);
    setDishPickerOpen(false);
  }

  function chooseQuickDish(dish: Dish) {
    if (!quickPicker) return;
    const { date, mealType } = quickPicker;
    setQuickPicker(null);
    setEditingId(null);
    setForm({ title: dish.title, notes: dish.notes ?? "", planDate: date, mealType, dishId: dish.id, saveToRepository: false });
    setDishSearch(dish.title);
    setDishPickerOpen(false);
    setEditorOpen(true);
    setError(null);
  }

  function handleTitleChange(value: string) {
    const linkedDish = form.dishId ? dishes.find((dish) => dish.id === form.dishId) : null;
    if (linkedDish && value !== linkedDish.title) setDishSearch("");
    setForm((current) => {
      const currentLinkedDish = current.dishId ? dishes.find((dish) => dish.id === current.dishId) : null;
      const changedFromLinkedDish = Boolean(currentLinkedDish && value !== currentLinkedDish.title);
      return { ...current, title: value, dishId: changedFromLinkedDish ? null : current.dishId, saveToRepository: changedFromLinkedDish || (!current.dishId && value !== current.title) ? true : current.saveToRepository };
    });
  }

  function openRepository() {
    setEditingDishId(null);
    setDishForm(emptyDishForm());
    setRepositoryOpen(true);
    setError(null);
  }

  function openDishEdit(dish: Dish) {
    setEditingDishId(dish.id);
    setDishForm({ title: dish.title, notes: dish.notes ?? "", defaultMealType: dish.default_meal_type ?? "" });
    setError(null);
  }

  async function handleDishSubmit(event: FormEvent) {
    event.preventDefault();
    if (!household || !dishForm.title.trim()) { setError("El título del plato es obligatorio."); return; }
    setDishSaving(true); setError(null);
    const result = editingDishId
      ? await updateDish(editingDishId, { title: dishForm.title, notes: dishForm.notes, defaultMealType: dishForm.defaultMealType || null })
      : await createDish({ householdId: household.id, title: dishForm.title, notes: dishForm.notes, defaultMealType: dishForm.defaultMealType || null });
    if (result.error) setError(dishErrorMessage(result.error.message));
    else { await refreshDishes(household.id); setEditingDishId(null); setDishForm(emptyDishForm()); setToast({ message: editingDishId ? "Plato actualizado." : "Plato guardado en el repositorio.", tone: "success" }); }
    setDishSaving(false);
  }

  async function handleDishDelete(dish: Dish) {
    if (!window.confirm(`¿Borrar «${dish.title}» del repositorio? Los planes ya hechos conservarán su copia.`)) return;
    const { error: deleteError } = await deleteDish(dish.id);
    if (deleteError) setError(dishErrorMessage(deleteError.message));
    else { setDishes((current) => current.filter((row) => row.id !== dish.id)); setPlans((current) => current.map((plan) => plan.dish_id === dish.id ? { ...plan, dish_id: null } : plan)); setToast({ message: "Plato borrado del repositorio.", tone: "success" }); }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!household) return;
    if (!form.title.trim()) { setError("El título de la comida es obligatorio."); return; }
    setSaving(true); setError(null);
    let dishId = form.dishId;
    if (form.saveToRepository && !dishId) {
      const dishResult = await createDish({ householdId: household.id, title: form.title, notes: form.notes, defaultMealType: form.mealType });
      if (dishResult.error) {
        if (isDuplicateDishError(dishResult.error.message)) {
          const existing = dishes.find((dish) => dish.title.trim().toLowerCase() === form.title.trim().toLowerCase());
          if (existing) dishId = existing.id;
          else { setError("Ese plato ya existe en el repositorio."); setSaving(false); return; }
        } else { setError(dishErrorMessage(dishResult.error.message)); setSaving(false); return; }
      } else dishId = (dishResult.data as Dish).id;
    }
    const input = { householdId: household.id, planDate: form.planDate, mealType: form.mealType, title: form.title, notes: form.notes, dishId };
    const result = editingId ? await updateMealPlan(editingId, input) : await createMealPlan(input);
    if (result.error) setError(result.error.message);
    else { setEditorOpen(false); setToast({ message: editingId ? "Comida actualizada." : "Comida guardada.", tone: "success" }); await Promise.all([refreshWeek(household.id), refreshDishes(household.id)]); }
    setSaving(false);
  }

  async function handleDelete(plan: MealPlan) {
    if (!window.confirm(`¿Eliminar «${plan.title}» de ${mealLabel(plan.meal_type).toLowerCase()}?`)) return;
    const { error: deleteError } = await deleteMealPlan(plan.id);
    if (deleteError) setToast({ message: deleteError.message, tone: "error" });
    else { setToast({ message: "Comida eliminada.", tone: "success" }); setPlans((current) => current.filter((row) => row.id !== plan.id)); await refreshDishes(household?.id ?? ""); }
  }

  function moveWeek(offset: number) {
    const next = new Date(week); next.setDate(next.getDate() + offset * 7); setWeek(next);
    const nextSelected = new Date(next); nextSelected.setDate(nextSelected.getDate() + ((new Date().getDay() + 6) % 7)); setSelectedDate(dateKey(nextSelected));
  }

  async function copyPreviousWeek() {
    if (!household) return;
    if (!window.confirm("¿Copiar las comidas de la semana anterior solo en las franjas vacías?")) return;
    setSaving(true); setError(null);
    const previous = new Date(week); previous.setDate(previous.getDate() - 7);
    const previousRows = await listMealPlans(household.id, dateKey(previous), dateKey(week));
    if (previousRows.error) { setError(previousRows.error.message); setSaving(false); return; }
    const currentKeys = new Set(plans.map((plan) => `${plan.plan_date}:${plan.meal_type}`));
    const copies = ((previousRows.data ?? []) as MealPlan[]).map((plan) => { const offset = Math.round((new Date(`${plan.plan_date}T12:00:00`).getTime() - new Date(`${dateKey(previous)}T12:00:00`).getTime()) / 86400000); const targetDate = dateKey(new Date(week.getFullYear(), week.getMonth(), week.getDate() + offset)); return { ...plan, targetDate }; }).filter((plan) => !currentKeys.has(`${plan.targetDate}:${plan.meal_type}`));
    const results = await Promise.all(copies.map((plan) => upsertMealPlan({ householdId: household.id, planDate: plan.targetDate, mealType: plan.meal_type, title: plan.title, notes: plan.notes ?? "", dishId: plan.dish_id })));
    const copyError = results.find((result) => result.error)?.error;
    if (copyError) setError(copyError.message); else { setToast({ message: copies.length ? "Semana anterior copiada en las franjas vacías." : "No había franjas nuevas que copiar.", tone: "success" }); await Promise.all([refreshWeek(household.id), refreshDishes(household.id)]); }
    setSaving(false);
  }

  function planFor(date: Date, type: MealType) { return plansByKey.get(`${dateKey(date)}:${type}`) ?? null; }

  if (loading) return <><AppNav /><PageSkeleton label="Cargando plan de comidas…" /></>;

  return <><AppNav /><main className="shell page meals-page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Plan de comidas" description="Organiza las comidas de la semana." action={<Button onClick={() => openCreate()}><Plus size={18} aria-hidden="true" /> Añadir comida</Button>} />
    {error && <div className="form-error meals-error" role="alert">{error}</div>}
    <div className="meals-toolbar"><button className="button button-quiet icon-button" type="button" aria-label="Semana anterior" onClick={() => moveWeek(-1)}><ChevronLeft size={20} /></button><h2>{weekFormatter.format(dates[0])} – {weekFormatter.format(dates[6])}</h2><button className="button button-quiet icon-button" type="button" aria-label="Semana siguiente" onClick={() => moveWeek(1)}><ChevronRight size={20} /></button><button className="button button-secondary" type="button" onClick={() => { const current = mondayOf(new Date()); setWeek(current); setSelectedDate(todayKey()); }}>Esta semana</button><Button variant="secondary" type="button" onClick={openRepository}><BookOpen size={16} /> Mi repositorio</Button><Button variant="ghost" loading={saving} onClick={() => void copyPreviousWeek()}>Copiar semana anterior</Button></div>
    <div className="meal-day-selector" aria-label="Seleccionar día">{dates.map((date) => { const key = dateKey(date); return <button type="button" className={`${selectedDate === key ? "active" : ""} ${key === todayKey() ? "today" : ""}`} key={key} aria-pressed={selectedDate === key} aria-current={key === todayKey() ? "date" : undefined} onClick={() => setSelectedDate(key)}>{dayFormatter.format(date)}</button>; })}</div>
    <section className="meal-plan-desktop"><div className="meal-grid"><div className="meal-grid-corner"><Utensils size={18} /> Franja</div>{dates.map((date) => <div className={`meal-day-heading ${dateKey(date) === todayKey() ? "today" : ""}`} key={dateKey(date)}>{dayFormatter.format(date)}</div>)}{mealTypes.map(({ type, label, icon: Icon }) => <div className="meal-grid-row" key={type}><div className="meal-row-label"><Icon size={17} /><span>{label}</span></div>{dates.map((date) => { const plan = planFor(date, type); return <button type="button" className={`meal-slot ${plan ? "filled" : "empty"} ${dateKey(date) === todayKey() ? "today" : ""}`} aria-label={`${plan ? "Editar" : "Añadir"} ${label.toLowerCase()} del ${dayFormatter.format(date)}`} key={`${dateKey(date)}-${type}`} onClick={() => plan ? openEdit(plan) : openCreate(dateKey(date), type, true)}>{plan ? <><strong>{plan.title}</strong>{plan.notes && <small>{plan.notes}</small>}<span className="meal-slot-actions"><Pencil size={13} /></span></> : <Plus size={18} aria-hidden="true" />}</button>; })}</div>)}</div></section>
    <section className={`meal-plan-mobile ${selectedDate === todayKey() ? "today" : ""}`}><div className="meal-mobile-day-heading"><div><p className="eyebrow">{selectedDate === todayKey() ? "Hoy" : "Día seleccionado"}</p><h2>{dayFormatter.format(new Date(`${selectedDate}T12:00:00`))}</h2></div><span className="muted">{selectedPlans.filter(Boolean).length}/4 franjas</span></div><div className="meal-mobile-cards">{mealTypes.map(({ type, label, icon: Icon }, index) => { const plan = selectedPlans[index]; return <article className={`meal-mobile-card ${plan ? "filled" : "empty"}`} key={type}><div className="meal-mobile-icon"><Icon size={18} /></div><div className="meal-mobile-main"><strong>{label}</strong>{plan ? <><span>{plan.title}</span>{plan.notes && <small>{plan.notes}</small>}</> : <span className="muted">Sin planificar</span>}</div>{plan ? <div className="meal-mobile-actions"><button className="button button-quiet icon-button" type="button" aria-label={`Editar ${label}`} onClick={() => openEdit(plan)}><Pencil size={15} /></button><button className="button button-quiet icon-button danger-icon" type="button" aria-label={`Eliminar ${label}`} onClick={() => void handleDelete(plan)}><Trash2 size={15} /></button></div> : <Button className="icon-button" variant="ghost" aria-label={`Añadir ${label.toLowerCase()}`} onClick={() => openCreate(selectedDate, type, true)}><Plus size={18} aria-hidden="true" /></Button>}</article>; })}</div></section>
    <AddFab href="/meals?new=1" onClick={() => openCreate()} />
    <Drawer open={editorOpen} title={editingId ? "Editar comida" : "Nueva comida"} onClose={() => { if (!saving) setEditorOpen(false); }}><form className="meal-form" onSubmit={handleSubmit}><div className="field meal-dish-picker"><label htmlFor="meal-dish-search">Elegir del repositorio</label><div className="meal-dish-search"><Search size={16} aria-hidden="true" /><input id="meal-dish-search" role="combobox" aria-expanded={dishPickerOpen} aria-controls="meal-dish-options" value={dishSearch} onFocus={() => setDishPickerOpen(true)} onChange={(event) => { setDishSearch(event.target.value); setDishPickerOpen(true); }} placeholder="Buscar por nombre o notas" /></div>{dishPickerOpen && filteredDishes.length > 0 && <div className="meal-dish-options" id="meal-dish-options" role="listbox">{filteredDishes.map((dish) => <button type="button" role="option" aria-selected={form.dishId === dish.id} key={dish.id} onClick={() => chooseDish(dish)}><strong>{dish.title}</strong>{dish.notes && <small>{dish.notes}</small>}</button>)}</div>}{form.dishId && <small className="meal-dish-help">Título y notas son una copia editable en este plan.</small>}</div><div className="field"><label htmlFor="meal-title">Título</label><input id="meal-title" required maxLength={150} value={form.title} onChange={(event) => handleTitleChange(event.target.value)} placeholder="Ej. Pasta con verduras" /></div><div className="field"><label htmlFor="meal-notes">Notas</label><textarea id="meal-notes" maxLength={2000} rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Ingredientes o indicaciones" /></div>{!form.dishId && <label className="meal-repository-save"><input type="checkbox" checked={form.saveToRepository} onChange={(event) => setForm((current) => ({ ...current, saveToRepository: event.target.checked }))} /><span><strong>Guardar en el repositorio</strong><small>Podrás reutilizar este plato en otros planes.</small></span></label>}<div className="form-row"><div className="field"><label htmlFor="meal-date">Día</label><input id="meal-date" type="date" required value={form.planDate} onChange={(event) => setForm((current) => ({ ...current, planDate: event.target.value }))} /></div><div className="field"><label htmlFor="meal-type">Franja</label><select id="meal-type" value={form.mealType} onChange={(event) => setForm((current) => ({ ...current, mealType: event.target.value as MealType }))}>{mealTypes.map((meal) => <option value={meal.type} key={meal.type}>{meal.label}</option>)}</select></div></div><div className="meal-form-actions"><Button variant="ghost" type="button" onClick={() => setEditorOpen(false)}>Cancelar</Button><Button type="submit" loading={saving}>{editingId ? "Guardar cambios" : "Guardar comida"}</Button></div></form></Drawer>
    <Drawer open={Boolean(quickPicker)} title="Elegir plato" onClose={() => setQuickPicker(null)}><div className="meal-quick-picker"><p className="muted">Platos más usados o recientes para esta franja.</p>{quickDishes.map((dish) => <button type="button" className="meal-quick-dish" key={dish.id} onClick={() => chooseQuickDish(dish)}><span><strong>{dish.title}</strong>{dish.notes && <small>{dish.notes}</small>}</span><em>{dish.usage_count ? `${dish.usage_count} usos` : "Reciente"}</em></button>)}{quickPicker && <Button variant="ghost" type="button" onClick={() => { const target = quickPicker; setQuickPicker(null); openCreate(target.date, target.mealType); }}>Escribir otra comida</Button>}</div></Drawer>
    <Drawer open={repositoryOpen} title="Mi repositorio de platos" onClose={() => { if (!dishSaving) setRepositoryOpen(false); }}><div className="meal-repository"><div className="meal-repository-header"><p className="muted">Guarda platos reutilizables sin cambiar los planes ya hechos.</p><Button variant="secondary" type="button" onClick={() => { setEditingDishId(null); setDishForm(emptyDishForm()); }}>Nuevo plato</Button></div><form className="meal-dish-form" onSubmit={handleDishSubmit}><div className="field"><label htmlFor="dish-title">Título</label><input id="dish-title" required maxLength={150} value={dishForm.title} onChange={(event) => setDishForm((current) => ({ ...current, title: event.target.value }))} placeholder="Ej. Lentejas" /></div><div className="field"><label htmlFor="dish-notes">Notas</label><textarea id="dish-notes" maxLength={2000} rows={3} value={dishForm.notes} onChange={(event) => setDishForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Ingredientes o indicaciones" /></div><div className="field"><label htmlFor="dish-default-meal">Franja habitual <span className="muted">(opcional)</span></label><select id="dish-default-meal" value={dishForm.defaultMealType} onChange={(event) => setDishForm((current) => ({ ...current, defaultMealType: event.target.value as MealType | "" }))}><option value="">Cualquiera</option>{mealTypes.map((meal) => <option value={meal.type} key={meal.type}>{meal.label}</option>)}</select></div><div className="meal-dish-form-actions"><Button variant="ghost" type="button" onClick={() => { setEditingDishId(null); setDishForm(emptyDishForm()); }} disabled={dishSaving}>Cancelar</Button><Button type="submit" loading={dishSaving}>{editingDishId ? "Guardar cambios" : "Guardar plato"}</Button></div></form><div className="meal-repository-list">{dishes.length === 0 ? <EmptyState icon={<BookOpen size={26} />} title="Repositorio vacío" description="Guarda un plato desde una comida o créalo aquí." /> : dishes.map((dish) => <article className="meal-repository-item" key={dish.id}><div><strong>{dish.title}</strong>{dish.notes && <p>{dish.notes}</p>}<small>{dish.default_meal_type ? `Habitual: ${mealLabel(dish.default_meal_type)}` : "Sin franja habitual"}</small></div><div className="meal-repository-actions"><Button variant="ghost" className="icon-button" type="button" aria-label={`Editar ${dish.title}`} onClick={() => openDishEdit(dish)}><Pencil size={16} /></Button><Button variant="ghost" className="icon-button danger-icon" type="button" aria-label={`Borrar ${dish.title}`} onClick={() => void handleDishDelete(dish)}><Trash2 size={16} /></Button></div></article>)}</div></div></Drawer>
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
