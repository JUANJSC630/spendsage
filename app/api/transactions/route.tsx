import { NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";

import { db } from "@/lib/db";
import { errorResponse, parseBody } from "@/lib/http";
import { transactionSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const transactions = await db.transactions.findMany({
      where: {
        userId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json(transactions);
  } catch (e) {
    return errorResponse("TRANSACTION", e);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const data = await parseBody(req, transactionSchema);

    const transaction = await db.transactions.create({
      data: {
        ...data,
        userId,
      },
    });

    return NextResponse.json(transaction);
  } catch (e) {
    return errorResponse("TRANSACTION", e);
  }
}
