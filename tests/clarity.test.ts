import { describe, expect, it } from "vitest";
import { findDuplicates, type Entry } from "@/lib/clarity/duplicates";
import { identifyWithAI } from "@/lib/clarity/identify";
import { suggestCategories, type Known } from "@/lib/clarity/suggest";

// Todos los datos son inventados
const entry = (id: string, o: Partial<Entry> = {}): Entry => ({
  id,
  origin: "bank",
  source: "davivienda",
  fileId: null,
  description: "",
  named: false,
  category: null,
  amount: 50000,
  date: new Date("2026-10-05T17:00:00Z"),
  direction: "out",
  notSame: [],
  ...o,
});
const later = (days: number) => ({
  date: new Date(Date.parse("2026-10-05T17:00:00Z") + days * 86_400_000),
});
const typed = { origin: "typed" as const, source: "" };
const pairs = (...entries: Entry[]) =>
  findDuplicates(entries).map((p) => `${p.kind} ${p.keep.id}-${p.other.id}`);

describe("posibles repetidos", () => {
  it("banco contra lo anotado: el banco se queda", () => {
    expect(pairs(entry("t", typed), entry("b", { amount: 50350 }))).toEqual([
      "same b-t",
    ]);
    expect(pairs(entry("t", typed), entry("b", { amount: 60000 }))).toEqual([]);
    const named = { description: "Mercado EJEMPLO" };
    expect(
      pairs(
        entry("t", { ...typed, description: "ejemplo" }),
        entry("b", { ...named, amount: 60000 }),
      ),
    ).toEqual(["same b-t"]);
  });
  it("uno a uno, el más parecido primero", () =>
    expect(
      pairs(
        entry("b1", { amount: 50350 }),
        entry("b2", { amount: 51500 }),
        entry("t1", typed),
        entry("t2", { ...typed, amount: 51000 }),
      ).sort(),
    ).toEqual(["same b1-t1", "same b2-t2"]));
  it("dos anotados necesitan más que el mismo valor", () => {
    expect(pairs(entry("a", typed), entry("b", typed))).toEqual([]);
    const cat = { ...typed, category: "mercado" };
    expect(pairs(entry("a", cat), entry("b", cat))).toHaveLength(1);
  });
  it("transferencias iguales de un mismo banco no son sospechosas", () =>
    expect(pairs(entry("a"), entry("b", later(0.5)))).toEqual([]));
  it("mismo comercio y valor el mismo día: cobro doble, no repetido", () => {
    const shop = { named: true, description: "ALMACEN EJEMPLO" };
    expect(
      pairs(entry("a", shop), entry("b", { ...shop, ...later(0.2) })),
    ).toEqual(["charge a-b"]);
    expect(
      pairs(
        entry("a", { ...shop, fileId: "f" }),
        entry("b", { ...shop, fileId: "f" }),
      ),
    ).toEqual([]);
  });
  it("entre bancos: traslado, o el mismo aviso en la misma hora", () => {
    const nequi = { source: "nequi" };
    expect(
      pairs(entry("a"), entry("b", { ...nequi, direction: "in" })),
    ).toEqual(["transfer a-b"]);
    expect(pairs(entry("a"), entry("b", nequi))).toEqual(["same a-b"]);
    expect(pairs(entry("a"), entry("b", { ...nequi, ...later(0.5) }))).toEqual(
      [],
    );
  });
  it("respeta el no, sin importar quién lo guardó", () => {
    expect(pairs(entry("t", typed), entry("b", { notSame: ["t"] }))).toEqual(
      [],
    );
    expect(pairs(entry("t", { ...typed, notSame: ["b"] }), entry("b"))).toEqual(
      [],
    );
  });
});

describe("propuestas de categoría", () => {
  const move = (id: string, o: Partial<Known> = {}): Known => ({
    id,
    direction: "out",
    amount: 100000,
    kind: "Descuento Transferencia",
    merchant: "",
    category: null,
    date: new Date("2026-10-05T17:00:00Z"),
    ...o,
  });
  it("reconoce el sueldo por su valor", () => {
    const pay = move("m", {
      direction: "in",
      kind: "Abono Transferencia ACH",
      amount: 1_300_000,
    });
    const salary = { category: "ingreso", expected: () => 1_350_000 };
    expect(suggestCategories([pay], [], salary)).toMatchObject([
      { movementId: "m", category: "ingreso" },
    ]);
    expect(
      suggestCategories([{ ...pay, amount: 2_000_000 }], [], salary),
    ).toEqual([]);
  });
  it("un valor poco común identifica, uno redondo no", () => {
    const past = move("h", { merchant: "TELCO", category: "internet" });
    expect(
      suggestCategories(
        [move("m", { amount: 53217, merchant: "PASARELA X" })],
        [{ ...past, amount: 53217 }],
        null,
      ),
    ).toMatchObject([{ category: "internet" }]);
    expect(suggestCategories([move("m")], [past], null)).toEqual([]);
  });
  it("aprende transferencias iguales solo si siempre fueron lo mismo", () => {
    const past = (id: string, category: string) => move(id, { category });
    expect(
      suggestCategories([move("m")], [past("a", "x"), past("b", "x")], null),
    ).toMatchObject([{ category: "x" }]);
    expect(
      suggestCategories([move("m")], [past("a", "x"), past("b", "y")], null),
    ).toEqual([]);
  });
  it("de la IA solo pasa lo que existe y tiene sentido", async () => {
    const group = {
      ids: ["1", "2"],
      name: "X",
      kind: "Compra",
      direction: "out",
      amounts: [1],
    };
    const say = (numero: number, categoria: string) => ({
      numero,
      categoria,
      razon: "r",
    });
    const result = await identifyWithAI(
      [group, { ...group, ids: ["3"] }],
      [
        { slug: "mercado", name: "Mercado", type: "expense" },
        { slug: "sueldo", name: "Sueldo", type: "income" },
      ],
      [],
      async () => ({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "t",
            name: "proponer_categorias",
            input: {
              propuestas: [
                say(0, "mercado"),
                say(0, "mercado"),
                say(1, "sueldo"),
                say(1, "inventada"),
                say(9, "mercado"),
              ],
            },
          } as never,
        ],
      }),
    );
    expect(result.map((r) => r.movementId)).toEqual(["1", "2"]);
  });
  it("tapa números de cuenta en las notas antes de enviarlas", async () => {
    let sent = "";
    await identifyWithAI(
      [
        {
          ids: ["1"],
          name: "X",
          kind: "Compra",
          direction: "out",
          amounts: [1],
        },
      ],
      [],
      ["Le pago el arriendo a la cuenta 12345678901"],
      async (params) => {
        sent = JSON.stringify(params.messages);
        return {
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              id: "t",
              name: "proponer_categorias",
              input: { propuestas: [] },
            } as never,
          ],
        };
      },
    );
    expect(sent).toContain("Le pago el arriendo a la cuenta ####");
    expect(sent).not.toContain("12345678901");
  });
});
