"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { FileUp } from "lucide-react";
import toast from "react-hot-toast";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import {
  FileError,
  PasswordError,
  readFile,
  type FileContent,
} from "@/lib/imports/read-file";
import { guessFile } from "@/lib/imports/parse-file";
import { ReceiptForm } from "./ReceiptForm";
import { ReceiptList } from "./ReceiptList";
import { FilePreview } from "./FilePreview";
import { ImportHistory } from "./ImportHistory";

export function ImportClient() {
  const { colorTheme } = useSyncColorTheme();
  const input = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<File[]>([]);
  const [content, setContent] = useState<FileContent | null>(null);
  const [password, setPassword] = useState<{ wrong: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [isReceipt, setIsReceipt] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [toReview, setToReview] = useState(false);
  const file = queue[0];

  const open = async (next: File, key?: string) => {
    setReading(true);
    setError(null);
    setContent(null);
    try {
      const read = await readFile(next, key);
      setIsReceipt(
        read.type === "image" ||
          (read.type === "lines" && guessFile(read, next.name).receipt),
      );
      setContent(read);
      setPassword(null);
    } catch (e) {
      if (e instanceof PasswordError) setPassword({ wrong: e.wrong });
      else {
        setPassword(null);
        setError(
          e instanceof FileError ? e.message : "No se pudo leer el archivo.",
        );
      }
    } finally {
      setReading(false);
    }
  };

  const add = (files: FileList | null) => {
    const added = Array.from(files ?? []);
    if (!added.length) return;
    setToReview(false);
    setQueue([...queue, ...added]);
    if (!file) open(added[0]);
  };

  const next = () => {
    const rest = queue.slice(1);
    setQueue(rest);
    setContent(null);
    setPassword(null);
    setError(null);
    if (rest.length) open(rest[0]);
  };

  return (
    <motion.div
      className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-[calc(2rem+env(safe-area-inset-bottom))] w-full"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
        Archivos
      </h1>
      <p className="text-sm text-slate-500 mt-1 mb-6">
        Sube extractos, listas de gastos, facturas y recibos
      </p>

      <input
        ref={input}
        type="file"
        multiple
        accept=".pdf,.xlsx,.xls,.csv,.tsv,.txt,image/*"
        aria-label="Elegir archivos"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />

      {!file ? (
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            add(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center rounded-2xl border-2 border-dashed p-8 text-center ${dragging ? "border-slate-400 bg-slate-100" : "border-slate-200 bg-slate-50"}`}
        >
          <FileUp className="h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-semibold text-slate-800">
            PDF, Excel (.xlsx), CSV o foto
          </p>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            De extractos y listas solo se guardan los movimientos que confirmes.
            Las facturas sí se guardan, como soporte del pago.
          </p>
          <button
            onClick={() => input.current?.click()}
            className="mt-4 rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
            style={{ backgroundColor: colorTheme }}
          >
            Elegir archivos
          </button>
          {toReview && (
            <Link
              href="/movements"
              className="mt-4 text-sm font-semibold text-slate-700 underline"
            >
              Clasificar lo que quedó por revisar
            </Link>
          )}
        </section>
      ) : (
        <section className="rounded-2xl bg-slate-50 p-4 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-800">
                {file.name}
              </h2>
              {queue.length > 1 && (
                <p className="text-xs text-slate-500">
                  {queue.length - 1 === 1
                    ? "Falta 1 archivo más"
                    : `Faltan ${queue.length - 1} archivos más`}
                </p>
              )}
            </div>
            <button
              onClick={next}
              className="shrink-0 rounded-lg px-3 py-2 text-xs font-semibold text-slate-600"
            >
              {queue.length > 1 ? "Omitir" : "Cancelar"}
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
              {error}
            </div>
          )}
          {password && (
            <PasswordForm
              wrong={password.wrong}
              busy={reading}
              color={colorTheme}
              onSubmit={(key) => open(file, key)}
            />
          )}
          {reading && !password && (
            <div className="mt-4 h-32 rounded-xl bg-slate-100 animate-pulse" />
          )}
          {content && (
            <div className="mt-4 flex gap-2">
              {content.type !== "image" &&
                (
                  [
                    [false, "Movimientos"],
                    [true, "Factura o recibo"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={label}
                    onClick={() => setIsReceipt(value)}
                    aria-pressed={isReceipt === value}
                    className={`rounded-xl px-4 py-2 text-sm font-semibold ${isReceipt === value ? "text-white" : "bg-white text-slate-600"}`}
                    style={
                      isReceipt === value
                        ? { backgroundColor: colorTheme }
                        : undefined
                    }
                  >
                    {label}
                  </button>
                ))}
            </div>
          )}
          {content && isReceipt && (
            <ReceiptForm file={file} content={content} onSaved={next} />
          )}
          {content && !isReceipt && (
            <FilePreview
              file={file}
              content={content}
              onSaved={({ saved, repeated }) => {
                toast.success(
                  saved
                    ? `${saved === 1 ? "1 movimiento guardado" : `${saved} movimientos guardados`}${repeated ? `, ${repeated} ya estaban` : ""}`
                    : "Este archivo ya estaba guardado",
                );
                setToReview(true);
                next();
              }}
            />
          )}
        </section>
      )}

      <ReceiptList />
      <ImportHistory />
    </motion.div>
  );
}

function PasswordForm({
  wrong,
  busy,
  color,
  onSubmit,
}: {
  wrong: boolean;
  busy: boolean;
  color: string;
  onSubmit: (password: string) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <form
      className="mt-4 rounded-xl bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (value) onSubmit(value);
      }}
    >
      <label
        htmlFor="file-password"
        className="text-sm font-semibold text-slate-800"
      >
        Este PDF tiene contraseña
      </label>
      <p className="mt-1 text-sm text-slate-500">
        Se usa solo aquí para abrirlo, no se envía ni se guarda. Tu banco dice
        cuál es en el correo del extracto.
      </p>
      <div className="mt-3 flex gap-2">
        <input
          id="file-password"
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-md border border-slate-200 px-3 text-base sm:text-sm"
        />
        <button
          disabled={busy || !value}
          className="rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: color }}
        >
          Abrir
        </button>
      </div>
      {wrong && !busy && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          Esa contraseña no abre el archivo.
        </p>
      )}
    </form>
  );
}
