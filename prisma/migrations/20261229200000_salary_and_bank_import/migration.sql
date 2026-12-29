-- AlterTable
ALTER TABLE "Transactions" ADD COLUMN "externalId" TEXT,
ADD COLUMN "verified" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "RecurringTransaction" ADD COLUMN "lastAppliedMonth" TEXT,
ADD COLUMN "startMonth" TEXT,
ADD COLUMN "endMonth" TEXT,
ADD COLUMN "matchText" TEXT;

-- Conserva qué mes ya se aplicó (hora de Colombia, UTC-5)
UPDATE "RecurringTransaction"
SET "lastAppliedMonth" = to_char("lastAppliedAt" - INTERVAL '5 hours', 'YYYY-MM')
WHERE "lastAppliedAt" IS NOT NULL;

-- Montos guardados con separador de miles ("300.000") se leían como 300
UPDATE "Transactions" SET "amount" = replace("amount", '.', '') WHERE "amount" ~ '^\d{1,3}(\.\d{3})+$';
UPDATE "PaymentItem" SET "amount" = replace("amount", '.', '') WHERE "amount" ~ '^\d{1,3}(\.\d{3})+$';
UPDATE "Budget" SET "amount" = replace("amount", '.', '') WHERE "amount" ~ '^\d{1,3}(\.\d{3})+$';

-- CreateTable
CREATE TABLE "ImportedMovement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "kind" TEXT NOT NULL,
    "merchant" TEXT NOT NULL DEFAULT '',
    "reference" TEXT,
    "selfTransfer" BOOLEAN NOT NULL DEFAULT false,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "transactionId" TEXT,
    "pairId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportedMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantRule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestToken" (
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "unreadable" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "IngestToken_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "IncomeProfile" (
    "userId" TEXT NOT NULL,
    "usdPerPayment" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "payWeekday" INTEGER NOT NULL DEFAULT 5,
    "spreadPct" DECIMAL(5,2) NOT NULL DEFAULT 5,
    "autoSpread" BOOLEAN NOT NULL DEFAULT true,
    "fixedFee" DECIMAL(12,2) NOT NULL DEFAULT 3500,
    "pilaEnabled" BOOLEAN NOT NULL DEFAULT true,
    "pilaRate" DECIMAL(5,2) NOT NULL DEFAULT 28.5,
    "fixedPct" DECIMAL(5,2) NOT NULL DEFAULT 70,
    "funPct" DECIMAL(5,2) NOT NULL DEFAULT 20,
    "investPct" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "autoApplyRecurring" BOOLEAN NOT NULL DEFAULT true,
    "buckets" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IncomeProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "UsdEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsdEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "validFrom" TEXT NOT NULL,
    "validTo" TEXT NOT NULL,
    "value" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("validFrom")
);

-- CreateIndex
CREATE UNIQUE INDEX "Transactions_userId_externalId_key" ON "Transactions"("userId", "externalId");
CREATE INDEX "Transactions_userId_date_idx" ON "Transactions"("userId", "date");
CREATE UNIQUE INDEX "ImportedMovement_userId_externalId_key" ON "ImportedMovement"("userId", "externalId");
CREATE INDEX "ImportedMovement_userId_status_idx" ON "ImportedMovement"("userId", "status");
CREATE INDEX "ImportedMovement_userId_occurredAt_idx" ON "ImportedMovement"("userId", "occurredAt");
CREATE UNIQUE INDEX "MerchantRule_userId_merchant_key" ON "MerchantRule"("userId", "merchant");
CREATE UNIQUE INDEX "IngestToken_tokenHash_key" ON "IngestToken"("tokenHash");
CREATE UNIQUE INDEX "UsdEvent_userId_externalId_key" ON "UsdEvent"("userId", "externalId");
CREATE INDEX "UsdEvent_userId_occurredAt_idx" ON "UsdEvent"("userId", "occurredAt");
