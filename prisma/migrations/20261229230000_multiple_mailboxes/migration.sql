-- Una persona puede conectar varios correos
ALTER TABLE "IngestToken" ADD COLUMN "id" TEXT, ADD COLUMN "account" TEXT;
UPDATE "IngestToken" SET "id" = gen_random_uuid()::text;
ALTER TABLE "IngestToken" ALTER COLUMN "id" SET NOT NULL;
ALTER TABLE "IngestToken" DROP CONSTRAINT "IngestToken_pkey";
ALTER TABLE "IngestToken" ADD CONSTRAINT "IngestToken_pkey" PRIMARY KEY ("id");
CREATE INDEX "IngestToken_userId_idx" ON "IngestToken"("userId");

-- De qué correo salió cada dato, para no repetir el aviso que llega a dos cuentas
ALTER TABLE "ImportedMovement" ADD COLUMN "connectionId" TEXT;
ALTER TABLE "UsdEvent" ADD COLUMN "connectionId" TEXT;
ALTER TABLE "Debt" ADD COLUMN "connectionId" TEXT;
ALTER TABLE "DebtPayment" ADD COLUMN "connectionId" TEXT;
UPDATE "ImportedMovement" m SET "connectionId" = t."id" FROM "IngestToken" t WHERE t."userId" = m."userId";
UPDATE "UsdEvent" m SET "connectionId" = t."id" FROM "IngestToken" t WHERE t."userId" = m."userId";
UPDATE "Debt" m SET "connectionId" = t."id" FROM "IngestToken" t WHERE t."userId" = m."userId";
UPDATE "DebtPayment" m SET "connectionId" = t."id" FROM "IngestToken" t WHERE t."userId" = m."userId";
