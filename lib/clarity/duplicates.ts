import { normalizeText } from "@/lib/ingest/parse";

export interface Entry {
  id: string;
  /**
   * bank: lo dice el banco. list: viene de una lista propia.
   * typed: lo escribió la persona. auto: recurrente que se registró solo.
   */
  origin: "bank" | "list" | "typed" | "auto";
  source: string;
  fileId: string | null;
  description: string;
  /** false: el banco no dijo a quién se pagó. */
  named: boolean;
  category: string | null;
  amount: number;
  date: Date;
  direction: "in" | "out";
  notSame: string[];
}

/**
 * same: el mismo movimiento registrado dos veces.
 * transfer: sale de una cuenta y entra a otra.
 * charge: el banco cobró dos veces lo mismo, con plata que sí salió.
 */
export type PairKind = "same" | "transfer" | "charge";
export interface Pair {
  kind: PairKind;
  /** El que se queda. */
  keep: Entry;
  other: Entry;
  reason: string;
}

const DAY = 86_400_000;
const NOISE = new Set([
  "PAGO",
  "PAGOS",
  "COMPRA",
  "PARA",
  "COLOMBIA",
  "TIENDA",
]);

const words = (text: string) =>
  normalizeText(text)
    .split(" ")
    .filter((w) => w.length >= 4 && !NOISE.has(w));
const shareWord = (a: Entry, b: Entry) => {
  const other = new Set(words(b.description));
  return words(a.description).some((w) => other.has(w));
};

const ORIGIN = { bank: 0, typed: 1, list: 2, auto: 3 };

function compare(a: Entry, b: Entry): (Pair & { score: number }) | null {
  if (a.notSame.includes(b.id) || b.notSame.includes(a.id)) return null;
  // Dos filas iguales de un mismo archivo son dos movimientos
  if (a.fileId && a.fileId === b.fileId) return null;
  const [keep, other] =
    ORIGIN[a.origin] !== ORIGIN[b.origin]
      ? ORIGIN[a.origin] < ORIGIN[b.origin]
        ? [a, b]
        : [b, a]
      : a.named !== b.named
        ? a.named
          ? [a, b]
          : [b, a]
        : a.category || !b.category
          ? [a, b]
          : [b, a];
  const days = Math.abs(a.date.getTime() - b.date.getTime()) / DAY;
  const difference = Math.abs(a.amount - b.amount) / keep.amount;
  const exact = difference < 0.0001;
  const named = shareWord(a, b);
  const found = (kind: PairKind, reason: string) => ({
    kind,
    keep,
    other,
    reason,
    score: difference * 10 + days / 10 - (named ? 1 : 0),
  });
  const bothBank = a.origin === "bank" && b.origin === "bank";

  if (a.direction !== b.direction)
    return bothBank && a.source !== b.source && exact && days <= 1
      ? found(
          "transfer",
          "Sale de una cuenta y entra a otra por el mismo valor",
        )
      : null;

  if (bothBank) {
    if (!exact) return null;
    if (a.source === b.source)
      return a.named &&
        days <= 1 &&
        normalizeText(a.description) === normalizeText(b.description)
        ? found("charge", "El mismo comercio cobró dos veces en un día")
        : null;
    if (days <= 3.5 && named)
      return found("same", "Dos cuentas avisan el mismo comercio y valor");
    return days <= 1 / 24
      ? found("same", "Dos cuentas avisan el mismo valor en la misma hora")
      : null;
  }

  if (keep.origin !== "bank") {
    // Dos registros propios: hace falta más que el valor
    const alike = named || (!!a.category && a.category === b.category);
    if (exact && days <= 1.5 && alike)
      return found("same", "Registrado dos veces con el mismo valor y fecha");
    return days <= 5.5 && difference <= 0.05 && named
      ? found("same", "Mismo nombre y valor parecido")
      : null;
  }

  if (exact && days <= 10.5)
    return found("same", "Mismo valor en fechas cercanas");
  if (days <= 5.5 && difference <= 0.25 && named)
    return found("same", "Mismo nombre y valor parecido");
  return days <= 3.5 && difference <= 0.05
    ? found("same", "Valor y fecha parecidos")
    : null;
}

/** Revisa todos los registros entre sí. Solo propone: nunca une ni borra. */
export function findDuplicates(entries: Entry[]): Pair[] {
  const sorted = [...entries].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
  const found: NonNullable<ReturnType<typeof compare>>[] = [];
  for (let i = 0; i < sorted.length; i++)
    for (
      let j = i + 1;
      j < sorted.length &&
      sorted[j].date.getTime() - sorted[i].date.getTime() <= 10.5 * DAY;
      j++
    ) {
      const pair = compare(sorted[i], sorted[j]);
      if (pair) found.push(pair);
    }
  const used = new Set<string>();
  return found
    .sort((a, b) => a.score - b.score)
    .filter(({ keep, other }) => {
      if (used.has(keep.id) || used.has(other.id)) return false;
      used.add(keep.id).add(other.id);
      return true;
    })
    .map(({ score: _score, ...pair }) => pair);
}
