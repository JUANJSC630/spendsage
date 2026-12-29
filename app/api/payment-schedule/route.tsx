import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@clerk/nextjs/server";

import { db } from "@/lib/db";
import { errorResponse, parseBody } from "@/lib/http";
import { scheduleSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const paymentSchedule = await db.paymentSchedule.findMany({
      where: {
        userId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json(paymentSchedule);
  } catch (e) {
    return errorResponse("PAYMENT SCHEDULE", e);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const data = await parseBody(
      req,
      scheduleSchema.extend({ listPaymentScheduleId: z.string().min(1) }),
    );
    const list = await db.listPaymentSchedule.findFirst({
      where: { id: data.listPaymentScheduleId, userId },
      select: { id: true },
    });
    if (!list) return new NextResponse("Not Found", { status: 404 });

    const paymentSchedule = await db.paymentSchedule.create({
      data: {
        ...data,
        userId,
      },
    });

    return NextResponse.json(paymentSchedule);
  } catch (e) {
    return errorResponse("PAYMENT SCHEDULE", e);
  }
}
