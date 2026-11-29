"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Lock, Pencil, Plus, StickyNote, Trash2, Users } from "lucide-react";
import { AppNav } from "@/components/app-nav";
import { Button, ConfirmDialog, Drawer, EmptyState, PageHeader, PageSkeleton, Toast } from "@/components/ui/primitives";
import { getHouseholds } from "@/lib/services/households";
import { createNote, deleteNote, listNotes, setNoteVisibility, translateNoteError, updateNote, type Note, type NoteVisibility } from "@/lib/services/notes";
import { createClient } from "@/lib/supabase/browser";

type Household = { id: string; name: string };
type NoteForm = { title: string; body: string; visibility: NoteVisibility };
type ToastState = { message: string; tone: "success" | "error" | "info" } | null;

const noteDateFormatter = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" });

function authorName(note: Note) {
  const profile = Array.isArray(note.profiles) ? note.profiles[0] : note.profiles;
  return profile?.display_name?.trim() || "Miembro del hogar";
}

function emptyForm(): NoteForm {
  return { title: "", body: "", visibility: "private" };
}

export function NotesBoard() {
  const [household, setHousehold] = useState<Household | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [activeTab, setActiveTab] = useState<NoteVisibility>("private");
  const [form, setForm] = useState<NoteForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function refreshNotes(householdId: string) {
    const { data, error: notesError } = await listNotes(householdId);
    if (notesError) setError(translateNoteError(notesError.message));
    else setNotes((data ?? []) as Note[]);
  }

  async function loadData() {
    const supabase = createClient();
    const [{ data: households, error: householdError }, { data: userData }] = await Promise.all([getHouseholds(), supabase.auth.getUser()]);
    if (householdError) { setError("No se han podido cargar las notas del hogar."); setLoading(false); return; }
    const active = (households as Household[] | null)?.[0] ?? null;
    if (!active) { setError("Primero necesitas pertenecer a un hogar."); setLoading(false); return; }
    setHousehold(active);
    setUserId(userData.user?.id ?? null);
    await refreshNotes(active.id);
    setLoading(false);
  }

  useEffect(() => { void loadData(); }, []);

  useEffect(() => {
    if (!household?.id) return;
    const supabase = createClient();
    const channel = supabase.channel(`notes-${household.id}`).on("postgres_changes", { event: "*", schema: "public", table: "notes", filter: `household_id=eq.${household.id}` }, () => void refreshNotes(household.id)).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [household?.id]);

  const visibleNotes = useMemo(() => notes.filter((note) => note.visibility === activeTab), [activeTab, notes]);

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setEditorOpen(true);
    setError(null);
  }

  function openEdit(note: Note) {
    setEditingId(note.id);
    setForm({ title: note.title, body: note.body, visibility: note.visibility });
    setEditorOpen(true);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!household || !form.title.trim()) { setError("El título de la nota es obligatorio."); return; }
    setSaving(true); setError(null);
    if (editingId) {
      const current = notes.find((note) => note.id === editingId);
      const { error: updateError } = await updateNote(editingId, { title: form.title, body: form.body });
      if (updateError) setError(translateNoteError(updateError.message));
      else {
        const visibilityError = current && current.visibility !== form.visibility ? (await setNoteVisibility(editingId, form.visibility)).error : null;
        if (visibilityError) setError(translateNoteError(visibilityError.message));
        else { setEditingId(null); setEditorOpen(false); await refreshNotes(household.id); setToast({ message: "Nota actualizada.", tone: "success" }); }
      }
    } else {
      const { error: createError } = await createNote(household.id, { title: form.title, body: form.body }, form.visibility);
      if (createError) setError(translateNoteError(createError.message));
      else { setForm(emptyForm()); setEditorOpen(false); await refreshNotes(household.id); setToast({ message: "Nota creada.", tone: "success" }); }
    }
    setSaving(false);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    const { error: deleteError } = await deleteNote(deleteTarget.id);
    if (deleteError) setError(translateNoteError(deleteError.message));
    else { setNotes((current) => current.filter((note) => note.id !== deleteTarget.id)); setToast({ message: "Nota eliminada.", tone: "success" }); }
    setDeleting(false);
    setDeleteTarget(null);
  }

  if (loading) return <><AppNav /><PageSkeleton label="Cargando notas…" /></>;

  return <><AppNav /><main className="shell page notes-page">
    <PageHeader eyebrow={household?.name ?? "Tu hogar"} title="Notas" description="Guarda recordatorios privados o compártelos con todo el hogar." action={<Button onClick={openCreate}><Plus size={18} aria-hidden="true" /> Nueva nota</Button>} />
    {error && <div className="form-error notes-error" role="alert">{error}</div>}
    <div className="notes-tabs" role="tablist" aria-label="Filtrar notas">
      <button type="button" role="tab" aria-selected={activeTab === "private"} className={activeTab === "private" ? "active" : ""} onClick={() => setActiveTab("private")}>Mías (privadas)</button>
      <button type="button" role="tab" aria-selected={activeTab === "shared"} className={activeTab === "shared" ? "active" : ""} onClick={() => setActiveTab("shared")}>Compartidas</button>
    </div>
    <section className="panel notes-panel">
      {visibleNotes.length === 0 ? <EmptyState icon={<StickyNote size={28} />} title={activeTab === "private" ? "No tienes notas privadas" : "No hay notas compartidas"} description={activeTab === "private" ? "Crea una nota para guardarla solo para ti." : "Comparte una nota para que la vea todo el hogar."} action={<Button variant="secondary" onClick={openCreate}><Plus size={16} /> Nueva nota</Button>} /> : <div className="notes-grid">{visibleNotes.map((note) => { const isAuthor = note.created_by === userId; return <article className="note-card" key={note.id}><header className="note-card-header"><span className={`note-visibility ${note.visibility}`}><span className="note-visibility-icon" aria-hidden="true">{note.visibility === "private" ? <Lock size={15} /> : <Users size={15} />}</span>{note.visibility === "private" ? "Privada" : "Compartida"}</span>{isAuthor && <div className="note-card-actions"><Button variant="ghost" className="icon-button" type="button" aria-label={`Editar ${note.title}`} onClick={() => openEdit(note)}><Pencil size={16} /></Button><Button variant="ghost" className="icon-button danger-icon" type="button" aria-label={`Borrar ${note.title}`} onClick={() => setDeleteTarget(note)}><Trash2 size={16} /></Button></div>}</header><h2>{note.title}</h2><p className="note-body">{note.body || "Sin contenido"}</p><footer><span>{note.visibility === "shared" ? `Por ${authorName(note)}` : "Solo tú"}</span><time dateTime={note.created_at}>{noteDateFormatter.format(new Date(note.created_at))}</time></footer></article>; })}</div>}
    </section>
    <Drawer open={editorOpen} title={editingId ? "Editar nota" : "Nueva nota"} onClose={() => { if (!saving) { setEditingId(null); setEditorOpen(false); setForm(emptyForm()); } }}><form className="form notes-form" onSubmit={handleSubmit}><div className="field"><label htmlFor="note-title">Título</label><input id="note-title" required maxLength={200} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="Ej. Ideas para el fin de semana" /></div><div className="field"><label htmlFor="note-body">Texto</label><textarea id="note-body" rows={8} value={form.body} onChange={(event) => setForm((current) => ({ ...current, body: event.target.value }))} placeholder="Escribe tu nota…" /></div><label className="notes-share-switch"><input type="checkbox" checked={form.visibility === "shared"} onChange={(event) => setForm((current) => ({ ...current, visibility: event.target.checked ? "shared" : "private" }))} /><span className="notes-switch-track" aria-hidden="true"><span /></span><span><strong>Compartir con el hogar</strong>{form.visibility === "shared" && <small>Todos los miembros del hogar podrán verla</small>}</span></label><div className="notes-form-actions"><Button variant="ghost" type="button" onClick={() => { setEditingId(null); setEditorOpen(false); setForm(emptyForm()); }} disabled={saving}>Cancelar</Button><Button type="submit" loading={saving}>{editingId ? "Guardar cambios" : "Guardar nota"}</Button></div></form></Drawer>
    <ConfirmDialog open={Boolean(deleteTarget)} title="Borrar nota" message={deleteTarget ? `¿Quieres borrar «${deleteTarget.title}»? Esta acción no se puede deshacer.` : ""} confirmLabel="Borrar" onClose={() => setDeleteTarget(null)} onConfirm={() => void handleDelete()} loading={deleting} />
    {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
  </main></>;
}
