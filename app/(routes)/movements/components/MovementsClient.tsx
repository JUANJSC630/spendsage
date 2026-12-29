"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Landmark, Paperclip } from "lucide-react";
import toast from "react-hot-toast";
import {
  useMovements,
  useReviewMovement,
  type Movement,
  type ReviewInput,
} from "@/hooks/use-movements";
import {
  useTransactionCategories,
  type TransactionCategory,
} from "@/hooks/use-transactions";
import {
  isActiveIn,
  useRecurringTransactions,
  type RecurringTransaction,
} from "@/hooks/use-recurring-transactions";
import { bogotaMonth } from "@/lib/period";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { formatCop } from "@/lib/format";
import { bankName } from "@/lib/imports/banks";
import { useReceipts, type Receipt } from "@/hooks/use-receipts";
import { SimilarCard } from "./SimilarCard";
import { ConnectionCard } from "./ConnectionCard";

const PAGE = 30;

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "America/Bogota",
});

const dayFormat = new Intl.DateTimeFormat("es-CO", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Bogota",
});

export function MovementsClient() {
  const { colorTheme } = useSyncColorTheme();
  const { data, isLoading, isError } = useMovements();
  const { data: categories = [] } = useTransactionCategories();
  const { data: recurring = [] } = useRecurringTransactions();
  const { data: receipts = [] } = useReceipts();
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const [visible, setVisible] = useState(PAGE);

  const all = data?.movements ?? [];
  const pending = all.filter((m) => m.status === "pending");
  const done = all.filter((m) => m.status !== "pending");
  const rows = tab === "pending" ? pending : done;

  return (
    <motion.div
      className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-[calc(2rem+env(safe-area-inset-bottom))] w-full"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
        Movimientos
      </h1>
      <p className="text-sm text-slate-500 mt-1 mb-6">
        Lo que llega de tu correo y de tus archivos, convertido en transacciones
      </p>

      <ConnectionCard
        connections={data?.connections ?? []}
        loading={isLoading}
      />

      <SimilarCard pairs={data?.similar ?? []} />

      <section className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-6">
        <div className="flex gap-2 mb-4">
          {(
            [
              ["pending", `Por revisar (${pending.length})`],
              ["done", `Listos (${done.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => {
                setTab(key);
                setVisible(PAGE);
              }}
              aria-pressed={tab === key}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${tab === key ? "text-white" : "text-slate-600 bg-white"}`}
              style={tab === key ? { backgroundColor: colorTheme } : undefined}
            >
              {label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="h-32 rounded-xl bg-slate-100 animate-pulse" />
        ) : isError ? (
          <p className="py-10 text-center text-sm text-slate-500">
            No se pudieron cargar. Recarga la página en un momento.
          </p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center py-10 text-center text-slate-500">
            <Landmark className="w-8 h-8 text-slate-300 mb-3" />
            <p className="text-sm">
              {tab === "pending"
                ? data?.connections.some((c) => c.lastUsedAt)
                  ? "Todo está clasificado."
                  : "Conecta tu correo o sube un archivo para ver aquí tus movimientos."
                : "Todavía no hay movimientos registrados."}
            </p>
          </div>
        ) : (
          <>
            <ul className="space-y-2">
              {rows.slice(0, visible).map((m) => (
                <MovementRow
                  key={m.id}
                  movement={m}
                  receipts={receipts.filter((r) => r.link?.id === m.id)}
                  categories={categories}
                  recurring={recurring}
                />
              ))}
            </ul>
            {rows.length > visible && (
              <button
                onClick={() => setVisible((v) => v + PAGE)}
                className="mt-4 w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-slate-600"
              >
                Ver más
              </button>
            )}
          </>
        )}
      </section>
    </motion.div>
  );
}

function MovementRow({
  movement: m,
  receipts,
  categories,
  recurring,
}: {
  movement: Movement;
  receipts: Receipt[];
  recurring: RecurringTransaction[];
  categories: TransactionCategory[];
}) {
  const { mutate: review, isPending } = useReviewMovement();
  const incoming = m.direction === "in";
  const options = categories.filter(
    (c) => (c.type === "income") === incoming || c.slug === m.category,
  );
  const month = bogotaMonth(new Date(m.occurredAt));
  const fixed = recurring.filter(
    (r) =>
      isActiveIn(r, month) &&
      incoming ===
        (categories.find((c) => c.slug === r.category)?.type === "income"),
  );
  const value =
    m.status === "imported"
      ? (m.category ?? "")
      : m.status === "pending"
        ? ""
        : `:${m.status}`;

  const onChange = (choice: string) => {
    const input: ReviewInput = choice.startsWith("rec:")
      ? { action: "recurring", recurringId: choice.slice(4) }
      : choice === ":transfer"
        ? { action: "transfer" }
        : choice === ":ignored"
          ? { action: "ignore" }
          : { action: "classify", category: choice };
    review(
      { id: m.id, ...input },
      {
        onSuccess: () =>
          toast.success(
            input.action === "classify" && m.remembers
              ? "Guardado. Este comercio quedará así siempre."
              : "Guardado",
          ),
        onError: () => toast.error("No se pudo guardar"),
      },
    );
  };

  return (
    <li className="rounded-xl bg-white px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-medium text-slate-800">
          {m.note || m.merchant || m.kind}
        </p>
        <p className="truncate text-xs text-slate-500">
          {(m.fromFile ? dayFormat : dateFormat).format(new Date(m.occurredAt))}
          , {m.source === "pse" ? "PSE" : bankName(m.source)}
          {m.note && m.merchant ? `, ${m.merchant}` : ""}
          {(m.note || m.merchant) && `, ${m.kind}`}
        </p>
        {receipts.map((r) => (
          <a
            key={r.id}
            href={`/api/receipts/${r.id}`}
            target="_blank"
            rel="noreferrer"
            className="mt-1 flex items-center gap-1 text-xs font-semibold text-slate-600 underline"
          >
            <Paperclip className="h-3 w-3 shrink-0" />
            <span className="truncate">Soporte: {r.store}</span>
          </a>
        ))}
      </div>
      <span
        className={`text-sm font-bold tabular-nums ${incoming ? "text-emerald-700" : "text-slate-700"}`}
      >
        {incoming ? "+" : ""}
        {formatCop(m.amount)}
      </span>
      <select
        aria-label={`Categoría de ${m.merchant || m.kind}`}
        className="h-10 w-full sm:w-56 rounded-md border border-slate-200 bg-white px-3 text-sm disabled:opacity-50"
        value={value}
        disabled={isPending}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" disabled>
          Elige una categoría
        </option>
        <optgroup label={incoming ? "Ingresos" : "Gastos"}>
          {options.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </optgroup>
        {fixed.length > 0 && (
          <optgroup label="Es el pago de un recurrente">
            {fixed.map((r) => (
              <option key={r.id} value={`rec:${r.id}`}>
                {r.description}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="No registrar">
          <option value=":transfer">Entre mis cuentas</option>
          <option value=":ignored">Ignorar</option>
        </optgroup>
      </select>
    </li>
  );
}
