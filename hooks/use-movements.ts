import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { recurringKeys } from "./use-recurring-transactions";
import { receiptKeys } from "./use-receipts";
import { salaryKeys } from "./use-salary";
import { transactionKeys } from "./use-transactions";

export interface Movement {
  id: string;
  source: string;
  direction: "in" | "out";
  amount: number;
  kind: string;
  merchant: string;
  /** Nombre que la persona le dio en su lista. */
  note: string | null;
  remembers: boolean;
  occurredAt: string;
  status: "pending" | "imported" | "transfer" | "ignored";
  category: string | null;
  /** Los archivos traen el día, pero no la hora. */
  fromFile: boolean;
}

export interface MailConnection {
  id: string;
  account: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  unreadable: number;
}

interface SimilarEntry {
  id: string;
  description: string;
  amount: number;
  date: string;
}
export interface Similar {
  bank: SimilarEntry;
  own: SimilarEntry;
}

interface MovementsResponse {
  similar: Similar[];
  movements: Movement[];
  connections: MailConnection[];
}

export type ReviewInput =
  | { action: "classify"; category: string }
  | { action: "recurring"; recurringId: string }
  | { action: "transfer" }
  | { action: "ignore" }
  | { action: "same"; otherId: string }
  | { action: "different"; otherId: string };

export const movementKeys = { all: ["movements"] as const };

export function useMovements() {
  const { isSignedIn } = useAuth();
  return useQuery<MovementsResponse>({
    queryKey: movementKeys.all,
    queryFn: async () => {
      const res = await fetch("/api/movements");
      if (!res.ok) throw new Error("Failed to fetch movements");
      return res.json();
    },
    enabled: !!isSignedIn,
  });
}

export function useReviewMovement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...review }: ReviewInput & { id: string }) => {
      const res = await fetch(`/api/movements/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(review),
      });
      if (!res.ok) throw new Error("Failed to review movement");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: movementKeys.all });
      queryClient.invalidateQueries({ queryKey: transactionKeys.list() });
      queryClient.invalidateQueries({ queryKey: recurringKeys.list() });
      queryClient.invalidateQueries({ queryKey: salaryKeys.all });
      queryClient.invalidateQueries({ queryKey: receiptKeys.all });
    },
  });
}

export function useCreateToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<string> => {
      const res = await fetch("/api/ingest/token", { method: "POST" });
      if (res.status === 409)
        throw new Error("Ya tienes 10 correos. Quita uno para agregar otro.");
      if (!res.ok) throw new Error("No se pudo crear la conexión");
      return ((await res.json()) as { token: string }).token;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: movementKeys.all }),
  });
}

export function useDeleteToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/ingest/token/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete token");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: movementKeys.all }),
  });
}
