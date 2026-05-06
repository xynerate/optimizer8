import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type ChatMessageRole = "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: ChatMessageRole;
  content: string;
  createdAt: string;
  reasoningDetails?: unknown;
}

interface AssistantResponse {
  reply?: string;
  reasoningDetails?: unknown;
  error?: string;
}

interface AssistantRequestMessage {
  role: "user" | "assistant";
  content: string;
  reasoning_details?: unknown;
}

export interface ChatContextInput {
  route?: {
    pathname?: string;
    search?: string;
    pageTitle?: string;
    projectId?: string;
  };
  user?: {
    roles?: string[];
    isAdmin?: boolean;
    isManager?: boolean;
    supervisorOverride?: boolean;
  };
}

interface ChatRuntimeContext {
  generatedAt: string;
  route: {
    pathname: string;
    search: string;
    pageTitle: string;
    projectId: string | null;
  };
  user: {
    roles: string[];
    isAdmin: boolean;
    isManager: boolean;
    supervisorOverride: boolean;
  };
  snapshot: {
    activeProjects: number | null;
    totalClients: number | null;
    totalOffcuts: number | null;
    stockSlabUnits: number | null;
    reservedSlabUnits: number | null;
    availableSlabUnits: number | null;
    project: {
      id: string;
      name: string;
      status: string;
      kerfWidthMm: number;
      roomLocation: string | null;
      partsCount: number | null;
    } | null;
  };
}

interface ChatAssistantFunctionResponse {
  reply?: string;
  reasoningDetails?: unknown;
  error?: string;
  details?: string;
  message?: string;
}

const MAX_HISTORY_MESSAGES = 16;

function buildRequestMessages(messages: ChatMessage[]): AssistantRequestMessage[] {
  return messages
    .slice(-MAX_HISTORY_MESSAGES)
    .map((message) => {
      const payload: AssistantRequestMessage = {
        role: message.role,
        content: message.content.trim(),
      };
      if (message.role === "assistant" && typeof message.reasoningDetails !== "undefined") {
        payload.reasoning_details = message.reasoningDetails;
      }
      return payload;
    })
    .filter((message) => message.content.length > 0);
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "Failed to reach chatbot assistant.";
}

async function safeCount(promise: Promise<{ count: number | null; error: unknown }>): Promise<number | null> {
  try {
    const result = await promise;
    if (result.error) return null;
    return result.count ?? 0;
  } catch {
    return null;
  }
}

async function buildRuntimeContext(input?: ChatContextInput): Promise<ChatRuntimeContext> {
  const projectId = input?.route?.projectId || null;
  const pathname = input?.route?.pathname || "/";
  const search = input?.route?.search || "";
  const pageTitle = input?.route?.pageTitle || "App";

  const [activeProjects, totalClients, totalOffcuts] = await Promise.all([
    safeCount(
      supabase
        .from("projects")
        .select("id", { head: true, count: "exact" })
        .eq("status", "in_progress"),
    ),
    safeCount(supabase.from("clients").select("id", { head: true, count: "exact" })),
    safeCount(supabase.from("off_cuts").select("id", { head: true, count: "exact" })),
  ]);

  let stockSlabUnits: number | null = null;
  let reservedSlabUnits: number | null = null;
  let availableSlabUnits: number | null = null;
  try {
    const { data, error } = await supabase.from("stock_slabs").select("quantity,reserved_quantity");
    if (!error && data) {
      stockSlabUnits = data.reduce((sum, slab) => sum + Number(slab.quantity ?? 0), 0);
      reservedSlabUnits = data.reduce((sum, slab) => sum + Number(slab.reserved_quantity ?? 0), 0);
      availableSlabUnits = stockSlabUnits - reservedSlabUnits;
    }
  } catch {
    // Context remains partial if this query fails.
  }

  let project: ChatRuntimeContext["snapshot"]["project"] = null;
  if (projectId) {
    try {
      const [{ data: projectRow, error: projectError }, partsCount] = await Promise.all([
        supabase
          .from("projects")
          .select("id,name,status,kerf_width_mm,room_location")
          .eq("id", projectId)
          .maybeSingle(),
        safeCount(supabase.from("parts").select("id", { head: true, count: "exact" }).eq("project_id", projectId)),
      ]);

      if (!projectError && projectRow) {
        project = {
          id: projectRow.id,
          name: projectRow.name,
          status: projectRow.status,
          kerfWidthMm: Number(projectRow.kerf_width_mm ?? 0),
          roomLocation: projectRow.room_location ?? null,
          partsCount,
        };
      }
    } catch {
      // Keep project null when details cannot be loaded.
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    route: {
      pathname,
      search,
      pageTitle,
      projectId,
    },
    user: {
      roles: input?.user?.roles ?? [],
      isAdmin: Boolean(input?.user?.isAdmin),
      isManager: Boolean(input?.user?.isManager),
      supervisorOverride: Boolean(input?.user?.supervisorOverride),
    },
    snapshot: {
      activeProjects,
      totalClients,
      totalOffcuts,
      stockSlabUnits,
      reservedSlabUnits,
      availableSlabUnits,
      project,
    },
  };
}

async function callChatAssistant(
  messages: AssistantRequestMessage[],
  context?: ChatRuntimeContext,
): Promise<AssistantResponse> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!supabaseUrl) {
    throw new Error("Missing VITE_SUPABASE_URL in .env");
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error("Not signed in. Please sign in again.");
  }

  const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/chat-assistant`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ messages, context }),
  });

  const body = (await response.json().catch(() => ({}))) as ChatAssistantFunctionResponse;
  if (!response.ok) {
    const bodyError = body.error || body.details || body.message;
    throw new Error(bodyError || `Chat assistant failed with status ${response.status}`);
  }

  return body;
}

export function useChatbot() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const messagesRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  const sendMessage = useCallback(async (content: string, contextInput?: ChatContextInput) => {
    const trimmed = content.trim();
    if (!trimmed) return;

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    const nextMessages = [...messagesRef.current, userMessage];
    setMessages(nextMessages);
    setIsSending(true);

    try {
      const context = await buildRuntimeContext(contextInput);
      const payload = await callChatAssistant(buildRequestMessages(nextMessages), context);
      const reply = payload.reply?.trim();
      if (!reply) {
        throw new Error(payload.error || "Assistant returned an empty response.");
      }

      const assistantMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: reply,
        createdAt: new Date().toISOString(),
        reasoningDetails: payload.reasoningDetails,
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error) {
      const message = extractErrorMessage(error);
      const assistantErrorMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: `I could not respond: ${message}`,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantErrorMessage]);
      throw error;
    } finally {
      setIsSending(false);
    }
  }, []);

  return {
    messages,
    isSending,
    sendMessage,
    clearMessages,
  };
}
