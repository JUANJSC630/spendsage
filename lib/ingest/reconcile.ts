import { bogotaDay, bogotaMonth } from "@/lib/period";
import { knownCategory } from "./known-merchants";
import { isGenericMerchant, normalizeText } from "./parse";

export interface MovementRow {
  id: string;
  source: string;
  direction: string;
  amount: number;
  kind: string;
  merchant: string;
  reference: string | null;
  selfTransfer: boolean;
  occurredAt: Date;
  status: string;
  pairId: string | null;
}

export interface RecurringRow {
  id: string;
  amount: number;
  category: string;
  isActive: boolean;
  startMonth: string | null;
  endMonth: string | null;
  matchText: string | null;
  dayOfMonth: number;
}

export interface ReconcileInput {
  movements: MovementRow[];
  withdrawals: { amount: number; occurredAt: Date }[];
  recurring: RecurringRow[];
  /** Comercio normalizado a categoría. */
  rules: Map<string, string>;
  /** Transacciones escritas a mano que aún no tienen respaldo del banco. */
  manual: { id: string; amount: number; date: Date; income: boolean }[];
  /** Claves "id:YYYY-MM" que el banco ya confirmó. */
  settled: Set<string>;
  incomeCategory: string;
  /** Categorías que la persona tiene. */
  categories: Set<string>;
}

export type Decision =
  | {
      type: "pair";
      movementId: string;
      withId: string;
      status: "duplicate" | "transfer";
    }
  | { type: "transfer"; movementId: string }
  | {
      type: "recurring";
      movementId: string;
      recurringId: string;
      month: string;
    }
  | { type: "manual"; movementId: string; transactionId: string }
  | { type: "import"; movementId: string; category: string };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const gap = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime());
const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.01;

export const isRecurringInMonth = (
  r: Pick<RecurringRow, "isActive" | "startMonth" | "endMonth">,
  month: string,
) =>
  r.isActive &&
  (!r.startMonth || r.startMonth <= month) &&
  (!r.endMonth || month <= r.endMonth);

/** El texto debe aparecer como palabra completa: "NU" no coincide con "NUTRESA". */
export function matchesText(merchant: string, matchText: string | null) {
  const needle = normalizeText(matchText ?? "");
  return (
    needle.length >= 2 && ` ${normalizeText(merchant)} `.includes(` ${needle} `)
  );
}

/**
 * Decide qué hacer con cada movimiento pendiente. No toca la base de datos.
 * Lo que no se puede asegurar queda pendiente para que lo revise la persona.
 */
export function planReconciliation(input: ReconcileInput): Decision[] {
  const decisions: Decision[] = [];
  const movements = [...input.movements].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );
  const paired = new Set(
    movements.flatMap((m) => (m.pairId ? [m.id, m.pairId] : [])),
  );
  const done = new Set(
    movements.filter((m) => m.status !== "pending").map((m) => m.id),
  );
  const open = (m: MovementRow) => !done.has(m.id);

  const closest = (
    from: MovementRow,
    maxGap: number,
    accepts: (m: MovementRow) => boolean,
  ) =>
    movements
      .filter(
        (m) =>
          m.id !== from.id &&
          !paired.has(m.id) &&
          sameAmount(m.amount, from.amount) &&
          gap(m.occurredAt, from.occurredAt) <= maxGap &&
          accepts(m),
      )
      .sort(
        (a, b) =>
          gap(a.occurredAt, from.occurredAt) -
          gap(b.occurredAt, from.occurredAt),
      )[0];

  // 1. El mismo pago avisado por PSE y por el banco cuenta una sola vez
  for (const pse of movements) {
    if (pse.source !== "pse" || paired.has(pse.id)) continue;
    const twin =
      movements.find(
        (m) =>
          m.source !== "pse" &&
          !paired.has(m.id) &&
          !!pse.reference &&
          m.reference === pse.reference,
      ) ??
      closest(
        pse,
        60 * MINUTE,
        (m) =>
          m.source === "davivienda" &&
          m.direction === "out" &&
          /pse|internet/i.test(`${m.kind} ${m.merchant}`),
      );
    if (!twin) continue;
    // PSE trae el nombre del comercio: se conserva, salvo que el otro ya esté registrado
    const drop = open(twin) ? twin : open(pse) ? pse : null;
    if (!drop) continue;
    const keep = drop === twin ? pse : twin;
    decisions.push({
      type: "pair",
      movementId: drop.id,
      withId: keep.id,
      status: "duplicate",
    });
    paired.add(pse.id).add(twin.id);
    done.add(drop.id);
  }

  // 2. Plata entre cuentas propias: no es ingreso ni gasto
  for (const own of movements) {
    if (!own.selfTransfer) continue;
    if (!paired.has(own.id)) {
      const other = closest(
        own,
        10 * MINUTE,
        (m) =>
          m.source !== own.source && m.direction !== own.direction && open(m),
      );
      if (other) {
        decisions.push({
          type: "pair",
          movementId: other.id,
          withId: own.id,
          status: "transfer",
        });
        paired.add(own.id).add(other.id);
        done.add(other.id);
      }
    }
    if (open(own)) {
      decisions.push({ type: "transfer", movementId: own.id });
      done.add(own.id);
    }
  }

  // 3. Retiros de PayPal que llegaron al banco
  const withdrawals = [...input.withdrawals];
  const takeWithdrawal = (m: MovementRow) => {
    const i = withdrawals.findIndex((w) => {
      const delay = m.occurredAt.getTime() - w.occurredAt.getTime();
      return (
        sameAmount(w.amount, m.amount) &&
        delay >= -60 * MINUTE &&
        delay <= 5 * DAY
      );
    });
    if (i < 0) return false;
    withdrawals.splice(i, 1);
    return true;
  };
  const deposits = movements.filter(
    (m) => m.direction === "in" && /ACH/i.test(m.kind),
  );
  // Los ya registrados consumen su retiro primero
  for (const m of deposits) if (!open(m)) takeWithdrawal(m);

  const settled = new Set(input.settled);
  const manual = [...input.manual];
  const takeManual = (m: MovementRow, income: boolean) => {
    const i = manual.findIndex(
      (t) =>
        t.income === income &&
        sameAmount(t.amount, m.amount) &&
        gap(t.date, m.occurredAt) <= 1.5 * DAY,
    );
    return i < 0 ? null : manual.splice(i, 1)[0];
  };

  for (const m of movements) {
    if (!open(m)) continue;
    const incoming = m.direction === "in";

    if (!incoming) {
      const month = bogotaMonth(m.occurredAt);
      const candidates = input.recurring.filter(
        (r) =>
          isRecurringInMonth(r, month) &&
          !settled.has(`${r.id}:${month}`) &&
          matchesText(m.merchant, r.matchText) &&
          m.amount >= r.amount / 2 &&
          m.amount <= r.amount * 2,
      );
      // Transferencia sin nombre: solo si el valor es igual, la fecha es cercana
      // y no hay otro recurrente ni otro pago que también pueda ser
      const day = Number(bogotaDay(m.occurredAt).slice(8));
      const nameless = isGenericMerchant(m.merchant)
        ? input.recurring.filter(
            (r) =>
              isRecurringInMonth(r, month) &&
              !r.matchText &&
              !settled.has(`${r.id}:${month}`) &&
              sameAmount(r.amount, m.amount) &&
              Math.abs(r.dayOfMonth - day) <= 5,
          )
        : [];
      const twins = movements.filter(
        (o) =>
          o.id !== m.id &&
          o.direction === "out" &&
          !done.has(o.id) &&
          isGenericMerchant(o.merchant) &&
          sameAmount(o.amount, m.amount) &&
          gap(o.occurredAt, m.occurredAt) <= 10 * DAY,
      );
      const match =
        candidates.sort(
          (a, b) =>
            Math.abs(a.amount - m.amount) - Math.abs(b.amount - m.amount),
        )[0] ??
        (nameless.length === 1 && !twins.length && !/^Retiro/i.test(m.kind)
          ? nameless[0]
          : undefined);
      if (match) {
        settled.add(`${match.id}:${month}`);
        decisions.push({
          type: "recurring",
          movementId: m.id,
          recurringId: match.id,
          month,
        });
        continue;
      }
    }

    const fromPaypal =
      incoming && /ACH/i.test(m.kind) ? takeWithdrawal(m) : false;
    const typed = takeManual(m, incoming);
    if (typed) {
      decisions.push({
        type: "manual",
        movementId: m.id,
        transactionId: typed.id,
      });
      continue;
    }
    if (fromPaypal) {
      decisions.push({
        type: "import",
        movementId: m.id,
        category: input.incomeCategory,
      });
      continue;
    }
    if (!incoming) {
      const known = knownCategory(m.merchant, m.kind);
      const category =
        (isGenericMerchant(m.merchant)
          ? undefined
          : input.rules.get(normalizeText(m.merchant))) ??
        (known && input.categories.has(known) ? known : undefined);
      if (category)
        decisions.push({ type: "import", movementId: m.id, category });
    }
  }

  return decisions;
}
