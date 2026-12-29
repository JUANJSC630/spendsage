"use client";

import toast from "react-hot-toast";
import { useAcceptRecurring } from "@/hooks/use-advisor";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import type { RecurringSuggestion } from "@/lib/advisor/recurring";
import { formatCop } from "@/lib/format";

export function Repeated({
  suggestions,
}: {
  suggestions: RecurringSuggestion[];
}) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: accept, isPending } = useAcceptRecurring();
  const save = (items: RecurringSuggestion[]) =>
    accept(items, {
      onSuccess: () => toast.success("Agregado a Recurrentes"),
      onError: () => toast.error("No se pudo agregar"),
    });

  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-800">
          Pagos que se repiten y no tienes en Recurrentes
        </h2>
        {suggestions.length > 1 && (
          <button
            onClick={() => save(suggestions)}
            disabled={isPending}
            className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: colorTheme }}
          >
            Agregar todos
          </button>
        )}
      </div>
      <ul className="mt-4 space-y-2">
        {suggestions.map((s) => (
          <li
            key={s.matchText}
            className="flex items-center gap-3 rounded-xl bg-white px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">
                {s.description}
              </p>
              <p className="text-xs text-slate-500">
                Visto en {s.months} meses, día {s.dayOfMonth}
              </p>
            </div>
            <span className="text-sm font-bold tabular-nums text-slate-700">
              {formatCop(s.amount)}
            </span>
            <button
              onClick={() => save([s])}
              disabled={isPending}
              className="rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50"
              style={{ color: colorTheme }}
            >
              Agregar
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
