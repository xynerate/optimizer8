/**
 * Plan image extraction via analyze-plan-image Edge Function.
 * State layer wraps Supabase client so UI does not import from integrations.
 */

import { supabase } from "@/integrations/supabase/client";
import type { PlanExtractionResult } from "@/lib/planImageExtraction";

export interface InvokeAnalyzePlanImageParams {
  imageBase64: string;
  scaleMmPerUnit?: number;
  projectId?: string;
}

/**
 * Invoke the analyze-plan-image Edge Function to extract parts from a plan image.
 * Returns { parts, message, drawingId? } on success; throws on network/unreachable errors.
 */
export async function invokeAnalyzePlanImage(
  params: InvokeAnalyzePlanImageParams
): Promise<PlanExtractionResult & { message?: string; drawingId?: string }> {
  const { data, error } = await supabase.functions.invoke("analyze-plan-image", {
    body: {
      imageBase64: params.imageBase64,
      scaleMmPerUnit: params.scaleMmPerUnit,
      projectId: params.projectId,
    },
  });

  if (error) {
    throw error;
  }

  return (data ?? { parts: [], message: undefined }) as PlanExtractionResult & { message?: string };
}
