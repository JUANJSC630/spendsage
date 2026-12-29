import { findAmounts, readAmount, readDate } from "@/lib/imports/values";

export interface ReceiptData {
  store: string;
  amount: number | null;
  day: string | null;
}

const TOTALS = [
  /total a pagar|valor a pagar|total pagado|valor pagado|total factura|gran total|valor total/i,
  /\btotal\b/i,
  /\b(valor|monto|importe|pagaste)\b/i,
];
const NOT_TOTAL =
  /sub ?total|total (iva|impuestos?|descuentos?|items?|art[ií]culos|ahorro)|saldo/i;

/** Valor, fecha y comercio de una factura con texto. Lo dudoso queda vacío. */
export function readReceipt(lines: string[], year: number): ReceiptData {
  const amountIn = (line: string | undefined) => {
    if (!line) return null;
    const found = findAmounts(line);
    const value = found.length
      ? found[found.length - 1].value
      : readAmount(
          line
            .trim()
            .split(/[\s:]+/)
            .pop(),
        );
    return value && value >= 100 ? value : null;
  };
  let amount: number | null = null;
  for (const pattern of TOTALS) {
    for (let i = 0; i < lines.length && !amount; i++)
      if (pattern.test(lines[i]) && !NOT_TOTAL.test(lines[i]))
        amount = amountIn(lines[i]) ?? amountIn(lines[i + 1]);
    if (amount) break;
  }

  const dateIn = (line: string) => {
    for (const x of Array.from(line.matchAll(/(?<![\d.,])\d/g))) {
      const rest = line.slice(x.index);
      // Con año o con el mes en letras: dos números sueltos no son una fecha
      if (
        !/^(\d{4}[-/.]|\d{1,2}[-/.]\d{1,2}[-/.]\d|\d{1,2}[-/. ]+(de )?[a-z]{3})/i.test(
          rest,
        )
      )
        continue;
      const date = readDate(rest, { year });
      if (date) return date.day;
    }
    return null;
  };
  const paid = lines.filter(
    (l) => !/venc|l[ií]mite|resoluci[oó]n|hasta/i.test(l),
  );
  const day =
    [...paid.filter((l) => /fecha|emisi[oó]n/i.test(l)), ...paid]
      .map(dateIn)
      .find(Boolean) ?? null;

  const store =
    lines
      .slice(0, 15)
      .map((l) => l.trim())
      .find(
        (l) =>
          /[a-z]{3}/i.test(l) &&
          !/factura|recibo|comprobante|fecha|p[aá]gina|nit\b|cliente|tel/i.test(
            l,
          ),
      ) ?? "";
  return { store: store.slice(0, 80), amount, day };
}
