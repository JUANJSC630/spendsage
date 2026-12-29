"use client";

import { useState } from "react";
import type { MonthClarity } from "@/lib/clarity/load";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { formatCop, monthLabel } from "@/lib/format";

/** Qué parte de la plata del mes está identificada y qué se descartó. */
export function ClarityCard({ months }: { months: MonthClarity[] }) {
  const { colorTheme } = useSyncColorTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const month =
    months.find((m) => m.key === chosen) ?? months[months.length - 1];
  if (
    !month ||
    months.every((m) => !m.in && !m.out && !m.transfers && !m.discarded)
  )
    return null;

  return (
    <section className="mb-5 rounded-2xl bg-slate-50 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-slate-800">
          Claridad del mes
        </h2>
        <select
          aria-label="Mes"
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
          value={month.key}
          onChange={(e) => setChosen(e.target.value)}
        >
          {[...months].reverse().map((m) => (
            <option key={m.key} value={m.key}>
              {monthLabel(m.key)}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Side
          label="Entra"
          total={month.in}
          unknown={month.unknownIn}
          color={colorTheme}
        />
        <Side
          label="Sale"
          total={month.out}
          unknown={month.unknownOut}
          color={colorTheme}
        />
      </div>
      <ul className="mt-3 space-y-1 text-sm text-slate-600">
        {month.discarded > 0 && (
          <li>
            {month.discarded === 1
              ? "1 repetido descartado"
              : `${month.discarded} repetidos descartados`}{" "}
            por {formatCop(month.discardedAmount)}.{" "}
            {month.discarded === 1 ? "No suma." : "No suman."}
          </li>
        )}
        {month.transfers > 0 && (
          <li>
            {month.transfers === 1
              ? "1 traslado entre tus cuentas"
              : `${month.transfers} traslados entre tus cuentas`}
            . {month.transfers === 1 ? "No suma." : "No suman."}
          </li>
        )}
        {month.unconfirmed > 0 && (
          <li>
            {formatCop(month.unconfirmed)} de gastos anotados sin confirmar por
            el banco. Sí suman.
          </li>
        )}
      </ul>
    </section>
  );
}

function Side({
  label,
  total,
  unknown,
  color,
}: {
  label: string;
  total: number;
  unknown: number;
  color: string;
}) {
  const known = total > 0 ? Math.floor(((total - unknown) / total) * 100) : 0;
  return (
    <div className="rounded-xl bg-white p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-bold tabular-nums text-slate-800">
        {formatCop(total)}
      </p>
      {total > 0 && (
        <>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full"
              style={{ width: `${known}%`, backgroundColor: color }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {unknown > 0
              ? `${known} % identificado. Faltan ${formatCop(unknown)}`
              : "Todo identificado"}
          </p>
        </>
      )}
    </div>
  );
}
