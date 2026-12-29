import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody } from "@/lib/http";
import { recurringSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = auth();
    if (!userId) return new NextResponse("Unauthorized", { status: 401 });

    const recurring = await db.recurringTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(recurring);
  } catch (e) {
    return errorResponse("RECURRING_GET", e);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return new NextResponse("Unauthorized", { status: 401 });

    const data = await parseBody(req, recurringSchema);

    const recurring = await db.recurringTransaction.create({
      data: { ...data, userId },
    });

    return NextResponse.json(recurring);
  } catch (e) {
    return errorResponse("RECURRING_POST", e);
  }
}
