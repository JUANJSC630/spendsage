import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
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
    const slugs = Array.from(new Set(items.map((i) => i.category)));
    const known = await db.category.findMany({
      where: { slug: { in: slugs }, OR: [{ userId }, { isDefault: true }] },
      select: { slug: true },
    });
    if (new Set(known.map((c) => c.slug)).size !== slugs.length)
      return new NextResponse("Unknown category", { status: 400 });
    return NextResponse.json({ saved: await classifyMovements(userId, items) });
  } catch (e) {
    return errorResponse("MOVEMENTS_CLASSIFY", e);
  }
}
