import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { ingestEmails } from "@/lib/ingest/store";
import { bearer, hashToken } from "@/lib/tokens";
import { ingestSchema } from "@/lib/validation";

export const maxDuration = 60;

/** Recibe correos del banco desde el script de Gmail. El texto del correo no se guarda. */
export async function POST(req: Request) {
  try {
    const token = bearer(req);
    if (!token) return unauthorized();
    const connection = await db.ingestToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!connection) return unauthorized();

    const { messages } = await parseBody(req, ingestSchema);
    const result = await ingestEmails(connection.userId, messages);
    // Una sincronización llega en varios envíos seguidos: se suman
    const sameSync =
      Date.now() - (connection.lastUsedAt?.getTime() ?? 0) < 5 * 60_000;
    await db.ingestToken.updateMany({
      where: { tokenHash: connection.tokenHash },
      data: {
        lastUsedAt: new Date(),
        unreadable: sameSync
          ? { increment: result.unreadable }
          : result.unreadable,
      },
    });
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse("INGEST_EMAIL", e);
  }
}
