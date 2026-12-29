export interface Target {
  type: "movement" | "transaction";
  id: string;
  description: string;
  amount: number;
  date: Date;
}
export interface ReceiptRow {
  amount: number;
  paidAt: Date;
  movementId: string | null;
  transactionId: string | null;
  unlinked: boolean;
}

const DAY = 86_400_000;

/**
 * Busca el pago de una factura. Solo lo enlaza sin preguntar cuando hay un
 * único pago con el mismo valor en fechas cercanas.
 */
export function matchReceipt(receipt: ReceiptRow, targets: Target[]) {
  const chosen = targets.find(
    (t) =>
      t.id ===
      (t.type === "movement" ? receipt.movementId : receipt.transactionId),
  );
  if (chosen) return { link: chosen, options: [] };

  const near = targets
    .map((t) => ({
      target: t,
      days: Math.abs(t.date.getTime() - receipt.paidAt.getTime()) / DAY,
      difference: Math.abs(t.amount - receipt.amount) / receipt.amount,
    }))
    .filter(
      (o) =>
        (o.difference < 0.0001 && o.days <= 31) ||
        (o.difference <= 0.05 && o.days <= 10.5),
    )
    .sort((a, b) => a.difference - b.difference || a.days - b.days);
  const exact = near.filter((o) => o.difference < 0.0001 && o.days <= 3.5);
  if (exact.length === 1 && !receipt.unlinked)
    return { link: exact[0].target, options: [] };
  return { link: null, options: near.slice(0, 5).map((o) => o.target) };
}
