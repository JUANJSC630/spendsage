import { db } from "@/lib/db";
import { bogotaDay } from "@/lib/period";

/** Cuenta un uso de la IA. Devuelve false si ya pasó el tope del día. */
export async function countUsage(
  userId: string,
  bucket: string,
  limit: number,
) {
  const day = `${bogotaDay(new Date())}${bucket}`;
  const usage = await db.advisorUsage.upsert({
    where: { userId_day: { userId, day } },
    update: { count: { increment: 1 } },
    create: { userId, day, count: 1 },
  });
  return usage.count <= limit;
}
