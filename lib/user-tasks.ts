import { getAdvisorData } from "@/lib/advisor/load";
import { reportText } from "@/lib/advisor/diagnose";
import { db } from "@/lib/db";
import { today } from "@/lib/period";
import { applyRecurring } from "@/lib/recurring";
import { getRates } from "@/lib/trm";

const WEEK_MS = 7 * 86_400_000;

/** Registra los recurrentes de la persona que ya vencieron este mes. */
export async function applyDueRecurring(userId: string) {
  const { year, month, day } = today();
  return db.$transaction((tx) =>
    applyRecurring(tx, { userId, year, month, untilDay: day }),
  );
}

/**
 * Corre con cada sincronización del correo, así nada depende solo de la tarea
 * diaria. Un fallo aquí no debe perder los correos ya guardados.
 */
export async function runUserTasks(
  userId: string,
  /** null: todavía faltan correos por llegar. */
  sync: { lastReportAt: Date | null; origin: string } | null,
) {
  try {
    await getRates();
    const profile = await db.incomeProfile.findUnique({ where: { userId } });
    if (profile?.autoApplyRecurring) await applyDueRecurring(userId);

    if (!sync) return null;
    const { lastReportAt, origin } = sync;
    if (lastReportAt && Date.now() - lastReportAt.getTime() < WEEK_MS)
      return null;
    const { diagnosis } = await getAdvisorData(userId);
    if (!diagnosis.enoughData) return null;
    const report = reportText(diagnosis, origin);
    if (!report) return null;
    // Solo un envío gana si llegan varios a la vez
    const { count } = await db.ingestToken.updateMany({
      where: { userId, lastReportAt },
      data: { lastReportAt: new Date() },
    });
    return count ? report : null;
  } catch (e) {
    console.error("[USER_TASKS]", e);
    return null;
  }
}
