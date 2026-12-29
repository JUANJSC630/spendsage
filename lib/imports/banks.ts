/** Bancos y tarjetas que se pueden elegir al subir un archivo. */
export const BANKS: { id: string; name: string; pattern: RegExp }[] = [
  { id: "davivienda", name: "Davivienda", pattern: /\bDAVIVIENDA\b/ },
  { id: "nequi", name: "Nequi", pattern: /\bNEQUI\b/ },
  {
    id: "nu",
    name: "Nu",
    pattern: /\b(NU COLOMBIA|NUBANK|NU COMPA\w*|NU BANK)\b/,
  },
  { id: "bancolombia", name: "Bancolombia", pattern: /\bBANCOLOMBIA\b/ },
  { id: "daviplata", name: "DaviPlata", pattern: /\bDAVIPLATA\b/ },
  { id: "bbva", name: "BBVA", pattern: /\bBBVA\b/ },
  { id: "bogota", name: "Banco de Bogotá", pattern: /\bBANCO DE BOGOTA\b/ },
  { id: "falabella", name: "Falabella", pattern: /\bFALABELLA\b/ },
  { id: "rappi", name: "RappiCard", pattern: /\bRAPPI(CARD|PAY)\b/ },
  { id: "lulo", name: "Lulo Bank", pattern: /\bLULO\b/ },
  { id: "paypal", name: "PayPal", pattern: /\bPAYPAL\b/ },
];

export const bankName = (id: string) =>
  BANKS.find((b) => b.id === id)?.name ??
  (id === "lista" ? "Mi lista" : "Otro");

/** Bancos nombrados en el texto, el más repetido primero. */
export function detectBank(text: string) {
  const upper = text
    .slice(0, 60_000)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  return (
    BANKS.map((b) => ({
      id: b.id,
      // El encabezado pesa más que un comercio en medio de la lista
      count:
        (upper.match(new RegExp(b.pattern, "g")) ?? []).length +
        (b.pattern.test(upper.slice(0, 1500)) ? 100 : 0),
    }))
      .filter((b) => b.count > 0)
      .sort((a, b) => b.count - a.count)[0]?.id ?? null
  );
}

/** Igual que `bankName`, más los avisos que no son de un banco. */
export const sourceName = (id: string) => (id === "pse" ? "PSE" : bankName(id));
