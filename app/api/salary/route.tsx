import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { parseMonthKey, today } from "@/lib/period";
import { getSalaryMonth } from "@/lib/salary";
import { incomeProfileSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    const key = new URL(req.url).searchParams.get("month") ?? "";
    const { year, month } = /^20\d\d-(0[1-9]|1[0-2])$/.test(key)
      ? parseMonthKey(key)
      : today();
    return NextResponse.json(await getSalaryMonth(userId, year, month));
  } catch (e) {
    return errorResponse("SALARY_GET", e);
  }
}

export async function PUT(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    const data = await parseBody(req, incomeProfileSchema);
    await db.incomeProfile.upsert({
      where: { userId },
      update: data,
      create: { ...data, userId },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse("SALARY_PUT", e);
  }
}
