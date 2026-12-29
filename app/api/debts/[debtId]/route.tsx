import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";

/** Marca una deuda como pagada. */
export async function DELETE(
  _req: Request,
  { params }: { params: { debtId: string } },
) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { count } = await db.debt.updateMany({
      where: { id: params.debtId, userId, closedAt: null },
      data: { closedAt: new Date() },
    });
    if (!count) return new NextResponse("Not Found", { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return errorResponse("DEBT_CLOSE", e);
  }
}
