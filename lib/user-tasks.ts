import { getAdvisorData } from "@/lib/advisor/load";
import { reportText } from "@/lib/advisor/diagnose";
import { db } from "@/lib/db";
import { lockUser } from "@/lib/ingest/store";
import { carryBudgets } from "@/lib/organize";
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
  sync: { origin: string } | null,
) {
  try {
    await getRates();
    const profile = await db.incomeProfile.findUnique({ where: { userId } });
    if (profile?.autoApplyRecurring) await applyDueRecurring(userId);
    await db.$transaction((tx) => carryBudgets(tx, userId));

    if (!sync) return null;
    const { origin } = sync;
    // Un informe por persona, sin importar cuántos correos tenga conectados
    const recent = {
      userId,
      lastReportAt: { gt: new Date(Date.now() - WEEK_MS) },
    };
    if (await db.ingestToken.count({ where: recent })) return null;
    const { diagnosis } = await getAdvisorData(userId);
    if (!diagnosis.enoughData) return null;
    const report = reportText(diagnosis, origin);
    if (!report) return null;
    // Si dos cuentas sincronizan a la vez, solo una envía
    return await db.$transaction(async (tx) => {
      await lockUser(tx, userId);
      if (await tx.ingestToken.count({ where: recent })) return null;
      await tx.ingestToken.updateMany({
        where: { userId },
        data: { lastReportAt: new Date() },
      });
      return report;
    });
  } catch (e) {
    console.error("[USER_TASKS]", e);
    return null;
  }
}
