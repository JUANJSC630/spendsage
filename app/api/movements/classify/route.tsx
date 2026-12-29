import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { classifyMovements } from "@/lib/ingest/store";
import { classifySchema } from "@/lib/validation";

export const maxDuration = 60;

/** Acepta varias propuestas de una vez. */
export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { items } = await parseBody(req, classifySchema);
    const saved = await classifyMovements(userId, items);
    if (saved === null)
      return new NextResponse("Invalid category", { status: 400 });
    return NextResponse.json({ saved });
  } catch (e) {
    return errorResponse("MOVEMENTS_CLASSIFY", e);
  }
}
