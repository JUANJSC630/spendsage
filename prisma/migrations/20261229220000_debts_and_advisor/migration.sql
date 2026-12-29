-- AlterTable
ALTER TABLE "IngestToken" ADD COLUMN "lastReportAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Debt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "lender" TEXT NOT NULL,
    "store" TEXT NOT NULL,
    "reference" TEXT,
    "kind" TEXT NOT NULL,
    "principal" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "installments" INTEGER NOT NULL,
    "ratePct" DECIMAL(6,2),
    "firstDue" TIMESTAMP(3) NOT NULL,
    "purchasedAt" TIMESTAMP(3) NOT NULL,
    "paidCapital" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Debt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DebtPayment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "capital" DECIMAL(14,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DebtPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdvisorUsage" (
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AdvisorUsage_pkey" PRIMARY KEY ("userId", "day")
);

-- CreateIndex
CREATE UNIQUE INDEX "Debt_userId_externalId_key" ON "Debt"("userId", "externalId");
CREATE INDEX "Debt_userId_purchasedAt_idx" ON "Debt"("userId", "purchasedAt");
CREATE UNIQUE INDEX "DebtPayment_userId_externalId_key" ON "DebtPayment"("userId", "externalId");
CREATE INDEX "DebtPayment_userId_reference_idx" ON "DebtPayment"("userId", "reference");
