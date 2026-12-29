import { parseMonthKey } from "@/lib/period";

const cop = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });

/** Pesos colombianos sin centavos: $1.300.000 */
export const formatCop = (value: number) =>
  `${value < 0 ? "-" : ""}$${cop.format(Math.abs(Math.round(value)))}`;

export const formatNumber = (value: number) => decimal.format(value);

export const MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

export const monthLabel = (key: string) => {
  const { year, month } = parseMonthKey(key);
  return `${MONTHS[month - 1]} ${year}`;
};

/** "2026-12-29" a "29/12/2026" */
export const formatDay = (day: string) => day.split("-").reverse().join("/");
