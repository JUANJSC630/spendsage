"use client";

import { useState } from "react";
import { X } from "lucide-react";
import toast from "react-hot-toast";
import { useAddNote, useDeleteNote } from "@/hooks/use-advisor";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";

export function Notes({ notes }: { notes: { id: string; text: string }[] }) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: add, isPending } = useAddNote();
  const { mutate: remove } = useDeleteNote();
  const [text, setText] = useState("");

  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <h2 className="text-sm font-semibold text-slate-800">
        Lo que el asesor debe saber
      </h2>
      <p className="mt-1 text-xs text-slate-500">
        Cuéntale lo que tus correos no dicen. También guarda aquí lo que le
        digas en la conversación.
      </p>
      {notes.length > 0 && (
        <ul className="mt-4 space-y-2">
          {notes.map((n) => (
            <li
              key={n.id}
              className="flex items-start gap-3 rounded-xl bg-white px-4 py-3 text-sm text-slate-700"
            >
              <span className="min-w-0 flex-1 break-words">{n.text}</span>
              <button
                onClick={() =>
                  remove(n.id, {
                    onError: () => toast.error("No se pudo borrar"),
                  })
                }
                aria-label={`Borrar nota: ${n.text}`}
                className="-m-1 p-1 text-slate-400 hover:text-red-500"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          add(text, {
            onSuccess: () => setText(""),
            onError: (error) => toast.error(error.message),
          });
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          aria-label="Nota para el asesor"
          placeholder="Ej: la transferencia de cada 20 es para mi mamá"
          className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm"
        />
        <button
          type="submit"
          disabled={isPending || !text.trim()}
          className="rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-40"
          style={{ backgroundColor: colorTheme }}
        >
          Guardar
        </button>
      </form>
    </section>
  );
}
