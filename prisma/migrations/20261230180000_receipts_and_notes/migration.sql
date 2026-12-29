-- Nombre que la persona le da a un movimiento y parecidos que ya descartó
ALTER TABLE "ImportedMovement" ADD COLUMN "note" TEXT,
ADD COLUMN "notSame" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Facturas y recibos guardados como soporte de un pago
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "store" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "movementId" TEXT,
    "transactionId" TEXT,
    "unlinked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Receipt_userId_hash_key" ON "Receipt"("userId", "hash");
