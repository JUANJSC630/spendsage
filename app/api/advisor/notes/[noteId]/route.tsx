import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";

export async function DELETE(
  _req: Request,
  { params }: { params: { noteId: string } },
) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { count } = await db.advisorNote.deleteMany({
      where: { id: params.noteId, userId },
    });
    if (!count) return new NextResponse("Not Found", { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return errorResponse("ADVISOR_NOTE_DELETE", e);
  }
}
