import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { isGenericMerchant } from "@/lib/ingest/parse";
import { movementName } from "@/lib/ingest/reconcile";
import { findSimilar } from "@/lib/ingest/similar";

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

    // Lo que la persona anotó y podría ser un pago del banco con otro valor
    const [typed, income] = await Promise.all([
      db.transactions.findMany({
        where: { userId, externalId: null, date: { gte: since } },
        orderBy: { date: "desc" },
        take: 300,
      }),
      db.category.findMany({
        where: { OR: [{ userId }, { isDefault: true }], type: "income" },
        select: { slug: true },
      }),
    ]);
    const incomeSlugs = new Set(income.map((c) => c.slug));
    const entries = rows
      .filter((r) => r.status === "pending" || r.status === "imported")
      .map((r) => ({
        id: r.id,
        list: r.fileKind === "list",
        description: r.note || r.merchant || r.kind,
        amount: Number(r.amount),
        date: r.occurredAt,
        direction: r.direction === "in" ? ("in" as const) : ("out" as const),
        notSame: r.notSame,
      }));
    const similar = findSimilar(
      entries.filter((e) => !e.list),
      [
        ...entries.filter((e) => e.list),
        ...typed.map((t) => ({
          id: t.id,
          description: t.description,
          amount: Number(t.amount),
          date: t.date,
          direction: incomeSlugs.has(t.category)
            ? ("in" as const)
            : ("out" as const),
        })),
      ],
    ).map(({ bank, own }) => ({
      bank: {
        id: bank.id,
        description: bank.description,
        amount: bank.amount,
        date: bank.date,
      },
      own: {
        id: own.id,
        description: own.description,
        amount: own.amount,
        date: own.date,
      },
    }));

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
      similar,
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
