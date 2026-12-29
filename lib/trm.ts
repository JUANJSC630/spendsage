import { db } from "@/lib/db";
import { bogotaDay } from "@/lib/period";

const SOURCE = "https://www.datos.gov.co/resource/32sa-8pi3.json";

export interface Rate {
  value: number;
  validFrom: string;
  validTo: string;
}

/** Valida la respuesta de datos.gov.co y descarta filas incompletas. */
export function parseRates(json: unknown): Rate[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((row: Record<string, unknown>) => {
    const value = Number(row?.valor);
    const validFrom = String(row?.vigenciadesde ?? "").slice(0, 10);
    const validTo = String(row?.vigenciahasta ?? "").slice(0, 10);
    const day = /^\d{4}-\d\d-\d\d$/;
    return value > 500 &&
      value < 20_000 &&
      day.test(validFrom) &&
      day.test(validTo)
      ? [{ value, validFrom, validTo }]
      : [];
  });
}

/** TRM vigente en un día. Las filas deben venir de la más nueva a la más vieja. */
export const rateOn = (rates: Rate[], day: string) =>
  rates.find((r) => r.validFrom <= day);

/** Guarda las TRM más recientes. Devuelve cuántas llegaron; 0 si la fuente falló. */
export async function refreshRates(limit = 10) {
  try {
    const url = `${SOURCE}?$limit=${limit}&$order=${encodeURIComponent("vigenciadesde DESC")}`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rates = parseRates(await res.json());
    await db.exchangeRate.createMany({ data: rates, skipDuplicates: true });
    return rates.length;
  } catch (e) {
    console.error("[TRM_REFRESH]", e);
    return 0;
  }
}

async function storedRates(take: number): Promise<Rate[]> {
  const rows = await db.exchangeRate.findMany({
    orderBy: { validFrom: "desc" },
    take,
  });
  return rows.map((r) => ({ ...r, value: Number(r.value) }));
}

/** Historial guardado, actualizado si falta la TRM de hoy. */
export async function getRates(now = new Date()) {
  const day = bogotaDay(now);
  let rates = await storedRates(200);
  const current = rateOn(rates, day);
  if (!current || current.validTo < day || rates.length < 90) {
    if (await refreshRates(rates.length < 90 ? 200 : 10))
      rates = await storedRates(200);
  }
  const rate = rateOn(rates, day);
  return { rates, current: rate, stale: !rate || rate.validTo < day };
}
