import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import type { SalaryMonth, SalaryProfile } from "@/lib/salary";

export type { SalaryMonth, SalaryProfile };

export const salaryKeys = {
  all: ["salary"] as const,
  month: (month: string) => [...salaryKeys.all, month] as const,
};

export function useSalary(month: string) {
  const { isSignedIn } = useAuth();
  return useQuery<SalaryMonth>({
    queryKey: salaryKeys.month(month),
    queryFn: async () => {
      const res = await fetch(`/api/salary?month=${month}`);
      if (!res.ok) throw new Error("Failed to fetch salary");
      return res.json();
    },
    enabled: !!isSignedIn,
    placeholderData: keepPreviousData,
  });
}

export function useSaveSalary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (profile: SalaryProfile) => {
      const res = await fetch("/api/salary", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      if (!res.ok) throw new Error("Failed to save salary");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: salaryKeys.all }),
  });
}
