"use client";

import toast from "react-hot-toast";
import { useReviewMovement, type Similar } from "@/hooks/use-movements";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { formatCop, formatDay } from "@/lib/format";
import { bogotaDay } from "@/lib/period";

/** Lo anotado y lo que cobró el banco, cuando no coinciden exacto. */
export function SimilarCard({ pairs }: { pairs: Similar[] }) {
  if (!pairs.length) return null;
  return (
    <section className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-6">
      <h2 className="text-sm font-semibold text-slate-800">
        ¿Es el mismo? ({pairs.length})
      </h2>
      <p className="text-sm text-slate-500">
        Se parecen, pero hoy cuentan como dos. Si los unes queda uno, con el
        valor del banco y tu nombre.
      </p>
      <ul className="mt-4 space-y-2">
        {pairs.slice(0, 20).map((pair) => (
          <SimilarRow key={`${pair.bank.id}${pair.own.id}`} pair={pair} />
        ))}
      </ul>
    </section>
  );
}

function SimilarRow({ pair: { bank, own } }: { pair: Similar }) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: review, isPending } = useReviewMovement();
  const answer = (action: "same" | "different") =>
    review(
      { id: bank.id, action, otherId: own.id },
      {
        onSuccess: () =>
          toast.success(action === "same" ? "Unidos" : "Quedan separados"),
        onError: () => toast.error("No se pudo guardar"),
      },
    );

  return (
    <li className="rounded-xl bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ["Tú anotaste", own],
            ["El banco dice", bank],
          ] as const
        ).map(([label, entry]) => (
          <div key={label} className="min-w-0">
            <p className="text-xs text-slate-500">
              {label}, {formatDay(bogotaDay(new Date(entry.date)))}
            </p>
            <p className="truncate text-sm font-medium text-slate-800">
              {entry.description}
            </p>
            <p className="text-sm font-bold tabular-nums text-slate-800">
              {formatCop(entry.amount)}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <button
          onClick={() => answer("same")}
          disabled={isPending}
          className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: colorTheme }}
        >
          Sí, unir
        </button>
        <button
          onClick={() => answer("different")}
          disabled={isPending}
          className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
        >
          No, son distintos
        </button>
      </div>
    </li>
  );
}
