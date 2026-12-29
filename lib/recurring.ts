import type { Prisma } from "@prisma/client";
import { daysInMonth, fromBogota, monthKey } from "@/lib/period";
import { isRecurringInMonth } from "@/lib/ingest/reconcile";

type Client = Prisma.TransactionClient;

export const recurringExternalId = (id: string, month: string) =>
  `rec:${id}:${month}`;

/**
 * Registra los recurrentes de un mes. Se puede repetir sin duplicar:
 * cada recurrente y mes tiene una clave única en la base de datos.
 */
export async function applyRecurring(
  client: Client,
  options: {
    userId: string;
    year: number;
    month: number;
    recurringId?: string;
    /** Solo los que vencen hasta este día. */
    untilDay?: number;
  },
) {
  const { userId, year, month, recurringId, untilDay } = options;
  const key = monthKey(year, month);
  const last = daysInMonth(year, month);

  const rows = await client.recurringTransaction.findMany({
    where: {
      userId,
      isActive: true,
      ...(recurringId ? { id: recurringId } : {}),
    },
  });
  const due = rows
    .map((r) => ({ ...r, day: Math.min(r.dayOfMonth, last) }))
    .filter(
      (r) =>
        isRecurringInMonth(r, key) &&
        r.lastAppliedMonth !== key &&
        (untilDay === undefined || r.day <= untilDay),
    );
  if (!due.length) return 0;

  const { count } = await client.transactions.createMany({
    data: due.map((r) => ({
      userId,
      externalId: recurringExternalId(r.id, key),
      description: r.description,
      amount: r.amount,
      category: r.category,
      date: fromBogota(year, month, r.day),
    })),
    skipDuplicates: true,
  });

  // Aplicar un mes viejo no debe borrar el registro del más reciente
  await client.recurringTransaction.updateMany({
    where: {
      userId,
      id: { in: due.map((r) => r.id) },
      OR: [{ lastAppliedMonth: null }, { lastAppliedMonth: { lt: key } }],
    },
    data: { lastAppliedAt: new Date(), lastAppliedMonth: key },
  });
  return count;
}
