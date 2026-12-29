import { describe, expect, it } from "vitest";
import { findSimilar } from "@/lib/ingest/similar";
import { extractReceipt } from "@/lib/receipts/extract";
import { matchReceipt } from "@/lib/receipts/match";
import { readReceipt } from "@/lib/receipts/read";
import { detectBank } from "@/lib/imports/banks";
import { extractWithAI, verifyRows } from "@/lib/imports/extract";
import { guessFile, parseFile } from "@/lib/imports/parse-file";
import {
  linesFromItems,
  maskNumbers,
  numberCopies,
  parseCsv,
  splitText,
} from "@/lib/imports/rows";
import { findAmounts, readAmount, readDate } from "@/lib/imports/values";

// Todos los datos son inventados
const table = (text: string) => ({
  type: "tables" as const,
  sheets: [{ name: "Hoja", table: parseCsv(text) }],
});
const short = (rows: { day: string; amount: number; direction: string }[]) =>
  rows.map((r) => `${r.day} ${r.direction} ${r.amount}`);

describe("valores y fechas", () => {
  it.each([
    ["$ 1.234.567,89", 1234567.89],
    ["1,234,567.89", 1234567.89],
    ["50.000", 50000],
    ["50,000", 50000],
    ["1.234.567", 1234567],
    ["1234,5", 1234.5],
    ["-$ 12.300", -12300],
    ["$ -12.300", -12300],
    ["12.300-", -12300],
    ["(12.300,00)", -12300],
    ["12.300+", 12300],
    ["COP 7.000", 7000],
  ])("lee %s", (text, value) => expect(readAmount(text)).toBe(value));
  it.each(["", "abc", "12 cuotas", "10/12"])("no inventa: %s", (text) =>
    expect(readAmount(text)).toBeNull(),
  );
  it.each([
    ["15/10/2026", "2026-10-15"],
    ["2026-10-15", "2026-10-15"],
    ["2026/10/15 08:30:00", "2026-10-15"],
    ["15-10-26", "2026-10-15"],
    ["15 oct 2026", "2026-10-15"],
    ["15 de octubre de 2026", "2026-10-15"],
    ["15-Oct", "2026-10-15"],
    ["15 OCT", "2026-10-15"],
    ["20261015", "2026-10-15"],
    ["15 10", "2026-10-15"],
    ["15 10 45 TIENDA", "2026-10-15"],
    ["15 OCT 45 TIENDA", "2026-10-15"],
  ])("lee la fecha %s", (text, day) =>
    expect(readDate(text, { year: 2026, lastMonth: 11 })?.day).toBe(day),
  );
  it("un movimiento de diciembre en un corte de enero es del año anterior", () =>
    expect(readDate("28 DIC", { year: 2027, lastMonth: 1 })?.day).toBe(
      "2026-12-28",
    ));
  it("rechaza fechas que no existen", () =>
    expect(readDate("31/02/2026", { year: 2026 })).toBeNull());
  it("el valor después de una fecha corta no es el año", () =>
    expect(readDate("15 OCT 50.000", { year: 2026 })).toEqual({
      day: "2026-10-15",
      rest: "50.000",
    }));
  it("encuentra solo el dinero de una línea", () =>
    expect(
      findAmounts("Compra 3 de 12 TIENDA 45 $ 50.000,00 1.200.000").map(
        (a) => a.value,
      ),
    ).toEqual([50000, 1200000]));
});

describe("hojas de cálculo y CSV", () => {
  it("extracto con débito, crédito y saldo que cuadra", () => {
    const r = parseFile(
      table(
        "Banco Ejemplo;;;;\nFecha;Descripción;Débito;Crédito;Saldo\n01/10/2026;Compra TIENDA;10.000;;90.000\n02/10/2026;Consignación;;50.000;140.000\n03/10/2026;Retiro cajero;40.000;;100.000\n04/10/2026;Compra OTRA;5.000;;95.000",
      ),
      { kind: "bank" },
    );
    expect(short(r.rows)).toEqual([
      "2026-10-01 out 10000",
      "2026-10-02 in 50000",
      "2026-10-03 out 40000",
      "2026-10-04 out 5000",
    ]);
    expect(r.balanced).toBe(true);
  });
  it("avisa cuando los saldos no cuadran", () =>
    expect(
      parseFile(
        table(
          "Fecha;Detalle;Valor;Saldo\n01/10/2026;A;-10;90\n02/10/2026;B;-10;70\n03/10/2026;C;-10;50",
        ),
        { kind: "bank" },
      ).balanced,
    ).toBe(false));
  it("usa el signo cuando lo hay", () =>
    expect(
      short(
        parseFile(
          table(
            'Fecha,Concepto,Valor\n01/10/2026,Tienda,"-10,000.00"\n02/10/2026,Pago recibido,"20,000.00"',
          ),
          { kind: "bank" },
        ).rows,
      ),
    ).toEqual(["2026-10-01 out 10000", "2026-10-02 in 20000"]));
  it("en una tarjeta lo negativo es un pago", () =>
    expect(
      short(
        parseFile(
          table(
            "Fecha;Comercio;Valor\n01/10/2026;TIENDA;10.000\n02/10/2026;Pago;-10.000",
          ),
          { kind: "card" },
        ).rows,
      ),
    ).toEqual(["2026-10-01 out 10000", "2026-10-02 in 10000"]));
  it("lista propia con categoría, sin sumar el total", () => {
    const r = parseFile(
      table(
        "Fecha\tGasto\tValor\tCategoría\n1/10/2026\tArriendo\t800.000\tVivienda\n2/10/2026\tAlmuerzo\t20.000\t\n\tTotal\t820.000\t",
      ),
      { kind: "list" },
    );
    expect(r.rows).toMatchObject([
      { description: "Arriendo", amount: 800000, category: "Vivienda" },
      { description: "Almuerzo", amount: 20000, direction: "out" },
    ]);
    expect(r.unread).toEqual([]);
  });
  it("lista sin fechas usa el día elegido y se salta el total", () => {
    const r = parseFile(
      table("Concepto;Valor\nArriendo;800.000\nLuz;90.000\nTotal;890.000"),
      { kind: "list", defaultDay: "2026-10-05" },
    );
    expect(r.hasDates).toBe(false);
    expect(short(r.rows)).toEqual([
      "2026-10-05 out 800000",
      "2026-10-05 out 90000",
    ]);
  });
  it("sin títulos deduce las columnas", () =>
    expect(
      parseFile(
        table(
          "01/10/2026;Almuerzo;20.000\n02/10/2026;Taxi;15.000\n03/10/2026;Pan;5.000",
        ),
        { kind: "list" },
      ).rows,
    ).toHaveLength(3));
  it("reconoce fechas con el mes primero", () =>
    expect(
      parseFile(
        table("Date,Description,Amount\n10/05/2026,A,-10\n10/25/2026,B,-20"),
        { kind: "bank" },
      ).rows.map((r) => r.day),
    ).toEqual(["2026-10-05", "2026-10-25"]));
  it("respeta comillas y separadores dentro del CSV", () =>
    expect(parseCsv('a,b\n"x, ""y""",2')).toEqual([
      ["a", "b"],
      ['x, "y"', "2"],
    ]));
  it("muestra la fila que no pudo leer", () =>
    expect(
      parseFile(table("Fecha;Detalle;Valor\nayer;Cosa;10.000"), {
        kind: "list",
      }).unread,
    ).toEqual(["ayer Cosa 10.000"]));
});

describe("extractos en PDF", () => {
  const lines = (text: string) => ({
    type: "lines" as const,
    lines: text.split("\n"),
  });
  it("corrige el sentido con el saldo", () => {
    const r = parseFile(
      lines(
        "EXTRACTO octubre 2026\n01 10 Compra TIENDA $ 10.000,00 $ 90.000,00\n02 10 Movimiento raro $ 50.000,00 $ 140.000,00\n03 10 Retiro cajero $ 40.000,00 $ 100.000,00\nTotal $ 100.000,00",
      ),
      { kind: "bank" },
    );
    expect(short(r.rows)).toEqual([
      "2026-10-01 out 10000",
      "2026-10-02 in 50000",
      "2026-10-03 out 40000",
    ]);
    expect(r.balanced).toBe(true);
  });
  it("tarjeta: compras, cuotas y pago", () => {
    const r = parseFile(
      lines(
        "Corte 30/10/2026\n05 OCT 06 OCT TIENDA EJEMPLO 1 de 12 $120.000,00 $10.000,00 $110.000,00\n10 OCT Gracias por tu pago $80.000,00",
      ),
      { kind: "card" },
    );
    expect(short(r.rows)).toEqual([
      "2026-10-05 out 120000",
      "2026-10-10 in 80000",
    ]);
  });
  it("arma las líneas aunque el PDF venga en pedazos", () =>
    expect(
      linesFromItems([
        { text: "$ 50.000", x: 300, y: 699, width: 40 },
        { text: "01/10/2026", x: 10, y: 700, width: 50 },
        { text: "Tien", x: 80, y: 700, width: 20 },
        { text: "da", x: 100, y: 700, width: 10 },
        { text: "Otra", x: 10, y: 680, width: 20 },
      ]),
    ).toEqual(["01/10/2026 Tienda $ 50.000", "Otra"]));
});

describe("reconocer el archivo", () => {
  it("banco y tipo", () => {
    expect(detectBank("Extracto DAVIVIENDA\ncompra NEQUI")).toBe("davivienda");
    expect(
      guessFile(table("Nu Colombia\nPago mínimo;1"), "x.csv"),
    ).toMatchObject({ bank: "nu", kind: "card" });
    // Sin banco reconocible, la persona lo elige
    expect(guessFile(table("Fecha;Saldo"), "extracto.csv")).toMatchObject({
      bank: "",
      kind: "bank",
    });
    expect(guessFile(table("Fecha;Gasto;Valor"), "gastos.csv").kind).toBe(
      "list",
    );
  });
  it("numera las filas idénticas", () => {
    const row = {
      day: "2026-10-01",
      description: "Bus",
      amount: 3000,
      direction: "out" as const,
      category: null,
    };
    expect(
      numberCopies([row, row, { ...row, amount: 1 }]).map((r) => r.copy),
    ).toEqual([0, 1, 0]);
  });
});

describe("lectura con IA", () => {
  const source = "05 oct Tienda 45.000\nTotal 90.000";
  const row = {
    fecha: "2026-10-05",
    descripcion: "Tienda",
    valor: "45.000",
    sentido: "sale",
  };
  it("descarta valores que no están en el texto", () => {
    const r = verifyRows(
      {
        movimientos: [
          row,
          { ...row, valor: "46.000" },
          { ...row, fecha: "2026-02-31" },
        ],
      },
      source,
    );
    expect(r.rows).toMatchObject([{ amount: 45000, direction: "out" }]);
    expect(r.rejected).toBe(2);
  });
  it("una respuesta cortada es un error, no una lista a medias", async () => {
    await expect(
      extractWithAI(source, false, async () => ({
        stop_reason: "max_tokens",
        content: [],
      })),
    ).rejects.toThrow("incompleta");
  });
  it("tapa cuentas y tarjetas, no valores ni fechas", () => {
    expect(
      maskNumbers(
        "Cta 1234567890 tarjeta 1111 2222 3333 4444 20261015 1.234.567,00 $ 50.000",
      ),
    ).toBe("Cta #### tarjeta #### 20261015 1.234.567,00 $ 50.000");
  });
  it("divide sin cortar líneas", () =>
    expect(splitText(["aaaa", "bbbb", "cc"], 9)).toEqual(["aaaa\nbbbb", "cc"]));
});

describe("facturas", () => {
  it("lee total, fecha y comercio sin confundir subtotal ni vencimiento", () =>
    expect(
      readReceipt(
        [
          "FACTURA ELECTRÓNICA FE-1020",
          "Tienda Ejemplo SAS",
          "NIT 900000000-1",
          "Fecha de vencimiento: 30/11/2026",
          "Fecha de emisión: 05/10/2026",
          "Subtotal $ 42.017",
          "Total IVA $ 7.983",
          "TOTAL A PAGAR",
          "$ 50.000",
        ],
        2026,
      ),
    ).toEqual({
      store: "Tienda Ejemplo SAS",
      amount: 50000,
      day: "2026-10-05",
    }));
  it("lo que no está queda vacío", () =>
    expect(readReceipt(["Gracias por su compra", "Ref 10-20"], 2026)).toEqual({
      store: "Gracias por su compra",
      amount: null,
      day: null,
    }));
  it("la IA puede dejar datos vacíos", async () =>
    expect(
      await extractReceipt({ text: "x" }, async () => ({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "t",
            name: "guardar_factura",
            input: { comercio: "Tienda", valor: "$ 12.500", fecha: "" },
          } as never,
        ],
      })),
    ).toEqual({ store: "Tienda", amount: 12500, day: null }));

  const paidAt = new Date("2026-10-05T17:00:00Z");
  const receipt = {
    amount: 50000,
    paidAt,
    movementId: null,
    transactionId: null,
    unlinked: false,
  };
  const pay = (id: string, amount = 50000, days = 0) => ({
    type: "movement" as const,
    id,
    description: id,
    amount,
    date: new Date(paidAt.getTime() + days * 86_400_000),
  });
  it("enlaza sola con un único pago exacto y pregunta si hay duda", () => {
    expect(matchReceipt(receipt, [pay("a", 50000, 2)]).link?.id).toBe("a");
    expect(matchReceipt(receipt, [pay("a"), pay("b")])).toMatchObject({
      link: null,
      options: [{ id: "a" }, { id: "b" }],
    });
    expect(matchReceipt(receipt, [pay("a", 50350)])).toMatchObject({
      link: null,
      options: [{ id: "a" }],
    });
    expect(matchReceipt(receipt, [pay("a", 90000)]).options).toEqual([]);
  });
  it("respeta lo que eligió la persona", () => {
    expect(
      matchReceipt({ ...receipt, movementId: "b" }, [pay("a"), pay("b", 1)])
        .link?.id,
    ).toBe("b");
    expect(
      matchReceipt({ ...receipt, unlinked: true }, [pay("a")]).link,
    ).toBeNull();
  });
});

describe("parecidos", () => {
  const entry = (id: string, amount: number, day = 5, o = {}) => ({
    id,
    description: "",
    amount,
    date: new Date(Date.UTC(2026, 9, day, 17)),
    direction: "out" as const,
    notSame: [] as string[],
    ...o,
  });
  const ids = (r: ReturnType<typeof findSimilar>) =>
    r.map((p) => `${p.own.id}-${p.bank.id}`);
  it("propone valores cercanos, uno a uno y el mejor primero", () =>
    expect(
      ids(
        findSimilar(
          [entry("b1", 50350), entry("b2", 51500)],
          [entry("o1", 50000), entry("o2", 51000)],
        ),
      ),
    ).toEqual(["o1-b1", "o2-b2"]));
  it("con el mismo nombre acepta más diferencia", () => {
    expect(ids(findSimilar([entry("b", 60000)], [entry("o", 50000)]))).toEqual(
      [],
    );
    const named = { description: "Mercado EJEMPLO" };
    expect(
      ids(
        findSimilar(
          [entry("b", 60000, 5, named)],
          [entry("o", 50000, 6, { description: "ejemplo" })],
        ),
      ),
    ).toEqual(["o-b"]);
  });
  it("no insiste con lo descartado ni mezcla entradas con salidas", () => {
    expect(
      findSimilar(
        [entry("b", 50350, 5, { notSame: ["o"] })],
        [entry("o", 50000)],
      ),
    ).toEqual([]);
    expect(
      findSimilar(
        [entry("b", 50350, 5, { direction: "in" })],
        [entry("o", 50000)],
      ),
    ).toEqual([]);
  });
});
