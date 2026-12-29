import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { errorResponse, unauthorized } from "@/lib/http";
import { fromBogota } from "@/lib/period";
import { listReceipts } from "@/lib/receipts/store";
import { receiptSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL = 150 * 1024 * 1024;

/** El tipo sale del contenido, no de lo que diga el navegador. */
const mimeOf = (data: Buffer) =>
  data.subarray(0, 1024).includes("%PDF-")
    ? "application/pdf"
    : data[0] === 0xff && data[1] === 0xd8
      ? "image/jpeg"
      : null;

export async function GET() {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    return NextResponse.json(await listReceipts(userId));
  } catch (e) {
    return errorResponse("RECEIPTS_GET", e);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = auth();
    if (!userId) return unauthorized();
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return new NextResponse("Bad Request", { status: 400 });
    }
    const file = form.get("file");
    const fields = receiptSchema.parse({
      store: form.get("store"),
      amount: form.get("amount"),
      day: form.get("day"),
    });
    if (!(file instanceof Blob))
      return new NextResponse("Bad Request", { status: 400 });
    if (file.size > MAX_BYTES)
      return new NextResponse("Too large", { status: 413 });
    const data = Buffer.from(await file.arrayBuffer());
    const mime = mimeOf(data);
    if (!mime) return new NextResponse("Unsupported", { status: 415 });

    const used = await db.receipt.aggregate({
      where: { userId },
      _sum: { size: true },
    });
    if ((used._sum.size ?? 0) + data.length > MAX_TOTAL)
      return new NextResponse("Full", { status: 507 });

    const [year, month, day] = fields.day.split("-").map(Number);
    const { id } = await db.receipt.create({
      data: {
        userId,
        name: String(form.get("name") || "Factura").slice(0, 200),
        hash: createHash("sha256").update(data).digest("hex"),
        mime,
        size: data.length,
        data,
        store: fields.store,
        amount: fields.amount,
        paidAt: fromBogota(year, month, day),
      },
      select: { id: true },
    });
    const receipt = (await listReceipts(userId)).find((r) => r.id === id);
    return NextResponse.json(receipt ?? { id, link: null, options: [] });
  } catch (e) {
    return errorResponse("RECEIPTS_POST", e);
  }
}
