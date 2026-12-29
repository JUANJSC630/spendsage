/** Salario mínimo mensual por año (decretos 1469 de 2025 y 1985 de 2026). */
export const MIN_WAGE: Record<number, number> = {
  2026: 1_750_905,
  2027: 1_927_746,
};

/** Usa el del año o, si aún no se conoce, el último disponible. */
export function minWage(year: number) {
  const known = Object.keys(MIN_WAGE)
    .map(Number)
    .sort((a, b) => a - b);
  const match = known.filter((y) => y <= year).pop() ?? known[0];
  return { value: MIN_WAGE[match], year: match, outdated: match < year };
}

export interface IncomeRules {
  usdPerPayment: number;
  spreadPct: number;
  fixedFee: number;
  pilaEnabled: boolean;
  pilaRate: number;
  fixedPct: number;
  funPct: number;
  investPct: number;
}

/**
 * Del sueldo en dólares a lo que se puede repartir en pesos.
 * La PILA se calcula sobre el 40 % del ingreso a TRM, entre 1 y 25 mínimos.
 */
export function planMonth(
  rules: IncomeRules,
  trm: number,
  payments: number,
  wage: number,
) {
  const usd = rules.usdPerPayment * payments;
  const gross = usd * trm;
  const rate = trm * (1 - rules.spreadPct / 100);
  const fees = usd > 0 ? rules.fixedFee * payments : 0;
  const received = Math.max(0, usd * rate - fees);
  const mustPay = rules.pilaEnabled && gross >= wage;
  const base = mustPay ? Math.min(Math.max(gross * 0.4, wage), wage * 25) : 0;
  const pila = (base * rules.pilaRate) / 100;
  const net = Math.max(0, received - pila);
  return {
    payments,
    usd,
    gross,
    rate,
    fees,
    received,
    pilaBase: base,
    pila,
    net,
    fixed: (net * rules.fixedPct) / 100,
    fun: (net * rules.funPct) / 100,
    invest: (net * rules.investPct) / 100,
  };
}

export interface UsdEventLike {
  kind: string;
  amount: number;
  occurredAt: Date;
}

/**
 * Diferencia real entre la TRM y lo que paga PayPal, en %.
 * Une cada retiro en pesos con los pagos en dólares recibidos desde el anterior.
 */
export function calibrateSpread(
  events: UsdEventLike[],
  rateOn: (date: Date) => number | undefined,
  fixedFee: number,
  take = 8,
) {
  const sorted = [...events].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );
  const samples: number[] = [];
  let usd = 0;
  for (const event of sorted) {
    if (event.kind === "payment") {
      usd += event.amount;
      continue;
    }
    const trm = rateOn(event.occurredAt);
    if (usd > 0 && trm) {
      const spread = (1 - (event.amount + fixedFee) / usd / trm) * 100;
      // Fuera de este rango falta algún correo: no sirve como muestra
      if (spread > -2 && spread < 15) samples.push(spread);
    }
    usd = 0;
  }
  const used = samples.slice(-take);
  if (!used.length) return null;
  return {
    spreadPct: used.reduce((a, b) => a + b, 0) / used.length,
    samples: used.length,
  };
}

export type Bucket = "fixed" | "fun" | "invest" | "none";

const DEFAULT_BUCKETS: Record<string, Bucket> = {
  gastos_fijos: "fixed",
  fixed_expenses: "fixed",
  hogar_compartido: "fixed",
  servicios_publicos: "fixed",
  telecomunicaciones: "fixed",
  creditos_cuotas: "fixed",
  impuestos: "fixed",
  impuestos_tasas: "fixed",
  mercado_alimentacion: "fixed",
  alimentacion: "fixed",
  food: "fixed",
  transporte: "fixed",
  transport: "fixed",
  salud: "fixed",
  health: "fixed",
  educacion: "fixed",
  education: "fixed",
  suscripciones: "fixed",
  hosting_servidores: "fixed",
  herramientas_trabajo: "fixed",
  familia: "fixed",
  colaboradores: "fixed",
  ahorro_inversion: "invest",
};

/** Grupo 70-20-10 de una categoría. Lo que no es fijo ni ahorro cuenta como gusto. */
export const bucketOf = (
  slug: string,
  overrides: Record<string, Bucket> = {},
): Bucket => overrides[slug] ?? DEFAULT_BUCKETS[slug] ?? "fun";

/** Pagos que trae un mes promedio cuando se cobra cada semana. */
export const PAYMENTS_PER_MONTH = 365.25 / 7 / 12;

/** Meses para reunir una meta aportando lo mismo cada mes, con rentabilidad real anual. */
export function monthsToGoal(goal: number, monthly: number, yearlyPct = 0) {
  if (goal <= 0) return 0;
  if (monthly <= 0) return null;
  const rate = Math.pow(1 + yearlyPct / 100, 1 / 12) - 1;
  const months =
    rate === 0
      ? goal / monthly
      : Math.log(1 + (goal * rate) / monthly) / Math.log(1 + rate);
  return Math.ceil(months - 1e-9);
}
