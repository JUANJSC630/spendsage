import { createHash } from "crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { lockUser, mergeTyped, reconcile, unlink } from "@/lib/ingest/store";
import { normalizeText } from "@/lib/ingest/parse";
import { settlePaymentItems } from "@/lib/organize";
import { fromBogota } from "@/lib/period";
import { cleanDescription } from "./rows";

type Client = Prisma.TransactionClient;

export interface FileRow {
  day: string;
  description: string;
  amount: number;
  direction: "in" | "out";
  category?: string | null;
  /** 0 para la primera fila igual del archivo, 1 para la segunda. */
  copy: number;
}

/** Descripciones de extracto que no dicen a quién se pagó. */
const NAMELESS =
  /^((ABONO|DESCUENTO|PAGO|ENVIO|RETIRO|COMPRA|TRANSFERENCIA|TRANSF|LLAVE|LLAVES|BRE B|PSE|INTERNET|APP|DAVIVIENDA|CAJERO|ATM|ACH|DEPOSITO|CONSIGNACION|A|DE|EN|POR|CON|UNA|SU|LA|OTRO|OTROS|BANCO|BANCOS|FONDOS|DAVIPLATA|NEQUI)( |$))+$/;

/**
 * La misma fila da la misma clave aunque se suba el archivo otra vez o un
 * extracto que cruza las mismas fechas.
 */
const rowKey = (kind: string, bank: string, row: FileRow) =>
  `file:${createHash("sha256")
    .update(
      [
        kind,
        bank,
        row.day,
        row.direction,
        row.amount.toFixed(2),
        normalizeText(row.description),
        row.copy,
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 40)}`;

/** Guarda una parte del archivo y la cruza con todo lo que ya hay. */
export async function importRows(
  userId: string,
  file: {
    importId?: string;
    name: string;
    kind: "bank" | "card" | "list";
    bank: string;
  },
  rows: FileRow[],
) {
  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      const record = file.importId
        ? await tx.fileImport.findFirst({
            where: { id: file.importId, userId },
          })
        : await tx.fileImport.create({
            data: {
              userId,
              name: file.name,
              kind: file.kind,
              bank: file.bank,
            },
          });
      if (!record) return null;

      const categories = await tx.category.findMany({
        where: { OR: [{ userId }, { isDefault: true }] },
        select: { slug: true, name: true, type: true },
      });
      const bySlug = new Map(
        categories.flatMap((c) => [
          [normalizeText(c.name), c] as const,
          [normalizeText(c.slug), c] as const,
        ]),
      );

      const { count } = await tx.importedMovement.createMany({
        data: rows.map((row) => {
          const [year, month, day] = row.day.split("-").map(Number);
          const description =
            cleanDescription(row.description) || "Sin descripción";
          const nameless =
            record.kind !== "list" &&
            (NAMELESS.test(normalizeText(description)) ||
              /^RETIRO\b/.test(normalizeText(description)));
          const category = bySlug.get(normalizeText(row.category ?? ""));
          return {
            userId,
            externalId: rowKey(record.kind, record.bank, row),
            fileId: record.id,
            fileKind: record.kind,
            source: record.bank,
            direction: row.direction,
            amount: row.amount,
            kind: nameless
              ? description
              : record.kind === "card"
                ? "Compra con tarjeta"
                : record.kind === "list"
                  ? "Lista propia"
                  : "Extracto",
            merchant: nameless ? "" : description,
            category:
              category &&
              (category.type === "income") === (row.direction === "in")
                ? category.slug
                : null,
            occurredAt: fromBogota(year, month, day),
          };
        }),
        skipDuplicates: true,
      });
      await reconcile(tx, userId);
      await mergeTyped(tx, userId);
      await settlePaymentItems(tx, userId);
      return {
        importId: record.id,
        saved: count,
        repeated: rows.length - count,
      };
    },
    { timeout: 50_000 },
  );
}

/** Quita un archivo y lo que creó. Lo escrito a mano y lo del correo se queda. */
export async function undoImport(userId: string, importId: string) {
  return db.$transaction(
    async (tx) => {
      await lockUser(tx, userId);
      const { count } = await tx.fileImport.deleteMany({
        where: { id: importId, userId },
      });
      if (!count) return false;
      const rows = await tx.importedMovement.findMany({
        where: { userId, fileId: importId },
        select: { id: true, transactionId: true },
      });
      await releaseTransactions(tx, userId, rows);
      const ids = rows.map((r) => r.id);
      await tx.importedMovement.deleteMany({
        where: { userId, fileId: importId },
      });
      // Los avisos del correo que esta fila reemplazaba vuelven a contar
      await tx.importedMovement.updateMany({
        where: {
          userId,
          pairId: { in: ids },
          status: { in: ["duplicate", "transfer"] },
          selfTransfer: false,
        },
        data: { status: "pending", pairId: null },
      });
      await tx.importedMovement.updateMany({
        where: { userId, pairId: { in: ids } },
        data: { pairId: null },
      });
      await tx.paymentItem.updateMany({
        where: { userId, movementId: { in: ids } },
        data: { movementId: null, check: false },
      });
      await reconcile(tx, userId);
      return true;
    },
    { timeout: 50_000 },
  );
}

async function releaseTransactions(
  tx: Client,
  userId: string,
  rows: { id: string; transactionId: string | null }[],
) {
  const linked = await tx.transactions.findMany({
    where: { userId, id: { in: rows.flatMap((r) => r.transactionId ?? []) } },
    select: { id: true, externalId: true },
  });
  const byId = new Map(linked.map((t) => [t.id, t]));
  for (const row of rows) {
    const transaction = byId.get(row.transactionId ?? "");
    if (transaction) await unlink(tx, transaction, row.id);
  }
}
