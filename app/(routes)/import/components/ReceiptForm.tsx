"use client";

import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import toast from "react-hot-toast";
import { useReadReceipt, useSaveReceipt } from "@/hooks/use-receipts";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { formatCop } from "@/lib/format";
import { contentLines } from "@/lib/imports/parse-file";
import type { FileContent } from "@/lib/imports/read-file";
import { readAmount } from "@/lib/imports/values";
import { bogotaDay } from "@/lib/period";
import { readReceipt, type ReceiptData } from "@/lib/receipts/read";

const control =
  "mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-base sm:text-sm";

export function ReceiptForm({
  file,
  content,
  onSaved,
}: {
  file: File;
  content: FileContent;
  onSaved: () => void;
}) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: save, isPending: saving } = useSaveReceipt();
  const { mutate: read, isPending: reading } = useReadReceipt();
  const today = bogotaDay(new Date());
  const found = useMemo(
    () => readReceipt(contentLines(content), Number(today.slice(0, 4))),
    [content, today],
  );
  const [store, setStore] = useState(found.store);
  const [amount, setAmount] = useState(
    found.amount ? found.amount.toLocaleString("es-CO") : "",
  );
  const [day, setDay] = useState(found.day ?? "");
  const [photo, setPhoto] = useState<string | null>(null);
  const value = Math.abs(readAmount(amount) ?? 0);
  const canStore = content.type !== "tables";

  useEffect(() => {
    if (content.type !== "image") return;
    const url = URL.createObjectURL(content.jpeg);
    setPhoto(url);
    return () => URL.revokeObjectURL(url);
  }, [content]);

  const fill = (data: ReceiptData) => {
    if (data.store) setStore(data.store);
    if (data.amount) setAmount(data.amount.toLocaleString("es-CO"));
    if (data.day) setDay(data.day);
    if (!data.amount || !data.day)
      toast("Completa lo que falta, no se leía con claridad");
  };

  if (!canStore)
    return (
      <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
        Una factura debe ser un PDF o una foto.
      </p>
    );

  return (
    <form
      className="mt-4 grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        save(
          {
            file: content.type === "image" ? content.jpeg : file,
            name: file.name.slice(0, 200),
            store: store.trim(),
            amount: value,
            day,
          },
          {
            onSuccess: ({ link }) => {
              toast.success(
                link
                  ? `Guardada como soporte de ${link.description}`
                  : "Guardada. Se enlazará cuando aparezca el pago.",
              );
              onSaved();
            },
            onError: (error) => toast.error(error.message),
          },
        );
      }}
    >
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt="Factura que vas a guardar"
          className="max-h-80 w-full rounded-xl bg-white object-contain"
        />
      )}
      <div className={`space-y-3 ${photo ? "" : "sm:col-span-2"}`}>
        <label className="block text-xs font-semibold text-slate-600">
          A quién le pagaste
          <input
            className={control}
            value={store}
            maxLength={120}
            onChange={(e) => setStore(e.target.value)}
          />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Total pagado
          <input
            className={control}
            value={amount}
            inputMode="decimal"
            onChange={(e) => setAmount(e.target.value)}
          />
          {value > 0 && (
            <span className="mt-1 block font-normal text-slate-500">
              {formatCop(value)}
            </span>
          )}
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Fecha del pago
          <input
            type="date"
            className={control}
            value={day}
            max={today}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        <button
          disabled={saving || reading || !store.trim() || !value || !day}
          className="w-full rounded-xl py-3 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: colorTheme }}
        >
          {saving ? "Guardando..." : "Guardar factura"}
        </button>
        <div className="rounded-xl bg-white p-4">
          <p className="text-sm text-slate-500">
            {content.type === "image"
              ? "La IA puede llenar los datos. La foto completa se envía a Claude."
              : "La IA puede llenar los datos. El texto se envía a Claude con los números largos tapados."}
          </p>
          <button
            type="button"
            onClick={() =>
              read(content, {
                onSuccess: fill,
                onError: (error) => toast.error(error.message),
              })
            }
            disabled={reading || saving}
            className="mt-3 inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {reading ? "Leyendo..." : "Leer con IA"}
          </button>
        </div>
      </div>
    </form>
  );
}
