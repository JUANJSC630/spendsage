import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import {
  addiPurchase,
  davivienda,
  nequiBreb,
  nequiPay,
  paypalPayment,
  paypalWithdrawal,
  pse,
  sisteCredit,
  sistePayment,
} from "./fixtures";
import type { EmailMessage } from "@/lib/ingest/parse";

/**
 * Corre contra un PostgreSQL desechable con las migraciones aplicadas:
 * TEST_DATABASE=1 DATABASE_URL=postgresql://... yarn test
 * BORRA los datos de las tablas que usa. Nunca apuntar a la base real.
 */
const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@clerk/nextjs/server", () => ({ auth: () => session }));

const as = (userId: string | null) => (session.userId = userId);
const request = (body?: unknown, headers?: Record<string, string>) =>
  new Request("http://test.local/api", {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const ANA = "user_ana";
const LUIS = "user_luis";
const date = "2026-10-15T15:00:00.000Z";

async function connect(userId: string) {
  as(userId);
  const { POST } = await import("@/app/api/ingest/token/route");
  return ((await (await POST()).json()) as { token: string }).token;
}

async function send(token: string, messages: EmailMessage[]) {
  as(null);
  const { POST } = await import("@/app/api/ingest/email/route");
  return POST(request({ messages }, { authorization: `Bearer ${token}` }));
}

const recurringItem = (o: Record<string, unknown> = {}) => ({
  description: "Internet ejemplo",
  amount: "90000",
  category: "telecomunicaciones",
  dayOfMonth: 10,
  ...o,
});

const mail = () => [
  paypalPayment("p1", "500,00", "2026-10-14T15:00:00Z"),
  paypalWithdrawal("p2", "1.896.500", "2026-10-14T16:00:00Z"),
  davivienda("d1", {
    amount: "1,896,500",
    kind: "Abono Transferencia ACH",
    place: "0000000",
  }),
  davivienda("d2", {
    amount: "88,554",
    kind: "Descuento en Internet (PSE X)",
    place: "PSE",
    time: "10:04:00",
  }),
  pse("s1", "88.554,00"),
  davivienda("d3", {
    amount: "150,000",
    kind: "Descuento Transferencia",
    place: "App Davivienda",
    time: "10:03:00",
  }),
  nequiBreb("n1", "Recibiste", "PERSONA PRUEBA"),
  davivienda("d4", {
    amount: "97,000",
    kind: "Compra en Establecimiento",
    place: "PROVEEDOR INTERNET SAS",
  }),
];

describe.skipIf(!process.env.TEST_DATABASE)("API con base de datos", () => {
  beforeEach(async () => {
    await db.paymentItem.deleteMany();
    await db.paymentSchedule.deleteMany();
    await db.listPaymentSchedule.deleteMany();
    await db.transactions.deleteMany();
    await db.budget.deleteMany();
    await db.recurringTransaction.deleteMany();
    await db.importedMovement.deleteMany();
    await db.fileImport.deleteMany();
    await db.receipt.deleteMany();
    await db.merchantRule.deleteMany();
    await db.usdEvent.deleteMany();
    await db.ingestToken.deleteMany();
    await db.incomeProfile.deleteMany();
    await db.exchangeRate.deleteMany();
    await db.debt.deleteMany();
    await db.savingsGoal.deleteMany();
    await db.advisorNote.deleteMany();
    await db.debtPayment.deleteMany();
    await db.advisorUsage.deleteMany();
    await db.category.deleteMany();
    await db.category.createMany({
      data: [
        {
          name: "Freelance",
          slug: "ingreso_freelance",
          type: "income",
          isDefault: true,
        },
        { name: "Mercado", slug: "mercado_alimentacion", isDefault: true },
        { name: "Internet", slug: "telecomunicaciones", isDefault: true },
      ],
    });
  });
  afterAll(() => db.$disconnect());

  describe("cada quien ve y cambia solo lo suyo", () => {
    it("el cuerpo no puede elegir otro usuario", async () => {
      const { POST } = await import("@/app/api/transactions/route");
      as(ANA);
      const res = await POST(
        request({
          userId: LUIS,
          category: "x",
          description: "y",
          amount: "300.000",
          date,
        }),
      );
      expect(res.status).toBe(200);
      expect(await db.transactions.findMany()).toMatchObject([
        { userId: ANA, amount: "300000" },
      ]);
    });

    it("rechaza montos y cuerpos inválidos", async () => {
      const { POST } = await import("@/app/api/transactions/route");
      as(ANA);
      for (const amount of ["-5", "abc", "", "NaN"])
        expect(
          (
            await POST(
              request({ category: "x", description: "y", amount, date }),
            )
          ).status,
        ).toBe(400);
      expect((await POST(request())).status).toBe(400);
    });

    it("no borra ni edita una transacción ajena", async () => {
      const route =
        await import("@/app/api/transactions/[transactionId]/route");
      const row = await db.transactions.create({
        data: {
          userId: ANA,
          category: "x",
          description: "y",
          amount: "1",
          date: new Date(date),
        },
      });
      const ctx = { params: { transactionId: row.id } };
      as(LUIS);
      expect((await route.DELETE(request(), ctx)).status).toBe(404);
      expect(
        (await route.PATCH(request({ amount: "9" }), ctx)).status,
      ).toBeGreaterThanOrEqual(400);
      as(ANA);
      expect(
        (await route.PATCH(request({ amount: "9", userId: LUIS }), ctx)).status,
      ).toBe(200);
      expect(await db.transactions.findMany()).toMatchObject([
        { userId: ANA, amount: "9" },
      ]);
      expect((await route.DELETE(request(), ctx)).status).toBeLessThan(300);
    });

    it("protege listas, grupos y pagos programados", async () => {
      const list = await db.listPaymentSchedule.create({
        data: { userId: ANA, name: "L" },
      });
      const schedule = await db.paymentSchedule.create({
        data: {
          userId: ANA,
          name: "S",
          fromDate: new Date(date),
          toDate: new Date(date),
          listPaymentScheduleId: list.id,
        },
      });
      const item = await db.paymentItem.create({
        data: {
          userId: ANA,
          description: "P",
          amount: "1",
          check: false,
          date: new Date(date),
          paymentScheduleId: schedule.id,
        },
      });
      const lists =
        await import("@/app/api/list-payment-schedule/[listPaymentScheduleId]/route");
      const schedules =
        await import("@/app/api/payment-schedule/[paymentScheduleId]/route");
      const createSchedule = await import("@/app/api/payment-schedule/route");
      const items =
        await import("@/app/api/payment-schedule/[paymentScheduleId]/payment-item/route");
      const oneItem =
        await import("@/app/api/payment-schedule/[paymentScheduleId]/payment-item/[paymentItemId]/route");
      const inSchedule = { params: { paymentScheduleId: schedule.id } };
      const onItem = {
        params: { paymentScheduleId: schedule.id, paymentItemId: item.id },
      };
      const newItem = { description: "Q", amount: "2", date };

      as(LUIS);
      const attempts = [
        await lists.DELETE(request(), {
          params: { listPaymentScheduleId: list.id },
        }),
        await schedules.DELETE(request(), inSchedule),
        await createSchedule.POST(
          request({
            name: "Z",
            fromDate: date,
            toDate: date,
            listPaymentScheduleId: list.id,
          }),
        ),
        await items.POST(request(newItem), inSchedule),
        await oneItem.PATCH(request({ check: true }), onItem),
        await oneItem.DELETE(request(), onItem),
      ];
      for (const res of attempts) expect(res.status).toBe(404);
      expect(await db.paymentItem.findMany()).toMatchObject([
        { id: item.id, check: false },
      ]);

      as(ANA);
      expect((await items.POST(request(newItem), inSchedule)).status).toBe(200);
      expect(
        (await oneItem.PATCH(request({ check: true }), onItem)).status,
      ).toBe(200);
      expect(await db.paymentItem.count({ where: { check: true } })).toBe(1);
    });
  });

  describe("recurrentes", () => {
    it("aplicar dos veces a la vez no duplica", async () => {
      const { POST } =
        await import("@/app/api/recurring-transactions/apply/route");
      await db.recurringTransaction.create({
        data: { userId: ANA, ...recurringItem({ dayOfMonth: 31 }) } as never,
      });
      as(ANA);
      const body = { month: 2, year: 2027 };
      await Promise.all([POST(request(body)), POST(request(body))]);
      await POST(request(body));
      expect(await db.transactions.findMany()).toMatchObject([
        { amount: "90000", date: new Date("2027-02-28T17:00:00Z") },
      ]);
      await POST(request({ month: 3, year: 2027 }));
      expect(await db.transactions.count()).toBe(2);
    });

    it("respeta el mes final", async () => {
      const { POST } =
        await import("@/app/api/recurring-transactions/apply/route");
      await db.recurringTransaction.create({
        data: {
          userId: ANA,
          ...recurringItem({ endMonth: "2027-02" }),
        } as never,
      });
      as(ANA);
      await POST(request({ month: 3, year: 2027 }));
      expect(await db.transactions.count()).toBe(0);
    });

    it("importa una lista y repetirla solo actualiza", async () => {
      const { POST } =
        await import("@/app/api/recurring-transactions/import/route");
      as(ANA);
      const items = [recurringItem(), recurringItem({ description: "Luz" })];
      expect(await (await POST(request({ items }))).json()).toEqual({
        created: 2,
        updated: 0,
      });
      expect(await (await POST(request({ items }))).json()).toEqual({
        created: 0,
        updated: 2,
      });
      expect(await db.recurringTransaction.count()).toBe(2);
    });
  });

  describe("correos del banco", () => {
    it("exige una clave válida y vigente", async () => {
      expect((await send("ss_falsa", [])).status).toBe(401);
      const token = await connect(ANA);
      expect((await send(token, [])).status).toBe(200);
      expect(JSON.stringify(await db.ingestToken.findMany())).not.toContain(
        token,
      );
    });

    it("varios correos funcionan a la vez y se quitan por separado", async () => {
      const { DELETE } =
        await import("@/app/api/ingest/token/[connectionId]/route");
      const [home, work] = [await connect(ANA), await connect(ANA)];
      await send(home, [nequiPay("a", "Tienda Uno", "50.000")]);
      await send(work, [nequiPay("b", "Tienda Dos", "60.000")]);
      expect(await db.importedMovement.count()).toBe(2);

      const [first] = await db.ingestToken.findMany({
        orderBy: { createdAt: "asc" },
      });
      const ctx = { params: { connectionId: first.id } };
      as(LUIS);
      expect((await DELETE(request(), ctx)).status).toBe(404);
      as(ANA);
      expect((await DELETE(request(), ctx)).status).toBe(204);
      expect((await send(home, [])).status).toBe(401);
      expect((await send(work, [])).status).toBe(200);
      expect(await db.importedMovement.count()).toBe(2);
    });

    it("el mismo aviso en dos correos cuenta una vez", async () => {
      const [home, work] = [await connect(ANA), await connect(ANA)];
      const messages = [
        ...mail(),
        addiPurchase("ad"),
        sisteCredit("si", "6500"),
        sistePayment("sp", "6500", "100.000"),
      ];
      const copies = messages.map((m) => ({
        ...m,
        id: `copia-${m.id}`,
        receivedAt: new Date(m.receivedAt.getTime() + 40_000),
      }));
      await send(home, messages);
      const count = async () => [
        await db.importedMovement.count(),
        await db.usdEvent.count(),
        await db.debt.count(),
        await db.debtPayment.count(),
        await db.transactions.count(),
      ];
      const before = await count();
      await send(work, copies);
      for (const m of copies) await send(work, [m]);
      expect(await count()).toEqual(before);
      const [credit] = await db.debt.findMany({ where: { reference: "6500" } });
      expect(Number(credit.paidCapital)).toBe(100_000);
    });

    it("dos compras iguales en un mismo correo son dos", async () => {
      const token = await connect(ANA);
      const buy = (id: string) =>
        davivienda(id, {
          amount: "80,000",
          kind: "Compra en Establecimiento",
          place: "TIENDA X",
        });
      await send(token, [buy("1"), buy("2")]);
      expect(await db.importedMovement.count()).toBe(2);
    });

    it("concilia todo una sola vez aunque el envío se repita", async () => {
      await db.recurringTransaction.create({
        data: {
          userId: ANA,
          ...recurringItem({ matchText: "proveedor internet" }),
        } as never,
      });
      const { POST: apply } =
        await import("@/app/api/recurring-transactions/apply/route");
      as(ANA);
      await apply(request({ month: 10, year: 2026 }));

      const token = await connect(ANA);
      const first = await (await send(token, mail())).json();
      expect(first).toMatchObject({
        movements: 6,
        usdEvents: 2,
        unreadable: 0,
      });
      await Promise.all([send(token, mail()), send(token, mail())]);

      const rows = await db.transactions.findMany({
        orderBy: { amount: "asc" },
      });
      expect(rows).toMatchObject([
        { category: "ingreso_freelance", amount: "1896500", verified: true },
        { category: "telecomunicaciones", amount: "97000", verified: true },
      ]);
      const status = Object.fromEntries(
        (await db.importedMovement.findMany()).map((m) => [
          m.externalId.slice(6),
          m.status,
        ]),
      );
      expect(status).toEqual({
        d1: "imported",
        d2: "duplicate",
        s1: "pending",
        d3: "transfer",
        n1: "transfer",
        d4: "imported",
      });
    });

    it("funciona igual si los correos llegan de a uno y en desorden", async () => {
      const token = await connect(ANA);
      for (const m of mail().reverse()) await send(token, [m]);
      expect(await db.transactions.findMany()).toMatchObject([
        { category: "ingreso_freelance", amount: "1896500" },
      ]);
      expect(
        await db.importedMovement.count({ where: { status: "transfer" } }),
      ).toBe(2);
      expect(
        await db.importedMovement.count({ where: { status: "duplicate" } }),
      ).toBe(1);
    });

    it("aprende la categoría y permite corregir", async () => {
      const { PATCH } = await import("@/app/api/movements/[movementId]/route");
      const token = await connect(ANA);
      await send(token, [nequiPay("a", "Tienda Ejemplo", "50.000")]);
      const [m] = await db.importedMovement.findMany();
      const ctx = { params: { movementId: m.id } };
      const classify = { action: "classify", category: "mercado_alimentacion" };

      as(LUIS);
      expect((await PATCH(request(classify), ctx)).status).toBe(404);
      as(ANA);
      expect(
        (await PATCH(request({ ...classify, category: "no_existe" }), ctx))
          .status,
      ).toBe(400);
      expect((await PATCH(request(classify), ctx)).status).toBe(200);

      const other = nequiPay("b", "Tienda Ejemplo", "20.000");
      await send(token, [other]);
      expect(await db.transactions.count()).toBe(2);

      as(ANA);
      await PATCH(request({ action: "ignore" }), ctx);
      expect(await db.transactions.findMany()).toMatchObject([
        { amount: "20000" },
      ]);
    });

    it("un movimiento sin nombre se une a su recurrente sin duplicar", async () => {
      const { PATCH } = await import("@/app/api/movements/[movementId]/route");
      const { POST: apply } =
        await import("@/app/api/recurring-transactions/apply/route");
      const rent = await db.recurringTransaction.create({
        data: { userId: ANA, ...recurringItem() } as never,
      });
      as(ANA);
      await apply(request({ month: 10, year: 2026 }));
      const token = await connect(ANA);
      await send(token, [
        davivienda("d", {
          amount: "95,000",
          kind: "Descuento Transferencia",
          place: "App Davivienda",
        }),
      ]);
      const [m] = await db.importedMovement.findMany();
      const ctx = { params: { movementId: m.id } };
      const body = { action: "recurring", recurringId: rent.id };
      as(ANA);
      // Primero lo clasifica mal y después lo corrige
      await PATCH(
        request({ action: "classify", category: "mercado_alimentacion" }),
        ctx,
      );
      expect((await PATCH(request(body), ctx)).status).toBe(200);
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "Internet ejemplo", amount: "95000", verified: true },
      ]);
      as(LUIS);
      expect((await PATCH(request(body), ctx)).status).toBe(404);
    });

    it("verifica una transacción escrita a mano y no la borra al corregir", async () => {
      const { PATCH } = await import("@/app/api/movements/[movementId]/route");
      await db.transactions.create({
        data: {
          userId: ANA,
          category: "mercado_alimentacion",
          description: "mercado",
          amount: "50000",
          date: new Date("2026-10-15T05:00:00Z"),
        },
      });
      const token = await connect(ANA);
      await send(token, [nequiPay("a", "Tienda Ejemplo", "50.000")]);
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "mercado", verified: true },
      ]);
      const [m] = await db.importedMovement.findMany();
      as(ANA);
      await PATCH(request({ action: "ignore" }), {
        params: { movementId: m.id },
      });
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "mercado", verified: false, externalId: null },
      ]);
    });
  });

  describe("asesor", () => {
    const seed = (userId: string, description: string) =>
      db.transactions.create({
        data: {
          userId,
          description,
          category: "mercado_alimentacion",
          amount: "70000",
          date: new Date(),
        },
      });

    it("cierra un crédito cuando llega el pago, en cualquier orden", async () => {
      const token = await connect(ANA);
      await send(token, [sistePayment("p", "6500", "200.000")]);
      await send(token, [sisteCredit("s", "6500"), sisteCredit("t", "6501")]);
      await send(token, [sistePayment("p", "6500", "200.000")]);
      const debts = await db.debt.findMany({ orderBy: { reference: "asc" } });
      expect(debts.map((d) => [d.reference, !!d.closedAt])).toEqual([
        ["6500", true],
        ["6501", false],
      ]);
    });

    it("solo el dueño cierra una deuda", async () => {
      const { DELETE } = await import("@/app/api/debts/[debtId]/route");
      const token = await connect(ANA);
      await send(token, [addiPurchase("a")]);
      const [debt] = await db.debt.findMany();
      const ctx = { params: { debtId: debt.id } };
      as(LUIS);
      expect((await DELETE(request(), ctx)).status).toBe(404);
      as(ANA);
      expect((await DELETE(request(), ctx)).status).toBe(204);
    });

    it("el modelo solo puede leer los datos de quien pregunta", async () => {
      const { askAdvisor } = await import("@/lib/advisor/chat");
      const { getAdvisorData } = await import("@/lib/advisor/load");
      await seed(ANA, "compra de ana");
      await seed(LUIS, "compra de luis");
      const seen: string[] = [];
      const create = vi.fn(async (params: { messages: unknown }) => {
        seen.push(JSON.stringify(params));
        return seen.length === 1
          ? {
              stop_reason: "tool_use" as const,
              content: [
                {
                  type: "thinking" as const,
                  thinking: "",
                  signature: "firma",
                },
                {
                  type: "tool_use" as const,
                  id: "1",
                  name: "buscar_transacciones",
                  input: { texto: "compra", userId: LUIS },
                },
              ],
            }
          : {
              stop_reason: "end_turn" as const,
              content: [{ type: "text" as const, text: "Listo" }],
            };
      });
      const reply = await askAdvisor(
        ANA,
        await getAdvisorData(ANA),
        [{ role: "user", content: "¿En qué gasto?" }],
        create as never,
      );
      expect(reply).toBe("Listo");
      // Pensar gasta del mismo límite: con 2.000 no quedaba para responder
      expect(JSON.parse(seen[0]).max_tokens).toBeGreaterThanOrEqual(8000);
      // Lo que pensó debe volver intacto junto al uso de la herramienta
      expect(seen[1]).toContain('"signature":"firma"');
      expect(seen[1]).toContain("compra de ana");
      expect(seen.join()).not.toContain("compra de luis");
    });

    it("manda un informe por semana y solo al terminar de sincronizar", async () => {
      const { POST } = await import("@/app/api/ingest/email/route");
      const token = await connect(ANA);
      const second = await connect(ANA);
      await db.importedMovement.create({
        data: {
          userId: ANA,
          externalId: "x",
          source: "davivienda",
          direction: "out",
          amount: 900_000,
          kind: "Retiro",
          occurredAt: new Date(),
        },
      });
      await seed(ANA, "mercado");
      const sync = async (last: boolean, key = token) =>
        (
          await POST(
            request({ messages: [], last }, { authorization: `Bearer ${key}` }),
          )
        ).json();
      expect((await sync(false)).report).toBeNull();
      expect((await sync(true)).report.subject).toContain("No se sabe");
      expect((await sync(true)).report).toBeNull();
      expect((await sync(true, second)).report).toBeNull();
    });

    it("ninguna sección muestra datos de otra persona", async () => {
      const { readSection } = await import("@/lib/advisor/chat");
      const { getAdvisorData } = await import("@/lib/advisor/load");
      await seed(LUIS, "secreto");
      await db.budget.create({
        data: {
          userId: LUIS,
          category: "secreto",
          amount: "1",
          period: "monthly",
          month: 1,
          year: 2027,
        },
      });
      await db.savingsGoal.create({
        data: { userId: LUIS, name: "secreto", targetAmount: "1" },
      });
      await db.recurringTransaction.create({
        data: {
          userId: LUIS,
          ...recurringItem({ description: "secreto" }),
        } as never,
      });
      await db.merchantRule.create({
        data: { userId: LUIS, merchant: "secreto", category: "x" },
      });
      const token = await connect(LUIS);
      await send(token, [...mail(), addiPurchase("ad")]);
      for (const seccion of [
        "historial_mensual",
        "presupuestos",
        "metas",
        "pagos_programados",
        "recurrentes",
        "deudas",
        "cobros_en_dolares",
        "reglas_de_comercios",
        "movimientos_del_banco",
        "cuentas",
      ]) {
        const own = await readSection(ANA, { seccion, userId: LUIS });
        expect([seccion, Object.keys(own).length]).toEqual([seccion, 0]);
      }
      expect(
        Object.keys(await readSection(LUIS, { seccion: "metas" })),
      ).toHaveLength(1);
      expect(JSON.stringify(await getAdvisorData(ANA))).not.toContain(
        "secreto",
      );
    });

    it("marca un pago programado cuando el banco lo confirma", async () => {
      const list = await db.listPaymentSchedule.create({
        data: { userId: ANA, name: "L" },
      });
      const schedule = await db.paymentSchedule.create({
        data: {
          userId: ANA,
          name: "S",
          fromDate: new Date(),
          toDate: new Date(),
          listPaymentScheduleId: list.id,
        },
      });
      const item = (description: string, amount: string) =>
        db.paymentItem.create({
          data: {
            userId: ANA,
            description,
            amount,
            check: false,
            date: new Date(),
            paymentScheduleId: schedule.id,
          },
        });
      await item("luz", "81000");
      await item("dudoso 1", "50000");
      await item("dudoso 2", "50000");
      const move = (externalId: string, amount: number) =>
        db.importedMovement.create({
          data: {
            userId: ANA,
            externalId,
            source: "nequi",
            direction: "out",
            amount,
            kind: "Pago",
            occurredAt: new Date(),
          },
        });
      await move("1", 81_000);
      await move("2", 50_000);
      const token = await connect(ANA);
      await send(token, []);
      const done = () => db.paymentItem.findMany({ where: { check: true } });
      expect(await done()).toMatchObject([{ description: "luz" }]);
      await db.paymentItem.updateMany({ data: { check: false } });
      await send(token, []);
      expect(await done()).toEqual([]);
    });

    it("copia los presupuestos una vez y respeta los existentes", async () => {
      const { POST } = await import("@/app/api/advisor/organize/route");
      const { today } = await import("@/lib/period");
      const { year, month } = today();
      const previous = month === 1 ? [year - 1, 12] : [year, month - 1];
      await db.incomeProfile.create({ data: { userId: ANA } });
      await db.budget.create({
        data: {
          userId: ANA,
          category: "mercado_alimentacion",
          amount: "500000",
          period: "monthly",
          year: previous[0],
          month: previous[1],
        },
      });
      const token = await connect(ANA);
      await send(token, []);
      const current = { where: { userId: ANA, year, month } };
      expect(await db.budget.findMany(current)).toMatchObject([
        { amount: "500000" },
      ]);
      await db.budget.deleteMany(current);
      await send(token, []);
      expect(await db.budget.count(current)).toBe(0);

      const spend = (category: string) =>
        db.transactions.create({
          data: {
            userId: ANA,
            category,
            description: "x",
            amount: "90000",
            date: new Date(Date.UTC(previous[0], previous[1] - 1, 15)),
          },
        });
      await spend("telecomunicaciones");
      as(ANA);
      expect(await (await POST()).json()).toEqual({ created: 1 });
      expect(await (await POST()).json()).toEqual({ created: 0 });
    });

    it("lo que cuenta la persona queda guardado y es solo suyo", async () => {
      const { askAdvisor } = await import("@/lib/advisor/chat");
      const { getAdvisorData } = await import("@/lib/advisor/load");
      const notes = await import("@/app/api/advisor/notes/route");
      const oneNote = await import("@/app/api/advisor/notes/[noteId]/route");
      const save = async (texto: string) => {
        let step = 0;
        const create = async () =>
          step++
            ? {
                stop_reason: "end_turn",
                content: [{ type: "text", text: "ok" }],
              }
            : {
                stop_reason: "tool_use",
                content: [
                  {
                    type: "tool_use",
                    id: "1",
                    name: "guardar_nota",
                    input: { texto },
                  },
                ],
              };
        await askAdvisor(
          ANA,
          await getAdvisorData(ANA),
          [{ role: "user", content: "x" }],
          create as never,
        );
      };
      await save("El depósito de noviembre fue un préstamo");
      await save("mi tarjeta es 4111 1111 1111 1111");
      as(ANA);
      expect(
        (await notes.POST(request({ text: "El giro es para mi mamá" }))).status,
      ).toBe(200);
      const saved = await db.advisorNote.findMany({
        orderBy: { createdAt: "asc" },
      });
      expect(saved.map((n) => n.text)).toEqual([
        "El depósito de noviembre fue un préstamo",
        "El giro es para mi mamá",
      ]);
      expect((await getAdvisorData(ANA)).notes).toHaveLength(2);
      expect((await getAdvisorData(LUIS)).notes).toHaveLength(0);
      const ctx = { params: { noteId: saved[0].id } };
      as(LUIS);
      expect((await oneNote.DELETE(request(), ctx)).status).toBe(404);
      as(ANA);
      expect((await oneNote.DELETE(request(), ctx)).status).toBe(204);
    });

    it("escribir a mano algo ya importado no lo duplica", async () => {
      const token = await connect(ANA);
      await db.merchantRule.create({
        data: {
          userId: ANA,
          merchant: "TIENDA EJEMPLO",
          category: "mercado_alimentacion",
        },
      });
      await send(token, [nequiPay("a", "Tienda Ejemplo", "50.000")]);
      expect(await db.transactions.count()).toBe(1);
      const type = (description: string, amount: string) =>
        db.transactions.create({
          data: {
            userId: ANA,
            description,
            amount,
            category: "telecomunicaciones",
            date: new Date("2026-10-15T05:00:00Z"),
          },
        });
      await type("lo que yo escribí", "50000");
      await type("otra compra", "70000");
      await send(token, []);
      await send(token, [nequiPay("a", "Tienda Ejemplo", "50.000")]);
      expect(
        await db.transactions.findMany({ orderBy: { amount: "asc" } }),
      ).toMatchObject([
        {
          description: "lo que yo escribí",
          category: "telecomunicaciones",
          verified: true,
        },
        { description: "otra compra", verified: false },
      ]);
    });

    it("aprende el comercio de un recurrente al confirmarlo", async () => {
      const { PATCH } = await import("@/app/api/movements/[movementId]/route");
      const item = await db.recurringTransaction.create({
        data: { userId: ANA, ...recurringItem() } as never,
      });
      const token = await connect(ANA);
      await send(token, [nequiPay("a", "Proveedor Raro", "88.000")]);
      const [m] = await db.importedMovement.findMany();
      as(ANA);
      await PATCH(request({ action: "recurring", recurringId: item.id }), {
        params: { movementId: m.id },
      });
      expect(await db.recurringTransaction.findMany()).toMatchObject([
        { matchText: "PROVEEDOR RARO" },
      ]);
    });

    it("entrega los remitentes solo con la clave", async () => {
      const { GET } = await import("@/app/api/ingest/email/route");
      const token = await connect(ANA);
      expect((await GET(request())).status).toBe(401);
      const res = await GET(
        request(undefined, { authorization: `Bearer ${token}` }),
      );
      expect((await res.json()).query).toContain("from:soporte@addi.com");
    });
  });

  describe("sueldo y tarea diaria", () => {
    const trm = [
      {
        valor: "4000",
        vigenciadesde: "2026-01-01T00:00:00.000",
        vigenciahasta: "2099-01-01T00:00:00.000",
      },
    ];
    const profile = {
      usdPerPayment: 500,
      payWeekday: 5,
      spreadPct: 9,
      autoSpread: true,
      fixedFee: 3500,
      pilaEnabled: false,
      pilaRate: 28.5,
      fixedPct: 70,
      funPct: 20,
      investPct: 10,
      autoApplyRecurring: true,
    };

    it("calcula con la TRM y la diferencia real, y aguanta si la fuente cae", async () => {
      const { GET, PUT } = await import("@/app/api/salary/route");
      const online = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () => Response.json(trm));
      as(ANA);
      expect((await PUT(request({ ...profile, funPct: 50 }))).status).toBe(400);
      expect((await PUT(request(profile))).status).toBe(200);
      const day = (n: number) => new Date(Date.now() - n * 86_400_000);
      await db.usdEvent.createMany({
        data: [
          {
            userId: ANA,
            externalId: "1",
            kind: "payment",
            amount: 500,
            occurredAt: day(3),
          },
          {
            userId: ANA,
            externalId: "2",
            kind: "withdrawal",
            amount: 1_896_500,
            occurredAt: day(2),
          },
        ],
      });
      const url = new Request("http://test.local/api?month=2027-01");
      const online1 = await (await GET(url)).json();
      expect(online1).toMatchObject({
        month: "2027-01",
        rate: { value: 4000, stale: false },
        plan: { payments: 5, received: 9_482_500 },
      });
      expect(online1.spread.pct).toBeCloseTo(5);

      online.mockImplementation(
        async () => new Response("caída", { status: 503 }),
      );
      expect((await (await GET(url)).json()).rate.value).toBe(4000);
      online.mockRestore();
    });

    it("exige CRON_SECRET y repetirla no duplica", async () => {
      const { GET } = await import("@/app/api/cron/daily/route");
      const fetcher = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () => Response.json(trm));
      await db.incomeProfile.create({ data: { userId: ANA } });
      for (const userId of [ANA, LUIS])
        await db.recurringTransaction.create({
          data: { userId, ...recurringItem({ dayOfMonth: 1 }) } as never,
        });
      vi.stubEnv("CRON_SECRET", "");
      expect(
        (await GET(request({}, { authorization: "Bearer " }))).status,
      ).toBe(401);
      vi.stubEnv("CRON_SECRET", "secreto-de-prueba");
      expect(
        (await GET(request({}, { authorization: "Bearer otro" }))).status,
      ).toBe(401);
      const ok = { authorization: "Bearer secreto-de-prueba" };
      expect((await GET(request({}, ok))).status).toBe(200);
      expect((await GET(request({}, ok))).status).toBe(200);
      expect(await db.transactions.findMany()).toMatchObject([{ userId: ANA }]);
      vi.unstubAllEnvs();
      fetcher.mockRestore();
    });
  });

  describe("archivos subidos", () => {
    const row = (o: Record<string, unknown> = {}) => ({
      day: "2026-10-15",
      description: "PROVEEDOR INTERNET SAS",
      amount: 97000,
      direction: "out",
      ...o,
    });
    const upload = async (rows: unknown[], o: Record<string, unknown> = {}) => {
      const { POST } = await import("@/app/api/imports/route");
      return POST(
        request({
          name: "extracto.csv",
          kind: "bank",
          bank: "davivienda",
          rows,
          ...o,
        }),
      );
    };
    const undo = async (importId: string) => {
      const { DELETE } = await import("@/app/api/imports/[importId]/route");
      return DELETE(request(), { params: { importId } });
    };
    const status = () =>
      db.importedMovement.findMany({
        orderBy: { createdAt: "asc" },
        select: { status: true, fileId: true, merchant: true },
      });

    it("subir dos veces no duplica y dos filas iguales sí cuentan", async () => {
      as(ANA);
      const rows = [row(), row({ copy: 1 })];
      expect(await (await upload(rows)).json()).toMatchObject({
        saved: 2,
        repeated: 0,
      });
      expect(await (await upload(rows)).json()).toMatchObject({
        saved: 0,
        repeated: 2,
      });
      expect(await db.importedMovement.count()).toBe(2);
    });

    it("no repite lo que llegó por correo, y al quitarlo queda como antes", async () => {
      await send(await connect(ANA), mail());
      const before = await db.importedMovement.count();
      as(ANA);
      const { importId } = await (
        await upload([row(), row({ description: "TIENDA NUEVA", amount: 5 })])
      ).json();
      const own = (await status()).filter((m) => m.fileId === importId);
      expect(own.map((m) => m.status).sort()).toEqual(["duplicate", "pending"]);

      as(LUIS);
      expect((await undo(importId)).status).toBe(404);
      as(ANA);
      expect((await undo(importId)).status).toBe(204);
      expect(await db.importedMovement.count()).toBe(before);
      expect(await db.fileImport.count()).toBe(0);
    });

    it("si el extracto llegó primero, quitarlo devuelve el correo", async () => {
      as(ANA);
      const { importId } = await (
        await upload([row({ category: "Internet" })])
      ).json();
      expect(await db.transactions.findMany()).toMatchObject([
        { category: "telecomunicaciones", verified: true },
      ]);
      await send(await connect(ANA), [mail()[7]]);
      expect((await status()).map((m) => m.status)).toEqual([
        "imported",
        "duplicate",
      ]);
      as(ANA);
      await undo(importId);
      expect(await db.transactions.count()).toBe(0);
      expect((await status()).map((m) => m.status)).toEqual(["pending"]);
    });

    it("el pago de la tarjeta deja de contar y vuelve al quitar la tarjeta", async () => {
      as(ANA);
      await upload([
        row({ description: "PAGO TARJETA X", category: "Internet" }),
      ]);
      expect(await db.transactions.count()).toBe(1);
      const { importId } = await (
        await upload(
          [
            row({
              day: "2026-10-02",
              description: "SUPER",
              category: "Mercado",
            }),
            row({ description: "Gracias por tu pago", direction: "in" }),
          ],
          { kind: "card", bank: "nu" },
        )
      ).json();
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "SUPER" },
      ]);
      await undo(importId);
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "PAGO TARJETA X" },
      ]);
    });

    it("mi lista no queda como confirmada por el banco ni borra lo escrito", async () => {
      as(ANA);
      await db.transactions.create({
        data: {
          userId: ANA,
          category: "mercado_alimentacion",
          description: "Lo escribí yo",
          amount: "97000",
          date: new Date(date),
        },
      });
      const { importId } = await (
        await upload([row(), row({ amount: 8, category: "Mercado" })], {
          kind: "list",
          bank: "lista",
        })
      ).json();
      const all = await db.transactions.findMany();
      expect(all).toHaveLength(2);
      expect(all.every((t) => !t.verified)).toBe(true);
      await undo(importId);
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "Lo escribí yo", externalId: null },
      ]);
    });

    it("no deja agregar filas al archivo de otra persona", async () => {
      as(ANA);
      const { importId } = await (await upload([row()])).json();
      as(LUIS);
      expect((await upload([row()], { importId })).status).toBe(404);
      expect(await db.importedMovement.count()).toBe(1);
      as(null);
      expect((await upload([row()])).status).toBe(401);
    });

    const list = { kind: "list", bank: "lista", name: "gastos.xlsx" };
    const clarity = async () => {
      const { GET } = await import("@/app/api/clarity/route");
      return (await GET()).json();
    };
    const answer = async (body: unknown) => {
      const { POST } = await import("@/app/api/clarity/route");
      return POST(request(body));
    };
    const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    it.each(["antes", "después"])(
      "la lista subida %s del banco da el nombre y queda una transacción",
      async (when) => {
        as(ANA);
        const own = [row({ description: "Arriendo", category: "Mercado" })];
        const bank = [row({ description: "Descuento Transferencia" })];
        if (when === "antes") {
          await upload(own, list);
          await upload(bank);
        } else {
          await upload(bank);
          await upload(own, list);
        }
        expect(await db.transactions.findMany()).toMatchObject([
          {
            description: "Arriendo",
            category: "mercado_alimentacion",
            amount: "97000",
            verified: true,
          },
        ]);
        // Al quitar el extracto, la lista vuelve a contar
        const file = await db.fileImport.findFirst({ where: { kind: "bank" } });
        await undo(file?.id ?? "");
        expect(await db.transactions.findMany()).toMatchObject([
          { description: "Arriendo", verified: false },
        ]);
      },
    );

    it("propone el parecido y al unirlo queda el valor del banco", async () => {
      as(ANA);
      await upload([
        row({ day: today, amount: 50350, description: "COMERCIO X" }),
      ]);
      await upload(
        [
          row({
            day: today,
            amount: 50000,
            description: "Almuerzo",
            category: "Mercado",
          }),
        ],
        list,
      );
      const [pair] = (await clarity()).pairs;
      expect(pair).toMatchObject({
        kind: "same",
        keep: { amount: 50350, origin: "bank" },
        other: { amount: 50000, origin: "list" },
      });
      const merge = {
        action: "merge",
        keepId: pair.keep.id,
        otherId: pair.other.id,
      };
      as(LUIS);
      expect((await answer(merge)).status).toBe(404);
      as(ANA);
      expect((await answer(merge)).status).toBe(200);
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "Almuerzo", amount: "50350", verified: true },
      ]);
      expect((await clarity()).pairs).toEqual([]);
    });

    const typed = (o: Record<string, unknown> = {}) =>
      db.transactions.create({
        data: {
          userId: ANA,
          category: "mercado_alimentacion",
          description: "Taxi a mano",
          amount: "20000",
          date: new Date(`${today}T17:00:00Z`),
          ...o,
        },
      });

    it("une lo escrito a mano y recuerda lo descartado", async () => {
      as(ANA);
      await typed();
      await upload([
        row({
          day: today,
          amount: 20500,
          description: "MOVILIDAD",
          category: "Internet",
        }),
      ]);
      const [pair] = (await clarity()).pairs;
      const ids = { keepId: pair.keep.id, otherId: pair.other.id };
      await answer({ action: "different", ...ids });
      expect((await clarity()).pairs).toEqual([]);
      expect(await db.transactions.count()).toBe(2);
      await answer({ action: "merge", ...ids });
      expect(await db.transactions.findMany()).toMatchObject([
        {
          description: "Taxi a mano",
          category: "mercado_alimentacion",
          amount: "20500",
          verified: true,
        },
      ]);
    });

    it("dos registros a mano iguales y un recurrente contra el banco", async () => {
      as(ANA);
      await typed();
      await typed();
      const [own] = (await clarity()).pairs;
      expect(own).toMatchObject({ kind: "same", other: { origin: "typed" } });
      await answer({
        action: "merge",
        keepId: own.keep.id,
        otherId: own.other.id,
      });
      expect(await db.transactions.count()).toBe(1);

      await typed({
        externalId: "rec:r1:2026-10",
        description: "Arriendo",
        amount: "800000",
      });
      await upload([
        row({
          day: today,
          amount: 820000,
          description: "Descuento Transferencia",
        }),
      ]);
      const [rent] = (await clarity()).pairs;
      expect(rent).toMatchObject({
        keep: { origin: "bank" },
        other: { origin: "auto" },
      });
      await answer({
        action: "merge",
        keepId: rent.keep.id,
        otherId: rent.other.id,
      });
      expect(
        await db.transactions.findFirst({ where: { amount: "820000" } }),
      ).toMatchObject({
        description: "Arriendo",
        externalId: "rec:r1:2026-10",
        verified: true,
      });
      expect((await clarity()).pairs).toEqual([]);
    });

    it("plata entre dos cuentas propias deja de sumar", async () => {
      as(ANA);
      await upload([
        row({ day: today, description: "Descuento Transferencia" }),
      ]);
      await upload(
        [row({ day: today, description: "Abono", direction: "in" })],
        { bank: "nequi" },
      );
      const [pair] = (await clarity()).pairs;
      expect(pair.kind).toBe("transfer");
      await answer({
        action: "transfer",
        keepId: pair.keep.id,
        otherId: pair.other.id,
      });
      const month = (await clarity()).months.pop();
      expect(
        await db.importedMovement.count({ where: { status: "transfer" } }),
      ).toBe(2);
      expect(month.unknownIn + month.unknownOut).toBe(0);
    });

    it("un descartado se puede ver y devolver, y no se vuelve a descartar", async () => {
      await send(await connect(ANA), [mail()[7]]);
      as(ANA);
      await upload([row()]);
      const extra = await db.importedMovement.findFirst({
        where: { status: "duplicate" },
      });
      as(LUIS);
      const restore = { action: "restore", id: extra?.id };
      expect((await answer(restore)).status).toBe(404);
      as(ANA);
      expect((await answer(restore)).status).toBe(200);
      await upload([row({ amount: 1 })]);
      expect(
        await db.importedMovement.count({ where: { status: "duplicate" } }),
      ).toBe(0);
    });

    describe("traslados y repetidos, casos delicados", () => {
      /** Sale de un banco y entra a otro el mismo valor. */
      const between = async () => {
        await upload([
          row({ day: today, description: "Descuento Transferencia" }),
        ]);
        await upload(
          [row({ day: today, description: "Abono", direction: "in" })],
          { bank: "nequi" },
        );
        const [pair] = (await clarity()).pairs;
        return {
          action: "transfer",
          keepId: pair.keep.id as string,
          otherId: pair.other.id as string,
        };
      };
      const month = async () => (await clarity()).months.pop();

      it("un traslado de dos puntas cuenta como uno", async () => {
        as(ANA);
        await answer(await between());
        expect((await month()).transfers).toBe(1);
      });

      it("si falla la segunda punta no queda nada a medias", async () => {
        as(ANA);
        const pair = await between();
        await db.$executeRawUnsafe(
          `CREATE FUNCTION fail_in() RETURNS trigger AS $$ BEGIN
             IF NEW.status = 'transfer' AND NEW.direction = 'in'
             THEN RAISE EXCEPTION 'falla de prueba'; END IF; RETURN NEW;
           END $$ LANGUAGE plpgsql`,
        );
        await db.$executeRawUnsafe(
          `CREATE TRIGGER fail_in BEFORE UPDATE ON "ImportedMovement"
           FOR EACH ROW EXECUTE FUNCTION fail_in()`,
        );
        try {
          expect((await answer(pair)).status).toBe(500);
        } finally {
          await db.$executeRawUnsafe(`DROP FUNCTION fail_in CASCADE`);
        }
        const where = { status: "transfer" };
        expect(await db.importedMovement.count({ where })).toBe(0);
        // Reintentar funciona
        expect((await answer(pair)).status).toBe(200);
        expect(await db.importedMovement.count({ where })).toBe(2);
      });

      it("lo escrito a mano no suma si era un traslado, y no se pierde", async () => {
        as(ANA);
        await typed({ description: "Ahorro mío", amount: "97000" });
        const pair = await between();
        expect(await db.transactions.findMany()).toMatchObject([
          { externalId: expect.stringMatching(/^man:/) },
        ]);
        expect((await month()).out).toBe(97000);
        await answer(pair);
        expect(await month()).toMatchObject({ in: 0, out: 0 });
        const out = await db.importedMovement.findFirst({
          where: { direction: "out" },
        });
        expect(out).toMatchObject({ status: "transfer", note: "Ahorro mío" });

        // Si se arrepiente, vuelve con su nombre
        const { PATCH } =
          await import("@/app/api/movements/[movementId]/route");
        await PATCH(
          request({ action: "classify", category: "mercado_alimentacion" }),
          { params: { movementId: out?.id ?? "" } },
        );
        expect(await db.transactions.findMany()).toMatchObject([
          { description: "Ahorro mío", amount: "97000" },
        ]);
      });

      it("no une una entrada con una salida", async () => {
        as(ANA);
        const expense = await typed();
        const income = await typed({ category: "ingreso_freelance" });
        const merge = {
          action: "merge",
          keepId: expense.id,
          otherId: income.id,
        };
        expect((await answer(merge)).status).toBe(404);
        await upload([row({ day: today, description: "OTRO COMERCIO" })]);
        const bank = await db.importedMovement.findFirst();
        expect((await answer({ ...merge, keepId: bank?.id })).status).toBe(404);
        expect(await db.transactions.count()).toBe(2);
      });

      it("recuerda que son distintos cuando el banco confirma uno", async () => {
        as(ANA);
        const first = await typed({ amount: "97000" });
        const second = await typed({
          amount: "97000",
          date: new Date(Date.parse(`${today}T17:00:00Z`) - 86_400_000),
        });
        await answer({
          action: "different",
          keepId: first.id,
          otherId: second.id,
        });
        await upload([row({ day: today, description: "MOVILIDAD" })]);
        expect(await db.transactions.count({ where: { verified: true } })).toBe(
          1,
        );
        expect((await clarity()).pairs).toEqual([]);
      });

      it("muestra con cuál se quedó aunque sea de antes del período", async () => {
        as(ANA);
        const { start } = await import("@/lib/period").then((p) => {
          const now = p.today();
          const date = new Date(Date.UTC(now.year, now.month - 4));
          return p.monthRange(date.getUTCFullYear(), date.getUTCMonth() + 1);
        });
        const base = {
          userId: ANA,
          source: "davivienda",
          direction: "out",
          amount: 5000,
          kind: "Compra",
        };
        const kept = await db.importedMovement.create({
          data: {
            ...base,
            externalId: "viejo",
            merchant: "TIENDA VIEJA",
            status: "ignored",
            occurredAt: new Date(start.getTime() - 3_600_000),
          },
        });
        await db.importedMovement.create({
          data: {
            ...base,
            externalId: "nuevo",
            status: "duplicate",
            pairId: kept.id,
            occurredAt: new Date(start.getTime() + 3_600_000),
          },
        });
        const { discarded, months } = await clarity();
        expect(discarded).toMatchObject([
          { kept: { description: "TIENDA VIEJA" } },
        ]);
        expect(months[0]).toMatchObject({ out: 0, discarded: 1 });
      });

      it("una salida no se clasifica como ingreso, ni deja regla", async () => {
        as(ANA);
        await upload([row({ day: today, description: "COMERCIO X" })]);
        const movement = await db.importedMovement.findFirst();
        const { POST } = await import("@/app/api/movements/classify/route");
        const classify = (category: string) =>
          POST(request({ items: [{ movementId: movement?.id, category }] }));
        expect((await classify("ingreso_freelance")).status).toBe(400);
        expect((await classify("no_existe")).status).toBe(400);
        expect(await db.transactions.count()).toBe(0);
        expect(await db.merchantRule.count()).toBe(0);
        expect((await classify("mercado_alimentacion")).status).toBe(200);
      });

      it("el asesor distingue las puntas y no consulta la TRM por esto", async () => {
        as(ANA);
        await between();
        await db.incomeProfile.create({
          data: { userId: ANA, usdPerPayment: 400 },
        });
        const { readSection } = await import("@/lib/advisor/chat");
        const fetched = vi.spyOn(globalThis, "fetch");
        const section = await readSection(ANA, {
          seccion: "repetidos_y_claridad",
        });
        expect(fetched).not.toHaveBeenCalled();
        fetched.mockRestore();
        const [pair] = (
          section as { por_confirmar: { uno: object; otro: object }[] }
        ).por_confirmar;
        expect([pair.uno, pair.otro]).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              banco: "Davivienda",
              sentido: "sale",
              origen: "banco",
            }),
            expect.objectContaining({ banco: "Nequi", sentido: "entra" }),
          ]),
        );
      });
    });

    it("un nombre propio sirve para reconocer el siguiente pago", async () => {
      as(ANA);
      await upload([
        row({ day: today, description: "Descuento Transferencia" }),
      ]);
      const first = await db.importedMovement.findFirst();
      await answer({ action: "rename", id: first?.id, name: "Arriendo" });
      const { POST } = await import("@/app/api/movements/classify/route");
      const items = [
        { movementId: first?.id, category: "mercado_alimentacion" },
      ];
      as(LUIS);
      expect(await (await POST(request({ items }))).json()).toEqual({
        saved: 0,
      });
      as(ANA);
      expect(await (await POST(request({ items }))).json()).toEqual({
        saved: 1,
      });
      expect(await db.transactions.findMany()).toMatchObject([
        { description: "Arriendo", category: "mercado_alimentacion" },
      ]);
      expect(await db.merchantRule.findMany()).toMatchObject([
        { merchant: "ARRIENDO" },
      ]);
    });

    it("la factura se enlaza con su pago, aunque llegue después", async () => {
      const { GET, POST } = await import("@/app/api/receipts/route");
      const one = await import("@/app/api/receipts/[receiptId]/route");
      const save = (content: string, amount = "97000") => {
        const form = new FormData();
        form.set("file", new Blob([content]));
        form.set("name", "factura ñ.pdf");
        form.set("store", "Tienda");
        form.set("amount", amount);
        form.set("day", "2026-10-15");
        return POST(
          new Request("http://test.local/api", { method: "POST", body: form }),
        );
      };
      const all = async () => (await GET()).json();

      as(ANA);
      const saved = await (await save("%PDF-1.4 ejemplo")).json();
      expect(saved.link).toBeNull();
      expect((await save("%PDF-1.4 ejemplo")).status).toBe(409);
      expect((await save("<script>")).status).toBe(415);
      expect((await save("%PDF-1.4 otro", "-5")).status).toBe(400);

      // Primero se enlaza con la lista y después sigue al banco
      await upload([row({ description: "Arriendo" })], list);
      const mine = (await all())[0].link;
      expect(mine).toMatchObject({ description: "Arriendo", amount: 97000 });
      const params = { params: { receiptId: saved.id as string } };
      await one.PATCH(
        request({ target: { type: "movement", id: mine.id } }),
        params,
      );
      await upload([row({ description: "Descuento Transferencia" })]);
      const bank = (await all())[0].link;
      expect(bank).toMatchObject({ type: "movement", description: "Arriendo" });
      expect(bank.id).not.toBe(mine.id);

      const file = await one.GET(request(), params);
      expect(file.headers.get("content-type")).toBe("application/pdf");
      expect(await file.text()).toBe("%PDF-1.4 ejemplo");

      await one.PATCH(request({ target: null }), params);
      expect((await all())[0]).toMatchObject({ link: null, options: [{}] });

      as(LUIS);
      expect(await all()).toEqual([]);
      for (const res of [
        await one.GET(request(), params),
        await one.PATCH(request({ target: null }), params),
        await one.DELETE(request(), params),
      ])
        expect(res.status).toBe(404);
      as(ANA);
      expect((await one.DELETE(request(), params)).status).toBe(204);
      expect(await db.receipt.count()).toBe(0);
    });
  });
});
