import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { optimizeNesting } from "../optimize-nesting/index.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type ChatRole = "user" | "assistant";

interface ChatHistoryMessage {
  role: ChatRole;
  content: string;
}

interface ChatRequest {
  message?: string;
  history?: ChatHistoryMessage[];
  context?: {
    projectId?: string;
    pathname?: string;
  };
}

interface OpenAIChatResponse {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | Array<{ type?: string; text?: string | { value?: string } }>;
    };
  }>;
  error?: { message?: string };
}

interface AssistantChatOptimizationResponse {
  intent: "project_optimization";
  mode: OptimizationMode;
  projectId: string;
  selectedOffcuts: AssistantChatSelectedOffcut[];
  selectedSlabs: AssistantChatSelectedSlab[];
  rejectedCandidates: AssistantChatRejectedCandidate[];
  reasons: string[];
  layoutApplication?: AssistantChatLayoutApplicationResult;
  optimization?: AssistantChatOptimizationSummary;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "Not authenticated." }, 401);
    }

    const token = authHeader.replace("Bearer ", "");
    const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseAuth = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      anonKey ?? "",
      { global: { headers: { Authorization: authHeader } } },
    );
    let authWarning: string | null = null;
    if (anonKey) {
      const { data: { user }, error: userError } = await supabaseAuth.auth.getUser(token);
      if (userError || !user) {
        authWarning = "Session could not be verified; continuing with limited context.";
      }
    } else {
      authWarning = "SUPABASE_ANON_KEY/SUPABASE_PUBLISHABLE_KEY not available in function env.";
    }

    const body = (await req.json()) as ChatRequest;
    const message = (body.message ?? "").trim();
    const history = sanitizeHistory(body.history ?? []);
    const projectId = normalizeProjectId(body.context?.projectId);
    const pathname = normalizePathname(body.context?.pathname);

    if (!message) {
      return json({ error: "Message is required." }, 400);
    }

    if (!projectId) {
      return json({ error: "A project must be selected before using the assistant." }, 400);
    }

    if (message.length > 4000) {
      return json({ error: "Message is too long. Max length is 4000 characters." }, 400);
    }

    const optimizationIntent = detectProjectOptimizationIntent(message);

    if (optimizationIntent.detected) {
      try {
        const optimization = await runProjectOptimization({
          supabase: supabaseAuth,
          projectId,
          mode: optimizationIntent.mode,
        });
        return json({
          reply: formatProjectOptimizationReply(optimization),
          optimization,
          degraded: false,
          authWarning,
        });
      } catch (optimizationError) {
        const detail = optimizationError instanceof Error ? optimizationError.message : String(optimizationError);
        return json({
          reply:
            "I could not complete the project optimization request right now. " +
            `Technical detail: ${detail}`,
          degraded: true,
          warning: detail,
          authWarning,
        });
      }
    }

    const openRouterApiKey = Deno.env.get("OPENROUTER_API_KEY");
    const openAiApiKey = Deno.env.get("OPENAI_API_KEY");
    const apiKey = openRouterApiKey ?? openAiApiKey;
    if (!apiKey) {
      return json({ error: "Set OPENROUTER_API_KEY or OPENAI_API_KEY in Edge Function secrets." }, 500);
    }

    const usingOpenRouter = Boolean(openRouterApiKey);
    const baseUrl = usingOpenRouter
      ? "https://openrouter.ai/api/v1"
      : (Deno.env.get("OPENAI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/+$/, "");
    // Enforce OpenRouter free tier whenever OpenRouter is used.
    const model = usingOpenRouter ? "openrouter/free" : (Deno.env.get("OPENAI_MODEL") ?? "gpt-4o-mini");

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };

    if (usingOpenRouter || baseUrl.includes("openrouter.ai")) {
      headers["HTTP-Referer"] = Deno.env.get("OPENROUTER_SITE_URL") ?? "http://localhost";
      headers["X-Title"] = Deno.env.get("OPENROUTER_APP_NAME") ?? "Slab Optimizer Pro";
    }

    let projectContext: Record<string, unknown> | null = null;
    try {
      projectContext = await buildProjectContext({
        supabase: supabaseAuth,
        projectId,
        pathname,
      });
    } catch (contextError) {
      const detail = contextError instanceof Error ? contextError.message : String(contextError);
      projectContext = {
        route: pathname,
        projectId,
        contextError: `Failed to load project context: ${detail}`,
      };
    }

    if (shouldRunStoneRecommendation(message)) {
      try {
        const recommendation = await recommendStoneUsage({
          supabase: supabaseAuth,
          projectId,
          pathname,
        });
        return json({
          reply: formatStoneRecommendationReply(recommendation),
          degraded: false,
          authWarning,
          recommendation,
        });
      } catch (recommendationError) {
        const detail = recommendationError instanceof Error ? recommendationError.message : String(recommendationError);
        return json({
          reply:
            "I could not complete the stock/off-cut optimization pass right now. " +
            `Technical detail: ${detail}`,
          degraded: true,
          warning: detail,
          authWarning,
        });
      }
    }

    const directInventoryReply = buildDirectInventoryReply(message, projectContext);
    if (directInventoryReply) {
      return json({ reply: directInventoryReply, degraded: false, authWarning });
    }

    const systemPrompt =
      "You are Cutlist Assistant for Slab Optimizer Pro. Be concise and practical. " +
      "Focus on slab nesting, material usage, parts, layouts, stock, and offcuts. " +
      "Never claim you scanned project data unless structured project data is explicitly provided in the conversation. " +
      "If the user asks for project-specific optimization and data is missing, clearly say what data is needed and provide a best-practice plan meanwhile.";

    const messages = [
      { role: "system", content: systemPrompt },
      ...(projectContext
        ? [
            {
              role: "system" as const,
              content:
                "Live workspace context follows as JSON. Treat it as source-of-truth for project-specific answers.\n" +
                JSON.stringify(projectContext),
            },
          ]
        : []),
      ...history.map((item) => ({ role: item.role, content: item.content })),
      { role: "user" as const, content: message },
    ];

    const upstreamPayload = {
      model,
      temperature: 0.2,
      max_tokens: 1000,
      messages,
    };

    const payload = await callChatCompletion(`${baseUrl}/chat/completions`, headers, upstreamPayload);
    if ("error" in payload) {
      return json({
        reply: buildFallbackReply(message, projectContext, payload.error),
        degraded: true,
        warning: payload.error,
        authWarning,
      });
    }

    let reply = extractReply(payload.data);
    if (!reply) {
      return json({
        reply: buildFallbackReply(message, projectContext, "Assistant returned an empty response."),
        degraded: true,
        warning: "Assistant returned an empty response.",
        authWarning,
      });
    }

    const wasTruncated = payload.data?.choices?.[0]?.finish_reason === "length";
    if (wasTruncated) {
      const continuationPayload = {
        model,
        temperature: 0.2,
        max_tokens: 500,
        messages: [
          ...messages,
          { role: "assistant", content: reply },
          { role: "user", content: "Continue and complete the previous answer. Do not repeat earlier points." },
        ],
      };
      const continuation = await callChatCompletion(`${baseUrl}/chat/completions`, headers, continuationPayload);
      if (!("error" in continuation)) {
        const extra = extractReply(continuation.data);
        if (extra) {
          reply = `${reply}\n${extra}`;
        }
      }
    }

    return json({ reply, degraded: false, authWarning });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return json({
      reply:
        "I hit a backend issue while processing that request. Please retry once. " +
        `Technical detail: ${message}`,
      degraded: true,
      warning: message,
    });
  }
});

function sanitizeHistory(history: ChatHistoryMessage[]): ChatHistoryMessage[] {
  return history
    .filter((item): item is ChatHistoryMessage => {
      return (item?.role === "user" || item?.role === "assistant") && typeof item?.content === "string";
    })
    .map((item) => ({ role: item.role, content: item.content.trim().slice(0, 4000) }))
    .filter((item) => item.content.length > 0)
    .slice(-12);
}

function extractReply(payload: OpenAIChatResponse): string | null {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    const text = content.trim();
    return text.length > 0 ? text : null;
  }

  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part?.text === "string") return part.text;
        if (part?.text && typeof part.text === "object" && typeof part.text.value === "string") {
          return part.text.value;
        }
        return "";
      })
      .join("\n")
      .trim();
    return joined.length > 0 ? joined : null;
  }

  return null;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function callChatCompletion(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ data: OpenAIChatResponse } | { error: string }> {
  const upstream = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const payload = (await safeParseJson(upstream)) as OpenAIChatResponse;
  if (!upstream.ok) {
    const upstreamError = payload?.error?.message ?? "Upstream AI request failed.";
    return { error: upstreamError };
  }

  return { data: payload };
}

async function safeParseJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    try {
      const text = await response.text();
      return { error: { message: text || "Non-JSON response from upstream." } };
    } catch {
      return { error: { message: "Failed to parse upstream response." } };
    }
  }
}

function normalizeProjectId(projectId: string | undefined): string | null {
  if (typeof projectId !== "string") return null;
  const trimmed = projectId.trim();
  if (!trimmed) return null;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidPattern.test(trimmed) ? trimmed : null;
}

function normalizePathname(pathname: string | undefined): string | null {
  if (typeof pathname !== "string") return null;
  const trimmed = pathname.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 200) : null;
}

type OptimizerRequest = Parameters<typeof optimizeNesting>[0];
type OptimizerPart = OptimizerRequest["parts"][number];
type OptimizerSlab = OptimizerRequest["slabs"][number];
type OptimizerResult = ReturnType<typeof optimizeNesting>;
type OptimizationMode = "analysis" | "apply";
type NestingAlgorithm = NonNullable<OptimizerRequest["algorithm"]>;

interface AssistantChatSelectedOffcut {
  id: string;
  stoneName: string;
  stoneType: string;
  thicknessMm: number;
  width: number;
  height: number;
  selectedQty: number;
  reasons: string[];
}

interface AssistantChatSelectedSlab {
  id: string;
  stoneName: string;
  stoneType: string;
  thicknessMm: number;
  width: number;
  height: number;
  selectedQty: number;
  availableQty: number;
  alreadyInLayout: boolean;
  reasons: string[];
}

interface AssistantChatRejectedCandidate {
  source: "offcut" | "stock";
  id: string;
  stoneName: string;
  stoneType: string;
  reason: string;
}

interface AssistantChatLayoutApplicationFailure {
  slabId: string;
  qty: number;
  reason: string;
}

interface AssistantChatLayoutApplicationResult {
  attempted: number;
  appliedCount: number;
  failedCount: number;
  appliedSlabIds: string[];
  appliedLayoutSlabUnitIds: string[];
  reservationIds: string[];
  failures: AssistantChatLayoutApplicationFailure[];
}

interface AssistantChatOptimizationSummary {
  prepared: boolean;
  started: boolean;
  partsCount: number;
  offcutsCount: number;
  slabsCount: number;
  unplacedParts: string[];
  placementsCount: number;
}

interface ProjectOptimizationContext {
  project: {
    id: string;
    name: string;
    kerfWidth: number;
    algorithm: NestingAlgorithm;
  };
  parts: any[];
  stockSlabs: any[];
  offCuts: any[];
  layoutSlabUnits: LayoutStockSlabUnit[];
  materialDefById: Map<string, any>;
  materialDefsByName: Map<string, any[]>;
  brandStoneTypeById: Map<string, string>;
  stockById: Map<string, any>;
  offcutById: Map<string, any>;
  layoutSlabIdSet: Set<string>;
}

interface LayoutStockSlabUnit {
  unitId: string;
  slabId: string;
  stoneName: string;
  stoneType: string;
  thicknessMm: number;
  width: number;
  height: number;
}

interface NormalizedProjectPart {
  id: string;
  name: string;
  width: number;
  height: number;
  shapeType: "rectangle" | "l_shape" | "circle" | "arc";
  shapeData?: OptimizerPart["shapeData"];
  allowRotation: boolean;
  stoneType: string;
  thicknessMm: number;
  materialHint: string | null;
  normalizedMaterialHint: string | null;
}

interface ProjectOptimizationPartGroup {
  key: string;
  stoneType: string;
  thicknessMm: number;
  materialHint: string | null;
  normalizedMaterialHint: string | null;
  parts: NormalizedProjectPart[];
}

interface ProjectOptimizationSurface {
  source: "offcut" | "layout" | "stock";
  sourceId: string;
  optimizerSlabId: string;
  slabId?: string;
  stoneName: string;
  normalizedStoneName: string;
  stoneType: string;
  thicknessMm: number;
  width: number;
  height: number;
  availableQty: number;
  reason: string;
}

interface ProjectOptimizationGroupPlan {
  materialName: string;
  selectedOffcuts: ProjectOptimizationSurface[];
  selectedLayoutUnits: ProjectOptimizationSurface[];
  selectedStockUnits: ProjectOptimizationSurface[];
  optimizerParts: OptimizerPart[];
  optimizerSlabs: OptimizerSlab[];
  optimizationResult: OptimizerResult;
  reasons: string[];
  score: number;
}

interface RecommendationSlabUnit {
  id: string;
  width: number;
  height: number;
  stoneType: string;
  stoneName: string;
  thicknessMm: number;
  source: "stock" | "offcut" | "supplier";
  costPerUnit: number;
}

interface CandidateEvaluation {
  stoneName: string;
  placedParts: number;
  unplacedParts: number;
  usedSlabUnits: number;
  wastePercentage: number;
  estimatedCost: number;
  sourceUsage: { stock: number; offcut: number; supplier: number };
  availableUnits: number;
  availableArea: number;
  score: number;
}

interface GroupRecommendation {
  stoneType: string;
  thicknessMm: number;
  partCount: number;
  best: CandidateEvaluation | null;
  alternatives: CandidateEvaluation[];
}

interface StoneUsageRecommendation {
  projectId: string;
  projectName: string;
  kerfWidth: number;
  groups: GroupRecommendation[];
  skippedParts: number;
}

interface NormalizedRecommendationPart {
  id: string;
  name: string;
  width: number;
  height: number;
  shapeType: "rectangle" | "l_shape" | "circle" | "arc";
  shapeData?: OptimizerPart["shapeData"];
  allowRotation: boolean;
  stoneType: string;
  thicknessMm: number;
}

function shouldRunStoneRecommendation(message: string): boolean {
  const text = normalizeText(message);
  if (!text) return false;

  const hasScan = /(scan|analy[sz]e|check|review|recommend|optimal|best)/i.test(text);
  const hasSupply = /(supplier|suppliers|stock|inventory|offcut|off-cut|offcuts|off-cuts)/i.test(text);
  const hasUsage = /(stone usage|material usage|choice of stone|choose stone|material choice|optimi[sz]e)/i.test(text);
  const hasPartContext = /(part|parts|panel|layout|project)/i.test(text);
  const hasDimensions = /\b\d+\s*[x×]\s*\d+\b/i.test(text);
  const hasStoneIntent = /(stone|material|slab)/i.test(text) && /(best|optimal|optimi[sz]e|recommend)/i.test(text);

  return (hasScan && hasSupply) || (hasSupply && hasUsage) || (hasPartContext && hasDimensions && hasStoneIntent);
}

async function recommendStoneUsage({
  supabase,
  projectId,
}: {
  supabase: ReturnType<typeof createClient>;
  projectId: string;
  pathname: string | null;
}): Promise<StoneUsageRecommendation> {
  const [projectResult, partsResult, stockResult, offcutsResult, materialDefsResult, brandsResult] = await Promise.all([
    supabase
      .from("projects")
      .select("id,name,kerf_width_mm")
      .eq("id", projectId)
      .maybeSingle(),
    supabase
      .from("parts")
      .select("id,name,width_mm,length_mm,width,length,shape_type,shape_data,allow_rotation,is_locked,position_x,position_y,rotation_degrees,assigned_slab_id,assigned_offcut_id,material_definition_id,material_name,stone_type,thickness_mm")
      .eq("project_id", projectId)
      .order("name", { ascending: true })
      .limit(400),
    supabase
      .from("stock_slabs")
      .select("id,stone_name,stone_type,thickness_mm,width_mm,length_mm,quantity,reserved_quantity,cost_per_unit")
      .order("stone_name", { ascending: true })
      .limit(1200),
    supabase
      .from("off_cuts")
      .select("id,stone_name,stone_type,thickness_mm,width_mm,length_mm,quantity")
      .order("stone_name", { ascending: true })
      .limit(1200),
    supabase
      .from("material_definitions")
      .select("id,brand_id,material_name,thickness_mm,inventory_count,width_mm,length_mm,unit_cost,can_buy_more")
      .order("material_name", { ascending: true })
      .limit(1200),
    supabase
      .from("material_brands")
      .select("id,stone_type")
      .limit(1200),
  ]);

  if (projectResult.error || !projectResult.data) {
    throw new Error("Project was not found or cannot be accessed.");
  }

  const projectName = String(projectResult.data.name ?? "Current project");
  const kerfWidth = Math.max(0, Number(projectResult.data.kerf_width_mm ?? 3));
  const parts = partsResult.data ?? [];
  const stock = stockResult.data ?? [];
  const offcuts = offcutsResult.data ?? [];
  const materialDefs = materialDefsResult.data ?? [];
  const brands = brandsResult.data ?? [];

  const brandStoneTypeById = new Map<string, string>();
  for (const brand of brands) {
    const id = String(brand.id ?? "");
    const stoneType = normalizeText(brand.stone_type);
    if (id && stoneType) brandStoneTypeById.set(id, stoneType);
  }

  const materialDefById = new Map<string, any>();
  const materialDefsByName = new Map<string, any[]>();
  for (const material of materialDefs) {
    const id = String(material.id ?? "");
    if (id) materialDefById.set(id, material);
    const materialNameKey = normalizeText(material.material_name);
    if (!materialNameKey) continue;
    const existing = materialDefsByName.get(materialNameKey);
    if (existing) {
      existing.push(material);
    } else {
      materialDefsByName.set(materialNameKey, [material]);
    }
  }

  const stockById = new Map<string, any>();
  for (const slab of stock) {
    const id = String(slab.id ?? "");
    if (id) stockById.set(id, slab);
  }

  const offcutById = new Map<string, any>();
  for (const offcut of offcuts) {
    const id = String(offcut.id ?? "");
    if (id) offcutById.set(id, offcut);
  }

  const groups = new Map<string, {
    stoneType: string;
    thicknessMm: number;
    parts: NormalizedRecommendationPart[];
  }>();
  let skippedParts = 0;

  for (const part of parts) {
    const dimensions = resolvePartDimensions(part);
    const materialContext = resolvePartMaterialContext({
      part,
      materialDefById,
      materialDefsByName,
      brandStoneTypeById,
      stockById,
      offcutById,
    });
    if (!dimensions || !materialContext) {
      skippedParts += 1;
      continue;
    }

    const normalizedPart: NormalizedRecommendationPart = {
      id: String(part.id),
      name: String(part.name ?? "Part"),
      width: dimensions.width,
      height: dimensions.height,
      shapeType: normalizeShapeType(part.shape_type),
      shapeData: normalizeShapeData(normalizeShapeType(part.shape_type), part.shape_data),
      allowRotation: Boolean(part.allow_rotation ?? true),
      stoneType: materialContext.stoneType,
      thicknessMm: materialContext.thicknessMm,
    };

    const key = `${normalizedPart.stoneType}|${normalizedPart.thicknessMm}`;
    const existing = groups.get(key);
    if (existing) {
      existing.parts.push(normalizedPart);
      continue;
    }
    groups.set(key, {
      stoneType: normalizedPart.stoneType,
      thicknessMm: normalizedPart.thicknessMm,
      parts: [normalizedPart],
    });
  }

  const groupRecommendations: GroupRecommendation[] = [];
  for (const group of groups.values()) {
    const candidateUnits = buildCandidateUnits({
      stoneType: group.stoneType,
      thicknessMm: group.thicknessMm,
      stock,
      offcuts,
      materialDefs,
      brandStoneTypeById,
    });

    const candidates = Array.from(candidateUnits.values())
      .map((item) => ({
        stoneName: item.stoneName,
        units: item.units,
      }))
      .filter((item) => item.units.length > 0)
      .sort((a, b) => candidateAvailableArea(b.units) - candidateAvailableArea(a.units))
      .slice(0, 10);

    const evaluations: CandidateEvaluation[] = [];
    for (const candidate of candidates) {
      const optimizerParts = group.parts.map((part) =>
        mapPartForCandidate({
          part,
          stoneType: group.stoneType,
          thicknessMm: group.thicknessMm,
          materialName: candidate.stoneName,
        })
      );
      const optimizerSlabs = candidate.units.map((unit) => mapUnitToOptimizerSlab(unit));
      if (optimizerParts.length === 0 || optimizerSlabs.length === 0) continue;

      const result = optimizeNesting({
        parts: optimizerParts,
        slabs: optimizerSlabs,
        kerfWidth,
        algorithm: "maximal-rectangles",
      });

      evaluations.push(evaluateCandidate({
        stoneName: candidate.stoneName,
        partsCount: optimizerParts.length,
        slabs: optimizerSlabs,
        units: candidate.units,
        result,
      }));
    }

    evaluations.sort((a, b) => a.score - b.score);
    groupRecommendations.push({
      stoneType: group.stoneType,
      thicknessMm: group.thicknessMm,
      partCount: group.parts.length,
      best: evaluations[0] ?? null,
      alternatives: evaluations.slice(1, 3),
    });
  }

  return {
    projectId,
    projectName,
    kerfWidth,
    groups: groupRecommendations,
    skippedParts,
  };
}

function buildCandidateUnits({
  stoneType,
  thicknessMm,
  stock,
  offcuts,
  materialDefs,
  brandStoneTypeById,
}: {
  stoneType: string;
  thicknessMm: number;
  stock: Array<any>;
  offcuts: Array<any>;
  materialDefs: Array<any>;
  brandStoneTypeById: Map<string, string>;
}): Map<string, { stoneName: string; units: RecommendationSlabUnit[] }> {
  const byStone = new Map<string, { stoneName: string; units: RecommendationSlabUnit[] }>();

  const ensureBucket = (stoneNameRaw: unknown) => {
    const stoneName = String(stoneNameRaw ?? "").trim();
    const key = stoneName.toLowerCase();
    if (!stoneName || !key) return null;
    const existing = byStone.get(key);
    if (existing) return existing;
    const created = { stoneName, units: [] as RecommendationSlabUnit[] };
    byStone.set(key, created);
    return created;
  };

  for (const slab of stock) {
    if (normalizeText(slab.stone_type) !== stoneType) continue;
    const slabThickness = Number(slab.thickness_mm ?? NaN);
    if (!Number.isFinite(slabThickness) || slabThickness !== thicknessMm) continue;

    const bucket = ensureBucket(slab.stone_name);
    if (!bucket) continue;
    const width = Number(slab.width_mm ?? NaN);
    const height = Number(slab.length_mm ?? NaN);
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) continue;

    const quantity = Number(slab.quantity ?? 0);
    const reserved = Number(slab.reserved_quantity ?? 0);
    const available = Math.max(0, Math.floor(quantity - reserved));
    const maxUnits = Math.min(available, 24);
    for (let i = 0; i < maxUnits; i += 1) {
      bucket.units.push({
        id: i === 0 ? String(slab.id) : `${String(slab.id)}#${i + 1}`,
        width,
        height,
        stoneType,
        stoneName: bucket.stoneName,
        thicknessMm,
        source: "stock",
        costPerUnit: Math.max(0, Number(slab.cost_per_unit ?? 0)),
      });
    }
  }

  for (const offcut of offcuts) {
    if (normalizeText(offcut.stone_type) !== stoneType) continue;
    const offcutThickness = Number(offcut.thickness_mm ?? NaN);
    if (!Number.isFinite(offcutThickness) || offcutThickness !== thicknessMm) continue;

    const bucket = ensureBucket(offcut.stone_name);
    if (!bucket) continue;
    const width = Number(offcut.width_mm ?? NaN);
    const height = Number(offcut.length_mm ?? NaN);
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) continue;

    const quantity = Math.max(0, Math.floor(Number(offcut.quantity ?? 0)));
    const maxUnits = Math.min(quantity, 24);
    for (let i = 0; i < maxUnits; i += 1) {
      bucket.units.push({
        id: `offcut:${String(offcut.id)}:${i + 1}`,
        width,
        height,
        stoneType,
        stoneName: bucket.stoneName,
        thicknessMm,
        source: "offcut",
        costPerUnit: 0,
      });
    }
  }

  for (const material of materialDefs) {
    const brandId = String(material.brand_id ?? "");
    if (!brandId || brandStoneTypeById.get(brandId) !== stoneType) continue;

    const materialThickness = Number(material.thickness_mm ?? NaN);
    if (!Number.isFinite(materialThickness) || materialThickness !== thicknessMm) continue;

    const bucket = ensureBucket(material.material_name);
    if (!bucket) continue;
    const width = Number(material.width_mm ?? NaN);
    const height = Number(material.length_mm ?? NaN);
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) continue;

    const inventoryCount = Math.max(0, Math.floor(Number(material.inventory_count ?? 0)));
    const canBuyMore = Boolean(material.can_buy_more ?? false);
    const qty = inventoryCount > 0 ? inventoryCount : (canBuyMore ? 1 : 0);
    const maxUnits = Math.min(qty, 8);
    for (let i = 0; i < maxUnits; i += 1) {
      bucket.units.push({
        id: `supplier:${String(material.id)}:${i + 1}`,
        width,
        height,
        stoneType,
        stoneName: bucket.stoneName,
        thicknessMm,
        source: "supplier",
        costPerUnit: Math.max(0, Number(material.unit_cost ?? 0)),
      });
    }
  }

  return byStone;
}

function mapPartForCandidate({
  part,
  stoneType,
  thicknessMm,
  materialName,
}: {
  part: NormalizedRecommendationPart;
  stoneType: string;
  thicknessMm: number;
  materialName: string;
}): OptimizerPart {
  return {
    id: part.id,
    name: part.name,
    width: part.width,
    height: part.height,
    shapeType: part.shapeType,
    shapeData: part.shapeData,
    allowRotation: part.allowRotation,
    isLocked: false,
    stoneType,
    materialName,
    thicknessMm,
  };
}

function mapUnitToOptimizerSlab(unit: RecommendationSlabUnit): OptimizerSlab {
  return {
    id: unit.id,
    width: unit.width,
    height: unit.height,
    name: `${unit.stoneName} (${unit.source})`,
    stoneType: unit.stoneType,
    stoneName: unit.stoneName,
    thicknessMm: unit.thicknessMm,
  };
}

function normalizeShapeType(value: unknown): "rectangle" | "l_shape" | "circle" | "arc" {
  const v = normalizeText(value);
  if (v === "l_shape" || v === "circle" || v === "arc") return v;
  return "rectangle";
}

function normalizeShapeData(
  shapeType: "rectangle" | "l_shape" | "circle" | "arc",
  value: unknown,
): OptimizerPart["shapeData"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const data = value as Record<string, unknown>;

  if (shapeType === "l_shape") {
    const mainWidth = Number(data.mainWidth ?? data.main_width ?? NaN);
    const mainHeight = Number(data.mainHeight ?? data.main_height ?? NaN);
    const cutoutWidth = Number(data.cutoutWidth ?? data.cutout_width ?? NaN);
    const cutoutHeight = Number(data.cutoutHeight ?? data.cutout_height ?? NaN);
    const cutoutPosition = String(data.cutoutPosition ?? data.cutout_position ?? "");
    if (
      Number.isFinite(mainWidth) && mainWidth > 0 &&
      Number.isFinite(mainHeight) && mainHeight > 0 &&
      Number.isFinite(cutoutWidth) && cutoutWidth >= 0 &&
      Number.isFinite(cutoutHeight) && cutoutHeight >= 0 &&
      /^(top-left|top-right|bottom-left|bottom-right)$/.test(cutoutPosition)
    ) {
      return {
        mainWidth,
        mainHeight,
        cutoutWidth,
        cutoutHeight,
        cutoutPosition: cutoutPosition as "top-left" | "top-right" | "bottom-left" | "bottom-right",
      };
    }
  }

  if (shapeType === "circle") {
    const radius = Number(data.radius ?? NaN);
    if (Number.isFinite(radius) && radius > 0) return { radius };
  }

  if (shapeType === "arc") {
    const radius = Number(data.radius ?? NaN);
    const startAngle = Number(data.startAngle ?? data.start_angle ?? 0);
    const endAngle = Number(data.endAngle ?? data.end_angle ?? 180);
    if (Number.isFinite(radius) && radius > 0 && Number.isFinite(startAngle) && Number.isFinite(endAngle)) {
      return { radius, startAngle, endAngle };
    }
  }

  return undefined;
}

function resolvePartDimensions(part: any): { width: number; height: number } | null {
  let width = toPositiveNumber(part.width_mm) ?? toPositiveNumber(part.width);
  let height = toPositiveNumber(part.length_mm) ?? toPositiveNumber(part.length);

  if ((width == null || height == null) && part?.shape_data && typeof part.shape_data === "object") {
    const shapeType = normalizeShapeType(part.shape_type);
    const data = part.shape_data as Record<string, unknown>;

    if (shapeType === "circle" || shapeType === "arc") {
      const radius = toPositiveNumber(data.radius);
      if (radius != null) {
        width = width ?? radius * 2;
        height = height ?? radius * 2;
      }
    }

    if (shapeType === "l_shape") {
      width = width ?? toPositiveNumber(data.mainWidth) ?? toPositiveNumber(data.main_width);
      height = height ?? toPositiveNumber(data.mainHeight) ?? toPositiveNumber(data.main_height);
    }
  }

  if (width == null || height == null) return null;
  return { width, height };
}

function resolvePartMaterialContext({
  part,
  materialDefById,
  materialDefsByName,
  brandStoneTypeById,
  stockById,
  offcutById,
}: {
  part: any;
  materialDefById: Map<string, any>;
  materialDefsByName: Map<string, any[]>;
  brandStoneTypeById: Map<string, string>;
  stockById: Map<string, any>;
  offcutById: Map<string, any>;
}): { stoneType: string; thicknessMm: number } | null {
  let stoneType = normalizeText(part.stone_type);
  let thicknessMm = toPositiveNumber(part.thickness_mm);

  const materialDefinitionId = String(part.material_definition_id ?? "");
  const materialDefinition = materialDefinitionId ? materialDefById.get(materialDefinitionId) : null;
  if (materialDefinition) {
    stoneType = stoneType || brandStoneTypeById.get(String(materialDefinition.brand_id ?? "")) || "";
    thicknessMm = thicknessMm ?? toPositiveNumber(materialDefinition.thickness_mm);
  }

  if (!stoneType || thicknessMm == null) {
    const assignedSlabId = String(part.assigned_slab_id ?? "");
    const slab = assignedSlabId ? stockById.get(assignedSlabId) : null;
    if (slab) {
      stoneType = stoneType || normalizeText(slab.stone_type);
      thicknessMm = thicknessMm ?? toPositiveNumber(slab.thickness_mm);
    }
  }

  if (!stoneType || thicknessMm == null) {
    const assignedOffcutId = String(part.assigned_offcut_id ?? "");
    const offcut = assignedOffcutId ? offcutById.get(assignedOffcutId) : null;
    if (offcut) {
      stoneType = stoneType || normalizeText(offcut.stone_type);
      thicknessMm = thicknessMm ?? toPositiveNumber(offcut.thickness_mm);
    }
  }

  if (!stoneType || thicknessMm == null) {
    const materialName = normalizeText(part.material_name);
    if (materialName) {
      const matches = materialDefsByName.get(materialName) ?? [];
      if (matches.length === 1) {
        const only = matches[0];
        stoneType = stoneType || brandStoneTypeById.get(String(only.brand_id ?? "")) || "";
        thicknessMm = thicknessMm ?? toPositiveNumber(only.thickness_mm);
      }
    }
  }

  if (!stoneType || thicknessMm == null) return null;
  return { stoneType, thicknessMm };
}

function evaluateCandidate({
  stoneName,
  partsCount,
  slabs,
  units,
  result,
}: {
  stoneName: string;
  partsCount: number;
  slabs: OptimizerSlab[];
  units: RecommendationSlabUnit[];
  result: OptimizerResult;
}): CandidateEvaluation {
  const slabById = new Map(slabs.map((slab) => [slab.id, slab]));
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const usedSlabIds = new Set(result.placements.map((placement) => placement.slabId));

  let usedSlabArea = 0;
  let placedArea = 0;
  let estimatedCost = 0;
  const sourceUsage = { stock: 0, offcut: 0, supplier: 0 };

  for (const placement of result.placements) {
    placedArea += Math.max(0, Number(placement.width) * Number(placement.height));
  }

  for (const slabId of usedSlabIds) {
    const slab = slabById.get(slabId);
    if (slab) usedSlabArea += Math.max(0, Number(slab.width) * Number(slab.height));

    const unit = unitById.get(slabId);
    if (unit) {
      estimatedCost += unit.costPerUnit;
      if (unit.source === "stock") sourceUsage.stock += 1;
      if (unit.source === "offcut") sourceUsage.offcut += 1;
      if (unit.source === "supplier") sourceUsage.supplier += 1;
    }
  }

  const wastePercentage = usedSlabArea > 0
    ? ((usedSlabArea - placedArea) / usedSlabArea) * 100
    : 100;
  const unplacedParts = result.unplacedParts.length;
  const placedParts = Math.max(0, partsCount - unplacedParts);
  const availableArea = candidateAvailableArea(units);
  const score =
    (unplacedParts * 1_000_000) +
    (usedSlabIds.size * 1_000) +
    (wastePercentage * 10) +
    (estimatedCost * 0.01);

  return {
    stoneName,
    placedParts,
    unplacedParts,
    usedSlabUnits: usedSlabIds.size,
    wastePercentage,
    estimatedCost,
    sourceUsage,
    availableUnits: units.length,
    availableArea,
    score,
  };
}

function candidateAvailableArea(units: RecommendationSlabUnit[]): number {
  return units.reduce((sum, unit) => sum + (Math.max(0, unit.width) * Math.max(0, unit.height)), 0);
}

function formatStoneRecommendationReply(report: StoneUsageRecommendation): string {
  const lines: string[] = [];
  lines.push(`Optimization scan complete for ${report.projectName}.`);
  lines.push(`Kerf used in simulation: ${report.kerfWidth} mm.`);
  lines.push("Grain constraints are approximated via each part's allow_rotation setting.");

  if (report.skippedParts > 0) {
    lines.push(`Skipped ${report.skippedParts} part(s) due to missing stone type/thickness/dimensions.`);
  }

  if (report.groups.length === 0) {
    lines.push("No valid material groups were found on project parts, so no optimization recommendation could be computed.");
    return lines.join("\n");
  }

  for (const group of report.groups) {
    lines.push("");
    lines.push(`Group ${group.stoneType} @ ${group.thicknessMm}mm (${group.partCount} parts):`);

    if (!group.best) {
      lines.push("- No compatible stock/off-cut/supplier slabs were found for simulation.");
      continue;
    }

    lines.push(
      `- Best: ${group.best.stoneName} -> placed ${group.best.placedParts}/${group.partCount}, ` +
      `unplaced ${group.best.unplacedParts}, slabs used ${group.best.usedSlabUnits}, ` +
      `waste ${group.best.wastePercentage.toFixed(1)}%.`,
    );
    lines.push(
      `- Source usage: stock ${group.best.sourceUsage.stock}, offcuts ${group.best.sourceUsage.offcut}, supplier ${group.best.sourceUsage.supplier}.`,
    );
    lines.push(
      `- Candidate capacity: ${group.best.availableUnits} slab unit(s), total area ${Math.round(group.best.availableArea)} mm^2.`,
    );

    if (group.alternatives.length > 0) {
      const altText = group.alternatives.map((alt) =>
        `${alt.stoneName} (${alt.placedParts}/${group.partCount} placed, ${alt.wastePercentage.toFixed(1)}% waste)`
      ).join("; ");
      lines.push(`- Alternatives: ${altText}.`);
    }
  }

  return lines.join("\n");
}

function detectProjectOptimizationIntent(message: string): { detected: boolean; mode: OptimizationMode } {
  const text = normalizeText(message);
  if (!text) return { detected: false, mode: "apply" };

  const hasOptimizationIntent =
    /\boptimi[sz]e\b/.test(text) ||
    /\boptimi[sz]e project\b/.test(text) ||
    /\boptimi[sz]e layout\b/.test(text) ||
    /\brun optimization\b/.test(text) ||
    /\brun nesting\b/.test(text) ||
    /\bnesting\b/.test(text) ||
    /\bnest\b/.test(text);

  if (!hasOptimizationIntent) {
    return { detected: false, mode: "apply" };
  }

  const analysisOnly =
    /\banaly[sz]e only\b/.test(text) ||
    /\banalysis only\b/.test(text) ||
    /\bpreview\b/.test(text) ||
    /\bwhat slabs\b/.test(text) ||
    /\bwhat offcuts\b/.test(text) ||
    /\bwhat off-cuts\b/.test(text) ||
    /\bdon['’]t apply\b/.test(text) ||
    /\bdo not apply\b/.test(text) ||
    /\bno changes\b/.test(text);

  return { detected: true, mode: analysisOnly ? "analysis" : "apply" };
}

async function runProjectOptimization({
  supabase,
  projectId,
  mode,
}: {
  supabase: ReturnType<typeof createClient>;
  projectId: string;
  mode: OptimizationMode;
}): Promise<AssistantChatOptimizationResponse> {
  const context = await loadProjectOptimizationContext({ supabase, projectId });
  const selection = findBestMaterialSourcesForProject(context);

  let layoutApplication: AssistantChatLayoutApplicationResult | undefined;
  let finalLayoutUnits = [...context.layoutSlabUnits];
  const selectedSlabCount = selection.selectedSlabs.reduce((sum, slab) => sum + slab.selectedQty, 0);

  if (mode === "apply" && selectedSlabCount > 0) {
    const application = await applySelectedSlabsToLayout({
      supabase,
      projectId,
      selectedSlabs: selection.selectedSlabs,
      existingLayoutUnitIds: new Set(context.layoutSlabUnits.map((unit) => unit.unitId)),
    });
    layoutApplication = application.result;
    if (application.newLayoutUnits.length > 0) {
      finalLayoutUnits = [...finalLayoutUnits, ...application.newLayoutUnits];
    }
  }

  const optimizationExecution = buildProjectOptimizationExecution({
    context,
    finalLayoutUnits,
    selectedOffcuts: selection.selectedOffcuts,
    selectedSlabs: selection.selectedSlabs,
    layoutApplication,
    reasons: selection.reasons,
  });

  return {
    intent: "project_optimization",
    mode,
    projectId,
    selectedOffcuts: selection.selectedOffcuts,
    selectedSlabs: selection.selectedSlabs,
    rejectedCandidates: selection.rejectedCandidates,
    reasons: optimizationExecution.reasons,
    layoutApplication,
    optimization: optimizationExecution.optimization,
  };
}

async function loadProjectOptimizationContext({
  supabase,
  projectId,
}: {
  supabase: ReturnType<typeof createClient>;
  projectId: string;
}): Promise<ProjectOptimizationContext> {
  const [projectResult, jobSettingsResult, partsResult, stockResult, offCutsResult, materialDefsResult, brandsResult, layoutUnitsResult] = await Promise.all([
    supabase
      .from("projects")
      .select("id,name,kerf_width_mm,settings")
      .eq("id", projectId)
      .maybeSingle(),
    supabase
      .from("job_settings")
      .select("blade_kerf_mm")
      .eq("project_id", projectId)
      .maybeSingle(),
    supabase
      .from("parts")
      .select("id,name,width_mm,length_mm,width,length,shape_type,shape_data,allow_rotation,is_locked,position_x,position_y,rotation_degrees,assigned_slab_id,assigned_offcut_id,material_definition_id,material_name,stone_type,thickness_mm")
      .eq("project_id", projectId)
      .order("sort_order", { ascending: true })
      .limit(500),
    supabase
      .from("stock_slabs")
      .select("id,stone_name,stone_type,thickness_mm,width_mm,length_mm,quantity,reserved_quantity,cost_per_unit")
      .order("stone_name", { ascending: true })
      .limit(1200),
    supabase
      .from("off_cuts")
      .select("id,stone_name,stone_type,thickness_mm,width_mm,length_mm,quantity,shape_type")
      .order("stone_name", { ascending: true })
      .limit(1200),
    supabase
      .from("material_definitions")
      .select("id,brand_id,material_name,thickness_mm")
      .order("material_name", { ascending: true })
      .limit(1200),
    supabase
      .from("material_brands")
      .select("id,stone_type")
      .limit(1200),
    supabase
      .from("layout_slab_units")
      .select("id,slab_id,stock_slabs(id,stone_name,stone_type,thickness_mm,width_mm,length_mm)")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true })
      .limit(800),
  ]);

  if (projectResult.error || !projectResult.data) {
    throw new Error("Project was not found or cannot be accessed.");
  }
  if (partsResult.error) throw partsResult.error;
  if (stockResult.error) throw stockResult.error;
  if (offCutsResult.error) throw offCutsResult.error;
  if (materialDefsResult.error) throw materialDefsResult.error;
  if (brandsResult.error) throw brandsResult.error;
  if (layoutUnitsResult.error) throw layoutUnitsResult.error;
  if (jobSettingsResult.error && jobSettingsResult.error.code !== "PGRST116") throw jobSettingsResult.error;

  const brandStoneTypeById = new Map<string, string>();
  for (const brand of brandsResult.data ?? []) {
    const id = String(brand.id ?? "");
    const stoneType = normalizeText(brand.stone_type);
    if (id && stoneType) brandStoneTypeById.set(id, stoneType);
  }

  const materialDefById = new Map<string, any>();
  const materialDefsByName = new Map<string, any[]>();
  for (const material of materialDefsResult.data ?? []) {
    const id = String(material.id ?? "");
    if (id) materialDefById.set(id, material);
    const key = normalizeText(material.material_name);
    if (!key) continue;
    const existing = materialDefsByName.get(key);
    if (existing) existing.push(material);
    else materialDefsByName.set(key, [material]);
  }

  const stockById = new Map<string, any>();
  for (const slab of stockResult.data ?? []) {
    const id = String(slab.id ?? "");
    if (id) stockById.set(id, slab);
  }

  const offcutById = new Map<string, any>();
  for (const offcut of offCutsResult.data ?? []) {
    const id = String(offcut.id ?? "");
    if (id) offcutById.set(id, offcut);
  }

  const layoutSlabUnits: LayoutStockSlabUnit[] = ((layoutUnitsResult.data ?? []) as Array<{
    id: string;
    slab_id: string;
    stock_slabs: {
      id: string;
      stone_name: string;
      stone_type: string;
      thickness_mm: number;
      width_mm: number;
      length_mm: number;
    } | null;
  }>)
    .filter((row) => row.stock_slabs)
    .map((row) => ({
      unitId: String(row.id),
      slabId: String(row.slab_id),
      stoneName: String(row.stock_slabs?.stone_name ?? ""),
      stoneType: String(row.stock_slabs?.stone_type ?? ""),
      thicknessMm: Number(row.stock_slabs?.thickness_mm ?? 0),
      width: Number(row.stock_slabs?.width_mm ?? 0),
      height: Number(row.stock_slabs?.length_mm ?? 0),
    }))
    .filter((row) => row.stoneName && row.stoneType && row.width > 0 && row.height > 0);

  const projectSettings = (projectResult.data.settings && typeof projectResult.data.settings === "object")
    ? projectResult.data.settings as Record<string, unknown>
    : {};
  const kerfFromProject = Number(projectResult.data.kerf_width_mm ?? NaN);
  const kerfFromJobSettings = Number(jobSettingsResult.data?.blade_kerf_mm ?? NaN);
  const kerfWidth = Math.max(
    0,
    Number.isFinite(kerfFromProject)
      ? kerfFromProject
      : (Number.isFinite(kerfFromJobSettings) ? kerfFromJobSettings : 3),
  );

  return {
    project: {
      id: String(projectResult.data.id),
      name: String(projectResult.data.name ?? "Current project"),
      kerfWidth,
      algorithm: resolveProjectOptimizationAlgorithm(projectSettings),
    },
    parts: partsResult.data ?? [],
    stockSlabs: stockResult.data ?? [],
    offCuts: offCutsResult.data ?? [],
    layoutSlabUnits,
    materialDefById,
    materialDefsByName,
    brandStoneTypeById,
    stockById,
    offcutById,
    layoutSlabIdSet: new Set(layoutSlabUnits.map((unit) => unit.slabId)),
  };
}

function resolveProjectOptimizationAlgorithm(settings: Record<string, unknown>): NestingAlgorithm {
  const raw = normalizeText(
    settings.algorithm ??
    settings.nesting_algorithm ??
    settings.nestingAlgorithm ??
    settings.optimizer_algorithm ??
    settings.optimizerAlgorithm,
  );
  if (raw === "skyline" || raw === "maximal-rectangles") return raw;
  return "bottom-left";
}

function findBestMaterialSourcesForProject(context: ProjectOptimizationContext): {
  selectedOffcuts: AssistantChatSelectedOffcut[];
  selectedSlabs: AssistantChatSelectedSlab[];
  rejectedCandidates: AssistantChatRejectedCandidate[];
  reasons: string[];
} {
  const reasons: string[] = [];
  const rejectedCandidates: AssistantChatRejectedCandidate[] = [];
  const pendingParts = normalizePendingProjectParts(context, reasons);

  if (pendingParts.length === 0) {
    return {
      selectedOffcuts: [],
      selectedSlabs: [],
      rejectedCandidates,
      reasons,
    };
  }

  const groups = buildProjectOptimizationGroups(pendingParts);
  const consumedOffcuts = new Set<string>();
  const consumedLayoutUnits = new Set<string>();
  const consumedStockUnits = new Set<string>();
  const selectedOffcutUnits: ProjectOptimizationSurface[] = [];
  const selectedStockUnits: ProjectOptimizationSurface[] = [];

  for (const group of groups) {
    const plan = chooseBestPlanForGroup({
      group,
      context,
      consumedOffcuts,
      consumedLayoutUnits,
      consumedStockUnits,
      rejectedCandidates,
    });

    if (!plan) {
      const hintText = group.materialHint ? ` for ${group.materialHint}` : "";
      reasons.push(
        `No compatible material sources were found for ${group.parts.length} part(s) in ${group.stoneType} ${group.thicknessMm}mm${hintText}.`,
      );
      continue;
    }

    selectedOffcutUnits.push(...plan.selectedOffcuts);
    selectedStockUnits.push(...plan.selectedStockUnits);
    plan.reasons.forEach((reason) => reasons.push(reason));

    plan.selectedOffcuts.forEach((surface) => consumedOffcuts.add(surface.optimizerSlabId));
    plan.selectedLayoutUnits.forEach((surface) => consumedLayoutUnits.add(surface.sourceId));
    plan.selectedStockUnits.forEach((surface) => consumedStockUnits.add(surface.optimizerSlabId));
  }

  if (selectedOffcutUnits.length === 0) {
    reasons.push("No compatible off-cuts were selected for the pending project parts.");
  }
  if (selectedStockUnits.length === 0) {
    reasons.push("No new stock slabs needed to be selected beyond the current layout context.");
  }

  return {
    selectedOffcuts: summarizeSelectedOffcuts(selectedOffcutUnits),
    selectedSlabs: summarizeSelectedSlabs(selectedStockUnits),
    rejectedCandidates: dedupeRejectedCandidates(rejectedCandidates).slice(0, 80),
    reasons: dedupeStrings(reasons),
  };
}

function normalizePendingProjectParts(
  context: ProjectOptimizationContext,
  reasons: string[],
): NormalizedProjectPart[] {
  const parts: NormalizedProjectPart[] = [];
  let assignedParts = 0;
  let skippedForMaterial = 0;
  let skippedForDimensions = 0;

  for (const part of context.parts) {
    if (part.assigned_slab_id || part.assigned_offcut_id) {
      assignedParts += 1;
      continue;
    }

    const dimensions = resolvePartDimensions(part);
    if (!dimensions) {
      skippedForDimensions += 1;
      continue;
    }

    const material = resolvePartMaterialContext({
      part,
      materialDefById: context.materialDefById,
      materialDefsByName: context.materialDefsByName,
      brandStoneTypeById: context.brandStoneTypeById,
      stockById: context.stockById,
      offcutById: context.offcutById,
    });
    if (!material) {
      skippedForMaterial += 1;
      continue;
    }

    const materialHints = inferPartMaterialHints({
      part,
      materialDefById: context.materialDefById,
      stockById: context.stockById,
      offcutById: context.offcutById,
    });

    parts.push({
      id: String(part.id),
      name: String(part.name ?? "Part"),
      width: dimensions.width,
      height: dimensions.height,
      shapeType: normalizeShapeType(part.shape_type),
      shapeData: normalizeShapeData(normalizeShapeType(part.shape_type), part.shape_data),
      allowRotation: Boolean(part.allow_rotation ?? true),
      stoneType: material.stoneType,
      thicknessMm: material.thicknessMm,
      materialHint: materialHints[0] ?? null,
      normalizedMaterialHint: materialHints[0] ? normalizeText(materialHints[0]) : null,
    });
  }

  if (assignedParts > 0) {
    reasons.push(`${assignedParts} part(s) were excluded because they are already assigned to a slab or off-cut.`);
  }
  if (skippedForMaterial > 0) {
    reasons.push(`${skippedForMaterial} part(s) were skipped because their material or thickness could not be inferred.`);
  }
  if (skippedForDimensions > 0) {
    reasons.push(`${skippedForDimensions} part(s) were skipped because their usable dimensions are incomplete.`);
  }
  if (parts.length === 0) {
    reasons.push("No unassigned project parts are ready for optimization.");
  }

  return parts;
}

function inferPartMaterialHints({
  part,
  materialDefById,
  stockById,
  offcutById,
}: {
  part: any;
  materialDefById: Map<string, any>;
  stockById: Map<string, any>;
  offcutById: Map<string, any>;
}): string[] {
  const hints: string[] = [];
  const directMaterial = String(part.material_name ?? "").trim();
  if (directMaterial) hints.push(directMaterial);

  const materialDefinition = part.material_definition_id
    ? materialDefById.get(String(part.material_definition_id))
    : null;
  const definitionMaterial = String(materialDefinition?.material_name ?? "").trim();
  if (definitionMaterial) hints.push(definitionMaterial);

  const assignedSlab = part.assigned_slab_id ? stockById.get(String(part.assigned_slab_id)) : null;
  const slabStone = String(assignedSlab?.stone_name ?? "").trim();
  if (slabStone) hints.push(slabStone);

  const assignedOffcut = part.assigned_offcut_id ? offcutById.get(String(part.assigned_offcut_id)) : null;
  const offcutStone = String(assignedOffcut?.stone_name ?? "").trim();
  if (offcutStone) hints.push(offcutStone);

  return Array.from(new Map(hints.map((hint) => [normalizeText(hint), hint])).values());
}

function buildProjectOptimizationGroups(parts: NormalizedProjectPart[]): ProjectOptimizationPartGroup[] {
  const groups = new Map<string, ProjectOptimizationPartGroup>();

  for (const part of parts) {
    const hintKey = part.normalizedMaterialHint ?? "*";
    const key = `${part.stoneType}|${part.thicknessMm}|${hintKey}`;
    const existing = groups.get(key);
    if (existing) {
      existing.parts.push(part);
      continue;
    }
    groups.set(key, {
      key,
      stoneType: part.stoneType,
      thicknessMm: part.thicknessMm,
      materialHint: part.materialHint,
      normalizedMaterialHint: part.normalizedMaterialHint,
      parts: [part],
    });
  }

  return Array.from(groups.values()).sort((a, b) => {
    const hintScore = Number(Boolean(b.normalizedMaterialHint)) - Number(Boolean(a.normalizedMaterialHint));
    if (hintScore !== 0) return hintScore;
    return b.parts.length - a.parts.length;
  });
}

function chooseBestPlanForGroup({
  group,
  context,
  consumedOffcuts,
  consumedLayoutUnits,
  consumedStockUnits,
  rejectedCandidates,
}: {
  group: ProjectOptimizationPartGroup;
  context: ProjectOptimizationContext;
  consumedOffcuts: Set<string>;
  consumedLayoutUnits: Set<string>;
  consumedStockUnits: Set<string>;
  rejectedCandidates: AssistantChatRejectedCandidate[];
}): ProjectOptimizationGroupPlan | null {
  const candidateNames = collectEligibleMaterialNames({
    group,
    context,
    consumedOffcuts,
    consumedLayoutUnits,
    consumedStockUnits,
    rejectedCandidates,
  });

  let bestPlan: ProjectOptimizationGroupPlan | null = null;
  for (const materialName of candidateNames) {
    const plan = buildPlanForGroupMaterial({
      materialName,
      normalizedMaterialName: normalizeText(materialName),
      group,
      context,
      consumedOffcuts,
      consumedLayoutUnits,
      consumedStockUnits,
      rejectedCandidates,
    });
    if (!plan) continue;
    if (!bestPlan || plan.score < bestPlan.score) {
      bestPlan = plan;
    }
  }

  return bestPlan;
}

function collectEligibleMaterialNames({
  group,
  context,
  consumedOffcuts,
  consumedLayoutUnits,
  consumedStockUnits,
  rejectedCandidates,
}: {
  group: ProjectOptimizationPartGroup;
  context: ProjectOptimizationContext;
  consumedOffcuts: Set<string>;
  consumedLayoutUnits: Set<string>;
  consumedStockUnits: Set<string>;
  rejectedCandidates: AssistantChatRejectedCandidate[];
}): string[] {
  const names = new Map<string, string>();

  for (const surface of buildEligibleOffcutSurfaces({
    group,
    context,
    consumedOffcuts,
    rejectedCandidates,
  })) {
    names.set(surface.normalizedStoneName, surface.stoneName);
  }
  for (const surface of buildEligibleLayoutSurfaces({
    group,
    context,
    consumedLayoutUnits,
  })) {
    names.set(surface.normalizedStoneName, surface.stoneName);
  }
  for (const surface of buildEligibleStockSurfaces({
    group,
    context,
    consumedStockUnits,
    rejectedCandidates,
  })) {
    names.set(surface.normalizedStoneName, surface.stoneName);
  }

  return Array.from(names.values()).sort((a, b) => {
    const aIsHint = normalizeText(a) === group.normalizedMaterialHint;
    const bIsHint = normalizeText(b) === group.normalizedMaterialHint;
    if (aIsHint !== bIsHint) return Number(bIsHint) - Number(aIsHint);
    return a.localeCompare(b);
  });
}

function buildPlanForGroupMaterial({
  materialName,
  normalizedMaterialName,
  group,
  context,
  consumedOffcuts,
  consumedLayoutUnits,
  consumedStockUnits,
  rejectedCandidates,
}: {
  materialName: string;
  normalizedMaterialName: string;
  group: ProjectOptimizationPartGroup;
  context: ProjectOptimizationContext;
  consumedOffcuts: Set<string>;
  consumedLayoutUnits: Set<string>;
  consumedStockUnits: Set<string>;
  rejectedCandidates: AssistantChatRejectedCandidate[];
}): ProjectOptimizationGroupPlan | null {
  const optimizerParts = group.parts.map((part) => ({
    id: part.id,
    name: part.name,
    width: part.width,
    height: part.height,
    shapeType: part.shapeType,
    shapeData: part.shapeData,
    allowRotation: part.allowRotation,
    isLocked: false,
    stoneType: group.stoneType,
    materialName,
    thicknessMm: group.thicknessMm,
  }) as OptimizerPart);

  const selectedOffcuts: ProjectOptimizationSurface[] = [];
  const selectedLayoutUnits: ProjectOptimizationSurface[] = [];
  const selectedStockUnits: ProjectOptimizationSurface[] = [];
  let optimizationResult: OptimizerResult | null = null;

  const offcuts = buildEligibleOffcutSurfaces({
    group,
    context,
    consumedOffcuts,
    rejectedCandidates,
  }).filter((surface) => surface.normalizedStoneName === normalizedMaterialName);
  const layoutUnits = buildEligibleLayoutSurfaces({
    group,
    context,
    consumedLayoutUnits,
  }).filter((surface) => surface.normalizedStoneName === normalizedMaterialName);
  const stockUnits = buildEligibleStockSurfaces({
    group,
    context,
    consumedStockUnits,
    rejectedCandidates,
  }).filter((surface) => surface.normalizedStoneName === normalizedMaterialName);

  const tryAddSurfaces = (surfaces: ProjectOptimizationSurface[], target: ProjectOptimizationSurface[]) => {
    for (const surface of surfaces) {
      target.push(surface);
      const slabs = [...selectedOffcuts, ...selectedLayoutUnits, ...selectedStockUnits].map(surfaceToOptimizerSlab);
      optimizationResult = optimizeNesting({
        parts: optimizerParts,
        slabs,
        kerfWidth: context.project.kerfWidth,
        algorithm: context.project.algorithm,
      });
      if (optimizationResult.unplacedParts.length === 0) {
        return;
      }
    }
  };

  tryAddSurfaces(offcuts, selectedOffcuts);

  if (!optimizationResult || optimizationResult.unplacedParts.length > 0) {
    tryAddSurfaces(layoutUnits, selectedLayoutUnits);
  }

  if (!optimizationResult || optimizationResult.unplacedParts.length > 0) {
    tryAddSurfaces(stockUnits, selectedStockUnits);
  }

  if (!optimizationResult) {
    return null;
  }

  const reasons: string[] = [];
  if (selectedOffcuts.length > 0) {
    reasons.push(
      `Selected ${selectedOffcuts.length} off-cut surface(s) first for ${materialName} ${group.thicknessMm}mm.`,
    );
  }
  if (group.materialHint && normalizedMaterialName !== group.normalizedMaterialHint) {
    reasons.push(
      `No exact ${group.materialHint} match was available for ${group.stoneType} ${group.thicknessMm}mm, so ${materialName} was used as the closest compatible fallback.`,
    );
  }

  const wastePenalty = optimizationResult.slabUsage.reduce((sum, slab) => sum + Math.max(0, slab.wastePercentage), 0);
  const score =
    (optimizationResult.unplacedParts.length * 1_000_000) +
    (selectedStockUnits.length * 10_000) +
    (selectedLayoutUnits.length * 500) +
    wastePenalty +
    (group.materialHint && normalizedMaterialName !== group.normalizedMaterialHint ? 100 : 0);

  return {
    materialName,
    selectedOffcuts,
    selectedLayoutUnits,
    selectedStockUnits,
    optimizerParts,
    optimizerSlabs: [...selectedOffcuts, ...selectedLayoutUnits, ...selectedStockUnits].map(surfaceToOptimizerSlab),
    optimizationResult,
    reasons,
    score,
  };
}

function buildEligibleOffcutSurfaces({
  group,
  context,
  consumedOffcuts,
  rejectedCandidates,
}: {
  group: ProjectOptimizationPartGroup;
  context: ProjectOptimizationContext;
  consumedOffcuts: Set<string>;
  rejectedCandidates: AssistantChatRejectedCandidate[];
}): ProjectOptimizationSurface[] {
  const surfaces: ProjectOptimizationSurface[] = [];

  for (const offcut of context.offCuts) {
    const stoneName = String(offcut.stone_name ?? "").trim();
    const stoneType = normalizeText(offcut.stone_type);
    const thicknessMm = Number(offcut.thickness_mm ?? NaN);
    const availableQty = Math.max(0, Math.floor(Number(offcut.quantity ?? 0)));
    const shapeType = normalizeShapeType(offcut.shape_type);

    if (!stoneName || stoneType !== group.stoneType || thicknessMm !== group.thicknessMm) continue;
    if (availableQty <= 0) {
      rejectedCandidates.push({
        source: "offcut",
        id: String(offcut.id),
        stoneName,
        stoneType,
        reason: "No available quantity remained.",
      });
      continue;
    }
    if (shapeType !== "rectangle") {
      rejectedCandidates.push({
        source: "offcut",
        id: String(offcut.id),
        stoneName,
        stoneType,
        reason: "Only rectangular off-cuts are supported by the current optimizer path.",
      });
      continue;
    }

    const width = Number(offcut.width_mm ?? NaN);
    const height = Number(offcut.length_mm ?? NaN);
    if (!canSurfaceFitAnyPart(width, height, group.parts)) {
      rejectedCandidates.push({
        source: "offcut",
        id: String(offcut.id),
        stoneName,
        stoneType,
        reason: "Usable dimensions are too small for all pending parts in this group.",
      });
      continue;
    }

    const maxUnits = Math.min(availableQty, 12);
    for (let index = 0; index < maxUnits; index += 1) {
      const optimizerSlabId = `offcut:${String(offcut.id)}:${index + 1}`;
      if (consumedOffcuts.has(optimizerSlabId)) continue;
      surfaces.push({
        source: "offcut",
        sourceId: String(offcut.id),
        optimizerSlabId,
        stoneName,
        normalizedStoneName: normalizeText(stoneName),
        stoneType,
        thicknessMm,
        width,
        height,
        availableQty,
        reason: "Compatible off-cut",
      });
    }
  }

  return sortProjectOptimizationSurfaces(group.parts, surfaces);
}

function buildEligibleLayoutSurfaces({
  group,
  context,
  consumedLayoutUnits,
}: {
  group: ProjectOptimizationPartGroup;
  context: ProjectOptimizationContext;
  consumedLayoutUnits: Set<string>;
}): ProjectOptimizationSurface[] {
  return sortProjectOptimizationSurfaces(
    group.parts,
    context.layoutSlabUnits
      .filter((unit) => {
        if (consumedLayoutUnits.has(unit.unitId)) return false;
        if (normalizeText(unit.stoneType) !== group.stoneType) return false;
        if (Number(unit.thicknessMm ?? NaN) !== group.thicknessMm) return false;
        return canSurfaceFitAnyPart(unit.width, unit.height, group.parts);
      })
      .map((unit) => ({
        source: "layout" as const,
        sourceId: unit.unitId,
        optimizerSlabId: unit.unitId,
        slabId: unit.slabId,
        stoneName: unit.stoneName,
        normalizedStoneName: normalizeText(unit.stoneName),
        stoneType: normalizeText(unit.stoneType),
        thicknessMm: Number(unit.thicknessMm ?? 0),
        width: Number(unit.width ?? 0),
        height: Number(unit.height ?? 0),
        availableQty: 1,
        reason: "Already applied to the project layout",
      })),
  );
}

function buildEligibleStockSurfaces({
  group,
  context,
  consumedStockUnits,
  rejectedCandidates,
}: {
  group: ProjectOptimizationPartGroup;
  context: ProjectOptimizationContext;
  consumedStockUnits: Set<string>;
  rejectedCandidates: AssistantChatRejectedCandidate[];
}): ProjectOptimizationSurface[] {
  const surfaces: ProjectOptimizationSurface[] = [];

  for (const slab of context.stockSlabs) {
    const slabId = String(slab.id ?? "");
    const stoneName = String(slab.stone_name ?? "").trim();
    const stoneType = normalizeText(slab.stone_type);
    const thicknessMm = Number(slab.thickness_mm ?? NaN);
    const quantity = Math.max(0, Math.floor(Number(slab.quantity ?? 0)));
    const reserved = Math.max(0, Math.floor(Number(slab.reserved_quantity ?? 0)));
    const availableQty = Math.max(0, quantity - reserved);

    if (!slabId || !stoneName || stoneType !== group.stoneType || thicknessMm !== group.thicknessMm) continue;
    if (context.layoutSlabIdSet.has(slabId)) {
      rejectedCandidates.push({
        source: "stock",
        id: slabId,
        stoneName,
        stoneType,
        reason: "Already applied to the current project layout.",
      });
      continue;
    }
    if (availableQty <= 0) {
      rejectedCandidates.push({
        source: "stock",
        id: slabId,
        stoneName,
        stoneType,
        reason: "No available stock remained after reservations.",
      });
      continue;
    }

    const width = Number(slab.width_mm ?? NaN);
    const height = Number(slab.length_mm ?? NaN);
    if (!canSurfaceFitAnyPart(width, height, group.parts)) {
      rejectedCandidates.push({
        source: "stock",
        id: slabId,
        stoneName,
        stoneType,
        reason: "Usable dimensions are too small for all pending parts in this group.",
      });
      continue;
    }

    const maxUnits = Math.min(availableQty, 12);
    for (let index = 0; index < maxUnits; index += 1) {
      const optimizerSlabId = `stock:${slabId}:${index + 1}`;
      if (consumedStockUnits.has(optimizerSlabId)) continue;
      surfaces.push({
        source: "stock",
        sourceId: slabId,
        slabId,
        optimizerSlabId,
        stoneName,
        normalizedStoneName: normalizeText(stoneName),
        stoneType,
        thicknessMm,
        width,
        height,
        availableQty,
        reason: "Compatible stock slab",
      });
    }
  }

  return sortProjectOptimizationSurfaces(group.parts, surfaces);
}

function sortProjectOptimizationSurfaces(
  parts: NormalizedProjectPart[],
  surfaces: ProjectOptimizationSurface[],
): ProjectOptimizationSurface[] {
  const targetArea = Math.max(...parts.map((part) => part.width * part.height), 0);
  return [...surfaces].sort((a, b) => {
    const areaDeltaA = Math.abs((a.width * a.height) - targetArea);
    const areaDeltaB = Math.abs((b.width * b.height) - targetArea);
    if (areaDeltaA !== areaDeltaB) return areaDeltaA - areaDeltaB;
    return (a.width * a.height) - (b.width * b.height);
  });
}

function canSurfaceFitAnyPart(width: number, height: number, parts: NormalizedProjectPart[]): boolean {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return false;
  return parts.some((part) => {
    const fitsNormally = part.width <= width && part.height <= height;
    const fitsRotated = part.allowRotation && part.height <= width && part.width <= height;
    return fitsNormally || fitsRotated;
  });
}

function surfaceToOptimizerSlab(surface: ProjectOptimizationSurface): OptimizerSlab {
  return {
    id: surface.optimizerSlabId,
    width: surface.width,
    height: surface.height,
    name: surface.stoneName,
    stoneType: surface.stoneType,
    stoneName: surface.stoneName,
    thicknessMm: surface.thicknessMm,
  };
}

function summarizeSelectedOffcuts(surfaces: ProjectOptimizationSurface[]): AssistantChatSelectedOffcut[] {
  const byId = new Map<string, AssistantChatSelectedOffcut>();
  for (const surface of surfaces) {
    const existing = byId.get(surface.sourceId);
    if (existing) {
      existing.selectedQty += 1;
      continue;
    }
    byId.set(surface.sourceId, {
      id: surface.sourceId,
      stoneName: surface.stoneName,
      stoneType: surface.stoneType,
      thicknessMm: surface.thicknessMm,
      width: surface.width,
      height: surface.height,
      selectedQty: 1,
      reasons: [surface.reason],
    });
  }
  return Array.from(byId.values());
}

function summarizeSelectedSlabs(surfaces: ProjectOptimizationSurface[]): AssistantChatSelectedSlab[] {
  const byId = new Map<string, AssistantChatSelectedSlab>();
  for (const surface of surfaces) {
    const slabId = surface.slabId ?? surface.sourceId;
    const existing = byId.get(slabId);
    if (existing) {
      existing.selectedQty += 1;
      existing.availableQty = Math.max(existing.availableQty, surface.availableQty);
      continue;
    }
    byId.set(slabId, {
      id: slabId,
      stoneName: surface.stoneName,
      stoneType: surface.stoneType,
      thicknessMm: surface.thicknessMm,
      width: surface.width,
      height: surface.height,
      selectedQty: 1,
      availableQty: surface.availableQty,
      alreadyInLayout: false,
      reasons: [surface.reason],
    });
  }
  return Array.from(byId.values());
}

function dedupeRejectedCandidates(
  candidates: AssistantChatRejectedCandidate[],
): AssistantChatRejectedCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.source}:${candidate.id}:${candidate.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function applySelectedSlabsToLayout({
  supabase,
  projectId,
  selectedSlabs,
  existingLayoutUnitIds,
}: {
  supabase: ReturnType<typeof createClient>;
  projectId: string;
  selectedSlabs: AssistantChatSelectedSlab[];
  existingLayoutUnitIds: Set<string>;
}): Promise<{
  result: AssistantChatLayoutApplicationResult;
  newLayoutUnits: LayoutStockSlabUnit[];
}> {
  const failures: AssistantChatLayoutApplicationFailure[] = [];
  const successfulSlabIds: string[] = [];
  let attempted = 0;

  for (const slab of selectedSlabs) {
    const qty = Math.max(0, Math.floor(Number(slab.selectedQty ?? 0)));
    if (qty <= 0) continue;
    attempted += qty;
    const { error } = await supabase.rpc("reserve_slabs_for_layout", {
      p_project_id: projectId,
      p_items: [{ slab_id: slab.id, qty }],
    });
    if (error) {
      failures.push({
        slabId: slab.id,
        qty,
        reason: error.message ?? "Reservation failed.",
      });
      continue;
    }
    successfulSlabIds.push(slab.id);
  }

  const newLayoutUnits: LayoutStockSlabUnit[] = [];
  const reservationIds: string[] = [];
  if (successfulSlabIds.length > 0) {
    const [{ data: layoutRows, error: layoutError }, { data: reservationRows, error: reservationError }] = await Promise.all([
      supabase
        .from("layout_slab_units")
        .select("id,slab_id,stock_slabs(id,stone_name,stone_type,thickness_mm,width_mm,length_mm)")
        .eq("project_id", projectId)
        .in("slab_id", successfulSlabIds),
      supabase
        .from("layout_slab_reservations")
        .select("id,slab_id")
        .eq("project_id", projectId)
        .in("slab_id", successfulSlabIds),
    ]);

    if (layoutError) throw layoutError;
    if (reservationError) throw reservationError;

    for (const row of (layoutRows ?? []) as Array<{
      id: string;
      slab_id: string;
      stock_slabs: {
        id: string;
        stone_name: string;
        stone_type: string;
        thickness_mm: number;
        width_mm: number;
        length_mm: number;
      } | null;
    }>) {
      if (existingLayoutUnitIds.has(String(row.id)) || !row.stock_slabs) continue;
      newLayoutUnits.push({
        unitId: String(row.id),
        slabId: String(row.slab_id),
        stoneName: String(row.stock_slabs.stone_name ?? ""),
        stoneType: String(row.stock_slabs.stone_type ?? ""),
        thicknessMm: Number(row.stock_slabs.thickness_mm ?? 0),
        width: Number(row.stock_slabs.width_mm ?? 0),
        height: Number(row.stock_slabs.length_mm ?? 0),
      });
    }

    for (const reservation of (reservationRows ?? []) as Array<{ id: string; slab_id: string }>) {
      if (successfulSlabIds.includes(String(reservation.slab_id))) {
        reservationIds.push(String(reservation.id));
      }
    }
  }

  return {
    result: {
      attempted,
      appliedCount: newLayoutUnits.length,
      failedCount: failures.reduce((sum, failure) => sum + failure.qty, 0),
      appliedSlabIds: Array.from(new Set(successfulSlabIds)),
      appliedLayoutSlabUnitIds: newLayoutUnits.map((unit) => unit.unitId),
      reservationIds,
      failures,
    },
    newLayoutUnits,
  };
}

function buildProjectOptimizationExecution({
  context,
  finalLayoutUnits,
  selectedOffcuts,
  selectedSlabs,
  layoutApplication,
  reasons,
}: {
  context: ProjectOptimizationContext;
  finalLayoutUnits: LayoutStockSlabUnit[];
  selectedOffcuts: AssistantChatSelectedOffcut[];
  selectedSlabs: AssistantChatSelectedSlab[];
  layoutApplication?: AssistantChatLayoutApplicationResult;
  reasons: string[];
}): {
  reasons: string[];
  optimization: AssistantChatOptimizationSummary;
} {
  const executionReasons = [...reasons];
  const pendingParts = normalizePendingProjectParts(context, executionReasons);

  if (pendingParts.length === 0) {
    return {
      reasons: dedupeStrings(executionReasons),
      optimization: {
        prepared: false,
        started: false,
        partsCount: 0,
        offcutsCount: selectedOffcuts.reduce((sum, item) => sum + item.selectedQty, 0),
        slabsCount: finalLayoutUnits.length,
        unplacedParts: [],
        placementsCount: 0,
      },
    };
  }

  const offcutSurfaces = expandSelectedOffcuts(selectedOffcuts);
  const layoutSurfaces = finalLayoutUnits.map((unit) => ({
    id: unit.unitId,
    width: unit.width,
    height: unit.height,
    name: unit.stoneName,
    stoneType: normalizeText(unit.stoneType),
    stoneName: unit.stoneName,
    thicknessMm: unit.thicknessMm,
  }) as OptimizerSlab);
  const analysisStockSurfaces = layoutApplication ? [] : expandSelectedStockSlabs(selectedSlabs);

  if (layoutApplication && layoutApplication.failedCount > 0) {
    executionReasons.push(`${layoutApplication.failedCount} stock slab reservation(s) failed and were excluded from the optimizer input.`);
  }

  const groupedParts = buildProjectOptimizationGroups(pendingParts);
  const optimizerParts: OptimizerPart[] = [];
  const optimizerSlabs: OptimizerSlab[] = [];
  const usedSlabIds = new Set<string>();

  for (const group of groupedParts) {
    const compatibleOffcuts = offcutSurfaces.filter((slab) =>
      normalizeText(slab.stoneType) === group.stoneType &&
      Number(slab.thicknessMm ?? NaN) === group.thicknessMm,
    );
    const compatibleLayout = layoutSurfaces.filter((slab) =>
      normalizeText(slab.stoneType) === group.stoneType &&
      Number(slab.thicknessMm ?? NaN) === group.thicknessMm,
    );
    const compatibleStock = analysisStockSurfaces.filter((slab) =>
      normalizeText(slab.stoneType) === group.stoneType &&
      Number(slab.thicknessMm ?? NaN) === group.thicknessMm,
    );
    const availableCompatibleSurfaces = [...compatibleOffcuts, ...compatibleLayout, ...compatibleStock]
      .filter((slab) => !usedSlabIds.has(slab.id));
    const materialName = chooseExecutionMaterialName({
      group,
      surfaces: availableCompatibleSurfaces,
    });
    if (!materialName) {
      executionReasons.push(
        `No compatible optimization surfaces remained for ${group.parts.length} ${group.stoneType} ${group.thicknessMm}mm part(s).`,
      );
      continue;
    }

    for (const part of group.parts) {
      optimizerParts.push({
        id: part.id,
        name: part.name,
        width: part.width,
        height: part.height,
        shapeType: part.shapeType,
        shapeData: part.shapeData,
        allowRotation: part.allowRotation,
        isLocked: false,
        stoneType: group.stoneType,
        materialName,
        thicknessMm: group.thicknessMm,
      });
    }

    for (const slab of availableCompatibleSurfaces) {
      if (normalizeText(slab.stoneName) !== normalizeText(materialName)) continue;
      usedSlabIds.add(slab.id);
      optimizerSlabs.push(slab);
    }
  }

  if (optimizerParts.length === 0 || optimizerSlabs.length === 0) {
    return {
      reasons: dedupeStrings(executionReasons),
      optimization: {
        prepared: false,
        started: false,
        partsCount: optimizerParts.length,
        offcutsCount: selectedOffcuts.reduce((sum, item) => sum + item.selectedQty, 0),
        slabsCount: optimizerSlabs.length,
        unplacedParts: optimizerParts.map((part) => part.id),
        placementsCount: 0,
      },
    };
  }

  const result = optimizeNesting({
    parts: optimizerParts,
    slabs: optimizerSlabs,
    kerfWidth: context.project.kerfWidth,
    algorithm: context.project.algorithm,
  });

  return {
    reasons: dedupeStrings(executionReasons),
    optimization: {
      prepared: true,
      started: true,
      partsCount: optimizerParts.length,
      offcutsCount: selectedOffcuts.reduce((sum, item) => sum + item.selectedQty, 0),
      slabsCount: optimizerSlabs.length,
      unplacedParts: result.unplacedParts,
      placementsCount: result.placements.length,
    },
  };
}

function expandSelectedOffcuts(selectedOffcuts: AssistantChatSelectedOffcut[]): OptimizerSlab[] {
  const slabs: OptimizerSlab[] = [];
  for (const offcut of selectedOffcuts) {
    for (let index = 0; index < offcut.selectedQty; index += 1) {
      slabs.push({
        id: `offcut:${offcut.id}:${index + 1}`,
        width: offcut.width,
        height: offcut.height,
        name: offcut.stoneName,
        stoneType: normalizeText(offcut.stoneType),
        stoneName: offcut.stoneName,
        thicknessMm: offcut.thicknessMm,
      });
    }
  }
  return slabs;
}

function expandSelectedStockSlabs(selectedSlabs: AssistantChatSelectedSlab[]): OptimizerSlab[] {
  const slabs: OptimizerSlab[] = [];
  for (const slab of selectedSlabs) {
    for (let index = 0; index < slab.selectedQty; index += 1) {
      slabs.push({
        id: `stock:${slab.id}:${index + 1}`,
        width: slab.width,
        height: slab.height,
        name: slab.stoneName,
        stoneType: normalizeText(slab.stoneType),
        stoneName: slab.stoneName,
        thicknessMm: slab.thicknessMm,
      });
    }
  }
  return slabs;
}

function chooseExecutionMaterialName({
  group,
  surfaces,
}: {
  group: ProjectOptimizationPartGroup;
  surfaces: OptimizerSlab[];
}): string | null {
  const names = surfaces.map((slab) => slab.stoneName).filter(Boolean);
  if (group.materialHint && names.some((name) => normalizeText(name) === group.normalizedMaterialHint)) {
    return group.materialHint;
  }
  return names[0] ?? group.materialHint ?? null;
}

function formatProjectOptimizationReply(result: AssistantChatOptimizationResponse): string {
  const lines: string[] = [];
  lines.push(
    `${result.mode === "analysis" ? "Optimization analysis" : "Project optimization"} ready for project ${result.projectId}.`,
  );

  const offcutCount = result.selectedOffcuts.reduce((sum, item) => sum + item.selectedQty, 0);
  const slabCount = result.selectedSlabs.reduce((sum, item) => sum + item.selectedQty, 0);
  lines.push(`Selected off-cuts: ${offcutCount}. Selected new stock slabs: ${slabCount}.`);

  if (result.layoutApplication) {
    lines.push(
      `Layout application: applied ${result.layoutApplication.appliedCount}, failed ${result.layoutApplication.failedCount}.`,
    );
  } else if (result.mode === "analysis") {
    lines.push("Analysis-only mode was requested, so no slab reservations were applied.");
  }

  if (result.optimization) {
    lines.push(
      `Parts included: ${result.optimization.partsCount}. Optimizer surfaces prepared: ${result.optimization.offcutsCount + result.optimization.slabsCount}.`,
    );
    if (result.optimization.unplacedParts.length > 0) {
      lines.push(`Unplaced parts after preparation: ${result.optimization.unplacedParts.length}.`);
    } else if (result.optimization.started) {
      lines.push("All included parts have compatible surfaces in the prepared optimizer input.");
    }
  }

  if (result.reasons.length > 0) {
    lines.push(`Notes: ${result.reasons.slice(0, 4).join(" ")}`);
  }

  return lines.join("\n");
}

function dedupeStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

async function buildProjectContext({
  supabase,
  projectId,
  pathname,
}: {
  supabase: ReturnType<typeof createClient>;
  projectId: string | null;
  pathname: string | null;
}): Promise<Record<string, unknown> | null> {
  if (!projectId) {
    return pathname ? { route: pathname, context: "No project selected in current URL." } : null;
  }

  const [projectResult, partsResult, stockSlabsResult, offCutsResult, materialsResult, layoutUnitsResult] = await Promise.all([
    supabase
      .from("projects")
      .select("id,name,status,description,kerf_width_mm,updated_at")
      .eq("id", projectId)
      .maybeSingle(),
    supabase
      .from("parts")
      .select("id,name,width_mm,length_mm,shape_type,allow_rotation,is_locked,material_name,stone_type,thickness_mm,assigned_slab_id,assigned_offcut_id")
      .eq("project_id", projectId)
      .order("name", { ascending: true })
      .limit(400),
    supabase
      .from("stock_slabs")
      .select("id,stone_name,stone_type,thickness_mm,width_mm,length_mm,quantity,reserved_quantity,location,cost_per_unit")
      .order("stone_name", { ascending: true })
      .limit(600),
    supabase
      .from("off_cuts")
      .select("id,stone_name,stone_type,thickness_mm,width_mm,length_mm,quantity,location,parent_slab_id")
      .order("stone_name", { ascending: true })
      .limit(600),
    supabase
      .from("material_definitions")
      .select("id,material_name,thickness_mm,inventory_count,unit_cost,vendor_name,can_buy_more,reorder_threshold")
      .order("material_name", { ascending: true })
      .limit(600),
    supabase
      .from("layout_slab_units")
      .select("id,slab_id")
      .eq("project_id", projectId)
      .limit(400),
  ]);

  if (projectResult.error || !projectResult.data) {
    return {
      route: pathname,
      projectId,
      contextError: "Project context unavailable (missing access or project not found).",
    };
  }

  const parts = partsResult.data ?? [];
  const stockSlabs = stockSlabsResult.data ?? [];
  const offCuts = offCutsResult.data ?? [];
  const materials = materialsResult.data ?? [];
  const layoutUnits = layoutUnitsResult.data ?? [];
  const inventoryByStone = aggregateInventoryByStone(stockSlabs);

  const requiredSignatures = new Set<string>();
  for (const part of parts) {
    const sig = materialSignature(part.stone_type, part.material_name, part.thickness_mm);
    if (sig) requiredSignatures.add(sig);
  }

  const matchedStock = stockSlabs.filter((slab) => {
    const sig = materialSignature(slab.stone_type, slab.stone_name, slab.thickness_mm);
    return sig ? requiredSignatures.has(sig) : false;
  });

  const matchedOffCuts = offCuts.filter((offCut) => {
    const sig = materialSignature(offCut.stone_type, offCut.stone_name, offCut.thickness_mm);
    return sig ? requiredSignatures.has(sig) : false;
  });

  const matchedMaterials = materials.filter((material) => {
    const normalizedMaterialName = normalizeText(material.material_name);
    const normalizedThickness = material.thickness_mm == null ? null : Number(material.thickness_mm);
    if (!normalizedMaterialName || normalizedThickness == null) return false;
    for (const sig of requiredSignatures) {
      const [_, materialName, thickness] = sig.split("|");
      if (materialName === normalizedMaterialName && Number(thickness) === normalizedThickness) {
        return true;
      }
    }
    return false;
  });

  const availableStockCount = matchedStock.reduce((sum, slab) => {
    const qty = Number(slab.quantity ?? 0);
    const reserved = Number(slab.reserved_quantity ?? 0);
    return sum + Math.max(0, qty - reserved);
  }, 0);

  const availableOffCutCount = matchedOffCuts.reduce((sum, offCut) => {
    const qty = Number(offCut.quantity ?? 0);
    return sum + Math.max(0, qty);
  }, 0);
  const totalStockAvailableUnits = inventoryByStone.reduce((sum, stone) => sum + stone.availableUnits, 0);
  const totalStockUnits = inventoryByStone.reduce((sum, stone) => sum + stone.totalUnits, 0);

  return {
    route: pathname,
    project: projectResult.data,
    summary: {
      partCount: parts.length,
      requiredMaterialCount: requiredSignatures.size,
      inventoryStockRows: stockSlabs.length,
      inventoryStockTypes: inventoryByStone.length,
      inventoryTotalUnits: totalStockUnits,
      inventoryAvailableUnits: totalStockAvailableUnits,
      matchedStockSlabRows: matchedStock.length,
      availableStockUnits: availableStockCount,
      matchedOffCutRows: matchedOffCuts.length,
      availableOffCutUnits: availableOffCutCount,
      reservedLayoutUnits: layoutUnits.length,
    },
    requiredMaterials: Array.from(requiredSignatures).slice(0, 60),
    partsSample: parts.slice(0, 40),
    stockMatches: matchedStock.slice(0, 80),
    inventoryByStone: inventoryByStone.slice(0, 600),
    offCutMatches: matchedOffCuts.slice(0, 80),
    supplierListings: matchedMaterials.slice(0, 80),
  };
}

function normalizeText(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function materialSignature(stoneType: unknown, materialName: unknown, thicknessMm: unknown): string | null {
  const st = normalizeText(stoneType);
  const mn = normalizeText(materialName);
  const t = Number(thicknessMm ?? NaN);
  if (!st || !mn || !Number.isFinite(t)) return null;
  return `${st}|${mn}|${t}`;
}

function aggregateInventoryByStone(
  stockSlabs: Array<{
    stone_name?: unknown;
    quantity?: unknown;
    reserved_quantity?: unknown;
  }>,
): Array<{ stoneName: string; totalUnits: number; availableUnits: number; rows: number }> {
  const byStone = new Map<string, { stoneName: string; totalUnits: number; availableUnits: number; rows: number }>();

  for (const slab of stockSlabs) {
    const stoneName = String(slab.stone_name ?? "").trim();
    if (!stoneName) continue;

    const totalUnits = Math.max(0, Number(slab.quantity ?? 0));
    const reservedUnits = Math.max(0, Number(slab.reserved_quantity ?? 0));
    const availableUnits = Math.max(0, totalUnits - reservedUnits);
    const key = stoneName.toLowerCase();
    const existing = byStone.get(key);

    if (existing) {
      existing.totalUnits += totalUnits;
      existing.availableUnits += availableUnits;
      existing.rows += 1;
      continue;
    }

    byStone.set(key, {
      stoneName,
      totalUnits,
      availableUnits,
      rows: 1,
    });
  }

  return Array.from(byStone.values()).sort((a, b) => a.stoneName.localeCompare(b.stoneName));
}

function buildFallbackReply(
  userMessage: string,
  projectContext: Record<string, unknown> | null,
  failureReason: string,
): string {
  const summary = (projectContext?.summary as Record<string, unknown> | undefined) ?? {};
  const project = (projectContext?.project as Record<string, unknown> | undefined) ?? {};
  const projectName = typeof project.name === "string" ? project.name : "current project";

  const partCount = toNumber(summary.partCount);
  const stockRows = toNumber(summary.matchedStockSlabRows);
  const offcutRows = toNumber(summary.matchedOffCutRows);
  const stockUnits = toNumber(summary.availableStockUnits);
  const totalInventoryRows = toNumber(summary.inventoryStockRows);
  const totalInventoryTypes = toNumber(summary.inventoryStockTypes);
  const totalInventoryUnits = toNumber(summary.inventoryTotalUnits);
  const totalInventoryAvailable = toNumber(summary.inventoryAvailableUnits);
  const offcutUnits = toNumber(summary.availableOffCutUnits);
  const reservedUnits = toNumber(summary.reservedLayoutUnits);
  const materials = (projectContext?.requiredMaterials as unknown[] | undefined)?.length ?? 0;
  const inventoryByStone = Array.isArray(projectContext?.inventoryByStone)
    ? (projectContext?.inventoryByStone as Array<Record<string, unknown>>)
    : [];
  const stoneMatch = findStoneInMessage(userMessage, inventoryByStone);
  const asksAvailability = /\b(how many|qty|quantity|available|availability|in stock)\b/i.test(userMessage);

  const asksForScan = /scan|supplier|stock|offcut|off-cut|recommend|optimal/i.test(userMessage);
  if (asksAvailability && stoneMatch) {
    const available = toNumber(stoneMatch.availableUnits);
    const total = toNumber(stoneMatch.totalUnits);
    return [
      `I could not reach the AI provider, but from inventory: ${stoneMatch.stoneName} has ${available} available slab unit(s) out of ${total} total.`,
      `- Inventory rows for ${stoneMatch.stoneName}: ${toNumber(stoneMatch.rows)}`,
      `- Backend note: ${failureReason}`,
    ].join("\n");
  }

  const header = asksForScan
    ? `I could not reach the AI provider, but here is a project-based stock/offcut snapshot for ${projectName}:`
    : `I could not reach the AI provider. Here is what I can infer from ${projectName}:`;

  const lines: string[] = [
    header,
    `- Inventory stock rows: ${totalInventoryRows} (stone types: ${totalInventoryTypes})`,
    `- Inventory units: ${totalInventoryUnits} total, ${totalInventoryAvailable} available`,
    `- Parts in project: ${partCount}`,
    `- Required material signatures: ${materials}`,
    `- Matching stock slab rows: ${stockRows} (available units: ${stockUnits})`,
    `- Matching off-cut rows: ${offcutRows} (available units: ${offcutUnits})`,
    `- Reserved layout slab units: ${reservedUnits}`,
  ];

  if (stockUnits === 0 && offcutUnits === 0) {
    lines.push("- Recommendation: no compatible on-hand stock/offcuts found; buy or reassign material definitions for parts.");
  } else if (offcutUnits > 0) {
    lines.push("- Recommendation: prioritize compatible off-cuts first, then fill remaining demand from stock slabs.");
  } else {
    lines.push("- Recommendation: optimize directly on stock slabs; off-cuts currently do not cover required materials.");
  }

  lines.push(`- Backend note: ${failureReason}`);
  return lines.join("\n");
}

function toNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toPositiveNumber(value: unknown): number | null {
  const n = Number(value ?? NaN);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function findStoneInMessage(
  userMessage: string,
  inventoryByStone: Array<Record<string, unknown>>,
): { stoneName: string; availableUnits: number; totalUnits: number; rows: number } | null {
  const normalizedMessage = normalizeText(userMessage);
  if (!normalizedMessage) return null;

  const genericNames = new Set(["stone", "slab", "slabs", "material", "stock", "offcut", "off-cut", "inventory"]);
  const candidates = inventoryByStone
    .map((row) => ({
      stoneName: String(row.stoneName ?? "").trim(),
      availableUnits: toNumber(row.availableUnits),
      totalUnits: toNumber(row.totalUnits),
      rows: toNumber(row.rows),
    }))
    .filter((row) => {
      const key = normalizeText(row.stoneName);
      return row.stoneName.length > 0 && !genericNames.has(key);
    })
    .sort((a, b) => b.stoneName.length - a.stoneName.length);

  for (const row of candidates) {
    const stoneKey = normalizeText(row.stoneName);
    if (!stoneKey) continue;
    if (messageContainsPhrase(normalizedMessage, stoneKey)) {
      return row;
    }
  }

  return null;
}

function messageContainsPhrase(message: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
  return pattern.test(message);
}

function buildDirectInventoryReply(
  userMessage: string,
  projectContext: Record<string, unknown> | null,
): string | null {
  const isAvailabilityQuestion = /\b(how many|qty|quantity|available|availability|in stock)\b/i.test(userMessage);
  if (!isAvailabilityQuestion) return null;

  const inventoryByStone = Array.isArray(projectContext?.inventoryByStone)
    ? (projectContext?.inventoryByStone as Array<Record<string, unknown>>)
    : [];
  if (inventoryByStone.length === 0) return null;

  const stone = findStoneInMessage(userMessage, inventoryByStone);
  if (!stone) return null;

  return `${stone.stoneName}: ${stone.availableUnits} available slab unit(s) (${stone.totalUnits} total, ${stone.rows} inventory row(s)).`;
}
