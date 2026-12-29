import { normalizeText } from "@/lib/ingest/parse";
import { findAmounts, readAmount, readDate, type DateOptions } from "./values";

export interface ImportRow {
  day: string;
  description: string;
  amount: number;
  direction: "in" | "out";
  /** Nombre de la categoría si el archivo la trae. */
  category: string | null;
}

export interface ParsedFile {
  rows: ImportRow[];
  /** Filas con valor que no se pudieron leer. */
  unread: string[];
  /** true: los saldos del archivo confirman cada valor. null: no trae saldos. */
  balanced: boolean | null;
}

const IN_WORDS =
  /\b(ABONO|CONSIGNACION|DEPOSITO|RECIBID[OA]|RECIBISTE|NOMINA|REINTEGRO|REVERSO|DEVOLUCION|RENDIMIENTOS?|INTERESES (GANADOS|AHORRO)|PAGO RECIBIDO|GRACIAS POR TU PAGO|TU PAGO|INGRESO)\b/;

/** Quita números de documento, cuenta y tarjeta de las descripciones. */
export const cleanDescription = (text: string) =>
  text
    .replace(/\*+\d+/g, " ")
    .replace(/\d[\d-]{5,}/g, " ")
    .replace(/[|*]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[-,.: ]+|[-,.: ]+$/g, "")
    .slice(0, 160);

export type Field =
  | "date"
  | "description"
  | "amount"
  | "debit"
  | "credit"
  | "balance"
  | "type"
  | "category";
export type Mapping = Partial<Record<Field, number>>;

const HEADERS: [Field, RegExp][] = [
  ["balance", /^SALDO/],
  ["date", /\b(FECHA|DATE|DIA)\b/],
  ["type", /^(TIPO|NATURALEZA|SENTIDO)\b/],
  ["category", /\b(CATEGORIA|CATEGORY|RUBRO)\b/],
  ["debit", /\b(DEBITOS?|CARGOS?|RETIROS?|SALIDAS?|EGRESOS?|GASTOS?)\b/],
  ["credit", /\b(CREDITOS?|ABONOS?|DEPOSITOS?|ENTRADAS?|INGRESOS?)\b/],
  ["amount", /\b(VALOR|MONTO|IMPORTE|AMOUNT|TOTAL|PRECIO|COSTO)\b/],
  [
    "description",
    /\b(DESCRIPCION|DETALLE|CONCEPTO|COMERCIO|MOVIMIENTO|TRANSACCION|ESTABLECIMIENTO|NOMBRE|GASTO|DESCRIPTION|LUGAR|REFERENCIA)\b/,
  ],
];

/** Encuentra la fila de títulos y qué significa cada columna. */
export function detectColumns(table: string[][], options: DateOptions) {
  let best: { header: number; mapping: Mapping; score: number } | null = null;
  table.slice(0, 40).forEach((row, header) => {
    const mapping: Mapping = {};
    row.forEach((cell, column) => {
      const name = normalizeText(cell);
      if (!name || name.length > 45) return;
      const field = HEADERS.find(
        ([key, pattern]) => mapping[key] === undefined && pattern.test(name),
      )?.[0];
      if (field) mapping[field] = column;
    });
    // "Gasto" puede ser el valor o el nombre de lo que se pagó
    for (const field of ["debit", "credit"] as const) {
      const column = mapping[field];
      if (column === undefined) continue;
      const cells = table
        .slice(header + 1, header + 60)
        .map((r) => r[column] ?? "")
        .filter(Boolean);
      if (cells.filter((c) => readAmount(c) !== null).length * 2 > cells.length)
        continue;
      delete mapping[field];
      mapping.description ??= column;
    }
    const score = Object.keys(mapping).length;
    const money = (["amount", "debit", "credit"] as const).some(
      (k) => mapping[k] !== undefined,
    );
    if (
      money &&
      // Una lista casera puede no traer fechas
      (mapping.date !== undefined || mapping.description !== undefined) &&
      score > (best?.score ?? 0)
    )
      best = { header, mapping, score };
  });
  if (best) return best as { header: number; mapping: Mapping };

  // Sin títulos: se deduce por el contenido
  const width = Math.max(0, ...table.map((r) => r.length));
  const sample = table.slice(0, 200);
  const share = (column: number, test: (cell: string) => boolean) => {
    const cells = sample.map((r) => r[column] ?? "").filter(Boolean);
    return cells.length >= Math.min(3, sample.length)
      ? cells.filter(test).length / cells.length
      : 0;
  };
  const columns = Array.from({ length: width }, (_, i) => i);
  const date = columns.find(
    (c) => share(c, (v) => !!readDate(v, options)) > 0.6,
  );
  const amount = columns.find(
    (c) => c !== date && share(c, (v) => readAmount(v) !== null) > 0.6,
  );
  if (date === undefined || amount === undefined) return null;
  const description = columns
    .filter((c) => c !== date && c !== amount)
    .map((c) => ({
      c,
      length: sample.reduce(
        (sum, r) => sum + (readAmount(r[c]) === null ? (r[c] ?? "").length : 0),
        0,
      ),
    }))
    .sort((a, b) => b.length - a.length)[0];
  return {
    header: -1,
    mapping: {
      date,
      amount,
      ...(description?.length ? { description: description.c } : {}),
    } as Mapping,
  };
}

const guessDirection = (description: string) =>
  IN_WORDS.test(normalizeText(description)) ? "in" : "out";

/** Compara cada saldo con el anterior para comprobar valores y signos. */
function checkBalances(
  rows: { signed: number; balance: number | null }[],
): boolean | null {
  const known = rows.filter((r) => r.balance !== null);
  if (known.length < 3 || known.length < rows.length * 0.8) return null;
  const matches = (direction: 1 | -1) => {
    let ok = 0;
    for (let i = 1; i < rows.length; i++) {
      const [a, b] =
        direction === 1 ? [rows[i - 1], rows[i]] : [rows[i], rows[i - 1]];
      if (
        a.balance !== null &&
        b.balance !== null &&
        Math.abs(a.balance + b.signed - b.balance) < 1
      )
        ok++;
    }
    return ok / (rows.length - 1);
  };
  return Math.max(matches(1), matches(-1)) >= 0.95;
}

/** Convierte una hoja de cálculo o CSV en movimientos. */
export function rowsFromTable(
  table: string[][],
  layout: { header: number; mapping: Mapping },
  options: DateOptions & {
    fallbackDirection: "in" | "out" | "guess";
    card?: boolean;
    /** Para listas sin columna de fecha. */
    defaultDay?: string;
  },
): ParsedFile {
  const { mapping, header } = layout;
  const cell = (row: string[], field: Field) =>
    mapping[field] === undefined
      ? ""
      : (row[mapping[field] ?? -1] ?? "").trim();
  const parsed: (ImportRow & { signed: number; balance: number | null })[] = [];
  const unread: string[] = [];
  const body = table.slice(header + 1);

  // Si la columna trae valores negativos, el signo ya dice el sentido
  const amounts = body.map((r) => readAmount(cell(r, "amount")));
  const hasNegative = amounts.some((a) => a !== null && a < 0);

  for (const row of body) {
    const line = row.filter(Boolean).join(" ");
    const isTotal = /^\W*(sub)?total\b|^\W*saldo (inicial|final|anterior)\b/i;
    const date =
      mapping.date === undefined && options.defaultDay && !isTotal.test(line)
        ? { day: options.defaultDay }
        : readDate(cell(row, "date"), options);
    const debit = Math.abs(readAmount(cell(row, "debit")) ?? 0);
    const credit = Math.abs(readAmount(cell(row, "credit")) ?? 0);
    const amount = readAmount(cell(row, "amount"));
    const value = debit || credit || Math.abs(amount ?? 0);
    if (!value) continue;
    const raw = cell(row, "description");
    if (!date) {
      if (!/\b(total|saldo|subtotal)\b/i.test(line)) unread.push(line);
      continue;
    }
    const type = normalizeText(cell(row, "type"));
    const direction =
      debit && !credit
        ? "out"
        : credit && !debit
          ? "in"
          : /^(D|DB|DEBITO|EGRESO|GASTO|SALIDA|CARGO)\b/.test(type)
            ? "out"
            : /^(C|CR|CREDITO|INGRESO|ENTRADA|ABONO)\b/.test(type)
              ? "in"
              : hasNegative
                ? // En una tarjeta lo negativo es un pago, no una compra
                  (amount ?? 0) < 0 === !options.card
                  ? "out"
                  : "in"
                : options.fallbackDirection === "guess"
                  ? guessDirection(raw)
                  : options.fallbackDirection;
    parsed.push({
      day: date.day,
      description: cleanDescription(raw) || "Sin descripción",
      amount: value,
      direction,
      category: cell(row, "category") || null,
      signed: direction === "in" ? value : -value,
      balance: readAmount(cell(row, "balance")),
    });
  }
  return {
    rows: parsed.map(({ signed: _s, balance: _b, ...row }) => row),
    unread,
    balanced: checkBalances(parsed),
  };
}

/** true si las fechas solo tienen sentido con el mes primero (12/31/2026). */
export function isMonthFirst(dates: string[]) {
  let first = false;
  for (const text of dates) {
    const x = text.trim().match(/^(\d{1,2})[-/.](\d{1,2})\b/);
    if (!x) continue;
    if (+x[1] > 12) return false;
    if (+x[2] > 12) first = true;
  }
  return first;
}

/** Año y mes del corte, buscados en el texto del extracto. */
export function statementPeriod(text: string, now = new Date()) {
  const dates = Array.from(
    text.matchAll(/\b(20\d\d)[-/.](0?[1-9]|1[0-2])[-/.]\d{1,2}\b/g),
    (x) => [+x[1], +x[2]],
  ).concat(
    Array.from(
      text.matchAll(/\b\d{1,2}[-/. ](0?[1-9]|1[0-2])[-/. ](20\d\d)\b/g),
      (x) => [+x[2], +x[1]],
    ),
    Array.from(
      text.matchAll(
        /\b(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*\.?[-/, ]+(?:de(?:l)? )?(20\d\d)\b/gi,
      ),
      (x) => {
        const names = "ene feb mar abr may jun jul ago sep oct nov dic".split(
          " ",
        );
        return [+x[2], names.indexOf(x[1].toLowerCase()) + 1];
      },
    ),
  );
  const limit = now.getUTCFullYear() * 12 + now.getUTCMonth() + 1;
  const last = dates
    .filter(([y, m]) => y * 12 + m <= limit)
    .sort((a, b) => b[0] * 12 + b[1] - (a[0] * 12 + a[1]))[0];
  return last
    ? { year: last[0], lastMonth: last[1] }
    : { year: now.getUTCFullYear(), lastMonth: now.getUTCMonth() + 1 };
}

/** Lee las líneas de un extracto en PDF: fecha, descripción y valor. */
export function rowsFromLines(
  lines: string[],
  options: DateOptions & { card?: boolean },
): ParsedFile {
  const parsed: (ImportRow & { signed: number; balance: number | null })[] = [];
  const unread: string[] = [];
  for (const line of lines) {
    const date = readDate(line, options);
    if (!date) continue;
    // Algunos extractos traen dos fechas: la de compra y la de registro
    const second = readDate(date.rest, options);
    const rest = second ? second.rest : date.rest;
    const amounts = findAmounts(rest);
    if (!amounts.length || amounts[0].value === 0) continue;
    if (/\bsaldo (inicial|final|anterior|actual)\b/i.test(rest)) continue;
    const [first] = amounts;
    let text = rest;
    for (const a of [...amounts].reverse())
      text = `${text.slice(0, a.index)} ${text.slice(a.index + a.length)}`;
    const description = cleanDescription(text.replace(/\$/g, " "));
    if (!/[a-z]{2}/i.test(description)) {
      unread.push(line);
      continue;
    }
    const value = Math.abs(first.value);
    const direction = first.signed
      ? first.value < 0 === !options.card
        ? "out"
        : "in"
      : guessDirection(description);
    parsed.push({
      day: date.day,
      description,
      amount: value,
      direction,
      category: null,
      signed: direction === "in" ? value : -value,
      balance: amounts.length === 2 ? amounts[1].value : null,
    });
  }

  // Con saldos, la diferencia entre líneas corrige el sentido
  if (
    !options.card &&
    parsed.length > 2 &&
    parsed.every((r) => r.balance !== null)
  )
    // El saldo de una tarjeta es deuda: no sirve para saber el sentido
    for (let i = 1; i < parsed.length; i++) {
      const change = (parsed[i].balance ?? 0) - (parsed[i - 1].balance ?? 0);
      if (Math.abs(Math.abs(change) - parsed[i].amount) < 1) {
        parsed[i].direction = change > 0 ? "in" : "out";
        parsed[i].signed = change;
      }
    }
  return {
    rows: parsed.map(({ signed: _s, balance: _b, ...row }) => row),
    unread,
    balanced: checkBalances(parsed),
  };
}

export interface TextItem {
  text: string;
  x: number;
  y: number;
  width: number;
}

/** Une los pedazos de texto de una página en líneas, de arriba a abajo. */
export function linesFromItems(items: TextItem[]) {
  const lines: { y: number; items: TextItem[] }[] = [];
  for (const item of [...items].sort((a, b) => b.y - a.y)) {
    if (!item.text.trim()) continue;
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - item.y) <= 3) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines.map((line) => {
    let end = -Infinity;
    return line.items
      .sort((a, b) => a.x - b.x)
      .reduce((text, item) => {
        const joined = item.x - end < 1 ? "" : " ";
        end = item.x + item.width;
        return text + (text ? joined : "") + item.text;
      }, "")
      .replace(/\s+/g, " ")
      .trim();
  });
}

/** CSV o texto separado por tabulaciones, con comillas. */
export function parseCsv(text: string): string[][] {
  const head = text.split(/\r?\n/).slice(0, 20).join("\n");
  const delimiter = ["\t", ";", ",", "|"]
    .map((d) => ({ d, count: head.split(d).length }))
    .sort((a, b) => b.count - a.count)[0].d;
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) {
      rows[rows.length - 1].push(cell.trim());
      cell = "";
    } else if (c === "\n") {
      rows[rows.length - 1].push(cell.trim());
      rows.push([]);
      cell = "";
    } else if (c !== "\r") cell += c;
  }
  rows[rows.length - 1].push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}

/** Número de cada fila entre las que son idénticas dentro del archivo. */
export function numberCopies<T extends ImportRow>(rows: T[]) {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const key = [
      row.day,
      row.direction,
      row.amount.toFixed(2),
      normalizeText(row.description),
    ].join("|");
    const copy = seen.get(key) ?? 0;
    seen.set(key, copy + 1);
    return { ...row, copy };
  });
}

/** Tapa números de cuenta, tarjeta y documento antes de enviar texto a la IA. */
export const maskNumbers = (text: string) =>
  text
    .replace(/\b\d{4}([ -])\d{4}\1\d{4}\1\d{1,7}\b/g, "####")
    .replace(/(?<![\d.,])\d{8,}(?![\d]|[.,]\d)/g, (n) =>
      /^20\d\d(0[1-9]|1[0-2])([0-2]\d|3[01])$/.test(n) ? n : "####",
    );

/** Divide el texto en partes sin cortar líneas. */
export function splitText(lines: string[], size = 9000) {
  const parts: string[] = [];
  let part = "";
  for (const raw of lines) {
    const line = raw.slice(0, 1000);
    if (part && part.length + line.length + 1 > size) {
      parts.push(part);
      part = "";
    }
    part += (part ? "\n" : "") + line;
  }
  return part ? [...parts, part] : parts;
}
