import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { countUsage } from "@/lib/advisor/usage";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { extractReceipt } from "@/lib/receipts/extract";
import { receiptReadSchema } from "@/lib/validation";

export const maxDuration = 60;

const DAILY_LIMIT = 60;

/** Lee la factura con IA, solo si la persona lo pide. No guarda nada. */
export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const input = await parseBody(req, receiptReadSchema);
    if (!(await countUsage(userId, ":archivos", DAILY_LIMIT)))
      return NextResponse.json({ error: "limit" }, { status: 429 });
    return NextResponse.json(await extractReceipt(input));
  } catch (e) {
    return errorResponse("RECEIPTS_READ", e);
  }
}
