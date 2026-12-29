import { describe, expect, it } from "vitest";
import {
  matchesText,
  planReconciliation,
  type MovementRow,
  type ReconcileInput,
} from "@/lib/ingest/reconcile";

const at = (minutes: number) =>
  new Date(Date.UTC(2026, 9, 15, 15) + minutes * 60_000);
const move = (id: string, o: Partial<MovementRow> = {}): MovementRow => ({
  id,
  source: "davivienda",
  direction: "out",
  amount: 100_000,
  kind: "Compra",
  merchant: "TIENDA",
  reference: null,
  selfTransfer: false,
  occurredAt: at(0),
  status: "pending",
  pairId: null,
  ...o,
});
const plan = (movements: MovementRow[], extra: Partial<ReconcileInput> = {}) =>
  planReconciliation({
    movements,
    withdrawals: [],
    recurring: [],
    rules: new Map(),
    manual: [],
    settled: new Set(),
    incomeCategory: "ingreso",
    ...extra,
  });

const internet = { kind: "Descuento en Internet (PSE X)", merchant: "PSE" };
const recurring = {
  id: "r",
  amount: 90_000,
  category: "telecomunicaciones",
  isActive: true,
  startMonth: null,
  endMonth: null,
  matchText: "tienda",
};

describe("pagos repetidos", () => {
  it("PSE y banco cuentan una vez", () => {
    expect(
      plan([
        move("b", internet),
        move("p", { source: "pse", kind: "Pago PSE", occurredAt: at(5) }),
      ]),
    ).toEqual([
      { type: "pair", movementId: "b", withId: "p", status: "duplicate" },
    ]);
  });
  it("si el banco ya estaba registrado descarta el PSE", () => {
    expect(
      plan([
        move("b", { ...internet, status: "imported" }),
        move("p", { source: "pse", occurredAt: at(5) }),
      ]),
    ).toMatchObject([{ movementId: "p", withId: "b" }]);
  });
  it("no une una compra normal del mismo valor", () => {
    expect(plan([move("b"), move("p", { source: "pse" })])).toEqual([]);
  });
  it("dos pagos iguales se unen uno a uno", () => {
    const d = plan([
      move("b1", internet),
      move("b2", { ...internet, occurredAt: at(20) }),
      move("p1", { source: "pse", occurredAt: at(1) }),
      move("p2", { source: "pse", occurredAt: at(21) }),
    ]);
    expect(d.map((x) => [x.movementId, "withId" in x ? x.withId : ""])).toEqual(
      [
        ["b1", "p1"],
        ["b2", "p2"],
      ],
    );
  });
});

it("la plata entre cuentas propias no es gasto ni ingreso", () => {
  const d = plan([
    move("b", { kind: "Descuento Transferencia" }),
    move("n", {
      source: "nequi",
      direction: "in",
      selfTransfer: true,
      occurredAt: at(3),
    }),
  ]);
  expect(d).toEqual([
    { type: "pair", movementId: "b", withId: "n", status: "transfer" },
    { type: "transfer", movementId: "n" },
  ]);
});

describe("sueldo", () => {
  const deposit = (id: string, o: Partial<MovementRow> = {}) =>
    move(id, {
      direction: "in",
      kind: "Abono Transferencia ACH",
      merchant: "",
      ...o,
    });
  const withdrawals = [{ amount: 100_000, occurredAt: at(-1440) }];
  it("une el depósito con el retiro de PayPal", () => {
    expect(plan([deposit("a")], { withdrawals })).toEqual([
      { type: "import", movementId: "a", category: "ingreso" },
    ]);
  });
  it("un retiro solo explica un depósito", () => {
    expect(
      plan([deposit("a", { status: "imported" }), deposit("b")], {
        withdrawals,
      }),
    ).toEqual([]);
  });
  it("un depósito desconocido queda pendiente", () => {
    expect(plan([deposit("a")])).toEqual([]);
  });
});

describe("recurrentes", () => {
  it("confirma una vez por mes", () => {
    const d = plan([move("a"), move("b", { occurredAt: at(60) })], {
      recurring: [recurring],
    });
    expect(d).toEqual([
      {
        type: "recurring",
        movementId: "a",
        recurringId: "r",
        month: "2026-10",
      },
    ]);
    expect(
      plan([move("a")], {
        recurring: [recurring],
        settled: new Set(["r:2026-10"]),
      }),
    ).toEqual([]);
  });
  it("respeta vigencia y valores muy distintos", () => {
    expect(
      plan([move("a")], {
        recurring: [{ ...recurring, endMonth: "2026-09" }],
      }),
    ).toEqual([]);
    expect(
      plan([move("a", { amount: 500_000 })], { recurring: [recurring] }),
    ).toEqual([]);
  });
  it("compara palabras completas y sin tildes", () => {
    expect(matchesText("Compañía NU de crédito", "nu")).toBe(true);
    expect(matchesText("NUTRESA", "nu")).toBe(false);
    expect(matchesText("Energía Ejemplo", "energia")).toBe(true);
    expect(matchesText("X", null)).toBe(false);
  });
});

describe("transacciones a mano y reglas", () => {
  it("verifica la escrita a mano en vez de duplicarla", () => {
    expect(
      plan([move("a"), move("b", { occurredAt: at(5) })], {
        manual: [{ id: "t", amount: 100_000, date: at(-300), income: false }],
      }),
    ).toEqual([{ type: "manual", movementId: "a", transactionId: "t" }]);
  });
  it("no confunde un ingreso con un gasto", () => {
    expect(
      plan([move("a")], {
        manual: [{ id: "t", amount: 100_000, date: at(0), income: true }],
      }),
    ).toEqual([]);
  });
  it("aplica reglas solo a comercios identificables", () => {
    const rules = new Map([
      ["TIENDA", "mercado"],
      ["APP DAVIVIENDA", "x"],
    ]);
    expect(
      plan([move("a"), move("b", { merchant: "App Davivienda" })], { rules }),
    ).toEqual([{ type: "import", movementId: "a", category: "mercado" }]);
  });
});
