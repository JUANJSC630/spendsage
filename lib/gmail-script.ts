import { SENDERS } from "@/lib/ingest/parse";

/** Búsqueda de Gmail con los remitentes aceptados. */
export const ingestQuery = () =>
  `{${Object.keys(SENDERS)
    .map((s) => `from:${s}`)
    .join(" ")}}`;

/**
 * Script para script.google.com. Corre en la cuenta de Google de la persona,
 * busca solo correos de los bancos y envía su texto a esta aplicación.
 */
export function gmailScript(endpoint: string, token: string) {
  return `// SpendSage: envía los avisos de tus bancos cada hora
// y te manda un informe por correo cada semana.
// Contiene tu clave privada: no compartas este archivo.
const DESTINO = ${JSON.stringify(endpoint)};
const CLAVE = ${JSON.stringify(token)};

// Ejecuta esta función una sola vez.
function instalar() {
  desinstalar();
  sincronizar();
  ScriptApp.newTrigger("sincronizar").timeBased().everyHours(1).create();
}

function desinstalar() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
}

function pedir(method, datos) {
  const r = UrlFetchApp.fetch(DESTINO, {
    method,
    headers: { Authorization: "Bearer " + CLAVE },
    muteHttpExceptions: true,
    ...(datos && {
      contentType: "application/json",
      payload: JSON.stringify(datos),
    }),
  });
  if (r.getResponseCode() !== 200)
    throw new Error("SpendSage respondió " + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

function sincronizar() {
  const candado = LockService.getScriptLock();
  if (!candado.tryLock(1000)) return;
  try {
    const memoria = PropertiesService.getScriptProperties();
    const ultima = Number(memoria.getProperty("ultima")) || 0;
    // La primera vez trae 130 días. Después repasa 3 días por si algo falló.
    let desde = ultima ? ultima - 3 * 864e5 : Date.now() - 130 * 864e5;
    const inicio = Date.now();
    const cuenta = Session.getEffectiveUser().getEmail() || null;
    const config = pedir("get");
    // Solo se aceptan búsquedas por remitente
    if (!/^\\{(from:[\\w.@-]+ ?)+\\}$/.test(config.query))
      throw new Error("Búsqueda inesperada");
    // Un remitente nuevo también trae su historial
    if (config.query !== memoria.getProperty("busqueda"))
      desde = Date.now() - 130 * 864e5;
    const buscar = config.query + " after:" + Math.floor(desde / 1000);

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

    // Del más viejo al más nuevo
    correos.reverse();
    const total = Math.max(correos.length, 1);
    for (let i = 0; i < total; i += 25) {
      const r = pedir("post", {
        messages: correos.slice(i, i + 25),
        last: i + 25 >= total,
        account: cuenta,
      });
      console.log(JSON.stringify({ ...r, report: undefined }));
      if (r.report && cuenta)
        MailApp.sendEmail(cuenta, r.report.subject, r.report.body);
    }
    memoria.setProperty("busqueda", config.query);
    memoria.setProperty("ultima", String(inicio));
  } finally {
    candado.releaseLock();
  }
}
`;
}
