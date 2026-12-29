import { db } from "@/lib/db";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { errorResponse, parseBody } from "@/lib/http";
import { budgetSchema } from "@/lib/validation";

export async function PATCH(
  req: Request,
  {
    params,
  }: {
    params: { budgetId: string };
  },
) {
  try {
    const { userId } = auth();
    const { budgetId } = params;

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const data = await parseBody(req, budgetSchema.partial());
    const budget = await db.budget.update({
      where: {
        id: budgetId,
        userId,
      },
      data,
    });

    return NextResponse.json(budget);
  } catch (e) {
    return errorResponse("PATCH BUDGET", e);
  }
}

export async function DELETE(
  req: Request,
  {
    params,
  }: {
    params: { budgetId: string };
  },
) {
  try {
    const { userId } = auth();
    const { budgetId } = params;

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const deleteBudget = await db.budget.delete({
      where: {
        id: budgetId,
        userId,
      },
    });

    return NextResponse.json(deleteBudget);
  } catch (e) {
    return errorResponse("DELETE BUDGET", e);
  }
}
