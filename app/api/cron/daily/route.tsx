import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { today } from "@/lib/period";
import { applyRecurring } from "@/lib/recurring";
import { isCronRequest } from "@/lib/tokens";
import { refreshRates } from "@/lib/trm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Tarea diaria: guarda la TRM y registra los recurrentes que ya vencieron. */
export async function GET(req: Request) {
  if (!isCronRequest(req)) return unauthorized();
  try {
    const rates = await refreshRates();
    const profiles = await db.incomeProfile.findMany({
      where: { autoApplyRecurring: true },
      select: { userId: true },
    });
    const { year, month, day } = today();
    let applied = 0;
    let failed = 0;
    for (const { userId } of profiles) {
      try {
        applied += await db.$transaction((tx) =>
          applyRecurring(tx, { userId, year, month, untilDay: day }),
        );
      } catch (e) {
        failed++;
        console.error("[CRON_RECURRING]", e);
      }
    }
    return NextResponse.json(
      { rates, applied, failed },
      { status: failed ? 500 : 200 },
    );
  } catch (e) {
    return errorResponse("CRON_DAILY", e);
  }
}
