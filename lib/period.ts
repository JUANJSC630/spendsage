/** Colombia no usa horario de verano: siempre UTC-5. */
const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;

const toBogota = (date: Date) => new Date(date.getTime() - BOGOTA_OFFSET_MS);

/** "YYYY-MM-DD" en hora de Colombia. */
export const bogotaDay = (date: Date) =>
  toBogota(date).toISOString().slice(0, 10);

/** "YYYY-MM" en hora de Colombia. */
export const bogotaMonth = (date: Date) => bogotaDay(date).slice(0, 7);

export const monthKey = (year: number, month: number) =>
  `${year}-${String(month).padStart(2, "0")}`;

export function parseMonthKey(key: string) {
  const [year, month] = key.split("-").map(Number);
  return { year, month };
}

/** Rango [start, end) del mes en hora de Colombia. */
export function monthRange(year: number, month: number) {
  return {
    start: new Date(Date.UTC(year, month - 1, 1) + BOGOTA_OFFSET_MS),
    end: new Date(Date.UTC(year, month, 1) + BOGOTA_OFFSET_MS),
  };
}

/** Fecha y hora local de Colombia a instante UTC. */
export const fromBogota = (
  year: number,
  month: number,
  day: number,
  hour = 12,
  minute = 0,
  second = 0,
) =>
  new Date(
    Date.UTC(year, month - 1, day, hour, minute, second) + BOGOTA_OFFSET_MS,
  );

export const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Cuántas veces cae un día de la semana (0 domingo) en el mes. */
export function countWeekday(year: number, month: number, weekday: number) {
  let count = 0;
  for (let day = 1; day <= daysInMonth(year, month); day++)
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() === weekday)
      count++;
  return count;
}

/** Año, mes y día de hoy en Colombia. */
export function today(now = new Date()) {
  const [year, month, day] = bogotaDay(now).split("-").map(Number);
  return { year, month, day };
}
