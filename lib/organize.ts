import type { Prisma } from "@prisma/client";
import { bogotaDay, monthKey, parseMonthKey, today } from "@/lib/period";
import { addMonths } from "@/lib/advisor/debts";

type Client = Prisma.TransactionClient;
const DAY = 86_400_000;

/**
 * Marca como hechos los pagos programados que el banco confirmó.
 * Solo si hay un único pago y un único movimiento posibles. Si la persona lo
 * desmarca, no se vuelve a marcar.
 */
export async function settlePaymentItems(tx: Client, userId: string) {
  const since = new Date(Date.now() - 60 * DAY);
  const [items, taken] = await Promise.all([
    tx.paymentItem.findMany({
      where: { userId, check: false, movementId: null, date: { gte: since } },
    }),
    tx.paymentItem.findMany({
      where: { userId, movementId: { not: null } },
      select: { movementId: true },
    }),
  ]);
  if (!items.length) return 0;
  const used = new Set(taken.map((t) => t.movementId));
  const movements = (
    await tx.importedMovement.findMany({
      where: {
        userId,
        direction: "out",
        status: { in: ["pending", "imported"] },
        occurredAt: { gte: new Date(since.getTime() - 5 * DAY) },
      },
    })
  ).filter((m) => !used.has(m.id));

  const fits = (
    item: (typeof items)[number],
    movement: (typeof movements)[number],
  ) =>
    Math.abs(Number(item.amount) - Number(movement.amount)) < 0.01 &&
    Math.abs(item.date.getTime() - movement.occurredAt.getTime()) <= 5 * DAY;

  let count = 0;
  for (const item of items) {
    const options = movements.filter((m) => fits(item, m));
    if (options.length !== 1) continue;
    if (items.filter((other) => fits(other, options[0])).length !== 1) continue;
    await tx.paymentItem.update({
      where: { id: item.id },
      data: { check: true, movementId: options[0].id },
    });
    count++;
  }
  return count;
}

/**
 * Al empezar el mes copia los presupuestos del anterior, una sola vez.
 * Si la persona los borra, no vuelven a aparecer.
 */
export async function carryBudgets(tx: Client, userId: string) {
  const { year, month } = today();
  const key = monthKey(year, month);
  const { count } = await tx.incomeProfile.updateMany({
    where: {
      userId,
      OR: [{ budgetsMonth: null }, { budgetsMonth: { lt: key } }],
    },
    data: { budgetsMonth: key },
  });
  if (!count) return 0;
  const previous = parseMonthKey(addMonths(key, -1));
  const budgets = await tx.budget.findMany({
    where: { userId, year: previous.year, month: previous.month },
  });
  const created = await tx.budget.createMany({
    data: budgets.map((b) => ({
      userId,
      category: b.category,
      amount: b.amount,
      period: b.period,
      year,
      month,
    })),
    skipDuplicates: true,
  });
  return created.count;
}

/** Días completos entre hoy y una fecha, en Colombia. Negativo si ya pasó. */
export const daysUntil = (date: Date, now = new Date()) =>
  Math.round((Date.parse(bogotaDay(date)) - Date.parse(bogotaDay(now))) / DAY);
