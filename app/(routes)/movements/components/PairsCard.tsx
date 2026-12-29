"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import {
  useAnswerClarity,
  type ClarityPair,
  type PairEntry,
} from "@/hooks/use-clarity";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { formatCop, formatDay } from "@/lib/format";
import { sourceName } from "@/lib/imports/banks";
import { bogotaDay } from "@/lib/period";

const PAGE = 5;
const KINDS = {
  same: { title: "¿Es el mismo?", yes: "Sí, dejar uno", no: "Son distintos" },
  transfer: {
    title: "¿Pasaste plata entre tus cuentas?",
    yes: "Sí, no es gasto",
    no: "No, son distintos",
  },
  charge: {
    title: "¿Te cobraron dos veces?",
    yes: null,
    no: "Fueron dos compras",
  },
};

const originOf = (e: PairEntry) =>
  ({
    bank: sourceName(e.source),
    list: "Tu lista",
    typed: "Lo anotaste",
    auto: "Recurrente automático",
  })[e.origin];

export function PairsCard({ pairs }: { pairs: ClarityPair[] }) {
  const [visible, setVisible] = useState(PAGE);
  if (!pairs.length) return null;
  return (
    <section className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-6">
      <h2 className="text-sm font-semibold text-slate-800">
        Por aclarar ({pairs.length})
      </h2>
      <p className="text-sm text-slate-500">
        Hoy cuentan por separado. Nada se une hasta que respondas.
      </p>
      <ul className="mt-4 space-y-2">
        {pairs.slice(0, visible).map((pair) => (
          <PairRow key={`${pair.keep.id}${pair.other.id}`} pair={pair} />
        ))}
      </ul>
      {pairs.length > visible && (
        <button
          onClick={() => setVisible((v) => v + PAGE * 2)}
          className="mt-3 w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-slate-600"
        >
          Ver más ({pairs.length - visible})
        </button>
      )}
    </section>
  );
}

function PairRow({ pair }: { pair: ClarityPair }) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: answer, isPending } = useAnswerClarity();
  const text = KINDS[pair.kind];
  const reply = (action: "merge" | "transfer" | "different") =>
    answer(
      { action, keepId: pair.keep.id, otherId: pair.other.id },
      {
        onSuccess: () => toast.success("Guardado"),
        onError: () => toast.error("No se pudo guardar"),
      },
    );

  return (
    <li className="rounded-xl bg-white p-4">
      <p className="text-sm font-semibold text-slate-800">{text.title}</p>
      <p className="text-xs text-slate-500">{pair.reason}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {[pair.keep, pair.other].map((e) => (
          <div key={e.id} className="min-w-0">
            <p className="text-xs text-slate-500">
              {originOf(e)}, {formatDay(bogotaDay(new Date(e.date)))}
            </p>
            <p className="truncate text-sm font-medium text-slate-800">
              {e.description}
            </p>
            <p className="text-sm font-bold tabular-nums text-slate-800">
              {formatCop(e.amount)}
            </p>
          </div>
        ))}
      </div>
      {pair.kind === "charge" && (
        <p className="mt-3 text-sm text-slate-600">
          La plata sí salió dos veces, por eso las dos cuentan. Si no fueron dos
          compras, reclama al comercio o a tu banco.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {text.yes && (
          <button
            onClick={() =>
              reply(pair.kind === "transfer" ? "transfer" : "merge")
            }
            disabled={isPending}
            className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: colorTheme }}
          >
            {text.yes}
          </button>
        )}
        <button
          onClick={() => reply("different")}
          disabled={isPending}
          className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
        >
          {text.no}
        </button>
      </div>
    </li>
  );
}
