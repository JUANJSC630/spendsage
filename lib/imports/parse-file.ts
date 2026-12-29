import type { FileContent } from "./read-file";
import {
  detectColumns,
  isMonthFirst,
  rowsFromLines,
  rowsFromTable,
  statementPeriod,
  type Mapping,
  type ParsedFile,
} from "./rows";
import { detectBank } from "./banks";

export type FileKind = "bank" | "card" | "list";

export interface ParseChoices {
  kind: FileKind;
  /** Columnas elegidas a mano para una hoja. */
  sheet?: number;
  mapping?: Mapping;
  /** Fecha para las listas que no traen una. */
  defaultDay?: string;
}

const contentLines = (content: FileContent) =>
  content.type === "lines"
    ? content.lines
    : content.type === "image"
      ? []
      : content.sheets.flatMap((s) => s.table.map((r) => r.join(" ")));

/** Qué parece ser el archivo, para proponerlo. La persona lo puede cambiar. */
export function guessFile(content: FileContent, name: string) {
  const text = `${name}\n${contentLines(content).slice(0, 400).join("\n")}`;
  const bank = detectBank(text);
  const card =
    /tarjeta de cr[eé]dito|pago m[ií]nimo|cupo (total|disponible)|fecha l[ií]mite de pago/i.test(
      text,
    );
  const statement = /extracto|saldo|estado de cuenta|movimientos/i.test(text);
  const receipt =
    /factura|recibo|comprobante|tiquete/i.test(text) &&
    !/extracto|estado de cuenta/i.test(text);
  const kind: FileKind = card ? "card" : bank || statement ? "bank" : "list";
  return { bank: bank ?? "", kind, receipt };
}

/** Une todas las hojas reconocidas, o usa solo la que eligió la persona. */
export function parseFile(
  content: FileContent,
  choices: ParseChoices,
): ParsedFile & { hasDates: boolean; mapping: Mapping | null } {
  const lines = contentLines(content);
  const period = statementPeriod(lines.join("\n"));
  const card = choices.kind === "card";
  if (content.type !== "tables")
    return {
      ...rowsFromLines(lines, {
        ...period,
        card,
        monthFirst: isMonthFirst(lines),
      }),
      hasDates: true,
      mapping: null,
    };

  const sheets =
    choices.sheet === undefined
      ? content.sheets
      : content.sheets.slice(choices.sheet, choices.sheet + 1);
  const parts = sheets.flatMap(({ table }) => {
    const layout = choices.mapping
      ? { header: -1, mapping: choices.mapping }
      : detectColumns(table, period);
    if (!layout) return [];
    const { date } = layout.mapping;
    return [
      {
        ...rowsFromTable(table, layout, {
          ...period,
          card,
          monthFirst:
            date !== undefined && isMonthFirst(table.map((r) => r[date] ?? "")),
          fallbackDirection: choices.kind === "list" ? "out" : "guess",
          defaultDay: choices.defaultDay,
        }),
        mapping: layout.mapping,
      },
    ];
  });
  const checked = parts.map((p) => p.balanced).filter((b) => b !== null);
  return {
    rows: parts.flatMap((p) => p.rows),
    unread: parts.flatMap((p) => p.unread),
    balanced: checked.length ? checked.every(Boolean) : null,
    hasDates: parts.every((p) => p.mapping.date !== undefined),
    mapping: parts[0]?.mapping ?? null,
  };
}

export { contentLines };
