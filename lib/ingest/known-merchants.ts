import { normalizeText } from "./parse";

/** Comercios que casi todos usan en Colombia. Lo que elija la persona va primero. */
const KNOWN: [RegExp, string][] = [
  [
    /\b(ADDI|SISTECREDITO|CREDIORBE|COLOMBIANA DE COMERCI\w*|ALKOMPRAR|NU COMPA\w*|NU CF|TARJETA CODENSA|TUYA)\b/,
    "creditos_cuotas",
  ],
  [
    /\b(GMF|GRAVAMEN|4X1000|4 X 1000|IMPUESTO|RETEFUENTE|DIAN)\b/,
    "impuestos_tasas",
  ],
  [/\bCELSIA INTERNET\b/, "telecomunicaciones"],
  [
    /\b(CELSIA|CELSIACOLOMBIA|ACUEDUCTO|ACUAVALLE|GASES DE|VANTI|EPM|ENEL|EMCALI|AFINIA|AIR E|ESSA)\b/,
    "servicios_publicos",
  ],
  [
    /\b(MOVISTAR|TIGO|CLARO|WOM|ETB|INSITEL|COLOMBIA TELECOMUNICACIONES|UNE)\b/,
    "telecomunicaciones",
  ],
  [
    /\b(NETFLIX|SPOTIFY|XBOX|PLAYSTATION|DISNEY|HBO|YOUTUBE|APPLE COM BILL|DISCORD)\b/,
    "suscripciones",
  ],
  [/\b(ANTHROPIC|OPENAI|GITHUB|CURSOR|FIGMA|ADOBE)\b/, "herramientas_trabajo"],
  [
    /\b(VERCEL|RAILWAY|HOSTINGER|DIGITALOCEAN|AWS|CLOUDFLARE|GODADDY)\b/,
    "hosting_servidores",
  ],
  [
    /\b(EXITO|D1|ARA|OLIMPICA|JUMBO|CARULLA|MERCADERIA|SUPERMERCADO|SUPERTIENDA\w*)\b/,
    "mercado_alimentacion",
  ],
  [
    /\b(RAPPI|PIZZA|PIZZERIA|CEVICHERIA|SUSHI|RESTAURANTE|BURGER|HAMBURGUES\w*|ASADERO|MCDONALD\w*|FRISBY|KOKORIKO)\b/,
    "restaurantes",
  ],
  [/\b(UBER|DIDI|INDRIVE|TERPEL|PRIMAX|TEXACO|PEAJE\w*)\b/, "transporte"],
  [
    /\b(MERCADO PAGO|MERCADOPAGO|MERCADO LIBRE|MERCADOLIBRE|TEMU|SHEIN|AMAZON)\b/,
    "compras_online",
  ],
];

/** Categoría sugerida para una salida, o null si no se reconoce. */
export function knownCategory(merchant: string, kind: string) {
  if (/^Retiro/i.test(kind)) return "efectivo_retirado";
  const name = normalizeText(merchant);
  return KNOWN.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}
