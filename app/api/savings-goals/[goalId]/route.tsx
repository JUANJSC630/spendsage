import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody } from "@/lib/http";
import { goalSchema } from "@/lib/validation";

export async function PATCH(
  req: Request,
  { params }: { params: { goalId: string } },
) {
  try {
    const { userId } = auth();
    if (!userId) return new NextResponse("Unauthorized", { status: 401 });

    const existing = await db.savingsGoal.findFirst({
      where: { id: params.goalId, userId },
    });
    if (!existing) return new NextResponse("Not Found", { status: 404 });

    const { deadline, ...rest } = await parseBody(req, goalSchema.partial());
    const updated = await db.savingsGoal.update({
      where: { id: params.goalId },
      data: {
        ...rest,
        ...(deadline !== undefined ? { deadline } : {}),
      },
    });

    return NextResponse.json(updated);
  } catch (e) {
    return errorResponse("GOALS_PATCH", e);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: { goalId: string } },
) {
  try {
    const { userId } = auth();
    if (!userId) return new NextResponse("Unauthorized", { status: 401 });

    const existing = await db.savingsGoal.findFirst({
      where: { id: params.goalId, userId },
    });
    if (!existing) return new NextResponse("Not Found", { status: 404 });

    await db.savingsGoal.delete({ where: { id: params.goalId } });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return errorResponse("GOALS_DELETE", e);
  }
}
