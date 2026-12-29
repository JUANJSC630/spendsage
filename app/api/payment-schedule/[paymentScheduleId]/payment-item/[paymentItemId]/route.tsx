import { db } from "@/lib/db";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, parseBody } from "@/lib/http";
import { paymentItemSchema } from "@/lib/validation";

interface Params {
  params: { paymentItemId: string };
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    if (!params || !params.paymentItemId) {
      return new NextResponse("Bad Request", { status: 400 });
    }

    const { paymentItemId } = params;

    const deletePaymentItem = await db.paymentItem.delete({
      where: {
        id: paymentItemId,
        userId,
      },
    });

    return NextResponse.json(deletePaymentItem);
  } catch (e) {
    return errorResponse("DELETE PAYMENT ITEM", e);
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { paymentItemId: string } },
) {
  try {
    const { userId } = auth();
    const { paymentItemId } = params;

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const values = await parseBody(
      req,
      paymentItemSchema.extend({ check: z.boolean() }).partial(),
    );
    const paymentItem = await db.paymentItem.update({
      where: {
        id: paymentItemId,
        userId,
      },
      data: values,
    });

    return NextResponse.json(paymentItem);
  } catch (e) {
    return errorResponse("PATCH PAYMENT ITEM", e);
  }
}
