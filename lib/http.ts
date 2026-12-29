import { NextResponse } from "next/server";
import { ZodError, type ZodTypeAny, type z } from "zod";

/** Lee y valida el cuerpo. Los campos desconocidos (como userId) se descartan. */
export async function parseBody<S extends ZodTypeAny>(
  req: Request,
  schema: S,
): Promise<z.output<S>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new ZodError([
      { code: "custom", path: [], message: "JSON inválido" },
    ]);
  }
  return schema.parse(json);
}

const prismaCode = (e: unknown) =>
  typeof e === "object" && e !== null && "code" in e
    ? (e as { code?: unknown }).code
    : undefined;

/** Convierte un error en respuesta: 400 validación, 404 ajeno o inexistente, 409 duplicado. */
export function errorResponse(tag: string, e: unknown) {
  if (e instanceof ZodError)
    return NextResponse.json(
      { error: "Datos inválidos", issues: e.issues },
      { status: 400 },
    );
  if (prismaCode(e) === "P2025")
    return new NextResponse("Not Found", { status: 404 });
  if (prismaCode(e) === "P2002")
    return new NextResponse("Already exists", { status: 409 });
  console.error(`[${tag}]`, e);
  return new NextResponse("Internal Server Error", { status: 500 });
}

export const unauthorized = () =>
  new NextResponse("Unauthorized", { status: 401 });
