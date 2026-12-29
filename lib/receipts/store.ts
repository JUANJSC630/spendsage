import { db } from "@/lib/db";
import { matchReceipt, type Target } from "./match";

const DAY = 86_400_000;

/** Facturas de la persona con el pago que les corresponde hoy. */
export async function listReceipts(userId: string) {
  const receipts = await db.receipt.findMany({
    where: { userId },
    orderBy: { paidAt: "desc" },
    // Sin el contenido: puede pesar varios megas
    select: {
      id: true,
      name: true,
      store: true,
      amount: true,
      paidAt: true,
      movementId: true,
      transactionId: true,
      unlinked: true,
    },
    take: 300,
  });
  if (!receipts.length) return [];

  const times = receipts.map((r) => r.paidAt.getTime());
  const range = {
    gte: new Date(Math.min(...times) - 32 * DAY),
    lte: new Date(Math.max(...times) + 32 * DAY),
  };
  const [movements, transactions, categories] = await Promise.all([
    db.importedMovement.findMany({
      where: {
        userId,
        OR: [
          { occurredAt: range },
          { id: { in: receipts.flatMap((r) => r.movementId ?? []) } },
        ],
      },
    }),
    db.transactions.findMany({
      where: {
        userId,
        OR: [
          { date: range },
          { id: { in: receipts.flatMap((r) => r.transactionId ?? []) } },
        ],
      },
    }),
    db.category.findMany({
      where: { OR: [{ userId }, { isDefault: true }], type: "income" },
      select: { slug: true },
    }),
  ]);
  const income = new Set(categories.map((c) => c.slug));
  const byId = new Map(movements.map((m) => [m.id, m]));
  const ofTransaction = new Map(
    movements.flatMap((m) =>
      m.transactionId ? [[m.transactionId, m.id] as const] : [],
    ),
  );
  const names = new Map(transactions.map((t) => [t.id, t.description]));
  /** El aviso elegido pudo quedar unido a otro después. */
  const current = (id: string | null) => {
    let movement = byId.get(id ?? "");
    for (let i = 0; i < 5 && movement?.status === "duplicate"; i++)
      movement = byId.get(movement.pairId ?? "");
    return movement?.id ?? null;
  };

  const targets: Target[] = [
    ...movements
      .filter(
        (m) =>
          m.direction === "out" &&
          (m.status === "pending" || m.status === "imported"),
      )
      .map((m) => ({
        type: "movement" as const,
        id: m.id,
        description:
          names.get(m.transactionId ?? "") ?? (m.note || m.merchant || m.kind),
        amount: Number(m.amount),
        date: m.occurredAt,
      })),
    ...transactions
      .filter((t) => !ofTransaction.has(t.id) && !income.has(t.category))
      .map((t) => ({
        type: "transaction" as const,
        id: t.id,
        description: t.description,
        amount: Number(t.amount),
        date: t.date,
      })),
  ];
  return receipts.map((r) => ({
    id: r.id,
    name: r.name,
    store: r.store,
    amount: Number(r.amount),
    paidAt: r.paidAt,
    ...matchReceipt(
      {
        amount: Number(r.amount),
        paidAt: r.paidAt,
        unlinked: r.unlinked,
        movementId:
          current(r.movementId) ??
          ofTransaction.get(r.transactionId ?? "") ??
          null,
        transactionId: r.transactionId,
      },
      targets,
    ),
  }));
}
