import { z } from "zod";

const THOUSANDS = /^\d{1,3}(\.\d{3})+$/;

/** Normaliza un monto: "1.300.000" y 1300000 quedan como "1300000". */
export function normalizeAmount(value: string | number): string {
  const text = String(value).trim();
  return THOUSANDS.test(text) ? text.replace(/\./g, "") : text;
}

export const amountSchema = z
  .union([z.string(), z.number()])
  .transform(normalizeAmount)
  .pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Monto inválido"));

const text = (max = 200) => z.string().trim().min(1).max(max);
const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes inválido");

export const transactionSchema = z.object({
  category: text(80),
  description: text(),
  amount: amountSchema,
  date: z.coerce.date(),
});

export const budgetSchema = z.object({
  category: text(80),
  amount: amountSchema,
  period: text(20).default("monthly"),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
});

export const goalSchema = z.object({
  name: text(),
  targetAmount: amountSchema,
  savedAmount: amountSchema.optional(),
  emoji: z.string().max(16).optional(),
  deadline: z
    .union([z.coerce.date(), z.literal("").transform(() => null)])
    .nullish(),
  isComplete: z.boolean().optional(),
});

const recurringBase = z.object({
  description: text(),
  amount: amountSchema,
  category: text(80),
  dayOfMonth: z.coerce.number().int().min(1).max(31),
  isActive: z.boolean().optional(),
  startMonth: monthKey.nullish(),
  endMonth: monthKey.nullish(),
  matchText: z.string().trim().max(80).nullish(),
});

const validRange = (r: {
  startMonth?: string | null;
  endMonth?: string | null;
}) => !r.startMonth || !r.endMonth || r.startMonth <= r.endMonth;
const rangeError = {
  message: "El mes final debe ser posterior al inicial",
  path: ["endMonth"],
};

export const recurringSchema = recurringBase.refine(validRange, rangeError);
export const recurringPatchSchema = recurringBase
  .partial()
  .refine(validRange, rangeError);
export const recurringImportSchema = z.object({
  items: z
    .array(
      recurringBase
        .extend({ category: text(80).default("gastos_fijos") })
        .extend({
          dayOfMonth: z.coerce.number().int().min(1).max(31).default(1),
        })
        .refine(validRange, rangeError),
    )
    .min(1)
    .max(100),
});

export const applyRecurringSchema = z.object({
  month: z.number().int().min(1).max(12).optional(),
  year: z.number().int().min(2000).max(2100).optional(),
  recurringId: z.string().uuid().optional(),
});

export const listSchema = z.object({ name: text() });

export const scheduleSchema = z.object({
  name: text(),
  fromDate: z.coerce.date(),
  toDate: z.coerce.date(),
});

export const paymentItemSchema = z.object({
  description: text(),
  amount: amountSchema,
  date: z.coerce.date(),
  check: z.boolean().default(false),
});

export const categoryPatchSchema = z.object({
  name: text(80).optional(),
  description: z.string().max(300).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  icon: z.string().max(40).optional(),
  type: z.enum(["income", "expense"]).optional(),
  isActive: z.boolean().optional(),
});

const percent = z.coerce.number().min(0).max(100);

export const incomeProfileSchema = z
  .object({
    usdPerPayment: z.coerce.number().min(0).max(1_000_000),
    payWeekday: z.coerce.number().int().min(0).max(6),
    spreadPct: percent,
    autoSpread: z.boolean(),
    fixedFee: z.coerce.number().min(0).max(1_000_000),
    pilaEnabled: z.boolean(),
    pilaRate: percent,
    fixedPct: percent,
    funPct: percent,
    investPct: percent,
    autoApplyRecurring: z.boolean(),
    buckets: z.record(z.enum(["fixed", "fun", "invest", "none"])).default({}),
  })
  .refine((p) => Math.abs(p.fixedPct + p.funPct + p.investPct - 100) < 0.01, {
    message: "Los porcentajes deben sumar 100",
    path: ["fixedPct"],
  });

export const ingestSchema = z.object({
  /** Último envío de la sincronización: ya están todos los correos. */
  last: z.boolean().default(false),
  /** Correo donde corre el script, para mostrarlo en la lista. */
  account: z.string().trim().toLowerCase().email().max(200).nullish(),
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        from: z.string().max(300),
        subject: z.string().max(500).default(""),
        receivedAt: z.coerce.date(),
        body: z.string().max(60_000),
      }),
    )
    .max(50),
});

export const advisorNoteSchema = z.object({ text: text(300) });

export const advisorChatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(12_000),
      }),
    )
    .min(1)
    .max(20)
    .refine((m) => m[m.length - 1].role === "user" && m[0].role === "user", {
      message: "La conversación debe empezar y terminar con una pregunta",
    }),
});

export const reviewSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("classify"),
    category: text(80),
    remember: z.boolean().default(true),
  }),
  z.object({ action: z.literal("recurring"), recurringId: text(60) }),
  z.object({ action: z.literal("transfer") }),
  z.object({ action: z.literal("ignore") }),
]);

export const importSchema = z.object({
  importId: z.string().uuid().optional(),
  name: text(200),
  kind: z.enum(["bank", "card", "list"]),
  bank: z
    .string()
    .regex(/^[a-z]{2,20}$/)
    .default("otro"),
  rows: z
    .array(
      z.object({
        day: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
        description: z.string().trim().max(200).default(""),
        amount: z.number().positive().max(100_000_000_000),
        direction: z.enum(["in", "out"]),
        category: z.string().trim().max(80).nullish(),
        copy: z.number().int().min(0).max(1000).default(0),
      }),
    )
    .min(1)
    .max(200),
});

export const extractSchema = z.object({
  text: z.string().trim().min(1).max(14_000),
  card: z.boolean().default(false),
});

export const receiptSchema = z.object({
  store: text(120),
  amount: z.coerce.number().positive().max(100_000_000_000),
  day: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
});

export const receiptLinkSchema = z.object({
  /** null: no es de ese pago. */
  target: z
    .object({ type: z.enum(["movement", "transaction"]), id: text(60) })
    .nullable(),
});

export const receiptReadSchema = z.union([
  z.object({ text: z.string().trim().min(1).max(14_000) }),
  z.object({
    image: z
      .string()
      .max(4_000_000)
      .regex(/^[A-Za-z0-9+/]+=*$/),
  }),
]);

const pairAnswer = <T extends string>(action: T) =>
  z.object({ action: z.literal(action), keepId: text(60), otherId: text(60) });

export const claritySchema = z.discriminatedUnion("action", [
  pairAnswer("merge"),
  pairAnswer("transfer"),
  pairAnswer("different"),
  z.object({ action: z.literal("restore"), id: text(60) }),
  z.object({ action: z.literal("rename"), id: text(60), name: text(120) }),
]);

export const classifySchema = z.object({
  items: z
    .array(z.object({ movementId: text(60), category: text(80) }))
    .min(1)
    .max(200),
});
