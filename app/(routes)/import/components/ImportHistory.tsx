"use client";

import Link from "next/link";
import toast from "react-hot-toast";
import {
  useImports,
  useUndoImport,
  type FileImport,
} from "@/hooks/use-imports";
import { bankName } from "@/lib/imports/banks";

const dayFormat = new Intl.DateTimeFormat("es-CO", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Bogota",
});

export function ImportHistory() {
  const { data: files = [], isLoading, isError } = useImports();
  if (isLoading)
    return <div className="mt-5 h-24 rounded-2xl bg-slate-100 animate-pulse" />;
  if (isError)
    return (
      <p className="mt-5 text-sm text-slate-500">
        No se pudieron cargar los archivos anteriores. Recarga la página.
      </p>
    );
  if (!files.length) return null;
  return (
    <section className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-6">
      <h2 className="text-sm font-semibold text-slate-800">Ya subidos</h2>
      <ul className="mt-3 space-y-2">
        {files.map((file) => (
          <HistoryRow key={file.id} file={file} />
        ))}
      </ul>
    </section>
  );
}

function HistoryRow({ file }: { file: FileImport }) {
  const { mutate: undo, isPending } = useUndoImport();
  const kind =
    file.kind === "list"
      ? "Mi lista"
      : `${file.kind === "card" ? "Tarjeta" : "Cuenta"} ${bankName(file.bank)}`;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-white px-4 py-3">
      <div className="min-w-0 flex-1 basis-52">
        <p className="truncate text-sm font-medium text-slate-800">
          {file.name}
        </p>
        <p className="text-xs text-slate-500">
          {kind}
          {file.from &&
            file.to &&
            `, ${dayFormat.format(new Date(file.from))} a ${dayFormat.format(new Date(file.to))}`}
        </p>
        <p className="text-xs text-slate-500">
          {[
            file.done && `${file.done} listos`,
            file.known &&
              `${file.known} ya estaban en tu correo u otro archivo`,
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
      {file.pending > 0 && (
        <Link
          href="/movements"
          className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800"
        >
          {file.pending} por revisar
        </Link>
      )}
      <button
        disabled={isPending}
        onClick={() => {
          if (
            window.confirm(
              `¿Quitar ${file.name}? Se borran los movimientos que agregó. Lo que escribiste a mano y lo de tu correo se conserva, con los nombres que ya le puso tu lista.`,
            )
          )
            undo(file.id, {
              onSuccess: () => toast.success("Archivo quitado"),
              onError: () => toast.error("No se pudo quitar"),
            });
        }}
        className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50"
      >
        {isPending ? "Quitando..." : "Quitar"}
      </button>
    </li>
  );
}
