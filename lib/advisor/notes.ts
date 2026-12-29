import { db } from "@/lib/db";

const MAX_NOTES = 50;

/** Guarda un dato que contó la persona. Devuelve false si ya no caben más. */
export async function saveNote(userId: string, text: string) {
  const clean = text.trim().slice(0, 300);
  if (!clean) return false;
  const notes = await db.advisorNote.findMany({ where: { userId } });
  if (notes.some((n) => n.text.toLowerCase() === clean.toLowerCase()))
    return true;
  if (notes.length >= MAX_NOTES) return false;
  await db.advisorNote.create({ data: { userId, text: clean } });
  return true;
}
