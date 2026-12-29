import { isGenericMerchant, normalizeText } from "@/lib/ingest/parse";

export interface Known {
  id: string;
  direction: string;
  amount: number;
  kind: string;
  merchant: string;
  category: string | null;
  date: Date;
}
export interface Suggestion {
  movementId: string;
  category: string;
  reason: string;
}

/**
 * Propone categoría con lo que ya se sabe, sin IA. No registra nada: la
 * persona confirma.
 */
export function suggestCategories(
  pending: Known[],
  history: Known[],
  /** `expected`: valor en pesos de un pago, con la TRM de ese día. */
  salary: { category: string; expected: (date: Date) => number | null } | null,
): Suggestion[] {
  return pending.flatMap((m) => {
    const say = (category: string, reason: string) => [
      { movementId: m.id, category, reason },
    ];
    const expected = m.direction === "in" ? salary?.expected(m.date) : null;
    if (
      salary &&
      expected &&
      /ACH|PAYPAL/i.test(`${m.kind} ${m.merchant}`) &&
      m.amount >= expected * 0.88 &&
      m.amount <= expected * 1.03
    )
      return say(salary.category, "Coincide con un pago de tu sueldo");

    const past = history.filter(
      (h) => h.category && h.direction === m.direction,
    );
    const only = (rows: Known[]) => {
      const found = new Set(rows.map((r) => r.category));
      return found.size === 1 ? rows[0] : null;
    };
    const generic = isGenericMerchant(m.merchant);
    // Un valor redondo se repite por casualidad; $53.217 no
    const unusual = m.amount % 1000 !== 0;
    const twin = unusual
      ? only(past.filter((h) => Math.abs(h.amount - m.amount) < 0.01))
      : null;
    if (twin?.category)
      return say(
        twin.category,
        `Mismo valor exacto que ${twin.merchant || twin.kind}`,
      );
    if (!generic) return [];
    const same = past.filter(
      (h) =>
        isGenericMerchant(h.merchant) &&
        normalizeText(h.kind) === normalizeText(m.kind) &&
        Math.abs(h.amount - m.amount) < 0.01,
    );
    const usual = same.length >= 2 ? only(same) : null;
    return usual?.category
      ? say(usual.category, `Así clasificaste ${same.length} iguales`)
      : [];
  });
}
