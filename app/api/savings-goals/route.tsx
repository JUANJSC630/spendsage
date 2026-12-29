import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody } from "@/lib/http";
import { goalSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = auth();
    if (!userId) return new NextResponse("Unauthorized", { status: 401 });

    const goals = await db.savingsGoal.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(goals);
  } catch (e) {
    return errorResponse("GOALS_GET", e);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return new NextResponse("Unauthorized", { status: 401 });

    const { deadline, ...rest } = await parseBody(req, goalSchema);

    const goal = await db.savingsGoal.create({
      data: {
        ...rest,
        deadline: deadline ?? null,
        userId,
      },
    });

    return NextResponse.json(goal);
  } catch (e) {
    return errorResponse("GOALS_POST", e);
  }
}
