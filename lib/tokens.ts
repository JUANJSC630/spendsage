import { createHash, randomBytes, timingSafeEqual } from "crypto";

export const createToken = () => `ss_${randomBytes(32).toString("base64url")}`;

/** Solo se guarda el hash: ni la base de datos permite recuperar la clave. */
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export const bearer = (req: Request) =>
  req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? null;

export const isCronRequest = (req: Request) => {
  const secret = process.env.CRON_SECRET;
  const token = bearer(req);
  if (!secret || !token) return false;
  return timingSafeEqual(
    Buffer.from(hashToken(token)),
    Buffer.from(hashToken(secret)),
  );
};
