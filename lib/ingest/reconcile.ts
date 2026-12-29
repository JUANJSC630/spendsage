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
  /** Solo si vino de un archivo. Trae el día, pero no la hora. */
  fileId?: string | null;
  fileKind?: string | null;
  category?: string | null;
  /** Nombre que la persona le dio en su lista. */
  note?: string | null;
  /** La persona ya dijo que no son el mismo. */
  notSame?: string[];
  /** Está unido a una transacción escrita a mano. */
  typed?: boolean;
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
  /** Fila de un archivo y aviso del correo que son el mismo movimiento. */
  | { type: "copy"; movementId: string; withId: string }
  /** Pago de una tarjeta cuyas compras ya se importaron. */
  | { type: "cardPayment"; movementId: string; withId: string }
  | { type: "transfer"; movementId: string }
  | {
      type: "recurring";
      movementId: string;
      recurringId: string;
      month: string;
    }
  | { type: "manual"; movementId: string; transactionId: string }
  | { type: "import"; movementId: string; category: string };

/** El nombre del banco o, si no dice a quién se pagó, el que puso la persona. */
export const movementName = (m: { merchant: string; note?: string | null }) =>
  isGenericMerchant(m.merchant) && m.note ? m.note : m.merchant;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const isList = (m: { fileKind?: string | null }) => m.fileKind === "list";
const gap = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime());
const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.01;

const apart = (a: MovementRow, b: MovementRow) =>
  !!a.notSame?.includes(b.id) || !!b.notSame?.includes(a.id);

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
  const movements = input.movements
    .map((m) => ({ ...m }))
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  /** Lo que se sabe del que se descarta pasa al que se queda. */
  const inherit = (keep: MovementRow, from: MovementRow) => {
    keep.note = isList(from) ? from.merchant : (keep.note ?? from.note);
    keep.category = isList(from)
      ? (from.category ?? keep.category)
      : (keep.category ?? from.category);
  };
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
          !apart(m, from) &&
          !paired.has(m.id) &&
          sameAmount(m.amount, from.amount) &&
          // Un archivo no trae la hora: basta con que sea el mismo día
          (m.fileId || from.fileId
            ? bogotaDay(m.occurredAt) === bogotaDay(from.occurredAt)
            : gap(m.occurredAt, from.occurredAt) <= maxGap) &&
          accepts(m),
      )
      .sort(
        (a, b) =>
          gap(a.occurredAt, from.occurredAt) -
          gap(b.occurredAt, from.occurredAt),
      )[0];

  // 0. Lo que trae un archivo y ya había llegado por correo u otro archivo
  const copies = new Set(
    movements.flatMap((m) =>
      m.status === "duplicate" && m.pairId ? [m.pairId] : [],
    ),
  );
  const covered = new Set(
    movements.flatMap((m) =>
      m.status === "duplicate" && m.pairId ? [`${m.pairId}|${m.source}`] : [],
    ),
  );
  // Las listas van al final: primero queda un solo aviso por cada pago del banco
  const files = movements.filter((m) => m.fileId && m.status !== "duplicate");
  for (const row of [
    ...files.filter((m) => !isList(m)),
    ...files.filter(isList),
  ]) {
    const options = movements
      .filter(
        (m) =>
          m.id !== row.id &&
          !apart(m, row) &&
          m.fileId !== row.fileId &&
          m.direction === row.direction &&
          m.status !== "duplicate" &&
          !decisions.some((d) => d.movementId === m.id) &&
          sameAmount(m.amount, row.amount) &&
          gap(m.occurredAt, row.occurredAt) <= 3.5 * DAY &&
          // El banco manda sobre la lista, así que la lista es la que busca
          (isList(row) || !isList(m)) &&
          (isList(row) ||
            m.source === row.source ||
            // PSE avisa pagos que salen de cualquier cuenta, no de una tarjeta
            (m.source === "pse" &&
              row.fileKind === "bank" &&
              row.direction === "out")),
      )
      .sort(
        (a, b) =>
          gap(a.occurredAt, row.occurredAt) - gap(b.occurredAt, row.occurredAt),
      );
    if (open(row)) {
      const twin = options.find(
        (m) => !copies.has(m.id) || !covered.has(`${m.id}|${row.source}`),
      );
      if (!twin) continue;
      decisions.push({ type: "copy", movementId: row.id, withId: twin.id });
      copies.add(twin.id);
      covered.add(`${twin.id}|${row.source}`);
      done.add(row.id);
      paired.add(row.id);
      inherit(twin, row);
    } else if (isList(row)) {
      // La lista ya estaba registrada: su transacción pasa al aviso del banco
      const twin = options.find((m) => open(m) && !isList(m));
      if (!twin || covered.has(`${twin.id}|${row.source}`)) continue;
      decisions.push({ type: "copy", movementId: row.id, withId: twin.id });
      copies.add(twin.id);
      covered.add(`${twin.id}|${row.source}`);
      paired.add(row.id);
      done.add(twin.id);
    } else {
      // El archivo llegó primero: el aviso del correo no se suma
      for (const twin of options) {
        if (!open(twin) || covered.has(`${row.id}|${twin.source}`)) continue;
        decisions.push({ type: "copy", movementId: twin.id, withId: row.id });
        copies.add(row.id);
        covered.add(`${row.id}|${twin.source}`);
        done.add(twin.id);
        paired.add(twin.id);
        inherit(row, twin);
      }
    }
  }

  // El pago de la tarjeta no es otro gasto si sus compras ya están
  for (const payment of movements) {
    if (payment.fileKind !== "card" || payment.direction !== "in") continue;
    if (!open(payment)) continue;
    const bank = movements
      .filter(
        (m) =>
          m.fileKind !== "card" &&
          m.direction === "out" &&
          !m.typed &&
          !isList(m) &&
          (m.status === "pending" || m.status === "imported") &&
          !decisions.some((d) => d.movementId === m.id) &&
          sameAmount(m.amount, payment.amount) &&
          gap(m.occurredAt, payment.occurredAt) <= 5 * DAY,
      )
      .sort(
        (a, b) =>
          gap(a.occurredAt, payment.occurredAt) -
          gap(b.occurredAt, payment.occurredAt),
      )[0];
    if (bank) {
      decisions.push({
        type: "cardPayment",
        movementId: bank.id,
        withId: payment.id,
      });
      done.add(bank.id);
      paired.add(bank.id).add(payment.id);
    } else decisions.push({ type: "transfer", movementId: payment.id });
    done.add(payment.id);
  }

  // 1. El mismo pago avisado por PSE y por el banco cuenta una sola vez
  for (const pse of movements) {
    if (pse.source !== "pse" || paired.has(pse.id)) continue;
    const twin =
      movements.find(
        (m) =>
          m.source !== "pse" &&
          !paired.has(m.id) &&
          !apart(m, pse) &&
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
    inherit(keep, drop);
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
        delay >= (m.fileId ? -12 * 60 * MINUTE : -60 * MINUTE) &&
        delay <= 5 * DAY
      );
    });
    if (i < 0) return false;
    withdrawals.splice(i, 1);
    return true;
  };
  const deposits = movements.filter(
    (m) =>
      m.direction === "in" && /ACH|PAYPAL/i.test(`${m.kind} ${m.merchant}`),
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
          matchesText(`${m.merchant} ${m.note ?? ""}`, r.matchText) &&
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
      incoming && /ACH|PAYPAL/i.test(`${m.kind} ${m.merchant}`)
        ? takeWithdrawal(m)
        : false;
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
    if (m.category && input.categories.has(m.category)) {
      decisions.push({
        type: "import",
        movementId: m.id,
        category: m.category,
      });
      continue;
    }
    if (!incoming) {
      const name = movementName(m);
      const known = knownCategory(name, m.kind);
      const category =
        (isGenericMerchant(name)
          ? undefined
          : input.rules.get(normalizeText(name))) ??
        (known && input.categories.has(known) ? known : undefined);
      if (category)
        decisions.push({ type: "import", movementId: m.id, category });
    }
  }

  return decisions;
}
