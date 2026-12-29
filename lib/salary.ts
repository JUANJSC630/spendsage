import { db } from "@/lib/db";
import {
  bucketOf,
  calibrateSpread,
  minWage,
  planMonth,
  type Bucket,
} from "@/lib/income";
import { isRecurringInMonth } from "@/lib/ingest/reconcile";
import { bogotaDay, countWeekday, monthKey, monthRange } from "@/lib/period";
import { getRates, rateOn } from "@/lib/trm";

export const DEFAULT_PROFILE = {
  usdPerPayment: 0,
  payWeekday: 5,
  spreadPct: 5,
  autoSpread: true,
  fixedFee: 3500,
  pilaEnabled: true,
  pilaRate: 28.5,
  fixedPct: 70,
  funPct: 20,
  investPct: 10,
  autoApplyRecurring: true,
  buckets: {} as Record<string, Bucket>,
};

export type SalaryProfile = typeof DEFAULT_PROFILE;

async function getProfile(userId: string): Promise<SalaryProfile | null> {
  const row = await db.incomeProfile.findUnique({ where: { userId } });
  if (!row) return null;
  return {
    usdPerPayment: Number(row.usdPerPayment),
    payWeekday: row.payWeekday,
    spreadPct: Number(row.spreadPct),
    autoSpread: row.autoSpread,
    fixedFee: Number(row.fixedFee),
    pilaEnabled: row.pilaEnabled,
    pilaRate: Number(row.pilaRate),
    fixedPct: Number(row.fixedPct),
    funPct: Number(row.funPct),
    investPct: Number(row.investPct),
    autoApplyRecurring: row.autoApplyRecurring,
    buckets: row.buckets as Record<string, Bucket>,
  };
}

/** Plan del mes en dólares y pesos, comparado con lo que de verdad pasó. */
export async function getSalaryMonth(
  userId: string,
  year: number,
  month: number,
) {
  const { start, end } = monthRange(year, month);
  const key = monthKey(year, month);
  const [saved, { rates, current, stale }] = await Promise.all([
    getProfile(userId),
    getRates(),
  ]);
  const profile = saved ?? DEFAULT_PROFILE;

  const [transactions, categories, recurring, events] = await Promise.all([
    db.transactions.findMany({
      where: { userId, date: { gte: start, lt: end } },
      select: { amount: true, category: true, verified: true },
    }),
    db.category.findMany({
      where: { OR: [{ userId }, { isDefault: true }] },
      select: { slug: true, name: true, type: true },
    }),
    db.recurringTransaction.findMany({ where: { userId } }),
    db.usdEvent.findMany({
      where: {
        userId,
        occurredAt: { gte: new Date(Date.now() - 180 * 86_400_000) },
      },
    }),
  ]);

  const usdEvents = events.map((e) => ({ ...e, amount: Number(e.amount) }));
  const calibration = calibrateSpread(
    usdEvents,
    (date) => rateOn(rates, bogotaDay(date))?.value,
    profile.fixedFee,
  );
  const spreadPct =
    profile.autoSpread && calibration
      ? calibration.spreadPct
      : profile.spreadPct;

  // Un mes pasado se calcula con la TRM con la que cerró, no con la de hoy
  const closing = bogotaDay(new Date(end.getTime() - 1));
  const rate =
    closing < bogotaDay(new Date())
      ? (rateOn(rates, closing) ?? current)
      : current;
  const wage = minWage(year);
  const payments = countWeekday(year, month, profile.payWeekday);
  const plan = rate
    ? planMonth({ ...profile, spreadPct }, rate.value, payments, wage.value)
    : null;

  const incomeSlugs = new Set(
    categories.filter((c) => c.type === "income").map((c) => c.slug),
  );
  const isIncome = (slug: string) => incomeSlugs.has(slug);

  const actual = {
    income: 0,
    fixed: 0,
    fun: 0,
    invest: 0,
    none: 0,
    verified: 0,
    count: transactions.length,
  };
  for (const t of transactions) {
    const amount = Number(t.amount) || 0;
    if (t.verified) actual.verified++;
    if (isIncome(t.category)) actual.income += amount;
    else actual[bucketOf(t.category, profile.buckets)] += amount;
  }

  const inMonth = usdEvents.filter(
    (e) => e.kind === "payment" && e.occurredAt >= start && e.occurredAt < end,
  );
  const fixedRecurring = recurring
    .filter(
      (r) =>
        isRecurringInMonth(r, key) &&
        !isIncome(r.category) &&
        bucketOf(r.category, profile.buckets) === "fixed",
    )
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  return {
    month: key,
    configured: !!saved,
    profile,
    rate: rate ? { ...rate, stale } : null,
    minWage: wage,
    spread: { pct: spreadPct, samples: calibration?.samples ?? 0 },
    plan,
    actual,
    usdReceived: {
      count: inMonth.length,
      total: inMonth.reduce((sum, e) => sum + e.amount, 0),
    },
    fixedRecurring,
    categories: Array.from(
      new Map(
        categories
          .filter((c) => c.type !== "income")
          .map((c) => [
            c.slug,
            {
              slug: c.slug,
              name: c.name,
              bucket: bucketOf(c.slug, profile.buckets),
            },
          ]),
      ).values(),
    ),
  };
}

export type SalaryMonth = Awaited<ReturnType<typeof getSalaryMonth>>;
