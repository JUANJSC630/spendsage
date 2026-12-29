import { getClarity } from "@/lib/clarity/load";
import { db } from "@/lib/db";
import { bucketOf, minWage, planMonth, type Bucket } from "@/lib/income";
import { isRecurringInMonth } from "@/lib/ingest/reconcile";
import {
  bogotaMonth,
  daysInMonth,
  monthKey,
  monthRange,
  parseMonthKey,
  today,
} from "@/lib/period";
import { daysUntil } from "@/lib/organize";
import { getSalaryMonth } from "@/lib/salary";
import { suggestBudgets } from "./budgets";
import { addMonths, describeDebt } from "./debts";
import { suggestRecurring } from "./recurring";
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
    connections,
    salary,
    budgetRows,
    goalRows,
    paymentRows,
    accounts,
    ruleCount,
    notes,
    history,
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
    db.ingestToken.findMany({
      where: { userId, lastUsedAt: { not: null } },
      select: { account: true, lastUsedAt: true, unreadable: true },
    }),
    getSalaryMonth(userId, now.year, now.month),
    db.budget.findMany({
      where: { userId, year: now.year, month: now.month },
    }),
    db.savingsGoal.findMany({ where: { userId } }),
    db.paymentItem.findMany({
      where: {
        userId,
        check: false,
        date: { lt: new Date(Date.now() + 35 * 86_400_000) },
      },
      include: {
        paymentSchedule: {
          select: {
            name: true,
            listPaymentSchedule: { select: { name: true } },
          },
        },
      },
      orderBy: { date: "asc" },
      take: 200,
    }),
    db.bankAccount.findMany({
      where: { userId },
      select: { name: true, balance: true },
    }),
    db.merchantRule.count({ where: { userId } }),
    db.advisorNote.findMany({
      where: { userId },
      select: { id: true, text: true },
      orderBy: { createdAt: "asc" },
    }),
    db.importedMovement.findMany({
      where: {
        userId,
        direction: "out",
        status: "imported",
        occurredAt: { gte: new Date(Date.now() - 200 * 86_400_000) },
      },
      select: {
        merchant: true,
        amount: true,
        occurredAt: true,
        transactionId: true,
      },
    }),
  ]);

  const clarity = await getClarity(userId, { suggest: false });
  const repeated = clarity.pairs.filter((p) => p.kind === "same");
  const linked = await db.transactions.findMany({
    where: {
      userId,
      id: { in: history.flatMap((m) => m.transactionId ?? []) },
    },
    select: { id: true, category: true },
  });
  const categoryOf = new Map(linked.map((t) => [t.id, t.category]));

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

  const currentMonth = months[months.length - 1];
  const budgets = budgetRows.map((b) => ({
    category: b.category,
    name: info.get(b.category)?.name ?? b.category,
    bucket: bucketOf(b.category, buckets),
    amount: Number(b.amount) || 0,
    spent:
      currentMonth.categories.find((c) => c.slug === b.category)?.amount ?? 0,
  }));
  const goals = goalRows.map((g) => ({
    name: g.name,
    target: Number(g.targetAmount) || 0,
    saved: Number(g.savedAmount) || 0,
    deadline: g.deadline,
    complete: g.isComplete,
  }));
  const payments = paymentRows.map((p) => ({
    description: p.description,
    list: `${p.paymentSchedule.listPaymentSchedule.name}, ${p.paymentSchedule.name}`,
    amount: Number(p.amount) || 0,
    days: daysUntil(p.date),
  }));
  const staleMailboxes = connections
    .filter(
      (c) => c.lastUsedAt && Date.now() - c.lastUsedAt.getTime() > 86_400_000,
    )
    .map((c) => c.account ?? "un correo conectado");
  const completeMonths = months
    .slice(0, -1)
    .filter((m) => m.categories.length > 0);

  return {
    notes,
    recurringSuggestions: suggestRecurring(
      history.map((m) => ({
        merchant: m.merchant,
        amount: Number(m.amount),
        occurredAt: m.occurredAt,
        category: categoryOf.get(m.transactionId ?? "") ?? null,
      })),
      recurring,
    ),
    budgets,
    goals,
    payments,
    accounts,
    ruleCount,
    mailboxes: connections,
    usdReceived: salary.usdReceived,
    rate: salary.rate,
    budgetSuggestions: suggestBudgets({
      months: completeMonths,
      existing: budgets,
      recurring: activeRecurring,
      funLimit: plan?.fun ?? null,
    }),
    months,
    debts: debtViews,
    plan,
    recurring: activeRecurring,
    clarity,
    diagnosis: diagnose({
      repeated: {
        count: repeated.length,
        amount: repeated.reduce((sum, p) => sum + p.other.amount, 0),
      },
      months,
      debts: debtViews,
      plan,
      recurring: activeRecurring,
      recurringFixed: salary.fixedRecurring,
      connected: connections.length > 0 || transactions.length > 0,
      budgets,
      goals,
      payments,
      staleMailboxes,
      monthProgress: now.day / daysInMonth(now.year, now.month),
    }),
  };
}

export type AdvisorData = Awaited<ReturnType<typeof getAdvisorData>>;
