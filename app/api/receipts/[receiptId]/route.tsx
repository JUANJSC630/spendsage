import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { receiptLinkSchema } from "@/lib/validation";

type Context = { params: { receiptId: string } };

/** El documento original, solo para su dueño. */
export async function GET(_req: Request, { params }: Context) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const receipt = await db.receipt.findFirst({
      where: { id: params.receiptId, userId },
    });
    if (!receipt) return new NextResponse("Not Found", { status: 404 });
    return new NextResponse(new Uint8Array(receipt.data), {
      headers: {
        "Content-Type": receipt.mime,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(receipt.name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return errorResponse("RECEIPT_GET", e);
  }
}

/** Elige el pago de la factura, o dice que no era ese. */
export async function PATCH(req: Request, { params }: Context) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { target } = await parseBody(req, receiptLinkSchema);
    if (target) {
      const where = { id: target.id, userId };
      const found =
        target.type === "movement"
          ? await db.importedMovement.count({ where })
          : await db.transactions.count({ where });
      if (!found) return new NextResponse("Not Found", { status: 404 });
    }
    const { count } = await db.receipt.updateMany({
      where: { id: params.receiptId, userId },
      data: {
        movementId: target?.type === "movement" ? target.id : null,
        transactionId: target?.type === "transaction" ? target.id : null,
        unlinked: !target,
      },
    });
    if (!count) return new NextResponse("Not Found", { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse("RECEIPT_PATCH", e);
  }
}

export async function DELETE(_req: Request, { params }: Context) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { count } = await db.receipt.deleteMany({
      where: { id: params.receiptId, userId },
    });
    return new NextResponse(count ? null : "Not Found", {
      status: count ? 204 : 404,
    });
  } catch (e) {
    return errorResponse("RECEIPT_DELETE", e);
  }
}
