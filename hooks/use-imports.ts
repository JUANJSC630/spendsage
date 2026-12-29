import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import type { FileKind } from "@/lib/imports/parse-file";
import {
  maskNumbers,
  numberCopies,
  splitText,
  type ImportRow,
} from "@/lib/imports/rows";

export interface FileImport {
  id: string;
  name: string;
  kind: FileKind;
  bank: string;
  createdAt: string;
  from: string | null;
  to: string | null;
  pending: number;
  done: number;
  known: number;
}

export type PreviewRow = ImportRow & { skip: boolean };

const importKeys = { all: ["imports"] as const };
const CHUNK = 200;

const post = (url: string, body: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export function useImports() {
  const { isSignedIn } = useAuth();
  return useQuery<FileImport[]>({
    queryKey: importKeys.all,
    queryFn: async () => {
      const res = await fetch("/api/imports");
      if (!res.ok) throw new Error("Failed to fetch imports");
      return res.json();
    },
    enabled: !!isSignedIn,
  });
}

export function useSaveImport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      rows,
      ...file
    }: {
      name: string;
      kind: FileKind;
      bank: string;
      rows: PreviewRow[];
    }) => {
      // El número de copia cuenta todas las filas, también las excluidas
      const send = numberCopies(rows)
        .filter((r) => !r.skip)
        .map(({ skip: _skip, ...row }) => row);
      let importId: string | undefined;
      let saved = 0;
      let repeated = 0;
      for (let i = 0; i < send.length; i += CHUNK) {
        const res = await post("/api/imports", {
          ...file,
          importId,
          rows: send.slice(i, i + CHUNK),
        });
        if (!res.ok)
          throw new Error(
            saved
              ? `Se guardaron ${saved} de ${send.length}. Sube el archivo otra vez para completar, no se repetirá nada.`
              : "No se pudo guardar el archivo",
          );
        const part = (await res.json()) as {
          importId: string;
          saved: number;
          repeated: number;
        };
        importId = part.importId;
        saved += part.saved;
        repeated += part.repeated;
      }
      // Todo estaba ya guardado: no deja un archivo vacío en la lista
      if (!saved && importId)
        await fetch(`/api/imports/${importId}`, { method: "DELETE" });
      return { saved, repeated };
    },
    // Aunque falle a la mitad, lo guardado ya cambió todo lo demás
    onSettled: () => queryClient.invalidateQueries(),
  });
}

export function useUndoImport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/imports/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to undo import");
    },
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

/** Lee el texto con IA por partes. Los números largos se tapan antes. */
export function useExtractWithAI() {
  return useMutation({
    mutationFn: async ({ lines, card }: { lines: string[]; card: boolean }) => {
      const parts = splitText(lines.map(maskNumbers));
      if (parts.length > 20)
        throw new Error("El archivo es muy largo para leerlo con IA");
      const rows: ImportRow[] = [];
      let rejected = 0;
      for (const text of parts) {
        const res = await post("/api/imports/extract", { text, card });
        if (res.status === 429)
          throw new Error("Llegaste al límite de lecturas con IA de hoy");
        if (!res.ok) throw new Error("La IA no pudo leer el archivo");
        const part = (await res.json()) as {
          rows: ImportRow[];
          rejected: number;
        };
        rows.push(...part.rows);
        rejected += part.rejected;
      }
      return { rows, rejected };
    },
  });
}
