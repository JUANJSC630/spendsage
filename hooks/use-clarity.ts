import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import type { MonthClarity } from "@/lib/clarity/load";
import type { Entry, PairKind } from "@/lib/clarity/duplicates";
import type { Suggestion } from "@/lib/clarity/suggest";

export interface PairEntry extends Pick<
  Entry,
  "id" | "origin" | "source" | "description" | "amount"
> {
  date: string;
}
export interface ClarityPair {
  kind: PairKind;
  reason: string;
  keep: PairEntry;
  other: PairEntry;
}
export interface Discarded {
  id: string;
  source: string;
  description: string;
  amount: number;
  date: string;
  kept: { source: string; description: string; date: string } | null;
}
interface ClarityResponse {
  months: MonthClarity[];
  pairs: ClarityPair[];
  suggestions: Suggestion[];
  discarded: Discarded[];
}

export type ClarityAnswer =
  | {
      action: "merge" | "transfer" | "different";
      keepId: string;
      otherId: string;
    }
  | { action: "restore"; id: string }
  | { action: "rename"; id: string; name: string };

/** Máximo que acepta el servidor por petición. */
const BATCH = 200;

export const clarityKeys = { all: ["clarity"] as const };

export function useClarity() {
  const { isSignedIn } = useAuth();
  return useQuery<ClarityResponse>({
    queryKey: clarityKeys.all,
    queryFn: async () => {
      const res = await fetch("/api/clarity");
      if (!res.ok) throw new Error("Failed to fetch clarity");
      return res.json();
    },
    enabled: !!isSignedIn,
  });
}

/** Una respuesta cambia totales, informes y presupuestos: se recarga todo. */
export function useAnswerClarity(onSaved?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (answer: ClarityAnswer) => {
      const res = await fetch("/api/clarity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(answer),
      });
      if (!res.ok) throw new Error("Failed to answer");
    },
    onSuccess: onSaved,
    onSettled: () => queryClient.invalidateQueries(),
  });
}

export function useClassifyMany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (items: Suggestion[]): Promise<{ saved: number }> => {
      let saved = 0;
      for (let i = 0; i < items.length; i += BATCH) {
        const res = await fetch("/api/movements/classify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: items
              .slice(i, i + BATCH)
              .map(({ movementId, category }) => ({ movementId, category })),
          }),
        });
        if (!res.ok)
          throw new Error(
            saved
              ? `Se clasificaron ${saved} de ${items.length}. Acepta el resto otra vez.`
              : "No se pudo guardar",
          );
        saved += ((await res.json()) as { saved: number }).saved;
      }
      return { saved };
    },
    onSettled: () => queryClient.invalidateQueries(),
  });
}

export function useIdentify() {
  return useMutation({
    mutationFn: async (): Promise<Suggestion[]> => {
      const res = await fetch("/api/movements/identify", { method: "POST" });
      if (res.status === 429)
        throw new Error("Llegaste al límite de lecturas con IA de hoy");
      if (!res.ok) throw new Error("La IA no pudo identificar los movimientos");
      return ((await res.json()) as { suggestions: Suggestion[] }).suggestions;
    },
  });
}
