"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import {
  useSaveSalary,
  type SalaryMonth,
  type SalaryProfile,
} from "@/hooks/use-salary";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { formatNumber } from "@/lib/format";
import type { Bucket } from "@/lib/income";
import { Input } from "@/components/ui/input";

const DAYS = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];
const BUCKETS: [Bucket, string][] = [
  ["fixed", "Gasto fijo"],
  ["fun", "Gusto"],
  ["invest", "Ahorro o inversión"],
  ["none", "No contar"],
];

type NumberField =
  | "usdPerPayment"
  | "spreadPct"
  | "fixedFee"
  | "pilaRate"
  | "fixedPct"
  | "funPct"
  | "investPct";

const selectClass =
  "h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm";

/** "3.500" son tres mil quinientos y "512,50" lleva decimales. */
const parseNumber = (text: string) => {
  const clean = text.trim();
  if (clean.includes(","))
    return Number(clean.replace(/\./g, "").replace(",", "."));
  return /^\d{1,3}(\.\d{3})+$/.test(clean)
    ? Number(clean.replace(/\./g, ""))
    : Number(clean);
};

export function ProfileForm({
  profile,
  categories,
  measuredSpread,
}: {
  profile: SalaryProfile;
  categories: SalaryMonth["categories"];
  measuredSpread: number | null;
}) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: save, isPending } = useSaveSalary();
  const [form, setForm] = useState(profile);
  const [text, setText] = useState<Partial<Record<NumberField, string>>>({});

  const numberOf = (key: NumberField) =>
    text[key] === undefined ? form[key] : parseNumber(text[key] ?? "");
  const values = {
    usdPerPayment: numberOf("usdPerPayment"),
    spreadPct: numberOf("spreadPct"),
    fixedFee: numberOf("fixedFee"),
    pilaRate: numberOf("pilaRate"),
    fixedPct: numberOf("fixedPct"),
    funPct: numberOf("funPct"),
    investPct: numberOf("investPct"),
  };
  const invalid = Object.values(values).some((v) => !Number.isFinite(v));
  const total = values.fixedPct + values.funPct + values.investPct;
  const badTotal = Math.abs(total - 100) > 0.01;

  const numberInput = (key: NumberField, label: string, hint?: string) => (
    <label className="block text-xs text-slate-600">
      {label}
      <Input
        className="mt-1.5 bg-white border-slate-200 text-slate-900"
        inputMode="decimal"
        value={text[key] ?? formatNumber(form[key])}
        onChange={(e) => setText((t) => ({ ...t, [key]: e.target.value }))}
        disabled={key === "spreadPct" && form.autoSpread && !!measuredSpread}
      />
      {hint && <span className="mt-1 block text-slate-500">{hint}</span>}
    </label>
  );

  const toggle = (
    key: "pilaEnabled" | "autoSpread" | "autoApplyRecurring",
    label: string,
  ) => (
    <label className="flex items-start gap-2.5 text-sm text-slate-700">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4"
        style={{ accentColor: colorTheme }}
        checked={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.checked }))}
      />
      {label}
    </label>
  );

  return (
    <form
      className="rounded-2xl bg-slate-50 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save(
          { ...form, ...values },
          {
            onSuccess: () => toast.success("Sueldo guardado"),
            onError: () => toast.error("No se pudo guardar"),
          },
        );
      }}
    >
      <h2 className="text-sm font-semibold text-slate-800">Tus datos</h2>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
        {numberInput("usdPerPayment", "Dólares por pago")}
        <label className="block text-xs text-slate-600">
          Día de pago, cada semana
          <select
            className={`mt-1.5 ${selectClass} text-slate-900`}
            value={form.payWeekday}
            onChange={(e) =>
              setForm((f) => ({ ...f, payWeekday: Number(e.target.value) }))
            }
          >
            {DAYS.map((day, i) => (
              <option key={day} value={i}>
                {day}
              </option>
            ))}
          </select>
        </label>
        {numberInput("fixedFee", "Comisión por retiro (COP)")}
        {numberInput(
          "spreadPct",
          "Diferencia con la TRM (%)",
          form.autoSpread && measuredSpread
            ? `Se usa la medida en tus retiros: ${formatNumber(measuredSpread)} %`
            : undefined,
        )}
        {numberInput("pilaRate", "Salud y pensión (%)", "12,5 + 16")}
        <div className="hidden sm:block" />
        {numberInput("fixedPct", "Gastos fijos (%)")}
        {numberInput("funPct", "Gustos (%)")}
        {numberInput("investPct", "Ahorro e inversión (%)")}
      </div>
      {badTotal && !invalid && (
        <p className="mt-2 text-xs text-red-600">
          Los porcentajes suman {formatNumber(total)} %. Deben sumar 100 %.
        </p>
      )}

      <div className="mt-5 space-y-3">
        {toggle("pilaEnabled", "Descontar la PILA como independiente")}
        {toggle("autoSpread", "Medir la diferencia con mis retiros de PayPal")}
        {toggle(
          "autoApplyRecurring",
          "Registrar cada recurrente solo, el día que vence",
        )}
      </div>

      <details className="mt-5">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">
          En qué grupo cuenta cada categoría
        </summary>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
          {categories.map((c) => (
            <label
              key={c.slug}
              className="flex items-center justify-between gap-3 text-sm text-slate-700"
            >
              <span className="truncate">{c.name}</span>
              <select
                className={`${selectClass} max-w-[11rem]`}
                value={form.buckets[c.slug] ?? c.bucket}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    buckets: {
                      ...f.buckets,
                      [c.slug]: e.target.value as Bucket,
                    },
                  }))
                }
              >
                {BUCKETS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </details>

      <button
        type="submit"
        disabled={isPending || invalid || badTotal}
        className="mt-6 h-11 w-full sm:w-auto sm:px-8 rounded-xl text-white font-semibold text-sm disabled:opacity-40 transition-opacity"
        style={{ backgroundColor: colorTheme }}
      >
        {isPending ? "Guardando..." : "Guardar"}
      </button>
    </form>
  );
}
