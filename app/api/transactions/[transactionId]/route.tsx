import { db } from "@/lib/db";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { errorResponse, parseBody } from "@/lib/http";
import { transactionSchema } from "@/lib/validation";

export async function PATCH(
  req: Request,
  { params }: { params: { transactionId: string } },
) {
  try {
    const { userId } = auth();
    const { transactionId } = params;

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const data = await parseBody(req, transactionSchema.partial());

    const transaction = await db.transactions.update({
      where: { id: transactionId, userId },
      data,
    });

    return NextResponse.json(transaction);
  } catch (e) {
    return errorResponse("PATCH TRANSACTION", e);
  }
}

export async function DELETE(
  req: Request,
  {
    params,
  }: {
    params: { transactionId: string };
  },
) {
  try {
    const { userId } = auth();
    const { transactionId } = params;

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const deleteTransaction = await db.transactions.delete({
      where: {
        id: transactionId,
        userId,
      },
    });

    return NextResponse.json(deleteTransaction);
  } catch (e) {
    return errorResponse("DELETE TRANSACTION", e);
  }
}
