import { bogotaMonth, monthKey, parseMonthKey } from "@/lib/period";

export interface DebtInput {
  id: string;
  lender: string;
  store: string;
  kind: string;
  principal: number;
  total: number;
  installments: number;
  ratePct: number | null;
  firstDue: Date;
  purchasedAt: Date;
  closedAt: Date | null;
}

export const addMonths = (key: string, offset: number) => {
  const { year, month } = parseMonthKey(key);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return monthKey(date.getUTCFullYear(), date.getUTCMonth() + 1);
};

/** Cuota, meses que faltan y costo de una compra a cuotas. */
export function describeDebt(debt: DebtInput, month: string) {
  const first = bogotaMonth(debt.firstDue);
  const last = addMonths(first, debt.installments - 1);
  const active = !debt.closedAt && month <= last;
  const start = first > month ? first : month;
  let remaining = 0;
  if (active)
    for (let key = start; key <= last; key = addMonths(key, 1)) remaining++;
  const installment = debt.total / debt.installments;
  return {
    ...debt,
    active,
    installment,
    remaining,
    pendingTotal: installment * remaining,
    extraCost: Math.max(0, debt.total - debt.principal),
    extraPct: debt.principal > 0 ? (debt.total / debt.principal - 1) * 100 : 0,
    firstMonth: first,
    lastMonth: last,
  };
}

export type DebtView = ReturnType<typeof describeDebt>;

/** Lo que vence en un mes por todas las deudas activas. */
export const dueIn = (debts: DebtView[], month: string) =>
  debts
    .filter((d) => d.active && d.firstMonth <= month && month <= d.lastMonth)
    .reduce((sum, d) => sum + d.installment, 0);
