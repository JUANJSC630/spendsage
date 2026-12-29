import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getClarity } from "@/lib/clarity/load";
import {
  answerPair,
  renameMovement,
  restoreMovement,
} from "@/lib/clarity/store";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { claritySchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { pairs, ...clarity } = await getClarity(userId);
    return NextResponse.json({
      ...clarity,
      pairs: pairs.map(({ kind, reason, keep, other }) => ({
        kind,
        reason,
        ...Object.fromEntries(
          Object.entries({ keep, other }).map(([key, e]) => [
            key,
            {
              id: e.id,
              origin: e.origin,
              source: e.source,
              description: e.description,
              amount: e.amount,
              date: e.date,
            },
          ]),
        ),
      })),
    });
  } catch (e) {
    return errorResponse("CLARITY_GET", e);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const input = await parseBody(req, claritySchema);
    const done =
      input.action === "restore"
        ? await restoreMovement(userId, input.id)
        : input.action === "rename"
          ? await renameMovement(userId, input.id, input.name)
          : await answerPair(userId, input.action, input.keepId, input.otherId);
    if (!done) return new NextResponse("Not Found", { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse("CLARITY_POST", e);
  }
}
