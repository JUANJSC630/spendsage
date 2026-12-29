"use client";

import { useRef } from "react";
import { Upload } from "lucide-react";
import toast from "react-hot-toast";
import { useImportRecurring } from "@/hooks/use-recurring-transactions";

/** Carga recurrentes desde un archivo JSON: `{ "items": [...] }` o la lista sola. */
export function ImportRecurring() {
  const input = useRef<HTMLInputElement>(null);
  const { mutate, isPending } = useImportRecurring();

  const onFile = async (file: File) => {
    let items: unknown;
    try {
      const json: unknown = JSON.parse(await file.text());
      items = Array.isArray(json) ? json : (json as { items?: unknown }).items;
    } catch {
      toast.error("El archivo no es un JSON válido");
      return;
    }
    mutate(items, {
      onSuccess: ({ created, updated }) =>
        toast.success(`${created} agregadas y ${updated} actualizadas`),
      onError: () => toast.error("El archivo tiene datos inválidos"),
    });
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onFile(file);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={isPending}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-slate-600 disabled:opacity-50"
      >
        <Upload className="h-4 w-4" />
        {isPending ? "Importando..." : "Importar desde un archivo"}
      </button>
    </>
  );
}
