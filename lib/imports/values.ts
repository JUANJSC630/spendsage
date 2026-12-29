const MONTHS: Record<string, number> = {
  ene: 1,
  jan: 1,
  feb: 2,
  mar: 3,
  abr: 4,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  aug: 8,
  sep: 9,
  set: 9,
  oct: 10,
  nov: 11,
  dic: 12,
  dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/** "AAAA-MM-DD", o null si la fecha no existe. */
export function isoDay(year: number, month: number, day: number) {
  const full = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(full, month - 1, day));
  return full >= 2000 &&
    full <= 2100 &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? `${full}-${pad(month)}-${pad(day)}`
    : null;
}

export interface DateOptions {
  /** Para fechas sin año, como "13 NOV". */
  year: number;
  /** Mes del corte: un movimiento de diciembre en un corte de enero es del año anterior. */
  lastMonth?: number;
  monthFirst?: boolean;
}

/** Lee la fecha al inicio de un texto y devuelve también lo que sigue. */
export function readDate(text: string, options: DateOptions) {
  const t = text.trim();
  const withoutYear = (month: number, day: number) =>
    isoDay(
      options.lastMonth && month > options.lastMonth
        ? options.year - 1
        : options.year,
      month,
      day,
    );
  const result = (day: string | null, match: string) =>
    day ? { day, rest: t.slice(match.length).trim() } : null;

  let x = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ]\d\d:\d\d\S*)?/);
  if (x) return result(isoDay(+x[1], +x[2], +x[3]), x[0]);
  x = t.match(/^(\d{4})(\d\d)(\d\d)\b/);
  if (x) return result(isoDay(+x[1], +x[2], +x[3]), x[0]);
  x = t.match(
    /^(\d{1,2})[-/. ](\d{1,2})(?:[-/. ](?=\d{4})|[-/.])(\d{4}|\d\d)\b(?:,? \d\d?:\d\d\S*)?/,
  );
  if (x) {
    const [a, b] = [+x[1], +x[2]];
    const first = options.monthFirst ? isoDay(+x[3], a, b) : null;
    const day = first ?? isoDay(+x[3], b, a) ?? isoDay(+x[3], a, b);
    if (day) return result(day, x[0]);
  }
  x = t.match(
    /^(\d{1,2})[-/. ]+(?:de )?([a-záéíóú]{3,10})\.?(?:[-/., ]+(?:del? )?(\d{4})|[-/.](\d\d))?(?=\s|$)/i,
  );
  if (x) {
    const month = MONTHS[x[2].slice(0, 3).toLowerCase()];
    if (month)
      return result(
        x[3] || x[4]
          ? isoDay(+(x[3] ?? x[4]), month, +x[1])
          : withoutYear(month, +x[1]),
        x[0],
      );
  }
  x = t.match(/^([a-z]{3,10})\.? (\d{1,2})(?:,? (\d{4}))?(?=\s|$)/i);
  if (x) {
    const month = MONTHS[x[1].slice(0, 3).toLowerCase()];
    if (month)
      return result(
        x[3] ? isoDay(+x[3], month, +x[2]) : withoutYear(month, +x[2]),
        x[0],
      );
  }
  x = t.match(/^(\d\d)[-/ ](\d\d)(?=\s|$)/);
  if (x) {
    const [day, month] = options.monthFirst ? [+x[2], +x[1]] : [+x[1], +x[2]];
    return result(withoutYear(month, day), x[0]);
  }
  return null;
}

/**
 * "$ 1.234.567,89", "1,234,567.89", "(500)", "50.000-". Devuelve null si no es
 * un valor. El signo queda en el número.
 */
export function readAmount(text: string | number | null | undefined) {
  if (typeof text === "number") return Number.isFinite(text) ? text : null;
  const t = (text ?? "").replace(/\s|COP|USD|\$|\u00a0/gi, "");
  const x = t.match(/^(\(|[-+−])?(\d[\d.,']*)(\)|[-+−])?$/);
  if (!x) return null;
  const negative =
    x[1] === "(" || /[-−]/.test(x[1] ?? "") || /[-−]/.test(x[3] ?? "");
  const digits = x[2].replace(/'/g, "");
  const last = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
  const separator = digits[last];
  const decimals = last < 0 ? 0 : digits.length - last - 1;
  // Un separador que aparece una vez y deja 1 o 2 cifras marca decimales
  const isDecimal =
    last >= 0 &&
    decimals > 0 &&
    decimals <= 2 &&
    digits.split(separator).length === 2;
  const value = isDecimal
    ? Number(
        `${digits.slice(0, last).replace(/[.,]/g, "")}.${digits.slice(last + 1)}`,
      )
    : Number(digits.replace(/[.,]/g, ""));
  return Number.isFinite(value) ? (negative ? -value : value) : null;
}

const MONEY =
  /(?:\$ ?)?(?:[-+−(] ?)?(?:\$ ?)?\d{1,3}(?:[.,']\d{3})+(?:[.,]\d{1,2})?(?: ?[-+−)](?!\d))?|\$ ?[-+−]?\d+(?:[.,]\d{1,2})?(?: ?[-+−])?|(?:[-+−] ?)?\b\d+[.,]\d{2}\b(?: ?[-+−])?/g;

/** Valores en dinero dentro de una línea. Un número suelto no cuenta. */
export function findAmounts(text: string) {
  return Array.from(text.matchAll(MONEY)).flatMap((x) => {
    const value = readAmount(x[0]);
    return value === null
      ? []
      : [
          {
            value,
            signed: /[-+−()]/.test(x[0]),
            index: x.index ?? 0,
            length: x[0].length,
          },
        ];
  });
}
