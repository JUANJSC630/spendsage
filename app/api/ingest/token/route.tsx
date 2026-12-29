import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { createToken, hashToken } from "@/lib/tokens";

/** Crea la clave de conexión. La anterior deja de servir. */
export async function POST() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    const token = createToken();
    const data = {
      tokenHash: hashToken(token),
      createdAt: new Date(),
      lastUsedAt: null,
      unreadable: 0,
    };
    await db.ingestToken.upsert({
      where: { userId },
      update: data,
      create: { ...data, userId },
    });
    return NextResponse.json({ token });
  } catch (e) {
    return errorResponse("INGEST_TOKEN_POST", e);
  }
}

export async function DELETE() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    await db.ingestToken.deleteMany({ where: { userId } });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return errorResponse("INGEST_TOKEN_DELETE", e);
  }
}
