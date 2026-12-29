import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getAdvisorData } from "@/lib/advisor/load";
import { errorResponse, unauthorized } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { diagnosis, debts, budgetSuggestions, recurringSuggestions, notes } =
      await getAdvisorData(userId);
    return NextResponse.json({
      diagnosis,
      debts: debts.filter((d) => d.active),
      budgetSuggestions,
      recurringSuggestions,
      notes,
    });
  } catch (e) {
    return errorResponse("ADVISOR_GET", e);
  }
}
