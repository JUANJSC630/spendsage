import { db } from "@/lib/db";
import { bucketOf, minWage, planMonth, type Bucket } from "@/lib/income";
import { isRecurringInMonth } from "@/lib/ingest/reconcile";
import {
  bogotaMonth,
  monthKey,
  monthRange,
  parseMonthKey,
  today,
} from "@/lib/period";
import { getSalaryMonth } from "@/lib/salary";
import { addMonths, describeDebt } from "./debts";
import { diagnose, type MonthData } from "./diagnose";

const MONTHS_BACK = 3;
const CASH = "efectivo_retirado";

/** Reúne los datos de la persona y los diagnostica. */
export async function getAdvisorData(userId: string) {
  const now = today();
  const current = monthKey(now.year, now.month);
  const keys = Array.from({ length: MONTHS_BACK + 1 }, (_, i) =>
    addMonths(current, i - MONTHS_BACK),
  );
  const first = parseMonthKey(keys[0]);
  const { start } = monthRange(first.year, first.month);

  const [
    transactions,
    pending,
    categories,
    recurring,
    debts,
    connected,
    salary,
  ] = await Promise.all([
    db.transactions.findMany({
      where: { userId, date: { gte: start } },
      select: { amount: true, category: true, date: true },
    }),
    db.importedMovement.findMany({
      where: {
        userId,
        status: "pending",
        occurredAt: { gte: start },
      },
    }),
    db.category.findMany({
      where: { OR: [{ userId }, { isDefault: true }] },
      select: { slug: true, name: true, type: true },
    }),
    db.recurringTransaction.findMany({ where: { userId } }),
    db.debt.findMany({
      where: { userId },
      orderBy: { purchasedAt: "desc" },
      take: 100,
    }),
    db.ingestToken.count({ where: { userId, lastUsedAt: { not: null } } }),
    getSalaryMonth(userId, now.year, now.month),
  ]);

  const info = new Map(categories.map((c) => [c.slug, c]));
  const buckets: Record<string, Bucket> = salary.profile.buckets;

  const months: MonthData[] = keys.map((key) => ({
    key,
    income: 0,
    spending: 0,
    categories: [],
    unknown: { count: 0, amount: 0 },
    unknownIn: 0,
    cash: 0,
  }));
  const byKey = new Map(months.map((m) => [m.key, m]));

  for (const t of transactions) {
    const month = byKey.get(bogotaMonth(t.date));
    if (!month) continue;
    const amount = Number(t.amount) || 0;
    const category = info.get(t.category);
    if (category?.type === "income") {
      month.income += amount;
      continue;
    }
    month.spending += amount;
    if (t.category === CASH) month.cash += amount;
    const row = month.categories.find((c) => c.slug === t.category);
    if (row) row.amount += amount;
    else
      month.categories.push({
        slug: t.category,
        name: category?.name ?? t.category,
        bucket: bucketOf(t.category, buckets),
        amount,
      });
  }
  for (const m of pending) {
    const month = byKey.get(bogotaMonth(m.occurredAt));
    if (!month) continue;
    if (m.direction === "in") {
      month.unknownIn += Number(m.amount);
      continue;
    }
    month.unknown.count++;
    month.unknown.amount += Number(m.amount);
    if (/^Retiro/i.test(m.kind)) month.cash += Number(m.amount);
  }
  for (const m of months) m.categories.sort((a, b) => b.amount - a.amount);

  const debtViews = debts.map((d) =>
    describeDebt(
      {
        ...d,
        principal: Number(d.principal),
        total: Number(d.total),
        ratePct: d.ratePct === null ? null : Number(d.ratePct),
      },
      current,
    ),
  );

  // Un mes de 4 pagos es el caso prudente para decidir qué cabe
  const plan =
    salary.rate && salary.profile.usdPerPayment > 0
      ? planMonth(
          { ...salary.profile, spreadPct: salary.spread.pct },
          salary.rate.value,
          4,
          minWage(now.year).value,
        )
      : null;

  const activeRecurring = recurring
    .filter(
      (r) =>
        isRecurringInMonth(r, current) &&
        info.get(r.category)?.type !== "income",
    )
    .map((r) => ({
      description: r.description,
      amount: Number(r.amount) || 0,
      category: r.category,
    }));

  return {
    months,
    debts: debtViews,
    plan,
    recurring: activeRecurring,
    diagnosis: diagnose({
      months,
      debts: debtViews,
      plan,
      recurring: activeRecurring,
      recurringFixed: salary.fixedRecurring,
      connected: connected > 0 || transactions.length > 0,
    }),
  };
}

export type AdvisorData = Awaited<ReturnType<typeof getAdvisorData>>;
