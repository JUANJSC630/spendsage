import { normalizeText } from "./parse";

export interface OwnEntry {
  id: string;
  description: string;
  amount: number;
  date: Date;
  direction: "in" | "out";
}
export interface BankEntry extends OwnEntry {
  notSame: string[];
}

const DAY = 86_400_000;

const words = (text: string) =>
  new Set(
    normalizeText(text)
      .split(" ")
      .filter((w) => w.length >= 4),
  );

/**
 * Lo que la persona anotó y un movimiento del banco que podría ser lo mismo,
 * aunque el valor o la fecha no sean exactos. Solo se propone, nunca se une solo.
 */
export function findSimilar(bank: BankEntry[], own: OwnEntry[]) {
  const options = own.flatMap((o) =>
    bank.flatMap((b) => {
      if (b.direction !== o.direction || b.notSame.includes(o.id)) return [];
      const days = Math.abs(b.date.getTime() - o.date.getTime()) / DAY;
      const difference = Math.abs(b.amount - o.amount) / b.amount;
      if (days > 10.5 || difference > 0.25) return [];
      const bankWords = words(b.description);
      const named = Array.from(words(o.description)).some((w) =>
        bankWords.has(w),
      );
      const likely =
        difference < 0.0001 ||
        (days <= 3.5 && difference <= 0.05) ||
        (days <= 5.5 && named);
      return likely
        ? [
            {
              own: o,
              bank: b,
              score: difference * 10 + days / 10 - (named ? 1 : 0),
            },
          ]
        : [];
    }),
  );
  const used = new Set<string>();
  return options
    .sort((a, b) => a.score - b.score)
    .filter(({ own: o, bank: b }) => {
      if (used.has(o.id) || used.has(b.id)) return false;
      used.add(o.id).add(b.id);
      return true;
    });
}
