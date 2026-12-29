import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { ingestEmails } from "@/lib/ingest/store";
import { ingestQuery } from "@/lib/gmail-script";
import { runUserTasks } from "@/lib/user-tasks";
import { bearer, hashToken } from "@/lib/tokens";
import { ingestSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Qué correos buscar. Así el script no se reinstala al agregar un remitente. */
export async function GET(req: Request) {
  try {
    const token = bearer(req);
    const connection =
      token &&
      (await db.ingestToken.findUnique({
        where: { tokenHash: hashToken(token) },
      }));
    if (!connection) return unauthorized();
    return NextResponse.json({ query: ingestQuery() });
  } catch (e) {
    return errorResponse("INGEST_CONFIG", e);
  }
}

/** Recibe correos del banco desde el script de Gmail. El texto del correo no se guarda. */
export async function POST(req: Request) {
  try {
    const token = bearer(req);
    if (!token) return unauthorized();
    const connection = await db.ingestToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!connection) return unauthorized();

    const { messages, last, account } = await parseBody(req, ingestSchema);
    const result = await ingestEmails(
      connection.userId,
      connection.id,
      messages,
    );
    // Una sincronización llega en varios envíos seguidos: se suman
    const sameSync =
      Date.now() - (connection.lastUsedAt?.getTime() ?? 0) < 5 * 60_000;
    await db.ingestToken.updateMany({
      where: { tokenHash: connection.tokenHash },
      data: {
        lastUsedAt: new Date(),
        ...(account ? { account } : {}),
        unreadable: sameSync
          ? { increment: result.unreadable }
          : result.unreadable,
      },
    });
    const { origin } = new URL(req.url);
    const report = await runUserTasks(
      connection.userId,
      last ? { origin } : null,
    );
    return NextResponse.json({ ...result, report });
  } catch (e) {
    return errorResponse("INGEST_EMAIL", e);
  }
}
