-- Registros que la persona ya dijo que no son el mismo
ALTER TABLE "Transactions" ADD COLUMN "notSame" TEXT[] DEFAULT ARRAY[]::TEXT[];
