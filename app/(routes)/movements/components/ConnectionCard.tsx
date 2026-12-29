"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Mail } from "lucide-react";
import toast from "react-hot-toast";
import {
  useCreateToken,
  useDeleteToken,
  type MailConnection,
} from "@/hooks/use-movements";
import { useSyncColorTheme } from "@/hooks/useColorThemeStore";
import { gmailScript } from "@/lib/gmail-script";

const STALE_MS = 6 * 60 * 60 * 1000;

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

export function ConnectionCard({
  connections,
  loading,
}: {
  connections: MailConnection[];
  loading: boolean;
}) {
  const { colorTheme } = useSyncColorTheme();
  const { mutate: createToken, isPending } = useCreateToken();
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
    createToken(undefined, {
      onSuccess: (token) =>
        setScript(
          gmailScript(`${window.location.origin}/api/ingest/email`, token),
        ),
      onError: (e) => toast.error(e.message),
    });
  };

  if (loading)
    return <div className="h-24 rounded-2xl bg-slate-100 animate-pulse" />;

  return (
    <section className="rounded-2xl bg-slate-50 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">
            Correos conectados
          </h2>
          <p className="text-sm text-slate-500">
            Cada hora se buscan avisos de Davivienda, Nequi, PSE, PayPal, Addi,
            Sistecrédito y Nu. Puedes conectar varias cuentas de Gmail.
          </p>
        </div>
        <button
          onClick={generate}
          disabled={isPending}
          className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: colorTheme }}
        >
          {connections.length ? "Agregar otro correo" : "Conectar correo"}
        </button>
      </div>

      {connections.length > 0 && (
        <ul className="mt-4 space-y-2">
          {connections.map((c) => (
            <ConnectionRow key={c.id} connection={c} />
          ))}
        </ul>
      )}

      {script && (
        <div className="mt-5">
          <ol className="list-decimal pl-5 space-y-1.5 text-sm text-slate-700">
            <li>
              Copia el script. Solo se muestra ahora y sirve para una sola
              cuenta.
            </li>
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
              con el Gmail que quieres agregar, borra lo que haya y pégalo.
              Revisa la foto de arriba a la derecha: debe ser esa cuenta.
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

function ConnectionRow({ connection: c }: { connection: MailConnection }) {
  const { mutate: remove, isPending } = useDeleteToken();
  const last = c.lastUsedAt ? new Date(c.lastUsedAt) : null;
  const stale = !!last && Date.now() - last.getTime() > STALE_MS;
  const name = c.account ?? (last ? "Correo sin identificar" : "Correo nuevo");

  return (
    <li className="rounded-xl bg-white px-4 py-3">
      <div className="flex items-center gap-3">
        {last && !stale ? (
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
        ) : last ? (
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
        ) : (
          <Mail className="h-5 w-5 shrink-0 text-slate-400" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-800">{name}</p>
          <p className="text-xs text-slate-500">
            {last
              ? `${stale ? "Dejó de sincronizar. Última vez" : "Última sincronización"}: ${dateFormat.format(last)}`
              : "Falta instalar el script"}
          </p>
        </div>
        <button
          onClick={() => {
            if (
              window.confirm(
                `¿Quitar ${name}? Lo que ya se importó se conserva.`,
              )
            )
              remove(c.id, {
                onSuccess: () => toast.success("Correo quitado"),
                onError: () => toast.error("No se pudo quitar"),
              });
          }}
          disabled={isPending}
          className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50"
        >
          Quitar
        </button>
      </div>
      {c.unreadable > 0 && (
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          {c.unreadable === 1
            ? "Un correo no se pudo leer"
            : `${c.unreadable} correos no se pudieron leer`}{" "}
          en la última sincronización. Puede que un banco haya cambiado el
          formato: revisa esos movimientos a mano.
        </p>
      )}
    </li>
  );
}
