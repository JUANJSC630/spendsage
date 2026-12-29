import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { isGenericMerchant } from "@/lib/ingest/parse";
import { movementName } from "@/lib/ingest/reconcile";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    const since = new Date(Date.now() - 90 * 86_400_000);
    const [rows, connections] = await Promise.all([
      db.importedMovement.findMany({
        where: {
          userId,
          status: { not: "duplicate" },
          OR: [{ status: "pending" }, { occurredAt: { gte: since } }],
        },
        orderBy: { occurredAt: "desc" },
        take: 500,
      }),
      db.ingestToken.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const linked = await db.transactions.findMany({
      where: {
        userId,
        id: { in: rows.flatMap((r) => r.transactionId ?? []) },
      },
      select: { id: true, category: true },
    });
    const categoryOf = new Map(linked.map((t) => [t.id, t.category]));

    return NextResponse.json({
      movements: rows.map((r) => ({
        id: r.id,
        source: r.source,
        direction: r.direction,
        amount: Number(r.amount),
        kind: r.kind,
        merchant: r.merchant,
        note: r.note,
        remembers: r.direction === "out" && !isGenericMerchant(movementName(r)),
        occurredAt: r.occurredAt,
        status: r.status,
        fromFile: !!r.fileId,
        category: r.transactionId
          ? (categoryOf.get(r.transactionId) ?? null)
          : null,
      })),
      connections: connections.map((c) => ({
        id: c.id,
        account: c.account,
        createdAt: c.createdAt,
        lastUsedAt: c.lastUsedAt,
        unreadable: c.unreadable,
      })),
    });
  } catch (e) {
    return errorResponse("MOVEMENTS_GET", e);
  }
}
