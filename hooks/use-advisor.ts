import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { budgetKeys } from "./use-budgets";
import type { BudgetSuggestion } from "@/lib/advisor/budgets";
import type { RecurringSuggestion } from "@/lib/advisor/recurring";
import { useImportRecurring } from "./use-recurring-transactions";
import type { DebtView } from "@/lib/advisor/debts";
import { addMonths } from "@/lib/advisor/debts";
import { monthKey, today } from "@/lib/period";
import type { Diagnosis } from "@/lib/advisor/diagnose";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const key = ["advisor"] as const;

export function useAdvisor() {
  const { isSignedIn } = useAuth();
  return useQuery<{
    diagnosis: Diagnosis;
    debts: DebtView[];
    budgetSuggestions: BudgetSuggestion[];
    recurringSuggestions: RecurringSuggestion[];
    notes: { id: string; text: string }[];
  }>({
    queryKey: key,
    queryFn: async () => {
      const res = await fetch("/api/advisor");
      if (!res.ok) throw new Error("Failed to fetch diagnosis");
      return res.json();
    },
    enabled: !!isSignedIn,
  });
}

/** Agrega los pagos repetidos que encontró en los correos. */
export function useAcceptRecurring() {
  const queryClient = useQueryClient();
  const { mutateAsync: importRecurring } = useImportRecurring();
  return useMutation({
    mutationFn: (items: RecurringSuggestion[]) => {
      const { year, month } = today();
      // Este mes ya se pagó: el recurrente empieza el siguiente
      const startMonth = addMonths(monthKey(year, month), 1);
      return importRecurring(
        items.map(({ months: _months, ...item }) => ({
          ...item,
          amount: String(item.amount),
          startMonth,
        })),
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useAddNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => {
      const res = await fetch("/api/advisor/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (res.status === 409)
        throw new Error("Ya tienes 50 notas. Borra alguna para agregar otra.");
      if (!res.ok) throw new Error("No se pudo guardar la nota");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/advisor/notes/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete note");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useCreateBudgets() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<{ created: number }> => {
      const res = await fetch("/api/advisor/organize", { method: "POST" });
      if (!res.ok) throw new Error("Failed to create budgets");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: budgetKeys.all });
    },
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
  const queryClient = useQueryClient();
  return useMutation({
    // Pudo guardar una nota nueva
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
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
