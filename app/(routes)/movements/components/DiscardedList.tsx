"use client";

import toast from "react-hot-toast";
import { useAnswerClarity, type Discarded } from "@/hooks/use-clarity";
import { formatCop, formatDay } from "@/lib/format";
import { sourceName } from "@/lib/imports/banks";
import { bogotaDay } from "@/lib/period";

/** Lo que no suma por estar repetido, con el que se quedó en su lugar. */
export function DiscardedList({ rows }: { rows: Discarded[] }) {
  const { mutate: answer, isPending } = useAnswerClarity();
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li
          key={r.id}
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-white px-4 py-3"
        >
          <div className="min-w-0 flex-1 basis-52">
            <p className="truncate text-sm font-medium text-slate-800">
              {r.description}
            </p>
            <p className="text-xs text-slate-500">
              {sourceName(r.source)}, {formatDay(bogotaDay(new Date(r.date)))}
            </p>
            {r.kept && (
              <p className="text-xs text-slate-600">
                Ya cuenta en {r.kept.description}, {sourceName(r.kept.source)},{" "}
                {formatDay(bogotaDay(new Date(r.kept.date)))}
              </p>
            )}
          </div>
          <span className="text-sm font-bold tabular-nums text-slate-800">
            {formatCop(r.amount)}
          </span>
          <button
            disabled={isPending}
            onClick={() =>
              answer(
                { action: "restore", id: r.id },
                {
                  onSuccess: () => toast.success("Vuelve a contar"),
                  onError: () => toast.error("No se pudo guardar"),
                },
              )
            }
            className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50"
          >
            No era repetido
          </button>
        </li>
      ))}
    </ul>
  );
}
