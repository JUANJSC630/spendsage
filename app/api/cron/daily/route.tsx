import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { isCronRequest } from "@/lib/tokens";
import { refreshRates } from "@/lib/trm";
import { applyDueRecurring } from "@/lib/user-tasks";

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
    let applied = 0;
    let failed = 0;
    for (const { userId } of profiles) {
      try {
        applied += await applyDueRecurring(userId);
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
