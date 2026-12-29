import { linesFromItems, parseCsv, type TextItem } from "./rows";

/**
 * Lee el archivo en el dispositivo, sin enviarlo. La contraseña de un PDF
 * nunca sale de aquí.
 */
export type FileContent =
  | { type: "tables"; sheets: { name: string; table: string[][] }[] }
  | { type: "lines"; lines: string[] }
  /** Foto de una factura, reducida para guardarla. */
  | { type: "image"; jpeg: Blob };

export class FileError extends Error {}
/** El PDF pide contraseña, o la que se escribió no abre. */
export class PasswordError extends Error {
  constructor(readonly wrong: boolean) {
    super("password");
  }
}

const MAX_BYTES = 15 * 1024 * 1024;

const cellText = (value: unknown) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date)
    return Number.isNaN(value.getTime())
      ? ""
      : value.toISOString().slice(0, 10);
  // Con 3 decimales el punto parecería separador de miles
  if (typeof value === "number")
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return String(value).trim();
};

export async function readFile(
  file: File,
  password?: string,
): Promise<FileContent> {
  if (file.size > MAX_BYTES)
    throw new FileError("El archivo pesa más de 15 MB.");
  if (!file.size) throw new FileError("El archivo está vacío.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);

  // El contenido manda: muchos bancos ponen .xls a archivos que son texto
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (head.includes("%PDF-")) return readPdf(bytes, password);
  if (starts(0x50, 0x4b)) return readXlsx(file);
  if (starts(0xd0, 0xcf, 0x11, 0xe0))
    throw new FileError(
      "Es un Excel antiguo o con contraseña. Ábrelo, guárdalo como .xlsx sin contraseña y súbelo de nuevo.",
    );
  if (/^(\xff\xd8|\x89PNG)/.test(head) || file.type.startsWith("image/"))
    return readImage(file);
  return readText(decode(bytes));
}

function decode(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function readText(text: string): FileContent {
  if (text.includes("\u0000"))
    throw new FileError("No reconozco este archivo.");
  if (/<table[\s>]/i.test(text)) {
    const page = new DOMParser().parseFromString(text, "text/html");
    return {
      type: "tables",
      sheets: Array.from(page.querySelectorAll("table"), (table, i) => ({
        name: `Tabla ${i + 1}`,
        table: Array.from(table.rows, (row) =>
          Array.from(row.cells, (c) => (c.textContent ?? "").trim()),
        ),
      })).filter((s) => s.table.length),
    };
  }
  return {
    type: "tables",
    sheets: [{ name: "Archivo", table: parseCsv(text) }],
  };
}

async function readImage(file: File): Promise<FileContent> {
  try {
    const image = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Volver a dibujarla también quita la ubicación que guardan los celulares
    const jpeg = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/jpeg", 0.8),
    );
    if (!jpeg) throw new Error("jpeg");
    return { type: "image", jpeg };
  } catch {
    throw new FileError("No se pudo abrir la foto. Prueba con JPG o PNG.");
  }
}

async function readXlsx(file: File): Promise<FileContent> {
  const { default: readExcel } = await import("read-excel-file/browser");
  try {
    const sheets = await readExcel(file);
    return {
      type: "tables",
      sheets: sheets
        .map(({ sheet, data }) => ({
          name: sheet,
          table: data
            .map((row) => row.map(cellText))
            .filter((row) => row.some(Boolean)),
        }))
        .filter((s) => s.table.length),
    };
  } catch {
    throw new FileError(
      "No se pudo abrir el Excel. Guárdalo otra vez como .xlsx.",
    );
  }
}

async function readPdf(
  bytes: Uint8Array,
  password?: string,
): Promise<FileContent> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";
  const task = pdfjs.getDocument({
    data: bytes,
    password,
    isEvalSupported: false,
  });
  try {
    const pdf = await task.promise;
    const lines: string[] = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 100); i++) {
      const page = await pdf.getPage(i);
      const { items } = await page.getTextContent();
      lines.push(
        ...linesFromItems(
          items.flatMap((item): TextItem[] =>
            "str" in item
              ? [
                  {
                    text: item.str,
                    x: item.transform[4],
                    y: item.transform[5],
                    width: item.width,
                  },
                ]
              : [],
          ),
        ),
      );
    }
    if (lines.join("").length < 40)
      throw new FileError(
        "Este PDF es una imagen escaneada, no tiene texto. Si es un extracto, descarga el digital desde tu banco. Si es una factura, sube una foto.",
      );
    return { type: "lines", lines };
  } catch (e) {
    if (e instanceof FileError) throw e;
    if (e instanceof Error && e.name === "PasswordException")
      throw new PasswordError(!!password);
    throw new FileError("No se pudo abrir el PDF.");
  } finally {
    await task.destroy();
  }
}
