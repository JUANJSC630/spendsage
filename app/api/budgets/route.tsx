import { NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";

import { db } from "@/lib/db";
import { errorResponse, parseBody } from "@/lib/http";
import { budgetSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const budgets = await db.budget.findMany({
      where: {
        userId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json(budgets);
  } catch (e) {
    return errorResponse("BUDGET", e);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const data = await parseBody(req, budgetSchema);

    const budget = await db.budget.create({
      data: {
        ...data,
        userId,
      },
    });

    return NextResponse.json(budget);
  } catch (e) {
    return errorResponse("BUDGET", e);
  }
}
