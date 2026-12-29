import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import type { FileContent } from "@/lib/imports/read-file";
import { maskNumbers } from "@/lib/imports/rows";
import type { ReceiptData } from "@/lib/receipts/read";

export interface ReceiptTarget {
  type: "movement" | "transaction";
  id: string;
  description: string;
  amount: number;
  date: string;
}

export interface Receipt {
  id: string;
  name: string;
  store: string;
  amount: number;
  paidAt: string;
  link: ReceiptTarget | null;
  options: ReceiptTarget[];
}

export const receiptKeys = { all: ["receipts"] as const };

export function useReceipts() {
  const { isSignedIn } = useAuth();
  return useQuery<Receipt[]>({
    queryKey: receiptKeys.all,
    queryFn: async () => {
      const res = await fetch("/api/receipts");
      if (!res.ok) throw new Error("Failed to fetch receipts");
      return res.json();
    },
    enabled: !!isSignedIn,
  });
}

const SAVE_ERRORS: Record<number, string> = {
  409: "Esta factura ya estaba guardada",
  413: "Pesa más de 4 MB. Sube una foto o un PDF más liviano.",
  507: "Llenaste el espacio para facturas. Quita algunas viejas.",
};

export function useSaveReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      file: Blob;
      name: string;
      store: string;
      amount: number;
      day: string;
    }): Promise<Receipt> => {
      const form = new FormData();
      form.set("file", input.file);
      form.set("name", input.name);
      form.set("store", input.store);
      form.set("amount", String(input.amount));
      form.set("day", input.day);
      const res = await fetch("/api/receipts", { method: "POST", body: form });
      if (!res.ok)
        throw new Error(
          SAVE_ERRORS[res.status] ?? "No se pudo guardar la factura",
        );
      return res.json();
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: receiptKeys.all }),
  });
}

export function useLinkReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      target,
    }: {
      id: string;
      target: Pick<ReceiptTarget, "type" | "id"> | null;
    }) => {
      const res = await fetch(`/api/receipts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target }),
      });
      if (!res.ok) throw new Error("Failed to link receipt");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: receiptKeys.all }),
  });
}

export function useDeleteReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/receipts/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete receipt");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: receiptKeys.all }),
  });
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export function useReadReceipt() {
  return useMutation({
    mutationFn: async (content: FileContent): Promise<ReceiptData> => {
      const body =
        content.type === "image"
          ? { image: await toBase64(content.jpeg) }
          : {
              text: (content.type === "lines"
                ? content.lines
                : content.sheets.flatMap((s) => s.table.map((r) => r.join(" ")))
              )
                .map(maskNumbers)
                .join("\n")
                .slice(0, 12_000),
            };
      const res = await fetch("/api/receipts/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 429)
        throw new Error("Llegaste al límite de lecturas con IA de hoy");
      if (!res.ok) throw new Error("La IA no pudo leer la factura");
      return res.json();
    },
  });
}
