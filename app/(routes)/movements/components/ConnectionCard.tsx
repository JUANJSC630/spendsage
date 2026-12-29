"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Mail } from "lucide-react";
import toast from "react-hot-toast";
import { useCreateToken, useDeleteToken } from "@/hooks/use-movements";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { gmailScript } from "@/lib/gmail-script";

interface Connection {
  lastUsedAt: string | null;
  unreadable: number;
}

const STALE_MS = 6 * 60 * 60 * 1000;

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

export function ConnectionCard({
  connection,
  loading,
}: {
  connection: Connection | null;
  loading: boolean;
}) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: createToken, isPending } = useCreateToken();
  const { mutate: deleteToken } = useDeleteToken();
  const [script, setScript] = useState<string | null>(null);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Script copiado");
    } catch {
      toast.error("Selecciona el texto y cópialo a mano");
    }
  };

  const generate = () => {
    if (
      connection &&
      !window.confirm("El script anterior dejará de funcionar. ¿Continuar?")
    )
      return;
    createToken(undefined, {
      onSuccess: (token) =>
        setScript(
          gmailScript(`${window.location.origin}/api/ingest/email`, token),
        ),
      onError: () => toast.error("No se pudo crear la conexión"),
    });
  };

  if (loading)
    return <div className="h-24 rounded-2xl bg-slate-100 animate-pulse" />;

  const last = connection?.lastUsedAt ? new Date(connection.lastUsedAt) : null;
  const stale = !!last && Date.now() - last.getTime() > STALE_MS;

  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {last && !stale ? (
            <CheckCircle2 className="h-5 w-5 mt-0.5 text-emerald-600" />
          ) : last ? (
            <AlertTriangle className="h-5 w-5 mt-0.5 text-amber-600" />
          ) : (
            <Mail className="h-5 w-5 mt-0.5 text-slate-400" />
          )}
          <div>
            <p className="text-sm font-semibold text-slate-800">
              {last
                ? stale
                  ? "Tu correo dejó de sincronizar"
                  : "Correo conectado"
                : connection
                  ? "Falta instalar el script"
                  : "Conecta tu correo"}
            </p>
            <p className="text-sm text-slate-500">
              {last
                ? `Última sincronización: ${dateFormat.format(last)}`
                : "Lee Davivienda, Nequi, PSE, PayPal, Addi, Sistecrédito y Nu cada hora"}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {connection && (
            <button
              onClick={() => {
                if (window.confirm("¿Desconectar tu correo?"))
                  deleteToken(undefined, {
                    onSuccess: () => {
                      setScript(null);
                      toast.success("Correo desconectado");
                    },
                    onError: () => toast.error("No se pudo desconectar"),
                  });
              }}
              className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-600"
            >
              Desconectar
            </button>
          )}
          <button
            onClick={generate}
            disabled={isPending}
            className={`rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50 ${connection ? "bg-white text-slate-600" : "text-white"}`}
            style={connection ? undefined : { backgroundColor: colorTheme }}
          >
            {connection ? "Nuevo script" : "Conectar"}
          </button>
        </div>
      </div>

      {!!connection?.unreadable && (
        <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          {connection.unreadable === 1
            ? "Un correo no se pudo leer"
            : `${connection.unreadable} correos no se pudieron leer`}{" "}
          en la última sincronización. Puede que un banco haya cambiado el
          formato: revisa esos movimientos a mano.
        </p>
      )}

      {script && (
        <div className="mt-5">
          <ol className="list-decimal pl-5 space-y-1.5 text-sm text-slate-700">
            <li>Copia el script. Solo se muestra ahora.</li>
            <li>
              Abre{" "}
              <a
                href="https://script.google.com/create"
                target="_blank"
                rel="noreferrer"
                className="font-semibold underline"
              >
                script.google.com
              </a>{" "}
              con el Gmail donde te escriben los bancos, borra lo que haya y
              pégalo.
            </li>
            <li>
              Guarda, elige la función <b>instalar</b> y toca <b>Ejecutar</b>.
            </li>
            <li>
              Google pedirá permiso y avisará que no verificó la app: es tu
              propio script. El permiso abarca todo tu Gmail, pero el código
              solo busca los remitentes de tus bancos y te envía un informe
              semanal a ti mismo.
            </li>
          </ol>
          <button
            onClick={() => copy(script)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: colorTheme }}
          >
            <Copy className="h-4 w-4" /> Copiar script
          </button>
          <textarea
            readOnly
            aria-label="Script para Gmail"
            value={script}
            onFocus={(e) => e.target.select()}
            className="mt-3 h-40 w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs text-slate-600"
          />
        </div>
      )}
    </section>
  );
}
