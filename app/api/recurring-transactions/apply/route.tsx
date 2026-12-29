import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { applyRecurringSchema } from "@/lib/validation";
import { today } from "@/lib/period";
import { applyRecurring } from "@/lib/recurring";

export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    const body = await parseBody(req, applyRecurringSchema);
    const now = today();
    const created = await db.$transaction((tx) =>
      applyRecurring(tx, {
        userId,
        year: body.year ?? now.year,
        month: body.month ?? now.month,
        recurringId: body.recurringId,
      }),
    );
    return NextResponse.json({ created });
  } catch (e) {
    return errorResponse("RECURRING_APPLY", e);
  }
}
