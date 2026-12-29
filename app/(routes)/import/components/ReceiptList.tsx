"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import {
  useDeleteReceipt,
  useLinkReceipt,
  useReceipts,
  type Receipt,
  type ReceiptTarget,
} from "@/hooks/use-receipts";
import { formatCop, formatDay } from "@/lib/format";
import { bogotaDay } from "@/lib/period";

const PAGE = 20;
const dayOf = (date: string) => formatDay(bogotaDay(new Date(date)));

export function ReceiptList() {
  const { data: receipts = [], isError } = useReceipts();
  const [visible, setVisible] = useState(PAGE);
  if (isError)
    return (
      <p className="mt-5 text-sm text-slate-500">
        No se pudieron cargar las facturas. Recarga la página.
      </p>
    );
  if (!receipts.length) return null;
  return (
    <section className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-6">
      <h2 className="text-sm font-semibold text-slate-800">
        Facturas y recibos
      </h2>
      <ul className="mt-3 space-y-2">
        {receipts.slice(0, visible).map((r) => (
          <ReceiptRow key={r.id} receipt={r} />
        ))}
      </ul>
      {receipts.length > visible && (
        <button
          onClick={() => setVisible((v) => v + PAGE)}
          className="mt-3 w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-slate-600"
        >
          Ver más
        </button>
      )}
    </section>
  );
}

function ReceiptRow({ receipt: r }: { receipt: Receipt }) {
  const { mutate: link, isPending: linking } = useLinkReceipt();
  const { mutate: remove, isPending: removing } = useDeleteReceipt();
  const busy = linking || removing;
  const choose = (target: ReceiptTarget | null) =>
    link(
      { id: r.id, target: target && { type: target.type, id: target.id } },
      { onError: () => toast.error("No se pudo guardar") },
    );
  const action = "rounded-lg px-3 py-2 text-xs font-semibold text-slate-600";

  return (
    <li className="rounded-xl bg-white px-4 py-3">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-800">
            {r.store}
          </p>
          <p className="text-xs text-slate-500">{dayOf(r.paidAt)}</p>
        </div>
        <span className="text-sm font-bold tabular-nums text-slate-800">
          {formatCop(r.amount)}
        </span>
      </div>
      <p
        className={`mt-1 text-xs ${r.link ? "text-emerald-700" : "text-amber-800"}`}
      >
        {r.link
          ? `Soporte de ${r.link.description}, ${dayOf(r.link.date)}, ${formatCop(r.link.amount)}`
          : r.options.length
            ? "Elige a qué pago corresponde"
            : "Todavía no aparece el pago. Se enlaza solo cuando llegue."}
      </p>
      {!r.link && r.options.length > 0 && (
        <select
          aria-label={`Pago de ${r.store}`}
          className="mt-2 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
          value=""
          disabled={busy}
          onChange={(e) =>
            choose(r.options.find((o) => o.id === e.target.value) ?? null)
          }
        >
          <option value="" disabled>
            Elige el pago
          </option>
          {r.options.map((o) => (
            <option key={o.id} value={o.id}>
              {dayOf(o.date)}, {formatCop(o.amount)}, {o.description}
            </option>
          ))}
        </select>
      )}
      <div className="-ml-3 mt-1 flex flex-wrap">
        <a
          href={`/api/receipts/${r.id}`}
          target="_blank"
          rel="noreferrer"
          className={action}
        >
          Ver
        </a>
        {r.link && (
          <button
            onClick={() => choose(null)}
            disabled={busy}
            className={action}
          >
            No es de ese pago
          </button>
        )}
        <button
          onClick={() => {
            if (window.confirm(`¿Borrar la factura de ${r.store}?`))
              remove(r.id, {
                onSuccess: () => toast.success("Factura borrada"),
                onError: () => toast.error("No se pudo borrar"),
              });
          }}
          disabled={busy}
          className={action}
        >
          Borrar
        </button>
      </div>
    </li>
  );
}
