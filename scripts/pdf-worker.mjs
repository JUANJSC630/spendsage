// El lector de PDF corre en un hilo aparte del navegador y necesita su archivo
import { copyFileSync } from "node:fs";

copyFileSync(
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  "public/pdf.worker.min.js",
);
