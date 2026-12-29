"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";
import toast from "react-hot-toast";
import {
  useExtractWithAI,
  useSaveImport,
  type PreviewRow,
} from "@/hooks/use-imports";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { formatCop, formatDay } from "@/lib/format";
import { BANKS } from "@/lib/imports/banks";
import {
  contentLines,
  guessFile,
  parseFile,
  type FileKind,
} from "@/lib/imports/parse-file";
import type { FileContent } from "@/lib/imports/read-file";
import type { Field, ImportRow, Mapping } from "@/lib/imports/rows";
import { bogotaDay } from "@/lib/period";

const KINDS: [FileKind, string][] = [
  ["bank", "Extracto de cuenta"],
  ["card", "Tarjeta de crédito"],
  ["list", "Mi lista de gastos"],
];
const COLUMNS: [Field, string][] = [
  ["date", "Fecha"],
  ["description", "Descripción"],
  ["amount", "Valor"],
  ["debit", "Salidas"],
  ["credit", "Entradas"],
  ["category", "Categoría"],
];
const PAGE = 50;
const control =
  "mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm";

export function FilePreview({
  file,
  content,
  onSaved,
}: {
  file: File;
  content: FileContent;
  onSaved: (result: { saved: number; repeated: number }) => void;
}) {
  const { colorTheme } = useSyncColorTheme();
  const guess = useMemo(() => guessFile(content, file.name), [content, file]);
  const [kind, setKind] = useState<FileKind>(guess.kind);
  const [bank, setBank] = useState(guess.bank);
  const [defaultDay, setDefaultDay] = useState(() => bogotaDay(new Date()));
  const [manual, setManual] = useState<{
    sheet: number;
    mapping: Mapping;
  } | null>(null);
  const [aiRows, setAiRows] = useState<ImportRow[] | null>(null);
  const [changes, setChanges] = useState<
    Record<number, { skip?: boolean; direction?: "in" | "out" }>
  >({});
  const [visible, setVisible] = useState(PAGE);
  const { mutate: save, isPending: saving } = useSaveImport();
  const { mutate: extract, isPending: extracting } = useExtractWithAI();

  const parsed = useMemo(
    () => parseFile(content, { kind, defaultDay, ...manual }),
    [content, kind, defaultDay, manual],
  );
  const rows: PreviewRow[] = (aiRows ?? parsed.rows).map((row, i) => ({
    ...row,
    skip: changes[i]?.skip ?? false,
    direction: changes[i]?.direction ?? row.direction,
  }));
  const chosen = rows.filter((r) => !r.skip);
  const total = (direction: "in" | "out") =>
    chosen
      .filter((r) => r.direction === direction)
      .reduce((sum, r) => sum + r.amount, 0);
  // Sin el banco no se puede saber qué ya llegó por correo
  const needsBank = kind !== "list" && !bank;
  const days = rows.map((r) => r.day).sort();

  // Otra lectura del archivo cambia las filas: los ajustes ya no corresponden
  const reread = (change: () => void) => {
    change();
    setChanges({});
    setVisible(PAGE);
  };
  const adjust = (i: number, change: (typeof changes)[number]) =>
    setChanges((c) => ({ ...c, [i]: { ...c[i], ...change } }));

  const readWithAI = () =>
    extract(
      { lines: contentLines(content), card: kind === "card" },
      {
        onSuccess: ({ rows: found, rejected }) => {
          if (!found.length) {
            toast.error("La IA tampoco encontró movimientos");
            return;
          }
          reread(() => setAiRows(found));
          if (rejected)
            toast(`${rejected} filas se descartaron por no coincidir`);
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <div className="mt-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-600">
          Qué es
          <select
            className={control}
            value={kind}
            onChange={(e) => {
              const value = KINDS.find(([k]) => k === e.target.value)?.[0];
              if (value) reread(() => setKind(value));
            }}
          >
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {kind !== "list" && (
          <label className="text-xs font-semibold text-slate-600">
            Banco
            <select
              className={control}
              value={bank}
              onChange={(e) => setBank(e.target.value)}
            >
              <option value="" disabled>
                Elige el banco
              </option>
              {BANKS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              <option value="otro">Otro</option>
            </select>
          </label>
        )}
        {!parsed.hasDates && !aiRows && (
          <label className="text-xs font-semibold text-slate-600">
            No trae fechas. ¿De qué día son?
            <input
              type="date"
              className={control}
              value={defaultDay}
              onChange={(e) =>
                e.target.value && reread(() => setDefaultDay(e.target.value))
              }
            />
          </label>
        )}
      </div>

      {content.type === "tables" && !aiRows && (
        <ColumnPicker
          key={rows.length ? "found" : "empty"}
          sheets={content.sheets}
          detected={parsed.mapping}
          startOpen={!rows.length}
          value={manual}
          onChange={(value) => reread(() => setManual(value))}
        />
      )}

      {rows.length === 0 ? (
        <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
          No encontré movimientos en este archivo.
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Total label="Sale" value={total("out")} />
            <Total label="Entra" value={total("in")} />
            <div className="col-span-2 rounded-xl bg-white p-3 sm:col-span-1">
              <p className="text-xs text-slate-500">Período</p>
              <p className="text-sm font-semibold tabular-nums text-slate-800">
                {formatDay(days[0])} a {formatDay(days[days.length - 1])}
              </p>
            </div>
          </div>
          <Checks
            balanced={aiRows ? null : parsed.balanced}
            unread={aiRows ? [] : parsed.unread}
            fromAI={!!aiRows}
          />
          <ul className="mt-4 divide-y divide-slate-100 rounded-xl bg-white">
            {rows.slice(0, visible).map((row, i) => (
              <li
                key={i}
                className={`flex items-center gap-3 px-3 py-2 ${row.skip ? "opacity-40" : ""}`}
              >
                <input
                  type="checkbox"
                  aria-label={`Incluir ${row.description}`}
                  className="h-5 w-5 shrink-0"
                  checked={!row.skip}
                  onChange={(e) => adjust(i, { skip: !e.target.checked })}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-800">
                    {row.description}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {formatDay(row.day)}
                    {row.category && `, ${row.category}`}
                  </p>
                </div>
                <span className="text-sm font-bold tabular-nums text-slate-800">
                  {formatCop(row.amount)}
                </span>
                <button
                  onClick={() =>
                    adjust(i, {
                      direction: row.direction === "in" ? "out" : "in",
                    })
                  }
                  aria-label={`${row.direction === "in" ? "Entra" : "Sale"}. Cambiar sentido de ${row.description}`}
                  className={`w-16 shrink-0 rounded-lg py-2 text-xs font-semibold ${row.direction === "in" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}
                >
                  {row.direction === "in" ? "Entra" : "Sale"}
                </button>
              </li>
            ))}
          </ul>
          {rows.length > visible && (
            <button
              onClick={() => setVisible((v) => v + PAGE)}
              className="mt-3 w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-slate-600"
            >
              Ver más ({rows.length - visible})
            </button>
          )}
          <button
            onClick={() =>
              save(
                {
                  name: file.name.slice(0, 200),
                  kind,
                  bank: kind === "list" ? "lista" : bank,
                  rows,
                },
                { onSuccess: onSaved, onError: (e) => toast.error(e.message) },
              )
            }
            disabled={saving || extracting || !chosen.length || needsBank}
            className="mt-4 w-full rounded-xl py-3 text-sm font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: colorTheme }}
          >
            {needsBank
              ? "Elige el banco para guardar"
              : saving
                ? "Guardando..."
                : `Guardar ${chosen.length} ${chosen.length === 1 ? "movimiento" : "movimientos"}`}
          </button>
        </>
      )}

      {!aiRows && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4">
          <p className="min-w-0 flex-1 basis-60 text-sm text-slate-500">
            {rows.length ? "¿Faltan o sobran filas? " : ""}La IA puede leerlo.
            El texto se envía a Claude con los números largos tapados. Puede
            incluir tu nombre y tus movimientos.
          </p>
          <button
            onClick={readWithAI}
            disabled={extracting || saving}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {extracting ? "Leyendo..." : "Leer con IA"}
          </button>
        </div>
      )}
    </div>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-white p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-sm font-semibold tabular-nums text-slate-800">
        {formatCop(value)}
      </p>
    </div>
  );
}

function Checks({
  balanced,
  unread,
  fromAI,
}: {
  balanced: boolean | null;
  unread: string[];
  fromAI: boolean;
}) {
  return (
    <div className="mt-3 space-y-2 text-sm">
      {balanced && (
        <p className="flex items-center gap-2 text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Los saldos del extracto confirman estos valores.
        </p>
      )}
      {balanced === false && (
        <p className="flex items-start gap-2 text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Los saldos del extracto no cuadran con estas filas. Revisa valores y
          sentido antes de guardar.
        </p>
      )}
      {fromAI && (
        <p className="flex items-start gap-2 text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Leído con IA. Cada valor existe en el archivo, pero revisa fechas y
          sentido.
        </p>
      )}
      {unread.length > 0 && (
        <details className="rounded-xl bg-amber-50 p-3 text-amber-800">
          <summary className="cursor-pointer">
            {unread.length === 1
              ? "1 fila no se pudo leer"
              : `${unread.length} filas no se pudieron leer`}
          </summary>
          <ul className="mt-2 space-y-1 break-words text-xs">
            {unread.slice(0, 30).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ColumnPicker({
  sheets,
  detected,
  startOpen,
  value,
  onChange,
}: {
  sheets: { name: string; table: string[][] }[];
  detected: Mapping | null;
  startOpen: boolean;
  value: { sheet: number; mapping: Mapping } | null;
  onChange: (value: { sheet: number; mapping: Mapping } | null) => void;
}) {
  const sheet = value?.sheet ?? 0;
  const mapping = value?.mapping ?? detected ?? {};
  const table = sheets[sheet]?.table ?? [];
  const width = Math.max(0, ...table.slice(0, 50).map((r) => r.length));
  // Un ejemplo dice más que "Columna 3"
  const label = (column: number) => {
    const examples = table
      .slice(0, 50)
      .map((r) => r[column] ?? "")
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");
    return `${column + 1}: ${examples.slice(0, 40) || "vacía"}`;
  };

  return (
    <details open={startOpen || !!value} className="mt-3">
      <summary className="cursor-pointer text-xs font-semibold text-slate-600">
        Ajustar columnas
      </summary>
      <div className="mt-2 grid gap-3 rounded-xl bg-white p-4 sm:grid-cols-3">
        {sheets.length > 1 && (
          <label className="text-xs font-semibold text-slate-600 sm:col-span-3">
            Hoja
            <select
              className={control}
              value={value ? sheet : ""}
              onChange={(e) =>
                onChange(
                  e.target.value === ""
                    ? null
                    : { sheet: Number(e.target.value), mapping },
                )
              }
            >
              <option value="">Todas las que tengan movimientos</option>
              {sheets.map((s, i) => (
                <option key={i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {COLUMNS.map(([field, name]) => (
          <label key={field} className="text-xs font-semibold text-slate-600">
            {name}
            <select
              className={control}
              value={mapping[field] ?? ""}
              onChange={(e) =>
                onChange({
                  sheet,
                  mapping: {
                    ...mapping,
                    [field]:
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                  },
                })
              }
            >
              <option value="">No trae</option>
              {Array.from({ length: width }, (_, i) => (
                <option key={i} value={i}>
                  {label(i)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </details>
  );
}
