import type { MonthData } from "./diagnose";

export interface BudgetSuggestion {
  category: string;
  name: string;
  amount: number;
}

const MIN_MONTHLY = 20_000;
const roundUp = (value: number) => Math.ceil(value / 1000) * 1000;

/**
 * Propone un tope para cada categoría sin presupuesto. Los gastos fijos usan
 * el promedio real. Los gustos se bajan para caber en lo que da el plan.
 */
export function suggestBudgets(input: {
  /** Meses completos. */
  months: MonthData[];
  existing: { category: string; amount: number; bucket: string }[];
  recurring: { category: string; amount: number }[];
  funLimit: number | null;
}): BudgetSuggestion[] {
  const { months, existing, recurring, funLimit } = input;
  const rows = new Map<
    string,
    { name: string; bucket: string; amount: number }
  >();
  for (const month of months)
    for (const c of month.categories) {
      const row = rows.get(c.slug) ?? {
        name: c.name,
        bucket: c.bucket,
        amount: 0,
      };
      row.amount += c.amount / months.length;
      rows.set(c.slug, row);
    }
  const has = new Set(existing.map((b) => b.category));
  const missing = Array.from(rows, ([category, row]) => ({
    category,
    ...row,
  })).filter(
    (r) =>
      !has.has(r.category) &&
      // Una deuda se paga completa, no se le pone tope
      r.category !== "creditos_cuotas" &&
      (r.bucket === "fixed" || r.bucket === "fun") &&
      r.amount >= MIN_MONTHLY,
  );

  const funUsed = existing
    .filter((b) => b.bucket === "fun")
    .reduce((sum, b) => sum + b.amount, 0);
  const funWanted = missing
    .filter((r) => r.bucket === "fun")
    .reduce((sum, r) => sum + r.amount, 0);
  const funScale =
    funLimit === null || funWanted === 0
      ? 1
      : Math.min(1, Math.max(0, funLimit - funUsed) / funWanted);

  return missing
    .map((r) => {
      const planned = recurring
        .filter((x) => x.category === r.category)
        .reduce((sum, x) => sum + x.amount, 0);
      return {
        category: r.category,
        name: r.name,
        amount:
          r.bucket === "fun"
            ? Math.floor((r.amount * funScale) / 1000) * 1000
            : roundUp(Math.max(r.amount, planned)),
      };
    })
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}
