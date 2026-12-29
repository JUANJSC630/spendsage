import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { countUsage } from "@/lib/advisor/usage";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { extractWithAI } from "@/lib/imports/extract";
import { extractSchema } from "@/lib/validation";

export const maxDuration = 60;

const DAILY_LIMIT = 60;

/** Lee una parte del texto con IA, solo si la persona lo pide. No guarda nada. */
export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { text, card } = await parseBody(req, extractSchema);
    if (!(await countUsage(userId, ":archivos", DAILY_LIMIT)))
      return NextResponse.json({ error: "limit" }, { status: 429 });
    return NextResponse.json(await extractWithAI(text, card));
  } catch (e) {
    return errorResponse("IMPORTS_EXTRACT", e);
  }
}
