import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { countUsage } from "@/lib/advisor/usage";
import { identifyWithAI } from "@/lib/clarity/identify";
import { pendingGroups } from "@/lib/clarity/store";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";

export const maxDuration = 60;

const DAILY_LIMIT = 20;

/** La IA propone categorías, solo si la persona lo pide. No guarda nada. */
export async function POST() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const [groups, categories, notes] = await Promise.all([
      pendingGroups(userId),
      db.category.findMany({
        where: { OR: [{ userId }, { isDefault: true }], isActive: true },
        select: { slug: true, name: true, type: true },
      }),
      db.advisorNote.findMany({ where: { userId }, select: { text: true } }),
    ]);
    if (!groups.length) return NextResponse.json({ suggestions: [] });
    if (!(await countUsage(userId, ":identificar", DAILY_LIMIT)))
      return NextResponse.json({ error: "limit" }, { status: 429 });
    return NextResponse.json({
      suggestions: await identifyWithAI(
        groups,
        categories,
        notes.map((n) => n.text),
      ),
    });
  } catch (e) {
    return errorResponse("MOVEMENTS_IDENTIFY", e);
  }
}
