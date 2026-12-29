import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getAdvisorData } from "@/lib/advisor/load";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { today } from "@/lib/period";

/** Crea los presupuestos sugeridos de este mes. No cambia los que ya existen. */
export async function POST() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { budgetSuggestions } = await getAdvisorData(userId);
    const { year, month } = today();
    const { count } = await db.budget.createMany({
      data: budgetSuggestions.map((b) => ({
        userId,
        category: b.category,
        amount: String(b.amount),
        period: "monthly",
        year,
        month,
      })),
      skipDuplicates: true,
    });
    return NextResponse.json({ created: count });
  } catch (e) {
    return errorResponse("ADVISOR_ORGANIZE", e);
  }
}
