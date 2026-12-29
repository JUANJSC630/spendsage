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
    categories: new Set(["servicios_publicos", "efectivo_retirado"]),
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
  dayOfMonth: 15,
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
  it("une una transferencia sin nombre solo si no hay dudas", () => {
    const rent = { ...recurring, id: "rent", amount: 100_000, matchText: null };
    const nameless = { merchant: "App Davivienda" };
    expect(plan([move("a", nameless)], { recurring: [rent] })).toMatchObject([
      { type: "recurring", recurringId: "rent" },
    ]);
    const doubtful: [MovementRow[], (typeof rent)[]][] = [
      [[move("a", { ...nameless, amount: 99_000 })], [rent]],
      [[move("a", nameless)], [{ ...rent, dayOfMonth: 28 }]],
      [[move("a", nameless)], [rent, { ...rent, id: "other" }]],
      [
        [move("a", nameless), move("b", { ...nameless, occurredAt: at(90) })],
        [rent],
      ],
      [[move("a", { merchant: "", kind: "Retiro" })], [rent]],
      [[move("a")], [rent]],
    ];
    for (const [movements, items] of doubtful)
      expect(
        plan(movements, { recurring: items }).filter(
          (d) => d.type === "recurring",
        ),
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
  it("reconoce empresas conocidas sin pasar por encima de la persona", () => {
    const energy = move("a", { merchant: "PSE CELSIA COLOMBIA S.A." });
    expect(plan([energy])).toMatchObject([{ category: "servicios_publicos" }]);
    expect(
      plan([energy], {
        rules: new Map([["PSE CELSIA COLOMBIA S A", "hogar"]]),
      }),
    ).toMatchObject([{ category: "hogar" }]);
    expect(plan([move("a", { merchant: "NETFLIX" })])).toEqual([]);
    expect(plan([move("a", { merchant: "", kind: "Retiro" })])).toMatchObject([
      { category: "efectivo_retirado" },
    ]);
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

describe("archivos y correos se complementan", () => {
  const day = 24 * 60;
  const row = (id: string, o: Partial<MovementRow> = {}) =>
    move(id, { fileId: "f1", fileKind: "bank", ...o });

  it("la fila del extracto que ya llegó por correo no se suma", () => {
    expect(
      plan([
        move("mail", { status: "imported" }),
        row("file", { occurredAt: at(day) }),
      ]),
    ).toEqual([{ type: "copy", movementId: "file", withId: "mail" }]);
  });
  it("si el archivo llegó primero, el correo no se suma", () => {
    expect(plan([row("file", { status: "imported" }), move("mail")])).toEqual([
      { type: "copy", movementId: "mail", withId: "file" },
    ]);
  });
  it("dos compras iguales y un solo correo: queda una compra nueva", () => {
    const decisions = plan([
      move("mail", { status: "imported" }),
      row("a"),
      row("b"),
    ]);
    expect(decisions.filter((d) => d.type === "copy")).toHaveLength(1);
  });
  it("no une bancos distintos, sentidos distintos ni fechas lejanas", () => {
    for (const other of [
      { source: "nequi" },
      { direction: "in" as const },
      { occurredAt: at(5 * day) },
    ])
      expect(
        plan([move("mail", { status: "imported", ...other }), row("file")]),
      ).toEqual([]);
  });
  it("dos filas del mismo archivo nunca son copia", () =>
    expect(plan([row("a", { status: "imported" }), row("b")])).toEqual([]));
  it("mi lista se une con cualquier banco", () =>
    expect(
      plan([
        move("mail", { status: "imported" }),
        row("mine", { fileKind: "list", source: "lista" }),
      ]),
    ).toMatchObject([{ type: "copy", movementId: "mine" }]));
  it("el pago de la tarjeta no se cuenta además de las compras", () => {
    expect(
      plan([
        move("bank", { status: "imported", occurredAt: at(day) }),
        row("pay", { fileKind: "card", source: "nu", direction: "in" }),
      ]),
    ).toEqual([{ type: "cardPayment", movementId: "bank", withId: "pay" }]);
    // Lo escrito a mano no se toca
    expect(
      plan([
        move("bank", { status: "imported", typed: true }),
        row("pay", { fileKind: "card", source: "nu", direction: "in" }),
      ]),
    ).toEqual([{ type: "transfer", movementId: "pay" }]);
  });
  it("usa la categoría del archivo si existe", () => {
    expect(plan([row("a", { category: "servicios_publicos" })])).toMatchObject([
      { type: "import", category: "servicios_publicos" },
    ]);
    expect(plan([row("a", { category: "otra" })])).toEqual([]);
  });
  it("la lista le da nombre y categoría al banco", () => {
    const mine = {
      fileKind: "list",
      source: "lista",
      merchant: "Arriendo",
      category: "servicios_publicos",
    };
    const nameless = { merchant: "App Davivienda", kind: "Descuento" };
    expect(plan([move("bank", nameless), row("mine", mine)])).toEqual([
      { type: "copy", movementId: "mine", withId: "bank" },
      { type: "import", movementId: "bank", category: "servicios_publicos" },
    ]);
    // La lista llegó antes: el banco la reemplaza
    expect(
      plan([
        move("bank", nameless),
        row("mine", { ...mine, status: "imported" }),
      ]),
    ).toEqual([{ type: "copy", movementId: "mine", withId: "bank" }]);
  });
  it("el nombre de la lista sirve para reconocer un recurrente", () =>
    expect(
      plan(
        [
          move("bank", { merchant: "App Davivienda" }),
          row("mine", {
            fileKind: "list",
            source: "lista",
            merchant: "Tienda",
          }),
        ],
        { recurring: [recurring] },
      ),
    ).toMatchObject([
      { type: "copy" },
      { type: "recurring", movementId: "bank" },
    ]));
});
