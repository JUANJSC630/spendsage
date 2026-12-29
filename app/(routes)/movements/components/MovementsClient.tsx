"use client";

import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { Landmark, Paperclip, Pencil, Sparkles } from "lucide-react";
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
import { sourceName } from "@/lib/imports/banks";
import { useReceipts, type Receipt } from "@/hooks/use-receipts";
import {
  useAnswerClarity,
  useClarity,
  useClassifyMany,
  useIdentify,
} from "@/hooks/use-clarity";
import type { Suggestion } from "@/lib/clarity/suggest";
import { ClarityCard } from "./ClarityCard";
import { DiscardedList } from "./DiscardedList";
import { PairsCard } from "./PairsCard";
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
  const [tab, setTab] = useState<"pending" | "done" | "discarded">("pending");
  const {
    data: clarity,
    isLoading: clarityLoading,
    isError: clarityError,
  } = useClarity();
  const [found, setFound] = useState<Suggestion[]>([]);
  const { mutate: identify, isPending: identifying } = useIdentify();
  const { mutate: classify, isPending: classifying } = useClassifyMany();
  const [visible, setVisible] = useState(PAGE);

  const all = data?.movements ?? [];
  const pending = all.filter((m) => m.status === "pending");
  const done = all.filter((m) => m.status !== "pending");
  // Cada cambio de nombre invalida lo que la IA propuso con el anterior
  const renames = useRef(0);
  const forget = (id: string) => {
    renames.current++;
    setFound((list) => list.filter((s) => s.movementId !== id));
  };

  const discarded = clarity?.discarded ?? [];
  const rows = tab === "pending" ? pending : done;
  // Lo que ya se sabe pesa más que lo que propone la IA
  const suggestions = new Map(
    [...found, ...(clarity?.suggestions ?? [])].map((s) => [s.movementId, s]),
  );
  const ready = pending.flatMap((m) => suggestions.get(m.id) ?? []);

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

      <ClarityCard months={clarity?.months ?? []} />

      <ConnectionCard
        connections={data?.connections ?? []}
        loading={isLoading}
      />

      <PairsCard pairs={clarity?.pairs ?? []} />

      <section className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              ["pending", `Por revisar (${pending.length})`],
              ["done", `Listos (${done.length})`],
              [
                "discarded",
                clarity ? `Repetidos (${discarded.length})` : "Repetidos",
              ],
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

        {tab === "pending" && pending.length > 0 && (
          <div className="mb-4 rounded-xl bg-white p-4">
            <p className="text-sm text-slate-500">
              La IA propone la categoría de los comercios que reconoce. Se
              envían a Claude nombres, valores y tus notas, y tú confirmas. Las
              transferencias sin nombre debes nombrarlas tú.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() => {
                  const started = renames.current;
                  identify(undefined, {
                    onSuccess: (list) => {
                      if (renames.current !== started) {
                        toast.error(
                          "Cambiaste un nombre mientras buscaba. Vuelve a intentarlo.",
                        );
                        return;
                      }
                      setFound(list);
                      toast(
                        list.length
                          ? `Encontró ${list.length} ${list.length === 1 ? "propuesta" : "propuestas"}`
                          : "No reconoció ninguno con seguridad",
                      );
                    },
                    onError: (e) => toast.error(e.message),
                  });
                }}
                disabled={identifying || classifying}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {identifying ? "Buscando..." : "Identificar con IA"}
              </button>
              {ready.length > 0 && (
                <button
                  onClick={() =>
                    classify(ready, {
                      onSuccess: ({ saved }) =>
                        toast.success(`${saved} clasificados`),
                      onError: (e) => toast.error(e.message),
                    })
                  }
                  disabled={identifying || classifying}
                  className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  style={{ backgroundColor: colorTheme }}
                >
                  {classifying
                    ? "Guardando..."
                    : `Aceptar ${ready.length === 1 ? "la propuesta" : `las ${ready.length} propuestas`}`}
                </button>
              )}
            </div>
          </div>
        )}

        {tab === "discarded" && discarded.length > 0 ? (
          <DiscardedList rows={discarded} />
        ) : (tab === "discarded" ? clarityLoading : isLoading) ? (
          <div className="h-32 rounded-xl bg-slate-100 animate-pulse" />
        ) : (tab === "discarded" ? clarityError : isError) ? (
          <p className="py-10 text-center text-sm text-slate-500">
            No se pudieron cargar. Recarga la página en un momento.
          </p>
        ) : tab === "discarded" || rows.length === 0 ? (
          <div className="flex flex-col items-center py-10 text-center text-slate-500">
            <Landmark className="w-8 h-8 text-slate-300 mb-3" />
            <p className="text-sm">
              {tab === "pending"
                ? data?.connections.some((c) => c.lastUsedAt)
                  ? "Todo está clasificado."
                  : "Conecta tu correo o sube un archivo para ver aquí tus movimientos."
                : tab === "discarded"
                  ? "No hay repetidos descartados."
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
                  suggestion={suggestions.get(m.id)}
                  onRenamed={forget}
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
  suggestion,
  onRenamed,
  receipts,
  categories,
  recurring,
}: {
  movement: Movement;
  suggestion?: Suggestion;
  onRenamed: (id: string) => void;
  receipts: Receipt[];
  recurring: RecurringTransaction[];
  categories: TransactionCategory[];
}) {
  const { mutate: review, isPending } = useReviewMovement();
  const { mutate: answer, isPending: renaming } = useAnswerClarity(() =>
    onRenamed(m.id),
  );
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

  const rename = () => {
    const name = window
      .prompt("¿A quién o para qué fue?", m.note ?? "")
      ?.trim()
      .slice(0, 120);
    if (name && name !== m.note)
      answer(
        { action: "rename", id: m.id, name },
        {
          onSuccess: () => toast.success("Guardado"),
          onError: () => toast.error("No se pudo guardar"),
        },
      );
  };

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
      {m.status === "pending" && suggestion && (
        <div className="flex w-full items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
          <p className="min-w-0 text-xs text-slate-600">
            <b>
              {categories.find((c) => c.slug === suggestion.category)?.name ??
                suggestion.category}
            </b>
            . {suggestion.reason}
          </p>
          <button
            onClick={() => onChange(suggestion.category)}
            disabled={isPending}
            className="shrink-0 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            Aceptar
          </button>
        </div>
      )}
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-medium text-slate-800">
          {m.note || m.merchant || m.kind}
        </p>
        <p className="truncate text-xs text-slate-500">
          {(m.fromFile ? dayFormat : dateFormat).format(new Date(m.occurredAt))}
          , {sourceName(m.source)}
          {m.note && m.merchant ? `, ${m.merchant}` : ""}
          {(m.note || m.merchant) && `, ${m.kind}`}
        </p>
        {m.status !== "transfer" && m.status !== "ignored" && (
          <button
            onClick={rename}
            disabled={renaming}
            className="-ml-1 mt-1 flex items-center gap-1 rounded p-1 text-xs font-semibold text-slate-600 disabled:opacity-50"
          >
            <Pencil className="h-3 w-3" />
            {m.note ? "Cambiar nombre" : "Ponerle nombre"}
          </button>
        )}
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
