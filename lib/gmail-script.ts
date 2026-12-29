import { SENDERS } from "@/lib/ingest/parse";

/**
 * Script para script.google.com. Corre en la cuenta de Google de la persona,
 * busca solo correos de los bancos y envía su texto a esta aplicación.
 */
export function gmailScript(endpoint: string, token: string) {
  const from = Object.keys(SENDERS)
    .map((s) => `from:${s}`)
    .join(" ");
  return `// SpendSage: envía los avisos de tus bancos cada hora.
// Contiene tu clave privada: no compartas este archivo.
const DESTINO = ${JSON.stringify(endpoint)};
const CLAVE = ${JSON.stringify(token)};
const REMITENTES = ${JSON.stringify(`{${from}}`)};

// Ejecuta esta función una sola vez.
function instalar() {
  desinstalar();
  sincronizar();
  ScriptApp.newTrigger("sincronizar").timeBased().everyHours(1).create();
}

function desinstalar() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
}

function sincronizar() {
  const candado = LockService.getScriptLock();
  if (!candado.tryLock(1000)) return;
  try {
    const memoria = PropertiesService.getScriptProperties();
    const ultima = Number(memoria.getProperty("ultima")) || 0;
    // La primera vez trae 45 días. Después repasa 3 días por si algo falló.
    const desde = ultima ? ultima - 3 * 864e5 : Date.now() - 45 * 864e5;
    const inicio = Date.now();
    const buscar = REMITENTES + " after:" + Math.floor(desde / 1000);

    const correos = [];
    for (let i = 0; ; i += 100) {
      const hilos = GmailApp.search(buscar, i, 100);
      GmailApp.getMessagesForThreads(hilos).forEach((hilo) =>
        hilo.forEach((m) => {
          if (m.getDate().getTime() < desde) return;
          correos.push({
            id: m.getId(),
            from: m.getFrom(),
            subject: m.getSubject(),
            receivedAt: m.getDate().toISOString(),
            body: m.getPlainBody().slice(0, 50000),
          });
        }),
      );
      if (hilos.length < 100) break;
    }

    for (let i = 0; i < Math.max(correos.length, 1); i += 25) {
      const r = UrlFetchApp.fetch(DESTINO, {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + CLAVE },
        payload: JSON.stringify({ messages: correos.slice(i, i + 25) }),
        muteHttpExceptions: true,
      });
      if (r.getResponseCode() !== 200)
        throw new Error("SpendSage respondió " + r.getResponseCode());
      console.log(r.getContentText());
    }
    memoria.setProperty("ultima", String(inicio));
  } finally {
    candado.releaseLock();
  }
}
`;
}
