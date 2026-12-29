import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { errorResponse, unauthorized } from "@/lib/http";
import { undoImport } from "@/lib/imports/store";

export const maxDuration = 60;

export async function DELETE(
  _req: Request,
  { params }: { params: { importId: string } },
) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    if (!(await undoImport(userId, params.importId)))
      return new NextResponse("Not Found", { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return errorResponse("IMPORTS_DELETE", e);
  }
}
