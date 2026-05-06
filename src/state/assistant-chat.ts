import { useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

type ChatRole = "user" | "assistant";

export interface AssistantChatHistoryMessage {
  role: ChatRole;
  content: string;
}

export interface AssistantChatRequest {
  message: string;
  history: AssistantChatHistoryMessage[];
  context: {
    projectId?: string;
    pathname?: string;
  };
}

export interface AssistantChatResponse {
  reply?: string;
  degraded?: boolean;
  warning?: string;
  authWarning?: string | null;
  optimization?: AssistantChatOptimizationResult;
}

export interface AssistantChatOptimizationSelection {
  id: string;
  stoneName: string;
  stoneType: string;
  thicknessMm: number;
  width: number;
  height: number;
  selectedQty: number;
  reasons: string[];
}

export interface AssistantChatOptimizationRejectedCandidate {
  source: "offcut" | "stock";
  id: string;
  stoneName: string;
  stoneType: string;
  reason: string;
}

export interface AssistantChatOptimizationLayoutFailure {
  slabId: string;
  qty: number;
  reason: string;
}

export interface AssistantChatOptimizationLayoutApplication {
  attempted: number;
  appliedCount: number;
  failedCount: number;
  appliedSlabIds: string[];
  appliedLayoutSlabUnitIds: string[];
  reservationIds: string[];
  failures: AssistantChatOptimizationLayoutFailure[];
}

export interface AssistantChatOptimizationSummary {
  prepared: boolean;
  started: boolean;
  partsCount: number;
  offcutsCount: number;
  slabsCount: number;
  unplacedParts: string[];
  placementsCount: number;
}

export interface AssistantChatOptimizationResult {
  intent: "project_optimization";
  mode: "analysis" | "apply";
  projectId: string;
  selectedOffcuts: AssistantChatOptimizationSelection[];
  selectedSlabs: AssistantChatOptimizationSelection[];
  rejectedCandidates: AssistantChatOptimizationRejectedCandidate[];
  reasons: string[];
  layoutApplication?: AssistantChatOptimizationLayoutApplication;
  optimization?: AssistantChatOptimizationSummary;
}

export function useAssistantChat() {
  const sendMessage = useCallback(async (request: AssistantChatRequest): Promise<AssistantChatResponse> => {
    const { data, error } = await supabase.functions.invoke("assistant-chat", {
      body: request,
    });

    if (error) {
      throw new Error(error.message || "Assistant request failed.");
    }

    return (data ?? {}) as AssistantChatResponse;
  }, []);

  return { sendMessage };
}
