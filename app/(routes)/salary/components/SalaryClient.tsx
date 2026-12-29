"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, BadgeCheck, PiggyBank } from "lucide-react";
import toast from "react-hot-toast";
import { useSalary, type SalaryMonth } from "@/hooks/use-salary";
import { useCreateGoal, useSavingsGoals } from "@/hooks/use-savings-goals";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import {
  formatCop,
  formatDay,
  formatNumber,
  monthLabel,
  MONTHS,
} from "@/lib/format";
import {
  minWage,
  monthsToGoal,
  PAYMENTS_PER_MONTH,
  planMonth,
} from "@/lib/income";
import { countWeekday, monthKey, today } from "@/lib/period";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProfileForm } from "./ProfileForm";

const stagger = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.07 } },
};
const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] },
  },
};

const WEEKDAYS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];
const SCENARIOS = [-15, -10, -5, 0, 5, 10, 15];
const EMERGENCY_GOAL = "Fondo de emergencia";

const weekdayPlural = (day: number) =>
  WEEKDAYS[day].endsWith("s") ? WEEKDAYS[day] : `${WEEKDAYS[day]}s`;

const shiftMonth = (key: string, offset: number) => {
  const [y, m] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + offset, 1));
  return monthKey(date.getUTCFullYear(), date.getUTCMonth() + 1);
};

function duration(months: number) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [
    years && `${years} ${years === 1 ? "año" : "años"}`,
    rest && `${rest} ${rest === 1 ? "mes" : "meses"}`,
  ]
    .filter(Boolean)
    .join(" y ");
}

export function SalaryClient() {
  const now = today();
  const currentMonth = monthKey(now.year, now.month);
  const [month, setMonth] = useState(currentMonth);
  const { data, isLoading, isError } = useSalary(month);
  const months = Array.from({ length: 18 }, (_, i) =>
    shiftMonth(currentMonth, i - 5),
  );

  return (
    <motion.div
      className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-[calc(2rem+env(safe-area-inset-bottom))] w-full"
      variants={stagger}
      initial="hidden"
      animate="visible"
    >
      <motion.div
        variants={fadeUp}
        className="mb-6 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Sueldo
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {data?.rate
              ? `Dólar oficial (TRM) ${formatCop(data.rate.value)}, desde el ${formatDay(data.rate.validFrom)}`
              : "De dólares a lo que puedes repartir en pesos"}
          </p>
        </div>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger
            className="w-48 bg-white border-slate-200"
            aria-label="Mes"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {months.map((key) => (
              <SelectItem key={key} value={key}>
                {monthLabel(key)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </motion.div>

      {isLoading ? (
        <div className="space-y-5">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-48 rounded-2xl bg-slate-100 animate-pulse"
            />
          ))}
        </div>
      ) : isError || !data ? (
        <Notice>
          No se pudo cargar tu sueldo. Recarga la página en un momento.
        </Notice>
      ) : (
        <Content data={data} currentMonth={currentMonth} />
      )}
    </motion.div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-5 flex gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-800">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

function Content({
  data,
  currentMonth,
}: {
  data: SalaryMonth;
  currentMonth: string;
}) {
  const { colorTheme } = useSyncColorTheme();
  const { plan, profile, rate } = data;
  const ready = plan && rate && plan.usd > 0;
  const rules = { ...profile, spreadPct: data.spread.pct };

  return (
    <>
      {!rate && (
        <Notice>
          No hay una TRM guardada y la fuente oficial no responde. Los valores
          aparecerán cuando vuelva.
        </Notice>
      )}
      {rate?.stale && (
        <Notice>
          La fuente oficial no responde. Se usa la última TRM guardada, del{" "}
          {formatDay(rate.validFrom)}.
        </Notice>
      )}
      {data.minWage.outdated && (
        <Notice>
          Aún no está cargado el salario mínimo de {data.month.slice(0, 4)}. La
          PILA se calcula con el de {data.minWage.year}.
        </Notice>
      )}

      {ready && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-5">
          <motion.section
            variants={fadeUp}
            className="rounded-2xl p-6 text-white"
            style={{ backgroundColor: colorTheme }}
          >
            <p className="text-sm">
              Para repartir en {monthLabel(data.month).toLowerCase()}
            </p>
            <p className="text-3xl sm:text-4xl font-bold tabular-nums mt-1">
              {formatCop(plan.net)}
            </p>
            <p className="text-sm mt-1">
              {plan.payments} {weekdayPlural(profile.payWeekday)} de USD{" "}
              {formatNumber(profile.usdPerPayment)}
            </p>
            <dl className="mt-5 space-y-2 text-sm">
              <Line label="A dólar oficial" value={plan.gross} />
              <Line
                label={`Diferencia de cambio (${formatNumber(data.spread.pct)} %)`}
                value={-(plan.gross - plan.usd * plan.rate)}
              />
              <Line label="Comisión por retiros" value={-plan.fees} />
              <Line label="Salud y pensión (PILA)" value={-plan.pila} />
            </dl>
            <p className="text-xs mt-4">
              {data.spread.samples && profile.autoSpread
                ? `Diferencia medida con ${data.spread.samples === 1 ? "tu último retiro" : `tus últimos ${data.spread.samples} retiros`} de PayPal.`
                : "Diferencia escrita por ti. Se medirá sola al conectar tus correos."}
            </p>
          </motion.section>

          <motion.section
            variants={fadeUp}
            className="rounded-2xl bg-slate-50 p-6"
          >
            <h2 className="text-sm font-semibold text-slate-800">
              Plan y realidad
            </h2>
            <div className="mt-4 space-y-5">
              <Bucket
                label="Gastos fijos"
                pct={profile.fixedPct}
                limit={plan.fixed}
                spent={data.actual.fixed}
                note={`Tus recurrentes fijos suman ${formatCop(data.fixedRecurring)}`}
                color={colorTheme}
              />
              <Bucket
                label="Gustos"
                pct={profile.funPct}
                limit={plan.fun}
                spent={data.actual.fun}
                color={colorTheme}
              />
              <Bucket
                label="Ahorro e inversión"
                pct={profile.investPct}
                limit={plan.invest}
                spent={data.actual.invest}
                goal
                color={colorTheme}
              />
            </div>
            <p className="mt-5 text-xs text-slate-500">
              Ingresos registrados: {formatCop(data.actual.income)}.{" "}
              {data.usdReceived.count > 0 &&
                `PayPal avisó ${data.usdReceived.count} de ${plan.payments} pagos (USD ${formatNumber(data.usdReceived.total)}). `}
              {data.actual.count > 0 && (
                <span className="inline-flex items-center gap-1">
                  <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" />
                  {data.actual.verified} de {data.actual.count} transacciones
                  confirmadas por el banco.
                </span>
              )}
            </p>
          </motion.section>

          <Scenarios rules={rules} data={data} payments={plan.payments} />
          <Outlook
            rules={rules}
            trm={rate.value}
            payWeekday={profile.payWeekday}
            currentMonth={currentMonth}
          />
        </div>
      )}

      <motion.div variants={fadeUp}>
        <ProfileForm
          key={JSON.stringify(profile)}
          profile={profile}
          categories={data.categories}
          measuredSpread={data.spread.samples ? data.spread.pct : null}
        />
      </motion.div>
    </>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="tabular-nums font-semibold">{formatCop(value)}</dd>
    </div>
  );
}

function Bucket({
  label,
  pct,
  limit,
  spent,
  note,
  goal,
  color,
}: {
  label: string;
  pct: number;
  limit: number;
  spent: number;
  note?: string;
  goal?: boolean;
  color: string;
}) {
  const over = !goal && spent > limit;
  const width = limit > 0 ? Math.min(100, (spent / limit) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between gap-3 text-sm">
        <span className="font-medium text-slate-800">
          {label}{" "}
          <span className="text-slate-500 font-normal">
            {formatNumber(pct)} %
          </span>
        </span>
        <span className="tabular-nums text-slate-700 text-right">
          <b className={over ? "text-red-600" : ""}>{formatCop(spent)}</b> de{" "}
          {formatCop(limit)}
        </span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full rounded-full ${over ? "bg-red-500" : ""}`}
          style={{
            width: `${width}%`,
            ...(over ? {} : { backgroundColor: color }),
          }}
        />
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        {over
          ? `Te pasaste por ${formatCop(spent - limit)}.`
          : goal
            ? spent >= limit
              ? "Meta del mes cumplida."
              : `Faltan ${formatCop(limit - spent)}.`
            : `Quedan ${formatCop(limit - spent)}.`}
        {note && ` ${note}.`}
      </p>
    </div>
  );
}

type Rules = Parameters<typeof planMonth>[0];

function Scenarios({
  rules,
  data,
  payments,
}: {
  rules: Rules;
  data: SalaryMonth;
  payments: number;
}) {
  const trm = data.rate?.value ?? 0;
  return (
    <motion.section variants={fadeUp} className="rounded-2xl bg-slate-50 p-6">
      <h2 className="text-sm font-semibold text-slate-800">
        Si el dólar cambia
      </h2>
      <table className="mt-3 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="font-normal py-1">TRM</th>
            <th className="font-normal text-right">Para repartir</th>
            <th className="font-normal text-right">Fijos</th>
          </tr>
        </thead>
        <tbody>
          {SCENARIOS.map((change) => {
            const value = trm * (1 + change / 100);
            const plan = planMonth(rules, value, payments, data.minWage.value);
            const short = plan.fixed < data.fixedRecurring;
            return (
              <tr
                key={change}
                className={
                  change === 0
                    ? "font-bold text-slate-900"
                    : "text-slate-600 border-t border-slate-100"
                }
              >
                <td className="py-1.5">
                  {formatCop(value)}{" "}
                  <span className="text-xs font-normal text-slate-500">
                    {change === 0
                      ? "hoy"
                      : `${change > 0 ? "+" : ""}${change} %`}
                  </span>
                </td>
                <td className="text-right">{formatCop(plan.net)}</td>
                <td className="text-right">
                  {data.fixedRecurring > 0 ? (
                    <span
                      className={short ? "text-red-600" : "text-emerald-700"}
                    >
                      {short ? "No alcanza" : "Alcanza"}
                    </span>
                  ) : (
                    "-"
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </motion.section>
  );
}

function Outlook({
  rules,
  trm,
  payWeekday,
  currentMonth,
}: {
  rules: Rules;
  trm: number;
  payWeekday: number;
  currentMonth: string;
}) {
  const { data: goals } = useSavingsGoals();
  const { mutate: createGoal, isPending } = useCreateGoal();
  const [year] = currentMonth.split("-").map(Number);
  const average = planMonth(
    rules,
    trm,
    PAYMENTS_PER_MONTH,
    minWage(year).value,
  );
  const fund = average.net * 6;
  const fundMonths = monthsToGoal(fund, average.invest);
  const freedom = average.net * 300;
  const freedomMonths = monthsToGoal(freedom, average.invest, 4);
  const hasFund = goals?.some((g) => g.name === EMERGENCY_GOAL);

  const upcoming = Array.from({ length: 12 }, (_, i) => {
    const key = shiftMonth(currentMonth, i);
    const [y, m] = key.split("-").map(Number);
    return { key, payments: countWeekday(y, m, payWeekday) };
  });
  const long = upcoming.filter((m) => m.payments === 5);

  return (
    <motion.section variants={fadeUp} className="rounded-2xl bg-slate-50 p-6">
      <h2 className="text-sm font-semibold text-slate-800">A largo plazo</h2>
      <div className="mt-3 space-y-4 text-sm text-slate-600">
        <div>
          <p className="font-medium text-slate-800">
            Fondo de emergencia: {formatCop(fund)}
          </p>
          <p>
            Seis meses de ingresos.{" "}
            {fundMonths &&
              `Lo reúnes en ${duration(fundMonths)} con tu ${formatNumber(rules.investPct)} %.`}
          </p>
          {goals && !hasFund && (
            <button
              onClick={() =>
                createGoal(
                  {
                    name: EMERGENCY_GOAL,
                    targetAmount: String(Math.round(fund)),
                  },
                  {
                    onSuccess: () => toast.success("Meta creada"),
                    onError: () => toast.error("No se pudo crear la meta"),
                  },
                )
              }
              disabled={isPending}
              className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              <PiggyBank className="h-3.5 w-3.5" /> Crear como meta
            </button>
          )}
        </div>
        <div>
          <p className="font-medium text-slate-800">
            Vivir de tus inversiones: {formatCop(freedom)}
          </p>
          <p>
            300 veces tu ingreso mensual.{" "}
            {freedomMonths &&
              `Unos ${duration(freedomMonths)}, suponiendo 4 % anual por encima de la inflación. Nadie garantiza ese rendimiento.`}
          </p>
        </div>
        <div>
          <p className="font-medium text-slate-800">
            Meses de 5 pagos en el próximo año
          </p>
          <p>
            {long
              .map((m) => MONTHS[Number(m.key.slice(5)) - 1].toLowerCase())
              .join(", ")}
            . Organiza tus gastos con los de 4.
          </p>
        </div>
      </div>
    </motion.section>
  );
}
