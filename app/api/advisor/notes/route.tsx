import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { saveNote } from "@/lib/advisor/notes";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { advisorNoteSchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { text } = await parseBody(req, advisorNoteSchema);
    if (!(await saveNote(userId, text)))
      return NextResponse.json({ error: "limit" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse("ADVISOR_NOTE_POST", e);
  }
}
