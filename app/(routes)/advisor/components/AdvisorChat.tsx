"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useAskAdvisor, type ChatMessage } from "@/hooks/use-advisor";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";

const SUGGESTIONS = [
  "¿Cuál es mi problema principal?",
  "¿Qué dejo de comprar este mes?",
  "Hazme un plan para salir de las cuotas",
];

/** El servidor acepta hasta 20 mensajes y el primero debe ser una pregunta. */
const recent = (messages: ChatMessage[]) => messages.slice(-19);

export function AdvisorChat() {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: ask, isPending, error } = useAskAdvisor();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.length)
      end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, isPending]);

  const send = (content: string) => {
    const question = content.trim();
    if (!question || isPending) return;
    // Si la anterior falló, la nueva pregunta la reemplaza
    const answered =
      messages[messages.length - 1]?.role === "user"
        ? messages.slice(0, -1)
        : messages;
    const next: ChatMessage[] = [
      ...answered,
      { role: "user", content: question },
    ];
    setMessages(next);
    setText("");
    ask(recent(next), {
      onSuccess: (reply) =>
        setMessages([...next, { role: "assistant", content: reply }]),
      onError: () => setText(question),
    });
  };

  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <h2 className="text-sm font-semibold text-slate-800">Pregúntale</h2>
      <p className="mt-1 text-xs text-slate-500">
        Consulta tus transacciones para responder. Tus preguntas y un resumen de
        tus finanzas se envían a Claude, la IA de Anthropic.
      </p>

      {messages.length === 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => send(s)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 space-y-3" aria-live="polite">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`w-fit max-w-[90%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm ${m.role === "user" ? "ml-auto text-white" : "bg-white text-slate-800"}`}
            style={
              m.role === "user" ? { backgroundColor: colorTheme } : undefined
            }
          >
            {m.content.replace(/\*\*(.+?)\*\*/g, "$1")}
          </div>
        ))}
        {isPending && (
          <p className="text-sm text-slate-500">Revisando tus números...</p>
        )}
        {error && !isPending && (
          <p className="text-sm text-red-600">{error.message}</p>
        )}
        <div ref={end} />
      </div>

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          aria-label="Pregunta para el asesor"
          placeholder="Ej: ¿En qué se me fue la plata en diciembre?"
          className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm"
        />
        <button
          type="submit"
          disabled={isPending || !text.trim()}
          aria-label="Enviar"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-40"
          style={{ backgroundColor: colorTheme }}
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
