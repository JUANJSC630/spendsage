/**
 * El mismo aviso puede llegar a dos correos conectados con identificadores
 * distintos. Solo se compara entre cuentas: dos compras iguales dentro de un
 * mismo correo son dos compras.
 */
const EXACT_MS = 60_000;
const RECEIVED_MS = 10 * 60_000;

interface Stored {
  connectionId: string | null;
}

/** Quita de `incoming` lo que otra cuenta ya trajo. */
export function withoutCopies<T, S extends Stored>(
  incoming: T[],
  stored: S[],
  connectionId: string,
  isCopy: (item: T, row: S) => boolean,
): T[] {
  const others = stored.filter(
    (row) => row.connectionId && row.connectionId !== connectionId,
  );
  const used = new Set<S>();
  return incoming.filter((item) => {
    const match = others.find((row) => !used.has(row) && isCopy(item, row));
    if (match) used.add(match);
    return !match;
  });
}

const near = (a: Date, b: Date, ms: number) =>
  Math.abs(a.getTime() - b.getTime()) <= ms;
const same = (a: unknown, b: unknown) => Math.abs(Number(a) - Number(b)) < 0.01;

interface MovementLike {
  source: string;
  direction: string;
  amount: unknown;
  kind: string;
  merchant: string;
  reference: string | null;
  occurredAt: Date;
}

export const sameMovement = (a: MovementLike, b: MovementLike) =>
  a.source === b.source &&
  a.direction === b.direction &&
  same(a.amount, b.amount) &&
  a.kind === b.kind &&
  a.merchant === b.merchant &&
  a.reference === b.reference &&
  // Davivienda trae la hora en el texto. Los demás pueden usar la de llegada
  near(
    a.occurredAt,
    b.occurredAt,
    a.source === "davivienda" ? EXACT_MS : RECEIVED_MS,
  );

export const sameUsdEvent = (
  a: { kind: string; amount: unknown; occurredAt: Date },
  b: { kind: string; amount: unknown; occurredAt: Date },
) =>
  a.kind === b.kind &&
  same(a.amount, b.amount) &&
  near(a.occurredAt, b.occurredAt, RECEIVED_MS);

interface DebtLike {
  lender: string;
  store: string;
  reference: string | null;
  principal: unknown;
  firstDue: Date;
}

export const sameDebt = (a: DebtLike, b: DebtLike) =>
  a.lender === b.lender &&
  a.store === b.store &&
  a.reference === b.reference &&
  same(a.principal, b.principal) &&
  a.firstDue.getTime() === b.firstDue.getTime();

export const sameDebtPayment = (
  a: { reference: string; capital: unknown; paidAt: Date },
  b: { reference: string; capital: unknown; paidAt: Date },
) =>
  a.reference === b.reference &&
  same(a.capital, b.capital) &&
  near(a.paidAt, b.paidAt, RECEIVED_MS);
