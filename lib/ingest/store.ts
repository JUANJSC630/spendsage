import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { settlePaymentItems } from "@/lib/organize";
import { recurringExternalId } from "@/lib/recurring";
import {
  bogotaDay,
  bogotaMonth,
  monthRange,
  parseMonthKey,
} from "@/lib/period";
import {
  isGenericMerchant,
  normalizeText,
  parseEmail,
  type EmailMessage,
  type ParsedDebt,
  type ParsedDebtPayments,
  type ParsedMovement,
  type ParsedUsdEvent,
} from "./parse";
import {
  sameDebt,
  sameDebtPayment,
  sameMovement,
  sameUsdEvent,
  withoutCopies,
} from "./copies";
import { movementName, planReconciliation } from "./reconcile";

type Client = Prisma.TransactionClient;

const WINDOW_DAYS = 130;
export const INCOME_CATEGORY = "ingreso_freelance";

export const movementExternalId = (id: string) => `mov:${id}`;
export const adoptedExternalId = (id: string) => `man:${id}`;

const describe = (m: {
  merchant: string;
  kind: string;
  note?: string | null;
}) => (m.note || m.merchant || m.kind).slice(0, 200);

/** Una sola conciliación a la vez por persona. */
export const lockUser = (tx: Client, userId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;

/** Lee los correos, guarda lo nuevo y concilia. Repetir el envío no duplica nada. */
export async function ingestEmails(
  userId: string,
  connectionId: string,
  messages: EmailMessage[],
) {
  const movements: ParsedMovement[] = [];
  const events: ParsedUsdEvent[] = [];
  const debts: ParsedDebt[] = [];
  const payments: ParsedDebtPayments["payments"] = [];
  let unreadable = 0;
  for (const message of messages) {
    const parsed = parseEmail(message);
    if (parsed.type === "movement") movements.push(parsed);
    else if (parsed.type === "usd") events.push(parsed);
    else if (parsed.type === "debt") debts.push(parsed);
    else if (parsed.type === "debtPayments") payments.push(...parsed.payments);
    else if (parsed.type === "unreadable") unreadable++;
  }

  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      // Mismo aviso en dos correos: se guarda solo el primero
      const around = (dates: Date[]) => {
        const times = dates.map((d) => d.getTime());
        return {
          gte: new Date(Math.min(...times) - 3_600_000),
          lte: new Date(Math.max(...times) + 3_600_000),
        };
      };
      const owned = { userId, connectionId: { not: connectionId } };
      const newMovements =
        movements.length === 0
          ? []
          : withoutCopies(
              movements,
              await tx.importedMovement.findMany({
                where: {
                  ...owned,
                  occurredAt: around(movements.map((m) => m.occurredAt)),
                },
              }),
              connectionId,
              sameMovement,
            );
      const newEvents =
        events.length === 0
          ? []
          : withoutCopies(
              events,
              await tx.usdEvent.findMany({
                where: {
                  ...owned,
                  occurredAt: around(events.map((e) => e.occurredAt)),
                },
              }),
              connectionId,
              sameUsdEvent,
            );
      const freshDebts =
        debts.length === 0
          ? []
          : withoutCopies(
              debts,
              await tx.debt.findMany({ where: owned }),
              connectionId,
              sameDebt,
            );
      const freshPayments =
        payments.length === 0
          ? []
          : withoutCopies(
              payments,
              await tx.debtPayment.findMany({ where: owned }),
              connectionId,
              sameDebtPayment,
            );

      const usd = await tx.usdEvent.createMany({
        data: newEvents.map(({ type: _type, ...e }) => ({
          ...e,
          userId,
          connectionId,
        })),
        skipDuplicates: true,
      });
      const created = await tx.importedMovement.createMany({
        data: newMovements.map(({ type: _type, ...m }) => ({
          ...m,
          userId,
          connectionId,
        })),
        skipDuplicates: true,
      });
      const newDebts = await tx.debt.createMany({
        data: freshDebts.map(({ type: _type, ...d }) => ({
          ...d,
          userId,
          connectionId,
        })),
        skipDuplicates: true,
      });
      const newPayments = await tx.debtPayment.createMany({
        data: freshPayments.map((p) => ({ ...p, userId, connectionId })),
        skipDuplicates: true,
      });
      if (newDebts.count || newPayments.count) await settleDebts(tx, userId);
      const reconciled = await reconcile(tx, userId);
      await mergeTyped(tx, userId);
      const paymentsDone = await settlePaymentItems(tx, userId);
      return {
        received: messages.length,
        movements: created.count,
        usdEvents: usd.count,
        debts: newDebts.count,
        unreadable,
        reconciled,
        paymentsDone,
      };
    },
    { timeout: 30_000 },
  );
}

/** Suma los abonos a capital de cada crédito y cierra los que ya se pagaron. */
async function settleDebts(tx: Client, userId: string) {
  const [open, payments] = await Promise.all([
    tx.debt.findMany({
      where: { userId, closedAt: null, lender: "Sistecrédito" },
    }),
    tx.debtPayment.findMany({ where: { userId } }),
  ]);
  for (const debt of open) {
    const own = payments.filter(
      (p) => p.reference === debt.reference && p.paidAt >= debt.purchasedAt,
    );
    const paid = own.reduce((sum, p) => sum + Number(p.capital), 0);
    if (paid === Number(debt.paidCapital)) continue;
    await tx.debt.update({
      where: { id: debt.id },
      data: {
        paidCapital: paid,
        closedAt:
          paid >= Number(debt.principal) - 1
            ? new Date(Math.max(...own.map((p) => p.paidAt.getTime())))
            : null,
      },
    });
  }
}

/**
 * La persona escribió a mano algo que ya se había importado. Queda una sola
 * transacción: su descripción y categoría, con la confirmación del banco.
 */
export async function mergeTyped(tx: Client, userId: string) {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
  const typed = await tx.transactions.findMany({
    where: { userId, externalId: null, date: { gte: since } },
  });
  if (!typed.length) return;
  const [imported, categories] = await Promise.all([
    tx.transactions.findMany({
      where: {
        userId,
        externalId: { startsWith: "mov:" },
        date: { gte: since },
      },
    }),
    tx.category.findMany({
      where: { OR: [{ userId }, { isDefault: true }], type: "income" },
      select: { slug: true },
    }),
  ]);
  const income = new Set(categories.map((c) => c.slug));
  const matches = (
    a: { amount: string; date: Date; category: string },
    b: { amount: string; date: Date; category: string },
  ) =>
    Number(a.amount) === Number(b.amount) &&
    bogotaDay(a.date) === bogotaDay(b.date) &&
    income.has(a.category) === income.has(b.category);

  for (const own of typed) {
    const options = imported.filter(
      (t) => matches(own, t) && own.createdAt > t.createdAt,
    );
    // Con más de una opción podrían ser compras distintas
    if (options.length !== 1) continue;
    if (typed.filter((t) => matches(t, options[0])).length !== 1) continue;
    const movementId = (options[0].externalId ?? "").slice("mov:".length);
    await tx.transactions.delete({ where: { id: options[0].id } });
    await tx.transactions.update({
      where: { id: own.id },
      data: {
        verified: options[0].verified,
        externalId: adoptedExternalId(movementId),
      },
    });
    await tx.importedMovement.updateMany({
      where: { id: movementId, userId },
      data: { transactionId: own.id },
    });
  }
}

/** Aplica las decisiones de `planReconciliation`. Requiere `lockUser` en la misma transacción. */
export async function reconcile(tx: Client, userId: string) {
  const oldest = await tx.importedMovement.findFirst({
    where: { userId, status: "pending" },
    orderBy: { occurredAt: "asc" },
    select: { occurredAt: true },
  });
  if (!oldest) return 0;
  const since = new Date(
    Math.min(
      oldest.occurredAt.getTime() - 7 * 86_400_000,
      Date.now() - WINDOW_DAYS * 86_400_000,
    ),
  );

  const [
    movements,
    withdrawals,
    recurring,
    rules,
    manual,
    confirmed,
    categories,
  ] = await Promise.all([
    tx.importedMovement.findMany({
      where: { userId, occurredAt: { gte: since } },
    }),
    tx.usdEvent.findMany({
      where: { userId, kind: "withdrawal", occurredAt: { gte: since } },
      orderBy: { occurredAt: "asc" },
    }),
    tx.recurringTransaction.findMany({ where: { userId } }),
    tx.merchantRule.findMany({ where: { userId } }),
    tx.transactions.findMany({
      where: { userId, externalId: null, date: { gte: since } },
      orderBy: { date: "asc" },
    }),
    tx.transactions.findMany({
      where: { userId, verified: true, externalId: { startsWith: "rec:" } },
      select: { externalId: true },
    }),
    tx.category.findMany({
      where: { OR: [{ userId }, { isDefault: true }], isActive: true },
      select: { slug: true, type: true },
    }),
  ]);

  const incomeSlugs = new Set(
    categories.filter((c) => c.type === "income").map((c) => c.slug),
  );
  // Transacciones que escribió la persona: nunca se borran solas
  const typedIds = new Set(
    (
      await tx.transactions.findMany({
        where: { userId, externalId: { startsWith: "man:" } },
        select: { id: true },
      })
    ).map((t) => t.id),
  );
  const decisions = planReconciliation({
    movements: movements.map((m) => ({
      ...m,
      amount: Number(m.amount),
      typed: typedIds.has(m.transactionId ?? ""),
    })),
    withdrawals: withdrawals.map((w) => ({
      amount: Number(w.amount),
      occurredAt: w.occurredAt,
    })),
    recurring: recurring.map((r) => ({ ...r, amount: Number(r.amount) })),
    rules: new Map(rules.map((r) => [r.merchant, r.category])),
    manual: manual.map((t) => ({
      id: t.id,
      amount: Number(t.amount),
      date: t.date,
      income: incomeSlugs.has(t.category),
    })),
    settled: new Set(
      confirmed.map((t) => (t.externalId ?? "").slice("rec:".length)),
    ),
    incomeCategory: INCOME_CATEGORY,
    categories: new Set(categories.map((c) => c.slug)),
  });

  const movementById = new Map(movements.map((m) => [m.id, m]));
  const recurringById = new Map(recurring.map((r) => [r.id, r]));

  for (const d of decisions) {
    const movement = movementById.get(d.movementId);
    if (!movement) continue;
    const close = (data: Prisma.ImportedMovementUpdateInput) =>
      tx.importedMovement.update({ where: { id: movement.id }, data });

    if (d.type === "copy") {
      const keep = movementById.get(d.withId);
      if (!keep) continue;
      movementById.set(
        keep.id,
        movement.fileKind === "list"
          ? await absorb(tx, userId, keep, { movement })
          : await inherit(tx, keep, movement),
      );
      await close({ status: "duplicate", pairId: d.withId });
    } else if (d.type === "cardPayment") {
      // La transacción que creó la app deja de contar: ya cuentan las compras
      const paid = movement.transactionId
        ? await tx.transactions.findFirst({
            where: { id: movement.transactionId, userId },
          })
        : null;
      if (paid) await tx.transactions.delete({ where: { id: paid.id } });
      await close({
        status: "transfer",
        pairId: d.withId,
        transactionId: null,
      });
      await tx.importedMovement.update({
        where: { id: d.withId },
        data: { status: "transfer", pairId: movement.id },
      });
    } else if (d.type === "pair") {
      await close({ status: d.status, pairId: d.withId });
      await tx.importedMovement.update({
        where: { id: d.withId },
        data: { pairId: movement.id },
      });
      const keep = movementById.get(d.withId);
      if (keep && d.status === "duplicate")
        movementById.set(keep.id, await inherit(tx, keep, movement));
    } else if (d.type === "transfer") {
      await close({ status: "transfer" });
    } else if (d.type === "manual") {
      await tx.transactions.update({
        where: { id: d.transactionId },
        data: {
          verified: movement.fileKind !== "list",
          externalId: adoptedExternalId(movement.id),
        },
      });
      await close({ status: "imported", transactionId: d.transactionId });
    } else if (d.type === "import") {
      const created = await importMovement(tx, userId, movement, d.category);
      await close({ status: "imported", transactionId: created.id });
    } else {
      const item = recurringById.get(d.recurringId);
      if (!item) continue;
      const id = await confirmRecurring(tx, userId, item, d.month, movement);
      await close({ status: "imported", transactionId: id });
    }
  }
  return decisions.length;
}

type MovementData = Prisma.ImportedMovementGetPayload<object>;
type RecurringData = Prisma.RecurringTransactionGetPayload<object>;

/** Pasa el nombre y la categoría que ya se conocían al aviso que se queda. */
async function inherit(tx: Client, keep: MovementData, from: MovementData) {
  const note = keep.note ?? from.note;
  const category = keep.category ?? from.category;
  if (note === keep.note && category === keep.category) return keep;
  return tx.importedMovement.update({
    where: { id: keep.id },
    data: { note, category },
  });
}

/**
 * Une al movimiento del banco lo que escribió la persona, en su lista o a mano.
 * Queda una sola transacción: valor y fecha del banco, nombre y categoría de
 * la persona.
 */
export async function absorb(
  tx: Client,
  userId: string,
  bank: MovementData,
  own: { movement: MovementData } | { transactionId: string },
): Promise<MovementData> {
  const list = "movement" in own ? own.movement : null;
  const ownId =
    "movement" in own ? own.movement.transactionId : own.transactionId;
  const [ownTx, bankTx] = await Promise.all(
    [ownId, bank.transactionId].map((id) =>
      id ? tx.transactions.findFirst({ where: { id, userId } }) : null,
    ),
  );
  // Un recurrente o algo escrito a mano ya tiene el mejor nombre
  const bankWins =
    !!bankTx && bankTx.externalId !== movementExternalId(bank.id);
  const keep = bankWins ? bankTx : (ownTx ?? bankTx);
  const drop = keep === ownTx ? bankTx : ownTx;
  if (drop && drop.id !== keep?.id)
    await tx.transactions.delete({ where: { id: drop.id } });

  // Una fila de lista siempre trae nombre; un aviso del banco, no siempre
  const listName =
    list && (list.note || (list.fileKind === "list" ? list.merchant : null));
  const note = (list ? listName : ownTx?.description) || bank.note;
  const category = list?.category ?? ownTx?.category ?? bank.category;
  if (keep) {
    const external = keep.externalId;
    const isMovement = external?.startsWith("mov:");
    await tx.transactions.update({
      where: { id: keep.id },
      data: {
        amount: String(Number(bank.amount)),
        date: bank.occurredAt,
        verified: bank.fileKind !== "list",
        externalId: isMovement
          ? movementExternalId(bank.id)
          : external?.startsWith("rec:")
            ? external
            : adoptedExternalId(bank.id),
        ...(isMovement
          ? {
              // Si ya le cambió el nombre a mano, se respeta
              ...(keep.description === describe(bank) || keep === ownTx
                ? { description: describe({ ...bank, note }) }
                : {}),
              ...(category ? { category } : {}),
            }
          : {}),
      },
    });
  }
  if (list)
    await tx.importedMovement.update({
      where: { id: list.id },
      // Si se quita el archivo del banco, la lista vuelve ya clasificada
      data: { transactionId: null, category },
    });
  // Los soportes siguen al pago
  if (ownId)
    await tx.receipt.updateMany({
      where: { userId, transactionId: ownId },
      data: { transactionId: null, movementId: bank.id },
    });
  if (list)
    await tx.receipt.updateMany({
      where: { userId, movementId: list.id },
      data: { movementId: bank.id },
    });
  if (list)
    await tx.paymentItem.updateMany({
      where: { userId, movementId: list.id },
      data: { movementId: bank.id },
    });
  const decided =
    list && ["transfer", "ignored"].includes(list.status) ? list.status : null;
  return tx.importedMovement.update({
    where: { id: bank.id },
    data: {
      note: note?.slice(0, 200),
      category,
      ...(keep
        ? { status: "imported", transactionId: keep.id }
        : decided && bank.status === "pending"
          ? { status: decided }
          : {}),
    },
  });
}

/** Crea la transacción de un movimiento o, si ya existe, cambia su categoría. */
export const importMovement = (
  tx: Client,
  userId: string,
  movement: MovementData,
  category: string,
) => {
  const externalId = movementExternalId(movement.id);
  return tx.transactions.upsert({
    where: { userId_externalId: { userId, externalId } },
    update: { category },
    create: {
      userId,
      externalId,
      category,
      description: describe(movement),
      amount: String(Number(movement.amount)),
      date: movement.occurredAt,
      // Una lista propia no es confirmación del banco
      verified: movement.fileKind !== "list",
    },
  });
};

/** El valor estimado del recurrente se reemplaza por lo que de verdad cobró el banco. */
async function confirmRecurring(
  tx: Client,
  userId: string,
  item: RecurringData,
  month: string,
  movement: MovementData,
) {
  const externalId = recurringExternalId(item.id, month);
  const real = {
    amount: String(Number(movement.amount)),
    date: movement.occurredAt,
    verified: true,
  };

  // Aplicado antes de que existiera la clave única: se adopta en vez de duplicarlo
  if (item.lastAppliedMonth === month) {
    const { year, month: m } = parseMonthKey(month);
    const { start, end } = monthRange(year, m);
    const legacy = await tx.transactions.findFirst({
      where: {
        userId,
        externalId: null,
        description: item.description,
        category: item.category,
        date: { gte: start, lt: end },
      },
    });
    if (legacy) {
      await tx.transactions.update({
        where: { id: legacy.id },
        data: { ...real, externalId },
      });
      return legacy.id;
    }
  }

  const transaction = await tx.transactions.upsert({
    where: { userId_externalId: { userId, externalId } },
    update: real,
    create: {
      userId,
      externalId,
      description: item.description,
      category: item.category,
      ...real,
    },
  });
  await tx.recurringTransaction.updateMany({
    where: {
      id: item.id,
      userId,
      OR: [{ lastAppliedMonth: null }, { lastAppliedMonth: { lt: month } }],
    },
    data: { lastAppliedAt: new Date(), lastAppliedMonth: month },
  });
  return transaction.id;
}

/** Deshace el vínculo con el banco. Solo borra lo que creó la importación. */
export async function unlink(
  tx: Client,
  linked: { id: string; externalId: string | null },
  movementId: string,
) {
  if (linked.externalId === movementExternalId(movementId))
    await tx.transactions.delete({ where: { id: linked.id } });
  else
    await tx.transactions.update({
      where: { id: linked.id },
      data: {
        verified: false,
        ...(linked.externalId?.startsWith("man:") ? { externalId: null } : {}),
      },
    });
}

export type Review =
  | { action: "classify"; category: string; remember: boolean }
  | { action: "recurring"; recurringId: string }
  | { action: "transfer" }
  | { action: "ignore" };

/** Decisión de la persona sobre un movimiento. Devuelve null si no es suyo. */
export async function reviewMovement(
  userId: string,
  movementId: string,
  review: Review,
  isGeneric: (merchant: string) => boolean,
) {
  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      const movement = await tx.importedMovement.findFirst({
        where: { id: movementId, userId },
      });
      if (!movement) return null;

      const linked = movement.transactionId
        ? await tx.transactions.findFirst({
            where: { id: movement.transactionId, userId },
          })
        : null;

      if (review.action === "classify") {
        const transaction = linked
          ? await tx.transactions.update({
              where: { id: linked.id },
              data: { category: review.category },
            })
          : await importMovement(tx, userId, movement, review.category);
        if (
          review.remember &&
          movement.direction === "out" &&
          !isGeneric(movementName(movement))
        ) {
          const merchant = normalizeText(movementName(movement));
          await tx.merchantRule.upsert({
            where: { userId_merchant: { userId, merchant } },
            update: { category: review.category },
            create: { userId, merchant, category: review.category },
          });
        }
        await tx.importedMovement.update({
          where: { id: movement.id },
          data: { status: "imported", transactionId: transaction.id },
        });
        await reconcile(tx, userId);
      } else if (review.action === "recurring") {
        const item = await tx.recurringTransaction.findFirst({
          where: { id: review.recurringId, userId },
        });
        if (!item) return null;
        if (linked) await unlink(tx, linked, movement.id);
        const month = bogotaMonth(movement.occurredAt);
        const id = await confirmRecurring(tx, userId, item, month, movement);
        // Aprende el nombre del comercio para el próximo mes
        if (!item.matchText && !isGeneric(movementName(movement)))
          await tx.recurringTransaction.update({
            where: { id: item.id },
            data: {
              matchText: normalizeText(movementName(movement)).slice(0, 80),
            },
          });
        await tx.importedMovement.update({
          where: { id: movement.id },
          data: { status: "imported", transactionId: id },
        });
      } else {
        if (linked) await unlink(tx, linked, movement.id);
        await tx.importedMovement.update({
          where: { id: movement.id },
          data: {
            status: review.action === "transfer" ? "transfer" : "ignored",
            transactionId: null,
          },
        });
      }
      return tx.importedMovement.findUnique({ where: { id: movement.id } });
    },
    { timeout: 30_000 },
  );
}

/**
 * Clasifica varios movimientos pendientes y concilia una sola vez. Devuelve
 * null, sin guardar nada, si una categoría no existe o es del otro sentido.
 */
export async function classifyMovements(
  userId: string,
  items: { movementId: string; category: string }[],
) {
  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      const movements = await tx.importedMovement.findMany({
        where: {
          userId,
          status: "pending",
          id: { in: items.map((i) => i.movementId) },
        },
      });
      const categoryOf = new Map(items.map((i) => [i.movementId, i.category]));
      const known = await tx.category.findMany({
        where: {
          slug: { in: Array.from(new Set(categoryOf.values())) },
          OR: [{ userId }, { isDefault: true }],
        },
        select: { slug: true, type: true },
      });
      const slugs = new Set(known.map((c) => c.slug));
      const allowed = new Set(
        known.map((c) => `${c.type === "income" ? "in" : "out"}|${c.slug}`),
      );
      if (
        items.some((i) => !slugs.has(i.category)) ||
        movements.some(
          (m) => !allowed.has(`${m.direction}|${categoryOf.get(m.id)}`),
        )
      )
        return null;
      for (const movement of movements) {
        const category = categoryOf.get(movement.id);
        if (!category) continue;
        const { id } = await importMovement(tx, userId, movement, category);
        await tx.importedMovement.update({
          where: { id: movement.id },
          data: { status: "imported", transactionId: id },
        });
        const merchant = normalizeText(movementName(movement));
        if (
          movement.direction === "out" &&
          !isGenericMerchant(movementName(movement))
        )
          await tx.merchantRule.upsert({
            where: { userId_merchant: { userId, merchant } },
            update: { category },
            create: { userId, merchant, category },
          });
      }
      await reconcile(tx, userId);
      return movements.length;
    },
    { timeout: 50_000 },
  );
}
