import { isGenericMerchant, normalizeText } from "@/lib/ingest/parse";
import { bogotaDay } from "@/lib/period";

export interface RecurringSuggestion {
  description: string;
  amount: number;
  category: string;
  dayOfMonth: number;
  matchText: string;
  months: number;
}

/** Compras frecuentes: se repiten, pero no son un pago fijo. */
const NOT_BILLS = new Set([
  "mercado_alimentacion",
  "restaurantes",
  "transporte",
  "compras_online",
  "efectivo_retirado",
  // Terminan y cambian de valor: ya aparecen en Deudas
  "creditos_cuotas",
]);

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * Encuentra pagos que se repiten: mismo comercio en 3 meses distintos, una vez
 * al mes y con valores parecidos.
 */
export function suggestRecurring(
  movements: {
    merchant: string;
    amount: number;
    occurredAt: Date;
    category: string | null;
  }[],
  existing: { description: string; matchText: string | null }[],
): RecurringSuggestion[] {
  const known = existing.flatMap((r) =>
    [r.matchText, r.description].flatMap((t) => {
      const name = normalizeText(t ?? "");
      return name.length >= 2 ? [name] : [];
    }),
  );
  const groups = new Map<string, typeof movements>();
  for (const m of movements) {
    if (isGenericMerchant(m.merchant)) continue;
    // "PSE INSITEL" y "INSITEL SAS · internet" son el mismo comercio
    const key = normalizeText(m.merchant.split(" · ")[0])
      .replace(/^PSE /, "")
      .split(" ")
      .slice(0, 2)
      .join(" ")
      .replace(/ (SAS|SA|S|LTDA)$/, "");
    if (key.length < 3) continue;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }

  return Array.from(groups)
    .flatMap(([key, rows]) => {
      const months = new Set(
        rows.map((r) => bogotaDay(r.occurredAt).slice(0, 7)),
      );
      const typical = median(rows.map((r) => r.amount));
      const last = [...rows].sort(
        (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
      )[0];
      const category = rows.find((r) => r.category)?.category ?? null;
      const steady = rows.filter(
        (r) => Math.abs(r.amount - typical) <= typical * 0.35,
      );
      if (
        months.size < 3 ||
        rows.length > months.size + 1 ||
        steady.length < rows.length * 0.7 ||
        !category ||
        NOT_BILLS.has(category) ||
        known.some((k) => ` ${key} `.includes(` ${k} `) || k.includes(key))
      )
        return [];
      return [
        {
          description: key
            .toLowerCase()
            .replace(/(^| )\w/g, (c) => c.toUpperCase()),
          amount: Math.round(last.amount),
          category,
          dayOfMonth: Number(bogotaDay(last.occurredAt).slice(8)),
          matchText: key,
          months: months.size,
        },
      ];
    })
    .sort((a, b) => b.amount - a.amount);
}
