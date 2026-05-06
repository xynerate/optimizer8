import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface DashboardCounts {
  activeProjects: number;
  totalClients: number;
}

export function useDashboardCounts() {
  return useQuery({
    queryKey: ["dashboard-counts"],
    queryFn: async (): Promise<DashboardCounts> => {
      const [projectsRes, clientsRes] = await Promise.all([
        supabase
          .from("projects")
          .select("id", { head: true, count: "exact" })
          .eq("status", "in_progress"),
        supabase.from("clients").select("id", { head: true, count: "exact" }),
      ]);

      if (projectsRes.error) throw projectsRes.error;
      if (clientsRes.error) throw clientsRes.error;

      return {
        activeProjects: projectsRes.count ?? 0,
        totalClients: clientsRes.count ?? 0,
      };
    },
  });
}
