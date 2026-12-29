-- Archivos subidos: extractos, tarjetas y listas de gastos
CREATE TABLE "FileImport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileImport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileImport_userId_idx" ON "FileImport"("userId");

ALTER TABLE "ImportedMovement" ADD COLUMN "fileId" TEXT,
ADD COLUMN "fileKind" TEXT,
ADD COLUMN "category" TEXT;
CREATE INDEX "ImportedMovement_fileId_idx" ON "ImportedMovement"("fileId");
