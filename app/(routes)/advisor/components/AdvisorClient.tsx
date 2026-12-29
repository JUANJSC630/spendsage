"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";
import toast from "react-hot-toast";
import {
  useAdvisor,
  useCloseDebt,
  useCreateBudgets,
} from "@/hooks/use-advisor";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import type { BudgetSuggestion } from "@/lib/advisor/budgets";
import type { DebtView } from "@/lib/advisor/debts";
import type { Diagnosis, Finding } from "@/lib/advisor/diagnose";
import { formatCop, formatNumber, monthLabel } from "@/lib/format";
import { AdvisorChat } from "./AdvisorChat";
import { Notes } from "./Notes";
import { Repeated } from "./Repeated";

const LEVELS = {
  high: { icon: CircleAlert, color: "text-red-600", label: "Urgente" },
  medium: { icon: AlertTriangle, color: "text-amber-600", label: "Mejorable" },
  good: { icon: CheckCircle2, color: "text-emerald-600", label: "Va bien" },
} as const;

export function AdvisorClient() {
  const { data, isLoading, isError } = useAdvisor();

  return (
    <motion.div
      className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-[calc(2rem+env(safe-area-inset-bottom))] w-full"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
        Asesor
      </h1>
      <p className="text-sm text-slate-500 mt-1 mb-6">
        Qué falla en tus finanzas y qué cambiar primero
      </p>

      {isLoading ? (
        <div className="h-64 rounded-2xl bg-slate-100 animate-pulse" />
      ) : isError || !data ? (
        <p className="rounded-2xl bg-slate-50 p-6 text-sm text-slate-600">
          No se pudo cargar. Recarga la página en un momento.
        </p>
      ) : (
        <div className="space-y-5">
          {data.diagnosis.enoughData ? (
            <Summary diagnosis={data.diagnosis} />
          ) : (
            <p className="rounded-2xl bg-slate-50 p-6 text-sm text-slate-600">
              Todavía no hay datos para un diagnóstico.{" "}
              <Link href="/movements" className="font-semibold underline">
                Conecta tu correo
              </Link>{" "}
              y{" "}
              <Link href="/salary" className="font-semibold underline">
                guarda tu sueldo
              </Link>
              .
            </p>
          )}
          <AdvisorChat />
          <Notes notes={data.notes} />
          {data.recurringSuggestions.length > 0 && (
            <Repeated suggestions={data.recurringSuggestions} />
          )}
          {data.budgetSuggestions.length > 0 && (
            <Budgets suggestions={data.budgetSuggestions} />
          )}
          {data.debts.length > 0 && <Debts debts={data.debts} />}
          <p className="text-xs text-slate-500">
            Es información para organizarte, no asesoría financiera profesional.
          </p>
        </div>
      )}
    </motion.div>
  );
}

function Summary({ diagnosis }: { diagnosis: Diagnosis }) {
  const { period, income, spending, unknown, unknownIn, findings } = diagnosis;
  const months = period.map((key) => monthLabel(key).toLowerCase());
  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <h2 className="text-sm font-semibold text-slate-800">
        {months.length > 1
          ? `Promedio de ${months[0]} a ${months[months.length - 1]}`
          : `Datos de ${months[0]}`}
      </h2>
      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(
          [
            ["Entra al mes", income],
            ["Sale, clasificado", spending],
            ["Sale, sin clasificar", unknown],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl bg-white p-4">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
              {formatCop(value)}
            </dd>
          </div>
        ))}
      </dl>
      {unknownIn > 0 && (
        <p className="mt-2 text-xs text-slate-500">
          Además entran {formatCop(unknownIn)} sin clasificar.
        </p>
      )}
      <ul className="mt-5 space-y-5">
        {findings.map((f) => (
          <FindingRow key={f.id} finding={f} />
        ))}
      </ul>
    </section>
  );
}

function FindingRow({ finding }: { finding: Finding }) {
  const { icon: Icon, color, label } = LEVELS[finding.level];
  return (
    <li className="flex gap-3">
      <Icon
        className={`h-5 w-5 mt-0.5 shrink-0 ${color}`}
        role="img"
        aria-label={label}
      />
      <div className="text-sm">
        <p className="font-semibold text-slate-900">{finding.title}</p>
        <p className="mt-0.5 text-slate-600">{finding.detail}</p>
        <p className="mt-1 text-slate-800">
          <b>Qué hacer:</b> {finding.action}
        </p>
      </div>
    </li>
  );
}

function Budgets({ suggestions }: { suggestions: BudgetSuggestion[] }) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: create, isPending } = useCreateBudgets();
  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <h2 className="text-sm font-semibold text-slate-800">
        Presupuestos sugeridos para este mes
      </h2>
      <p className="mt-1 text-xs text-slate-500">
        Salen de tu gasto promedio. Los gustos se ajustan para caber en tu plan.
        Los que ya tienes no cambian, y cada mes se copian solos.
      </p>
      <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
        {suggestions.map((s) => (
          <li key={s.category} className="flex justify-between gap-3">
            <span className="text-slate-700">{s.name}</span>
            <span className="font-semibold tabular-nums text-slate-900">
              {formatCop(s.amount)}
            </span>
          </li>
        ))}
      </ul>
      <button
        onClick={() =>
          create(undefined, {
            onSuccess: ({ created }) =>
              toast.success(
                created === 1
                  ? "1 presupuesto creado"
                  : `${created} presupuestos creados`,
              ),
            onError: () => toast.error("No se pudieron crear"),
          })
        }
        disabled={isPending}
        className="mt-5 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        style={{ backgroundColor: colorTheme }}
      >
        {isPending ? "Creando..." : "Crear estos presupuestos"}
      </button>
    </section>
  );
}

function Debts({ debts }: { debts: DebtView[] }) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: close, isPending } = useCloseDebt();
  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <h2 className="text-sm font-semibold text-slate-800">Deudas activas</h2>
      <p className="mt-1 text-xs text-slate-500">
        Leídas de los correos de Addi, Sistecrédito y Nu. Las cuotas restantes
        se calculan por fecha: marca las que ya pagaste.
      </p>
      <ul className="mt-4 space-y-2">
        {debts.map((d) => (
          <li
            key={d.id}
            className="rounded-xl bg-white px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2"
          >
            <div className="min-w-0 flex-1 basis-52">
              <p className="text-sm font-medium text-slate-800">{d.store}</p>
              <p className="text-xs text-slate-500">
                {d.lender}
                {d.kind === "installments" &&
                  `, ${d.remaining} de ${d.installments} cuotas, hasta ${monthLabel(d.lastMonth).toLowerCase()}`}
                {d.extraCost > 0 &&
                  `. Pagas ${formatCop(d.extraCost)} de más (${formatNumber(Math.round(d.extraPct))} %)`}
              </p>
            </div>
            <span className="text-sm font-bold tabular-nums text-slate-700">
              {formatCop(d.installment)}
              {d.kind === "installments" && (
                <span className="font-normal text-slate-500"> al mes</span>
              )}
            </span>
            <button
              onClick={() => {
                if (window.confirm(`¿Ya pagaste todo lo de ${d.store}?`))
                  close(d.id, {
                    onSuccess: () => toast.success("Deuda cerrada"),
                    onError: () => toast.error("No se pudo cerrar"),
                  });
              }}
              disabled={isPending}
              className="rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50"
              style={{ color: colorTheme }}
            >
              Ya la pagué
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
