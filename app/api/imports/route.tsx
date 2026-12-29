import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { importRows } from "@/lib/imports/store";
import { importSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const files = await db.fileImport.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const rows = await db.importedMovement.groupBy({
      by: ["fileId", "status"],
      where: { userId, fileId: { in: files.map((f) => f.id) } },
      _count: { _all: true },
      _min: { occurredAt: true },
      _max: { occurredAt: true },
    });
    return NextResponse.json(
      files.map((file) => {
        const own = rows.filter((r) => r.fileId === file.id);
        const count = (...status: string[]) =>
          own
            .filter((r) => status.includes(r.status))
            .reduce((sum, r) => sum + r._count._all, 0);
        const times = own.flatMap((r) => [
          r._min.occurredAt?.getTime() ?? 0,
          r._max.occurredAt?.getTime() ?? 0,
        ]);
        return {
          id: file.id,
          name: file.name,
          kind: file.kind,
          bank: file.bank,
          createdAt: file.createdAt,
          from: times.length ? new Date(Math.min(...times)) : null,
          to: times.length ? new Date(Math.max(...times)) : null,
          pending: count("pending"),
          done: count("imported", "transfer", "ignored"),
          known: count("duplicate"),
        };
      }),
    );
  } catch (e) {
    return errorResponse("IMPORTS_GET", e);
  }
}

/** Guarda una parte del archivo. La primera crea el registro y devuelve su id. */
export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { rows, ...file } = await parseBody(req, importSchema);
    const result = await importRows(userId, file, rows);
    if (!result) return new NextResponse("Not Found", { status: 404 });
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse("IMPORTS_POST", e);
  }
}
