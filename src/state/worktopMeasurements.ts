/**
 * Worktop measurements from plan image analysis.
 * Used for quoting/reporting when a drawing has been created.
 */

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface WorktopMeasurementRow {
  id: string;
  drawing_id: string;
  entity: string;
  value: number | null;
  unit: string | null;
  width_mm: number | null;
  height_mm: number | null;
  extra: Record<string, unknown> | null;
  created_at: string;
}

const QUERY_KEY = "worktop-measurements";

/**
 * Query worktop_measurements for a drawing.
 * Returns measurements for quoting/reporting UI.
 */
export function useWorktopMeasurements(drawingId: string | null) {
  return useQuery({
    queryKey: [QUERY_KEY, drawingId],
    queryFn: async (): Promise<WorktopMeasurementRow[]> => {
      if (!drawingId) return [];
      const { data, error } = await supabase
        .from("worktop_measurements")
        .select("*")
        .eq("drawing_id", drawingId)
        .order("created_at", { ascending: true });

      if (error) throw error;
      return (data ?? []) as WorktopMeasurementRow[];
    },
    enabled: !!drawingId,
  });
}
