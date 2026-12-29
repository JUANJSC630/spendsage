import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { createToken, hashToken } from "@/lib/tokens";

const MAX_CONNECTIONS = 10;

/** Agrega un correo. Los que ya están conectados siguen funcionando. */
export async function POST() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();

    // Un script que nunca se instaló no ocupa lugar
    await db.ingestToken.deleteMany({
      where: {
        userId,
        lastUsedAt: null,
        createdAt: { lt: new Date(Date.now() - 24 * 3_600_000) },
      },
    });
    if ((await db.ingestToken.count({ where: { userId } })) >= MAX_CONNECTIONS)
      return NextResponse.json({ error: "limit" }, { status: 409 });

    const token = createToken();
    await db.ingestToken.create({
      data: { userId, tokenHash: hashToken(token) },
    });
    return NextResponse.json({ token });
  } catch (e) {
    return errorResponse("INGEST_TOKEN_POST", e);
  }
}
