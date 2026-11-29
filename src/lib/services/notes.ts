import { createClient } from "@/lib/supabase/browser";

export type NoteVisibility = "private" | "shared";

export type Note = {
  id: string;
  household_id: string;
  title: string;
  body: string;
  visibility: NoteVisibility;
  created_by: string;
  created_at: string;
  updated_at: string;
  profiles?: { display_name: string | null } | { display_name: string | null }[] | null;
};

export type NoteInput = {
  title: string;
  body: string;
};

const noteSelect = "id, household_id, title, body, visibility, created_by, created_at, updated_at, profiles:created_by(display_name)";

export function listNotes(householdId: string) {
  return createClient()
    .from("notes")
    .select(noteSelect)
    .eq("household_id", householdId)
    .order("updated_at", { ascending: false });
}

export function createNote(householdId: string, input: NoteInput, visibility: NoteVisibility = "private") {
  return createClient()
    .from("notes")
    .insert({ household_id: householdId, title: input.title.trim(), body: input.body.trim(), visibility })
    .select(noteSelect)
    .single();
}

export function updateNote(noteId: string, input: NoteInput) {
  return createClient()
    .from("notes")
    .update({ title: input.title.trim(), body: input.body.trim() })
    .eq("id", noteId)
    .select(noteSelect)
    .single();
}

export function deleteNote(noteId: string) {
  return createClient().from("notes").delete().eq("id", noteId);
}

export function setNoteVisibility(noteId: string, visibility: NoteVisibility) {
  return createClient()
    .from("notes")
    .update({ visibility })
    .eq("id", noteId)
    .select(noteSelect)
    .single();
}

export function translateNoteError(message: string) {
  const normalized = message.toLowerCase();
  if (normalized.includes("permission") || normalized.includes("policy") || normalized.includes("rls")) return "No tienes permiso para modificar esta nota.";
  if (normalized.includes("violates") && normalized.includes("check")) return "Revisa el título y el contenido de la nota.";
  return "No se ha podido guardar la nota. Inténtalo de nuevo.";
}
