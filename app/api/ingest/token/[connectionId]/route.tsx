import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";

/** Desconecta un correo. Lo que ya se importó se conserva. */
export async function DELETE(
  _req: Request,
  { params }: { params: { connectionId: string } },
) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    const { count } = await db.ingestToken.deleteMany({
      where: { id: params.connectionId, userId },
    });
    if (!count) return new NextResponse("Not Found", { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return errorResponse("INGEST_TOKEN_DELETE", e);
  }
}
