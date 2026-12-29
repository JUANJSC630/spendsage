import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { absorb, lockUser, reconcile } from "@/lib/ingest/store";
import { isGenericMerchant } from "@/lib/ingest/parse";
import { movementName } from "@/lib/ingest/reconcile";

const isLive = (status: string) =>
  status === "pending" || status === "imported";

/**
 * Una punta de un traslado confirmado. Su transacción se quita para que no sume
 * en ningún total, aunque la haya escrito la persona: su nombre y su categoría
 * pasan al movimiento, que la vuelve a crear si después lo clasifica.
 */
async function markTransfer(
  tx: Prisma.TransactionClient,
  userId: string,
  movement: { id: string; transactionId: string | null },
  pairId: string,
) {
  const linked = movement.transactionId
    ? await tx.transactions.findFirst({
        where: { id: movement.transactionId, userId },
      })
    : null;
  if (linked) {
    await tx.receipt.updateMany({
      where: { userId, transactionId: linked.id },
      data: { transactionId: null, movementId: movement.id },
    });
    await tx.transactions.delete({ where: { id: linked.id } });
  }
  await tx.importedMovement.update({
    where: { id: movement.id },
    data: {
      status: "transfer",
      transactionId: null,
      pairId,
      ...(linked && !linked.externalId?.startsWith("mov:")
        ? { note: linked.description.slice(0, 200), category: linked.category }
        : {}),
    },
  });
}

/** Respuesta de la persona a un posible repetido. false si no son suyos. */
export async function answerPair(
  userId: string,
  action: "merge" | "transfer" | "different",
  keepId: string,
  otherId: string,
) {
  if (keepId === otherId) return false;
  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      const where = { userId, id: { in: [keepId, otherId] } };
      const movements = await tx.importedMovement.findMany({ where });
      const transactions = await tx.transactions.findMany({ where });
      if (movements.length + transactions.length !== 2) return false;

      if (action === "different") {
        const data = { notSame: { push: otherId } };
        const owned = { id: keepId, userId };
        await tx.importedMovement.updateMany({ where: owned, data });
        await tx.transactions.updateMany({ where: owned, data });
        return true;
      }
      if (movements.some((m) => !isLive(m.status))) return false;
      if (action === "transfer") {
        if (movements.length !== 2) return false;
        const [a, b] = movements;
        await markTransfer(tx, userId, a, b.id);
        await markTransfer(tx, userId, b, a.id);
        return true;
      }

      const income = new Set(
        (
          await tx.category.findMany({
            where: { OR: [{ userId }, { isDefault: true }], type: "income" },
            select: { slug: true },
          })
        ).map((c) => c.slug),
      );
      // Una entrada y una salida nunca son el mismo registro
      const directions = new Set([
        ...movements.map((m) => m.direction),
        ...transactions.map((t) => (income.has(t.category) ? "in" : "out")),
      ]);
      if (directions.size !== 1) return false;
      // Una transacción que ya es de un movimiento se une por ese movimiento
      const taken = await tx.importedMovement.count({
        where: { userId, transactionId: { in: transactions.map((t) => t.id) } },
      });
      if (taken) return false;

      const keep = movements.find((m) => m.id === keepId);
      const other = movements.find((m) => m.id === otherId);
      if (keep && other) {
        // Lo que dice el banco nunca se cambia por lo de una lista
        const [stay, drop] =
          keep.fileKind === "list" && other.fileKind !== "list"
            ? [other, keep]
            : [keep, other];
        await absorb(tx, userId, stay, { movement: drop });
        await tx.importedMovement.update({
          where: { id: drop.id },
          data: { status: "duplicate", pairId: stay.id },
        });
      } else if (movements.length)
        await absorb(tx, userId, movements[0], {
          transactionId: transactions[0].id,
        });
      else {
        await tx.receipt.updateMany({
          where: { userId, transactionId: otherId },
          data: { transactionId: keepId },
        });
        await tx.transactions.delete({ where: { id: otherId } });
      }
      await reconcile(tx, userId);
      return true;
    },
    { timeout: 30_000 },
  );
}

/** "No era repetido": vuelve a contar y no se vuelve a descartar con el mismo. */
export async function restoreMovement(userId: string, id: string) {
  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      const movement = await tx.importedMovement.findFirst({
        where: { id, userId, status: "duplicate" },
      });
      if (!movement) return false;
      await tx.importedMovement.update({
        where: { id },
        data: {
          status: "pending",
          pairId: null,
          ...(movement.pairId ? { notSame: { push: movement.pairId } } : {}),
        },
      });
      await tx.importedMovement.updateMany({
        where: { userId, pairId: id },
        data: { pairId: null },
      });
      await reconcile(tx, userId);
      return true;
    },
    { timeout: 30_000 },
  );
}

/** Nombre que la persona le pone a un pago que el banco no identificó. */
export async function renameMovement(userId: string, id: string, name: string) {
  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      const movement = await tx.importedMovement.findFirst({
        where: { id, userId, status: { not: "duplicate" } },
      });
      if (!movement) return false;
      await tx.importedMovement.update({ where: { id }, data: { note: name } });
      if (movement.transactionId)
        await tx.transactions.updateMany({
          where: { id: movement.transactionId, userId },
          data: { description: name },
        });
      await reconcile(tx, userId);
      return true;
    },
    { timeout: 30_000 },
  );
}

/** Movimientos pendientes agrupados para que la IA proponga su categoría. */
export async function pendingGroups(userId: string) {
  const rows = await db.importedMovement.findMany({
    where: { userId, status: "pending" },
    orderBy: { occurredAt: "desc" },
    take: 300,
  });
  const groups = new Map<
    string,
    {
      ids: string[];
      name: string;
      kind: string;
      direction: string;
      amounts: number[];
    }
  >();
  for (const m of rows) {
    const name = movementName(m);
    // Sin nombre no hay nada que la IA pueda reconocer: adivinar confunde
    if (isGenericMerchant(name)) continue;
    const key = `${m.direction}|${name}`;
    const group = groups.get(key) ?? {
      ids: [],
      name,
      kind: m.kind,
      direction: m.direction,
      amounts: [],
    };
    group.ids.push(m.id);
    group.amounts.push(Number(m.amount));
    groups.set(key, group);
  }
  return Array.from(groups.values()).slice(0, 60);
}
