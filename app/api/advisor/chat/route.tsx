import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { askAdvisor } from "@/lib/advisor/chat";
import { getAdvisorData } from "@/lib/advisor/load";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { bogotaDay } from "@/lib/period";
import { advisorChatSchema } from "@/lib/validation";

export const maxDuration = 60;

const DAILY_LIMIT = 40;

export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { messages } = await parseBody(req, advisorChatSchema);

    const day = bogotaDay(new Date());
    const usage = await db.advisorUsage.upsert({
      where: { userId_day: { userId, day } },
      update: { count: { increment: 1 } },
      create: { userId, day, count: 1 },
    });
    if (usage.count > DAILY_LIMIT)
      return NextResponse.json({ error: "limit" }, { status: 429 });

    const data = await getAdvisorData(userId);
    return NextResponse.json({
      reply: await askAdvisor(userId, data, messages),
    });
  } catch (e) {
    return errorResponse("ADVISOR_CHAT", e);
  }
}
