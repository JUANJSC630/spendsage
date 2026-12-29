import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import type { DebtView } from "@/lib/advisor/debts";
import type { Diagnosis } from "@/lib/advisor/diagnose";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const key = ["advisor"] as const;

export function useAdvisor() {
  const { isSignedIn } = useAuth();
  return useQuery<{ diagnosis: Diagnosis; debts: DebtView[] }>({
    queryKey: key,
    queryFn: async () => {
      const res = await fetch("/api/advisor");
      if (!res.ok) throw new Error("Failed to fetch diagnosis");
      return res.json();
    },
    enabled: !!isSignedIn,
  });
}

export function useCloseDebt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/debts/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to close debt");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useAskAdvisor() {
  return useMutation({
    mutationFn: async (messages: ChatMessage[]): Promise<string> => {
      const res = await fetch("/api/advisor/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages }),
      });
      if (res.status === 429)
        throw new Error("Llegaste al límite de preguntas de hoy.");
      if (!res.ok)
        throw new Error("El asesor no pudo responder. Intenta de nuevo.");
      return ((await res.json()) as { reply: string }).reply;
    },
  });
}
