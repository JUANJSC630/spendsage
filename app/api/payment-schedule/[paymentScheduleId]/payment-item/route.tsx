import { db } from "@/lib/db";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { errorResponse, parseBody } from "@/lib/http";
import { paymentItemSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: { paymentScheduleId: string } },
) {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const paymentItems = await db.paymentItem.findMany({
      where: {
        paymentScheduleId: params.paymentScheduleId,
        userId,
      },
      orderBy: [{ check: "asc" }, { date: "asc" }],
    });

    return NextResponse.json(paymentItems);
  } catch (error) {
    return errorResponse("GET PAYMENT SCHEDULE ITEMS", error);
  }
}

export async function POST(
  req: Request,
  { params }: { params: { paymentScheduleId: string } },
) {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const data = await parseBody(req, paymentItemSchema);

    const paymentSchedule = await db.paymentSchedule.findFirst({
      where: {
        id: params.paymentScheduleId,
        userId,
      },
    });

    if (!paymentSchedule) {
      return new NextResponse("Payment Schedule not found", { status: 404 });
    }

    const paymentItem = await db.paymentItem.create({
      data: {
        paymentScheduleId: params.paymentScheduleId,
        ...data,
        userId,
      },
    });

    return NextResponse.json(paymentItem);
  } catch (error) {
    return errorResponse("POST PAYMENT SCHEDULE ITEM", error);
  }
}
