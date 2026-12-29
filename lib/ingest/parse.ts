import { bogotaDay, fromBogota } from "@/lib/period";

export interface EmailMessage {
  id: string;
  from: string;
  subject: string;
  receivedAt: Date;
  body: string;
}

export interface ParsedMovement {
  type: "movement";
  externalId: string;
  source: "davivienda" | "nequi" | "pse";
  direction: "in" | "out";
  amount: number;
  kind: string;
  merchant: string;
  reference: string | null;
  selfTransfer: boolean;
  occurredAt: Date;
}

export interface ParsedUsdEvent {
  type: "usd";
  externalId: string;
  kind: "payment" | "withdrawal";
  amount: number;
  occurredAt: Date;
}

export interface ParsedDebt {
  type: "debt";
  externalId: string;
  lender: "Addi" | "Sistecrédito" | "Nu";
  store: string;
  reference: string | null;
  kind: "installments" | "card";
  principal: number;
  total: number;
  installments: number;
  ratePct: number | null;
  firstDue: Date;
  purchasedAt: Date;
}

export interface ParsedDebtPayments {
  type: "debtPayments";
  payments: {
    externalId: string;
    reference: string;
    capital: number;
    paidAt: Date;
  }[];
}

/** "skip": correo que no mueve plata. "unreadable": debería tener un movimiento y no se pudo leer. */
export type ParseResult =
  | ParsedMovement
  | ParsedUsdEvent
  | ParsedDebt
  | ParsedDebtPayments
  | { type: "skip" }
  | { type: "unreadable" };

const SKIP = { type: "skip" } as const;
const UNREADABLE = { type: "unreadable" } as const;

/** Únicos remitentes aceptados. */
export const SENDERS: Record<
  string,
  "davivienda" | "nequi" | "pse" | "paypal" | "addi" | "sistecredito" | "nu"
> = {
  "banco_davivienda@davivienda.com": "davivienda",
  "somos@nequi.com.co": "nequi",
  "notificaciones@nequi.com.co": "nequi",
  "serviciopse@achcolombia.com.co": "pse",
  "service@intl.paypal.com": "paypal",
  "soporte@addi.com": "addi",
  "noreply@sendgrid.sistecredito.com": "sistecredito",
  "nu@nu.com.co": "nu",
};

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const cleanText = (text: string) =>
  text
    // Enlaces de los correos en HTML convertidos a texto
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/[|*#\s\u00a0\u200c\u034f]+/g, " ")
    .trim();

/** Mayúsculas, sin tildes ni signos: sirve para comparar comercios y nombres. */
export const normalizeText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** "1.746.199,02" a 1746199.02 */
const parsePesos = (text: string) =>
  Number(
    text
      .replace(/[.,]+$/, "")
      .replace(/\./g, "")
      .replace(",", "."),
  );

/** Quita cédulas, cuentas y teléfonos que algunos correos ponen en la descripción. */
const withoutIds = (text: string) =>
  text
    .replace(/pago del cliente/gi, " ")
    .replace(/\d{6,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function spanishDate(
  day: string,
  month: string,
  year: string,
  time: string,
  meridiem: string,
) {
  const monthIndex = MONTHS.indexOf(month.toLowerCase());
  if (monthIndex < 0) return null;
  const [hour, minute] = time.split(":").map(Number);
  return fromBogota(
    +year,
    monthIndex + 1,
    +day,
    (hour % 12) + (/p/i.test(meridiem) ? 12 : 0),
    minute || 0,
  );
}

const isSamePerson = (owner: string, other: string) => {
  const names = normalizeText(owner).split(" ");
  const others = normalizeText(other).split(" ");
  return names.length > 1 && names.every((n) => others.includes(n));
};

const base = (m: EmailMessage) => ({
  type: "movement" as const,
  externalId: `gmail:${m.id}`,
  reference: null,
  selfTransfer: false,
});

const finish = (movement: ParsedMovement): ParseResult =>
  movement.amount > 0 &&
  Number.isFinite(movement.amount) &&
  !Number.isNaN(movement.occurredAt.getTime())
    ? movement
    : UNREADABLE;

function parseDavivienda(m: EmailMessage, text: string): ParseResult {
  const x = text.match(
    /Fecha: ?(\d{4})\/(\d\d)\/(\d\d) Hora: ?(\d\d):(\d\d)\S* Valor Transacci.n: ?\$ ?([\d,]+(?:\.\d+)?) Clase de Movimiento: ?(.+?)[ ,.]* Lugar de Transacci.n: ?(.+?) Atentamente/i,
  );
  if (!x) return /Valor Transacci/i.test(text) ? UNREADABLE : SKIP;
  const kind = x[7];
  if (/rechaz|declin|no exitos/i.test(kind)) return SKIP;
  return finish({
    ...base(m),
    source: "davivienda",
    direction: /^(Abono|Dep.sito|Consignaci|Reverso)/i.test(kind)
      ? "in"
      : "out",
    amount: Number(x[6].replace(/,/g, "")),
    kind,
    merchant:
      /^0+$/.test(x[8]) || /^Retiro/i.test(kind) ? "" : withoutIds(x[8]),
    occurredAt: fromBogota(+x[1], +x[2], +x[3], +x[4], +x[5]),
  });
}

function parseNequi(m: EmailMessage, text: string): ParseResult {
  let x = text.match(
    /Hiciste un pago en (.+?) por \$ ?([\d.,]+) Fecha: El (\d+) de (\w+) de (\d{4}) Hora: ([\d:]+) ([ap])/i,
  );
  if (x) {
    const at = spanishDate(x[3], x[4], x[5], x[6], x[7]);
    if (!at) return UNREADABLE;
    return finish({
      ...base(m),
      source: "nequi",
      direction: "out",
      amount: parsePesos(x[2]),
      kind: "Pago",
      merchant: withoutIds(x[1]),
      reference: text.match(/CUS: ?(\d+)/i)?.[1] ?? null,
      occurredAt: at,
    });
  }

  x = text.match(
    /Hola, ([^!]+?) ?! .*?(Recibiste|Enviaste de manera exitosa) \$? ?([\d.,]+) (?:a la llave \S+ )?de (.+?) el (\d+) de (\w+) de (\d{4}) a las? ([\d:]+) ([ap])/i,
  );
  if (x) {
    const at = spanishDate(x[5], x[6], x[7], x[8], x[9]);
    if (!at) return UNREADABLE;
    const incoming = /^recibiste/i.test(x[2]);
    return finish({
      ...base(m),
      source: "nequi",
      direction: incoming ? "in" : "out",
      amount: parsePesos(x[3]),
      kind: incoming ? "Recibido por Bre-B" : "Enviado por Bre-B",
      merchant: withoutIds(x[4]),
      selfTransfer: isSamePerson(x[1], x[4]),
      occurredAt: at,
    });
  }

  x = text.match(/Pagaste con Nequi tu factura por \$ ?([\d.,]+)/i);
  if (x)
    return finish({
      ...base(m),
      source: "nequi",
      direction: "out",
      amount: parsePesos(x[1]),
      kind: "Pago de factura",
      merchant: m.subject.match(/tu pago en (.+?) con Nequi/i)?.[1] ?? "",
      occurredAt: m.receivedAt,
    });

  return /\$ ?\d|enviaste|recibiste/i.test(text) &&
    /pago|envi|recibi/i.test(m.subject)
    ? UNREADABLE
    : SKIP;
}

function parsePse(m: EmailMessage, text: string): ParseResult {
  if (!/aprobada/i.test(m.subject)) return SKIP;
  const x = text.match(
    /Valor: ?\$ ?([\d.,]+) Empresa: ?(.+?) Descripci.n: ?(.*?) ?Fecha de la transacci.n: ?(\d\d)\/(\d\d)\/(\d{4}) CUS: ?(\d+)/i,
  );
  if (!x) return UNREADABLE;
  const [, amount, company, detail, day, month, year, reference] = x;
  const sameDay = bogotaDay(m.receivedAt) === `${year}-${month}-${day}`;
  return finish({
    ...base(m),
    source: "pse",
    direction: "out",
    amount: parsePesos(amount),
    kind: "Pago PSE",
    merchant: [withoutIds(company), withoutIds(detail)]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 160),
    reference,
    occurredAt: sameDay ? m.receivedAt : fromBogota(+year, +month, +day),
  });
}

function parsePaypal(m: EmailMessage, text: string): ParseResult {
  const event = (kind: "payment" | "withdrawal", amount: number) =>
    amount > 0
      ? {
          type: "usd" as const,
          externalId: `gmail:${m.id}`,
          kind,
          amount: Math.round(amount * 100) / 100,
          occurredAt: m.receivedAt,
        }
      : UNREADABLE;

  if (/transfiriendo fondos/i.test(m.subject)) {
    const x = text.match(/solicit. transferir \$ ?([\d.,]+) COP/i);
    return x ? event("withdrawal", parsePesos(x[1])) : UNREADABLE;
  }
  if (/ha recibido un pago/i.test(m.subject)) {
    const x = text.match(/recibi. \$ ?([\d.,]+) USD/i);
    return x ? event("payment", parsePesos(x[1])) : UNREADABLE;
  }
  if (/pag. el formato de pago/i.test(m.subject)) {
    const paid = text.match(
      /recibi(?:do|.) un pago de \$ ?([\d.,]+) USD|Importe pagado \$ ?([\d.,]+) USD/i,
    );
    const fee = text.match(
      /Comisiones\/impuestos recaudados por PayPal -?\$ ?([\d.,]+) USD/i,
    );
    if (!paid) return UNREADABLE;
    return event(
      "payment",
      parsePesos(paid[1] ?? paid[2]) - (fee ? parsePesos(fee[1]) : 0),
    );
  }
  return SKIP;
}

const validDebt = (debt: ParsedDebt): ParseResult =>
  debt.principal > 0 &&
  debt.total >= debt.principal - 1 &&
  debt.installments > 0 &&
  debt.installments <= 120 &&
  !Number.isNaN(debt.firstDue.getTime())
    ? debt
    : UNREADABLE;

/** "24/01/2027" al mediodía de Colombia */
const slashDate = (text: string) => {
  const [day, month, year] = text.split("/").map(Number);
  return fromBogota(year, month, day);
};

function parseAddi(m: EmailMessage, text: string): ParseResult {
  if (!/compras contigo/i.test(m.subject)) return SKIP;
  const x = text.match(
    /Compraste en (.+?) Fecha (\d\d?\/\d\d?\/\d{4}).*? Valor \$ ?([\d.,]+).*? Cuotas (\d+)(?:.*?Tasa de inter.s ([\d,]+) %)?.*?Total de tu compra:? \$ ?([\d.,]+)/i,
  );
  if (!x) return UNREADABLE;
  const [day, month, year] = x[2].split("/").map(Number);
  return validDebt({
    type: "debt",
    externalId: `gmail:${m.id}`,
    lender: "Addi",
    store: withoutIds(x[1]),
    reference: text.match(/ID compra (\w+)/i)?.[1] ?? null,
    kind: "installments",
    principal: parsePesos(x[3]),
    total: parsePesos(x[6]),
    installments: Number(x[4]),
    ratePct: x[5] ? parsePesos(x[5]) : null,
    // El correo no trae la primera fecha: se estima un mes después
    firstDue: fromBogota(year, month + 1, Math.min(day, 28)),
    purchasedAt: fromBogota(year, month, day),
  });
}

function parseSistecredito(m: EmailMessage, text: string): ParseResult {
  if (/recibimos tu pago/i.test(m.subject)) {
    const payments = Array.from(
      text.matchAll(
        /C.digo de cr.dito (\d+).*?Valor cancelado Capital \$ ?([\d.,]+)/gi,
      ),
    ).map((x, i) => ({
      externalId: `gmail:${m.id}:${i}`,
      reference: x[1],
      capital: parsePesos(x[2]),
      paidAt: m.receivedAt,
    }));
    return payments.length ? { type: "debtPayments", payments } : UNREADABLE;
  }
  if (!/^pagar\S+ de tu cr/i.test(m.subject)) return SKIP;
  const x = text.match(
    /Almac.n (.+?) Valor del cr.dito \$ ?([\d.,]+) Valor de la cuota \$ ?([\d.,]+) N\S* de cuotas (\d+) Fecha del cr.dito (\d\d?\/\d\d?\/\d{4}) N.mero del cr.dito (\d+) .*?primera cuota (\d\d?\/\d\d?\/\d{4})/i,
  );
  if (!x) return UNREADABLE;
  return validDebt({
    type: "debt",
    externalId: `gmail:${m.id}`,
    lender: "Sistecrédito",
    store: withoutIds(x[1]),
    reference: x[6],
    kind: "installments",
    principal: parsePesos(x[2]),
    total: parsePesos(x[3]) * Number(x[4]),
    installments: Number(x[4]),
    ratePct: null,
    firstDue: slashDate(x[7]),
    purchasedAt: slashDate(x[5]),
  });
}

function parseNu(m: EmailMessage, text: string): ParseResult {
  if (!/extracto de tu tarjeta/i.test(m.subject)) return SKIP;
  const amount = text.match(/Pago m.nimo .*?\$ ?([\d.,]+)/i);
  const due = text.match(
    /Fecha l.mite de pago .*?\. (\d\d?) (?:de )?([a-z]+)/i,
  );
  if (!amount || !due) return UNREADABLE;
  const minimum = parsePesos(amount[1]);
  if (minimum === 0) return SKIP;
  const month = MONTHS.indexOf(due[2].toLowerCase()) + 1;
  if (!month) return UNREADABLE;
  const [year, sentMonth] = bogotaDay(m.receivedAt).split("-").map(Number);
  return validDebt({
    type: "debt",
    externalId: `gmail:${m.id}`,
    lender: "Nu",
    store: "Pago mínimo de la tarjeta",
    reference: null,
    kind: "card",
    principal: minimum,
    total: minimum,
    installments: 1,
    ratePct: null,
    firstDue: fromBogota(month < sentMonth ? year + 1 : year, month, +due[1]),
    purchasedAt: m.receivedAt,
  });
}

/** Convierte un correo del banco en un movimiento. Nunca lanza errores. */
export function parseEmail(m: EmailMessage): ParseResult {
  const address = (m.from.match(/<([^<>]+)>\s*$/)?.[1] ?? m.from)
    .trim()
    .toLowerCase();
  const text = cleanText(m.body);
  switch (SENDERS[address]) {
    case "davivienda":
      return parseDavivienda(m, text);
    case "nequi":
      return parseNequi(m, text);
    case "pse":
      return parsePse(m, text);
    case "paypal":
      return parsePaypal(m, text);
    case "addi":
      return parseAddi(m, text);
    case "sistecredito":
      return parseSistecredito(m, text);
    case "nu":
      return parseNu(m, text);
    default:
      return SKIP;
  }
}

/** Un lugar genérico no identifica al comercio: no se recuerda su categoría. */
export const isGenericMerchant = (merchant: string) =>
  !merchant || /^(App Davivienda|Llaves Bre-B)/i.test(merchant);
