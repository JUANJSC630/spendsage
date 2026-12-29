import { formatCop, formatNumber, monthLabel } from "@/lib/format";
import { addMonths, dueIn, type DebtView } from "./debts";

export interface MonthData {
  key: string;
  income: number;
  spending: number;
  /** Gasto por categoría, ya registrado. */
  categories: { slug: string; name: string; bucket: string; amount: number }[];
  /** Salidas del banco que nadie ha clasificado. */
  unknown: { count: number; amount: number };
  /** Entradas del banco sin clasificar. */
  unknownIn: number;
  cash: number;
}

export interface DiagnoseInput {
  /** Del más viejo al más nuevo. El último es el mes en curso. */
  months: MonthData[];
  debts: DebtView[];
  /** Mes normal de 4 pagos, o null si no hay sueldo configurado. */
  plan: { net: number; fixed: number; fun: number; invest: number } | null;
  recurring: { description: string; amount: number; category: string }[];
  recurringFixed: number;
  connected: boolean;
}

export interface Finding {
  id: string;
  level: "high" | "medium" | "good";
  title: string;
  detail: string;
  action: string;
  /** Pesos al mes en juego, para ordenar. */
  amount: number;
}

const DIGITAL = ["suscripciones", "herramientas_trabajo", "hosting_servidores"];

const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * Busca los problemas con reglas fijas y las cifras de la persona.
 * No usa IA: el mismo dato siempre da el mismo resultado.
 */
export function diagnose(input: DiagnoseInput) {
  const findings: Finding[] = [];
  const current = input.months[input.months.length - 1];
  const closed = input.months
    .slice(0, -1)
    .filter(
      (m) =>
        m.income > 0 ||
        m.spending > 0 ||
        m.unknown.amount > 0 ||
        m.unknownIn > 0,
    );
  // Sin meses completos se usa el actual
  const base = closed.length ? closed.slice(-3) : [current];
  const income = mean(base.map((m) => m.income));
  const spending = mean(base.map((m) => m.spending));
  const unknown = mean(base.map((m) => m.unknown.amount));
  const unknownCount = base.reduce((sum, m) => sum + m.unknown.count, 0);
  const outflow = spending + unknown;
  const unknownIn = mean(base.map((m) => m.unknownIn));
  // Pudo ser ingreso, préstamo o plata propia: con esa duda no hay déficit seguro
  const maxIncome = income + unknownIn;
  const reference = input.plan?.net || income;

  const add = (finding: Finding) => findings.push(finding);

  if (income > 0 && outflow > maxIncome)
    add({
      id: "deficit",
      level: "high",
      title: "Sale más plata de la que entra",
      detail: `En promedio entran ${formatCop(maxIncome)} y salen ${formatCop(outflow)} al mes.`,
      action: `Recorta ${formatCop(outflow - maxIncome)} al mes para quedar en cero. Empieza por los gustos y las compras a cuotas.`,
      amount: outflow - maxIncome,
    });

  if (unknownIn > 0 && unknownIn >= income * 0.1)
    add({
      id: "unknown-in",
      level: "medium",
      title: `Faltan por clasificar ${formatCop(unknownIn)} que entran al mes`,
      detail:
        "Sin saber si es sueldo, un préstamo o plata tuya de otra cuenta, no se puede confirmar si gastas más de lo que ganas.",
      action: "Clasifica las entradas en Movimientos.",
      amount: 0,
    });

  if (outflow > 0 && unknown / outflow >= 0.15)
    add({
      id: "unknown",
      level: "high",
      title: `No se sabe a dónde va el ${pct(unknown, outflow)} % de tus salidas`,
      detail: `${plural(unknownCount, "movimiento", "movimientos")} sin clasificar suman ${formatCop(unknown)} al mes. Casi siempre son transferencias a llaves, que llegan sin el nombre de quien recibe.`,
      action:
        "Clasifica primero los más grandes en Movimientos. Mientras tanto, paga con tarjeta o PSE, que sí dejan el nombre del comercio.",
      amount: unknown,
    });

  const active = input.debts.filter((d) => d.active);
  const next = addMonths(current.key, 1);
  const monthlyDebt = Math.max(dueIn(active, current.key), dueIn(active, next));
  const priced = active.filter((d) => d.extraCost > 0);
  if (priced.length) {
    const cost = priced.reduce((sum, d) => sum + d.extraCost, 0);
    const worst = [...priced].sort((a, b) => b.extraPct - a.extraPct)[0];
    const share = pct(monthlyDebt, reference);
    add({
      id: "debt",
      level: share >= 10 || worst.extraPct >= 20 ? "high" : "medium",
      title: `Comprar a cuotas te cuesta ${formatCop(cost)} de más`,
      detail: `Según tus correos tienes ${plural(priced.length, "compra activa", "compras activas")} con ${formatCop(monthlyDebt)} de cuotas al mes${share ? `, el ${share} % de tu ingreso` : ""}. La más cara es ${worst.store}: pagas ${formatNumber(Math.round(worst.extraPct))} % más${worst.ratePct ? `, con ${formatNumber(worst.ratePct)} % efectivo anual` : ""}.`,
      action: `Pregunta a ${worst.lender} cuánto cuesta pagar hoy el total de ${worst.store} y compáralo con ${formatCop(worst.pendingTotal)}, lo que falta en cuotas.`,
      amount: monthlyDebt,
    });
  }

  const since = addMonths(current.key, -2);
  const recent = input.debts.filter(
    (d) =>
      d.kind === "installments" &&
      d.purchasedAt.toISOString().slice(0, 7) >= since,
  );
  if (recent.length >= 2) {
    const borrowed = recent.reduce((sum, d) => sum + d.principal, 0);
    add({
      id: "debt-cycle",
      level: recent.length >= 3 ? "high" : "medium",
      title: `${recent.length} compras nuevas a cuotas en 3 meses`,
      detail: `Suman ${formatCop(borrowed)}. Cada una compromete sueldo que todavía no has recibido.`,
      action:
        "Antes de la próxima, espera 48 horas y divide el precio entre los meses que te tomaría ahorrarlo.",
      amount: borrowed / 3,
    });
  }

  if (input.plan) {
    const committed = input.recurringFixed;
    if (committed > input.plan.fixed)
      add({
        id: "fixed",
        level: "high",
        title: "Tus gastos fijos no caben en el plan",
        detail: `Suman ${formatCop(committed)} y el máximo en un mes de 4 pagos es ${formatCop(input.plan.fixed)}.`,
        action: `Baja o cancela ${formatCop(committed - input.plan.fixed)} en recurrentes.`,
        amount: committed - input.plan.fixed,
      });
    else if (committed > 0)
      add({
        id: "fixed",
        level: "good",
        title: "Tus gastos fijos caben en tu sueldo",
        detail: `Suman ${formatCop(committed)} de un máximo de ${formatCop(input.plan.fixed)}.`,
        action: "El problema no está en los recibos de cada mes.",
        amount: 0,
      });

    const byBucket = (bucket: string) =>
      mean(
        base.map((m) =>
          m.categories
            .filter((c) => c.bucket === bucket)
            .reduce((sum, c) => sum + c.amount, 0),
        ),
      );
    const fun = byBucket("fun");
    if (fun > input.plan.fun) {
      const totals = new Map<string, number>();
      for (const m of base)
        for (const c of m.categories)
          if (c.bucket === "fun")
            totals.set(c.name, (totals.get(c.name) ?? 0) + c.amount);
      const top = Array.from(totals)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([name, total]) => `${name} (${formatCop(total / base.length)})`);
      add({
        id: "fun",
        level: "medium",
        title: "Los gustos pasan tu límite",
        detail: `Gastas ${formatCop(fun)} al mes y el plan da para ${formatCop(input.plan.fun)}. Lo que más pesa: ${top.join(" y ")}.`,
        action: `Baja ${formatCop(fun - input.plan.fun)} al mes. Ponle un presupuesto a cada una.`,
        amount: fun - input.plan.fun,
      });
    }

    const invest = byBucket("invest");
    if (invest < input.plan.invest * 0.5)
      add({
        id: "savings",
        level: "medium",
        title:
          invest > 0 ? "Ahorras menos de la mitad" : "No hay ahorro registrado",
        detail: `La meta es ${formatCop(input.plan.invest)} al mes y se registran ${formatCop(invest)}.`,
        action:
          "Separa el ahorro el mismo viernes que te pagan, antes de gastar. Empieza por el fondo de emergencia.",
        amount: input.plan.invest - invest,
      });
  }

  const cash = mean(base.map((m) => m.cash));
  if (reference > 0 && cash / reference >= 0.08)
    add({
      id: "cash",
      level: "medium",
      title: `Retiras ${formatCop(cash)} en efectivo al mes`,
      detail: `Es el ${pct(cash, reference)} % de tu ingreso y no queda registro de en qué se gasta.`,
      action:
        "Fija un solo retiro por semana con un valor igual, y anota en qué se fue.",
      amount: cash,
    });

  const digital = input.recurring.filter((r) => DIGITAL.includes(r.category));
  const digitalTotal = digital.reduce((sum, r) => sum + r.amount, 0);
  if (digital.length >= 3 && digitalTotal >= 100_000)
    add({
      id: "subscriptions",
      level: "medium",
      title: `${digital.length} suscripciones suman ${formatCop(digitalTotal)}`,
      detail: `Son ${formatCop(digitalTotal * 12)} al año: ${[...digital]
        .sort((a, b) => b.amount - a.amount)
        .map((r) => r.description)
        .slice(0, 6)
        .join(", ")}.`,
      action: "Marca cuáles usaste en los últimos 30 días y cancela las demás.",
      amount: digitalTotal,
    });

  if (closed.length >= 3) {
    const last = closed[closed.length - 1];
    const before = closed.slice(-3, -1);
    const rises = last.categories
      .map((c) => {
        const usual = mean(
          before.map(
            (m) => m.categories.find((x) => x.slug === c.slug)?.amount ?? 0,
          ),
        );
        return { ...c, usual, rise: c.amount - usual };
      })
      .filter(
        (c) => c.usual > 0 && c.rise >= 100_000 && c.rise / c.usual >= 0.3,
      )
      .sort((a, b) => b.rise - a.rise);
    if (rises[0])
      add({
        id: "rising",
        level: "medium",
        title: `${rises[0].name} subió ${pct(rises[0].rise, rises[0].usual)} %`,
        detail: `Pasó de ${formatCop(rises[0].usual)} a ${formatCop(rises[0].amount)} en ${monthLabel(last.key).toLowerCase()}.`,
        action: "Revisa esas transacciones y decide cuáles no repetir.",
        amount: rises[0].rise,
      });
  }

  const order = { high: 0, medium: 1, good: 2 };
  findings.sort(
    (a, b) => order[a.level] - order[b.level] || b.amount - a.amount,
  );

  return {
    findings,
    period: base.map((m) => m.key),
    income,
    spending,
    unknown,
    unknownIn,
    monthlyDebt,
    /** Sin esto el resultado sería una conclusión sobre datos vacíos. */
    enoughData: input.connected && (income > 0 || outflow > 0),
  };
}

export type Diagnosis = ReturnType<typeof diagnose>;

/** Informe semanal en texto, para el correo. */
export function reportText(diagnosis: Diagnosis, url: string) {
  const problems = diagnosis.findings.filter((f) => f.level !== "good");
  if (!problems.length) return null;
  const top = problems
    .slice(0, 3)
    .map((f, i) => `${i + 1}. ${f.title}\n${f.detail}\nQué hacer: ${f.action}`)
    .join("\n\n");
  return {
    subject: `Tus finanzas esta semana: ${problems[0].title}`,
    body: `${top}\n\nVer todo: ${url}/advisor\n\nEsto es información para organizarte, no asesoría financiera profesional.`,
  };
}
