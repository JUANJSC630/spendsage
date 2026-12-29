import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, parseBody, unauthorized } from "@/lib/http";
import { isGenericMerchant } from "@/lib/ingest/parse";
import { reviewMovement } from "@/lib/ingest/store";
import { reviewSchema } from "@/lib/validation";

export async function PATCH(
  req: Request,
  { params }: { params: { movementId: string } },
) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    const review = await parseBody(req, reviewSchema);
    if (review.action === "classify") {
      const category = await db.category.findFirst({
        where: {
          slug: review.category,
          OR: [{ userId }, { isDefault: true }],
        },
      });
      if (!category)
        return new NextResponse("Unknown category", { status: 400 });
    }
    const updated = await reviewMovement(
      userId,
      params.movementId,
      review,
      isGenericMerchant,
    );
    if (!updated) return new NextResponse("Not Found", { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse("MOVEMENT_PATCH", e);
  }
}
