import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { recurringImportSchema } from "@/lib/validation";

/** Carga varios recurrentes. Si ya hay uno con la misma descripción, lo actualiza. */
export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    const { items } = await parseBody(req, recurringImportSchema);
    const result = await db.$transaction(async (tx) => {
      const existing = await tx.recurringTransaction.findMany({
        where: { userId },
        select: { id: true, description: true },
      });
      const ids = new Map(
        existing.map((r) => [r.description.toLowerCase(), r.id]),
      );
      let created = 0;
      let updated = 0;
      for (const item of items) {
        const key = item.description.toLowerCase();
        const id = ids.get(key);
        if (id) {
          await tx.recurringTransaction.update({ where: { id }, data: item });
          updated++;
        } else {
          const row = await tx.recurringTransaction.create({
            data: { ...item, userId },
          });
          ids.set(key, row.id);
          created++;
        }
      }
      return { created, updated };
    });
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse("RECURRING_IMPORT", e);
  }
}
