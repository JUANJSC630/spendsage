import { db } from "@/lib/db";
import { INCOME_CATEGORY } from "@/lib/ingest/store";
import { isGenericMerchant } from "@/lib/ingest/parse";
import { movementName } from "@/lib/ingest/reconcile";
import {
  bogotaDay,
  bogotaMonth,
  monthRange,
  parseMonthKey,
} from "@/lib/period";
import { getRates, rateOn } from "@/lib/trm";
import { findDuplicates, type Entry } from "./duplicates";
import { suggestCategories } from "./suggest";

const MONTHS_BACK = 3;

export interface MonthClarity {
  key: string;
  in: number;
  out: number;
  /** Parte de `in` y `out` que nadie ha clasificado. */
  unknownIn: number;
  unknownOut: number;
  /** Gastos anotados que ningún banco ha confirmado. */
  unconfirmed: number;
  /** Repetidos que se descartaron y por eso no suman. */
  discarded: number;
  discardedAmount: number;
  /** Traslados, no movimientos: las dos puntas de uno cuentan una vez. */
  transfers: number;
}

/** Revisa todos los registros recientes: qué cuenta, qué se repite y qué falta. */
export async function getClarity(
  userId: string,
  /** `suggest: false` evita consultar la TRM cuando no se usan propuestas. */
  options: { suggest: boolean } = { suggest: true },
) {
  const current = parseMonthKey(bogotaMonth(new Date()));
  const first = new Date(
    Date.UTC(current.year, current.month - 1 - MONTHS_BACK),
  );
  const { start } = monthRange(first.getUTCFullYear(), first.getUTCMonth() + 1);

  const [movements, transactions, categories, profile] = await Promise.all([
    db.importedMovement.findMany({
      where: { userId, occurredAt: { gte: start } },
      orderBy: { occurredAt: "desc" },
    }),
    db.transactions.findMany({ where: { userId, date: { gte: start } } }),
    db.category.findMany({
      where: { OR: [{ userId }, { isDefault: true }] },
      select: { slug: true, type: true, isActive: true },
    }),
    db.incomeProfile.findUnique({ where: { userId } }),
  ]);
  const income = new Set(
    categories.filter((c) => c.type === "income").map((c) => c.slug),
  );
  const active = new Set(
    categories.filter((c) => c.isActive).map((c) => c.slug),
  );
  const transactionById = new Map(transactions.map((t) => [t.id, t]));
  /** Una transacción unida al banco se revisa con el id de su movimiento. */
  const movementOf = new Map(
    movements.flatMap((m) =>
      m.transactionId ? [[m.transactionId, m.id] as const] : [],
    ),
  );
  const rejected = (...lists: (string[] | undefined)[]) =>
    lists.flatMap((ids) => ids ?? []).map((id) => movementOf.get(id) ?? id);
  const label = (m: (typeof movements)[number]) =>
    transactionById.get(m.transactionId ?? "")?.description ??
    (m.note || m.merchant || m.kind);

  const entries: Entry[] = [
    ...movements
      .filter((m) => m.status === "pending" || m.status === "imported")
      .map((m) => ({
        id: m.id,
        origin: m.fileKind === "list" ? ("list" as const) : ("bank" as const),
        source: m.source,
        fileId: m.fileId,
        description: label(m),
        named: !isGenericMerchant(movementName(m)),
        category: transactionById.get(m.transactionId ?? "")?.category ?? null,
        amount: Number(m.amount),
        date: m.occurredAt,
        direction: m.direction === "in" ? ("in" as const) : ("out" as const),
        // El "son distintos" dicho antes de unirla al banco sigue valiendo
        notSame: rejected(
          m.notSame,
          transactionById.get(m.transactionId ?? "")?.notSame,
        ),
      })),
    ...transactions
      .filter((t) => !movementOf.has(t.id) && Number(t.amount) > 0)
      .map((t) => ({
        id: t.id,
        origin: t.externalId?.startsWith("rec:")
          ? ("auto" as const)
          : ("typed" as const),
        source: "",
        fileId: null,
        description: t.description,
        named: true,
        category: t.category,
        amount: Number(t.amount),
        date: t.date,
        direction: income.has(t.category) ? ("in" as const) : ("out" as const),
        notSame: rejected(t.notSame),
      })),
  ];

  const months = new Map<string, MonthClarity>();
  for (let i = MONTHS_BACK; i >= 0; i--) {
    const date = new Date(Date.UTC(current.year, current.month - 1 - i, 15));
    const key = bogotaMonth(date);
    months.set(key, {
      key,
      in: 0,
      out: 0,
      unknownIn: 0,
      unknownOut: 0,
      unconfirmed: 0,
      discarded: 0,
      discardedAmount: 0,
      transfers: 0,
    });
  }
  for (const t of transactions) {
    const month = months.get(bogotaMonth(t.date));
    if (!month) continue;
    const amount = Number(t.amount) || 0;
    if (income.has(t.category)) month.in += amount;
    else {
      month.out += amount;
      if (!t.verified) month.unconfirmed += amount;
    }
  }
  const counted = new Set<string>();
  for (const m of movements) {
    const month = months.get(bogotaMonth(m.occurredAt));
    if (!month) continue;
    const amount = Number(m.amount);
    if (m.status === "pending" && m.direction === "in") {
      month.in += amount;
      month.unknownIn += amount;
    } else if (m.status === "pending") {
      month.out += amount;
      month.unknownOut += amount;
    } else if (m.status === "duplicate") {
      month.discarded++;
      month.discardedAmount += amount;
    } else if (m.status === "transfer" && !counted.has(m.pairId ?? "")) {
      counted.add(m.id);
      month.transfers++;
    }
  }

  const discarded = movements
    .filter((m) => m.status === "duplicate")
    .slice(0, 200);
  const byId = new Map(movements.map((m) => [m.id, m]));
  // El que se quedó puede ser de antes del período: se busca aparte y no suma
  const older = await db.importedMovement.findMany({
    where: {
      userId,
      id: {
        in: discarded.flatMap((m) =>
          m.pairId && !byId.has(m.pairId) ? [m.pairId] : [],
        ),
      },
    },
  });
  for (const m of older) byId.set(m.id, m);
  const missing = older.flatMap((m) =>
    m.transactionId && !transactionById.has(m.transactionId)
      ? [m.transactionId]
      : [],
  );
  if (missing.length)
    for (const t of await db.transactions.findMany({
      where: { userId, id: { in: missing } },
    }))
      transactionById.set(t.id, t);

  const known = movements
    .filter((m) => m.status === "pending" || m.status === "imported")
    .map((m) => ({
      id: m.id,
      direction: m.direction,
      amount: Number(m.amount),
      kind: m.kind,
      merchant: m.merchant,
      category: transactionById.get(m.transactionId ?? "")?.category ?? null,
      date: m.occurredAt,
      pending: m.status === "pending",
    }));
  const usd = options.suggest ? Number(profile?.usdPerPayment ?? 0) : 0;
  const pendingIn = known.some((m) => m.pending && m.direction === "in");
  const rates = usd > 0 && pendingIn ? (await getRates()).rates : [];

  return {
    months: Array.from(months.values()),
    pairs: findDuplicates(entries),
    suggestions: suggestCategories(
      known.filter((m) => m.pending),
      known.filter((m) => !m.pending),
      rates.length
        ? {
            category: INCOME_CATEGORY,
            expected: (date) => {
              const rate = rateOn(rates, bogotaDay(date));
              return rate ? usd * rate.value : null;
            },
          }
        : null,
    ).filter((s) => active.has(s.category)),
    discarded: discarded.map((m) => {
      const kept = byId.get(m.pairId ?? "");
      return {
        id: m.id,
        source: m.source,
        description: m.note || m.merchant || m.kind,
        amount: Number(m.amount),
        date: m.occurredAt,
        kept: kept
          ? {
              source: kept.source,
              description: label(kept),
              date: kept.occurredAt,
            }
          : null,
      };
    }),
  };
}

export type Clarity = Awaited<ReturnType<typeof getClarity>>;
