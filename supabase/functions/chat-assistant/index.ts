import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const MAX_MESSAGES = 20;
const MAX_CONTENT_LENGTH = 4_000;
const DEFAULT_FREE_MODEL = "openrouter/free";
const MM2_PER_M2 = 1_000_000;

type ChatRole = "system" | "user" | "assistant";

interface IncomingMessage {
  role: ChatRole;
  content: string;
  reasoning_details?: unknown;
}

interface ChatRequest {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  messages?: IncomingMessage[];
  context?: unknown;
}

interface RuntimeContextRoute {
  projectId?: string | null;
}

interface RuntimeContext {
  route?: RuntimeContextRoute;
}

interface InventoryPiece {
  id: string;
  kind: "slab" | "offcut";
  stoneName: string;
  stoneType: string;
  widthMm: number;
  lengthMm: number;
  areaMm2: number;
  quantity: number;
  location: string | null;
}

interface StoneUsageItem {
  id: string;
  kind: "slab" | "offcut";
  units: number;
  areaMm2PerUnit: number;
  widthMm: number;
  lengthMm: number;
  location: string | null;
}

type SlabOrderingStrategy =
  | "offcuts-first-small"
  | "offcuts-first-large"
  | "slabs-first-small"
  | "slabs-first-large"
  | "area-desc";

interface StoneAnalysisOption {
  stoneName: string;
  stoneType: string;
  algorithm: "bottom-left" | "skyline" | "maximal-rectangles";
  orderingStrategy: SlabOrderingStrategy;
  kerfWidthMm: number;
  totalAvailableAreaM2: number;
  requiredAreaM2: number;
  feasible: boolean;
  placedParts: number;
  totalParts: number;
  unplacedParts: number;
  usedAreaM2: number;
  usedMaterialAreaM2: number;
  utilizationPct: number;
  wasteAreaM2: number;
  usedOffcutUnits: number;
  usedSlabUnits: number;
  usedItems: StoneUsageItem[];
}

interface NestingRequestPart {
  id: string;
  name: string;
  width: number;
  height: number;
  shapeType: "rectangle" | "l_shape" | "circle" | "arc";
  shapeData?: unknown;
  allowRotation: boolean;
  isLocked: boolean;
  lockedPosition?: {
    slabId?: string;
    x: number;
    y: number;
    rotation: number;
  };
}

interface NestingRequestSlab {
  id: string;
  name: string;
  width: number;
  height: number;
}

interface NestingResultPlacement {
  partId: string;
  slabId: string;
  x: number;
  y: number;
  rotation: number;
  width: number;
  height: number;
}

interface NestingResult {
  placements: NestingResultPlacement[];
  unplacedParts: string[];
  slabUsage: Array<{
    slabId: string;
    usedArea: number;
    totalArea: number;
    wastePercentage: number;
  }>;
}

interface ProjectPartRow {
  id: string;
  name: string;
  width_mm: number;
  length_mm: number;
  allow_rotation: boolean;
  shape_type: "rectangle" | "l_shape" | "circle" | "arc";
  shape_data: unknown;
  is_locked: boolean;
  assigned_slab_id: string | null;
  position_x: number | null;
  position_y: number | null;
  rotation_degrees: number | null;
}

interface ProjectRowForNesting {
  kerf_width_mm: number;
}

interface SupplierStoneHintRow {
  stock_slabs: { stone_name: string; stone_type: string } | null;
}

interface InventoryOptimizationAnalysis {
  projectId: string;
  partCount: number;
  requiredAreaM2: number;
  projectSelectedStoneHints: Array<{ stoneName: string; stoneType: string }>;
  bestOption: StoneAnalysisOption | null;
  topOptions: StoneAnalysisOption[];
  notes: string[];
}

const NESTING_ALGORITHM: "bottom-left" | "skyline" | "maximal-rectangles" = "maximal-rectangles";
const NESTING_ORDERING_STRATEGIES: SlabOrderingStrategy[] = [
  "offcuts-first-small",
  "offcuts-first-large",
  "slabs-first-small",
  "slabs-first-large",
  "area-desc",
];

function isFreeModel(model: string): boolean {
  return model === "openrouter/free" || model.endsWith(":free");
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function mm2ToM2(value: number): number {
  return value / MM2_PER_M2;
}

function getLatestUserMessage(messages: IncomingMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "user") {
      return messages[i].content.toLowerCase();
    }
  }
  return "";
}

function shouldRunInventoryAnalysis(latestUserMessage: string): boolean {
  if (!latestUserMessage) return false;
  const triggers = [
    "supplier",
    "suppliers",
    "stock",
    "listing",
    "listings",
    "offcut",
    "off-cut",
    "optimize",
    "optimise",
    "optimal",
    "best use",
    "scan",
    "recommend slabs",
    "recommend offcuts",
  ];
  return triggers.some((trigger) => latestUserMessage.includes(trigger));
}

function compareScores(a: [number, number, number, number], b: [number, number, number, number]): number {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

function scoreOption(option: StoneAnalysisOption): [number, number, number, number] {
  const feasibleRank = option.feasible ? 0 : 1;
  const unplacedRank = option.unplacedParts;
  const wasteRank = option.wasteAreaM2;
  const materialRank = option.usedMaterialAreaM2;
  return [feasibleRank, unplacedRank, wasteRank, materialRank];
}

function normalizeKerfWidth(kerfWidthMm: number | null | undefined): number {
  const numeric = Number(kerfWidthMm ?? 3);
  if (!Number.isFinite(numeric) || numeric <= 0) return 3;
  return numeric;
}

function toNestingParts(parts: ProjectPartRow[]): NestingRequestPart[] {
  return parts.map((part) => ({
    id: part.id,
    name: part.name,
    width: Number(part.width_mm || 0),
    height: Number(part.length_mm || 0),
    shapeType: part.shape_type ?? "rectangle",
    shapeData: part.shape_data ?? undefined,
    allowRotation: Boolean(part.allow_rotation),
    isLocked: Boolean(part.is_locked),
    lockedPosition:
      part.is_locked && part.assigned_slab_id
        ? {
            slabId: part.assigned_slab_id,
            x: Number(part.position_x ?? 0),
            y: Number(part.position_y ?? 0),
            rotation: Number(part.rotation_degrees ?? 0),
          }
        : undefined,
  }));
}

function buildStoneGroups(pieces: InventoryPiece[]): Array<{
  stoneName: string;
  stoneType: string;
  pieces: InventoryPiece[];
}> {
  const byStone = new Map<string, InventoryPiece[]>();
  for (const piece of pieces) {
    const key = `${piece.stoneType}::${piece.stoneName}`;
    const existing = byStone.get(key);
    if (existing) existing.push(piece);
    else byStone.set(key, [piece]);
  }

  return Array.from(byStone.entries()).map(([key, groupedPieces]) => {
    const [stoneType, stoneName] = key.split("::");
    return { stoneName, stoneType, pieces: groupedPieces };
  });
}

function getKindPriority(kind: "slab" | "offcut", strategy: SlabOrderingStrategy): number {
  if (strategy === "offcuts-first-small" || strategy === "offcuts-first-large") {
    return kind === "offcut" ? 0 : 1;
  }
  if (strategy === "slabs-first-small" || strategy === "slabs-first-large") {
    return kind === "slab" ? 0 : 1;
  }
  return 0;
}

function expandPiecesToNestingSlabs(
  pieces: InventoryPiece[],
  strategy: SlabOrderingStrategy,
): { slabs: NestingRequestSlab[]; slabToPiece: Map<string, InventoryPiece> } {
  const slabs: NestingRequestSlab[] = [];
  const slabToPiece = new Map<string, InventoryPiece>();
  const sortedPieces = [...pieces].sort((a, b) => {
    const kindDelta = getKindPriority(a.kind, strategy) - getKindPriority(b.kind, strategy);
    if (kindDelta !== 0) return kindDelta;

    const descending =
      strategy === "offcuts-first-large" ||
      strategy === "slabs-first-large" ||
      strategy === "area-desc";
    if (descending) return b.areaMm2 - a.areaMm2;
    return a.areaMm2 - b.areaMm2;
  });

  for (const piece of sortedPieces) {
    for (let unit = 0; unit < piece.quantity; unit += 1) {
      const slabId = `${piece.kind}:${piece.id}:${unit + 1}`;
      slabs.push({
        id: slabId,
        name: `${piece.stoneName} ${piece.kind} #${unit + 1}`,
        width: piece.widthMm,
        height: piece.lengthMm,
      });
      slabToPiece.set(slabId, piece);
    }
  }

  return { slabs, slabToPiece };
}

async function runNestingOptimization(
  supabaseUrl: string,
  authHeader: string,
  parts: NestingRequestPart[],
  slabs: NestingRequestSlab[],
  kerfWidth: number,
): Promise<NestingResult | null> {
  const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/optimize-nesting`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader,
    },
    body: JSON.stringify({
      parts,
      slabs,
      kerfWidth,
      algorithm: NESTING_ALGORITHM,
    }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    return null;
  }
  const result = payload as NestingResult;
  if (!result || !Array.isArray(result.placements) || !Array.isArray(result.unplacedParts)) {
    return null;
  }
  return result;
}

function summarizeUsedItems(
  usedSlabIds: Set<string>,
  slabToPiece: Map<string, InventoryPiece>,
): { usedItems: StoneUsageItem[]; usedOffcutUnits: number; usedSlabUnits: number; usedMaterialAreaMm2: number } {
  const usedByPiece = new Map<string, StoneUsageItem>();
  let usedOffcutUnits = 0;
  let usedSlabUnits = 0;
  let usedMaterialAreaMm2 = 0;

  for (const slabId of usedSlabIds) {
    const piece = slabToPiece.get(slabId);
    if (!piece) continue;
    const key = `${piece.kind}:${piece.id}`;
    const existing = usedByPiece.get(key);
    if (existing) {
      existing.units += 1;
    } else {
      usedByPiece.set(key, {
        id: piece.id,
        kind: piece.kind,
        units: 1,
        areaMm2PerUnit: piece.areaMm2,
        widthMm: piece.widthMm,
        lengthMm: piece.lengthMm,
        location: piece.location,
      });
    }
    usedMaterialAreaMm2 += piece.areaMm2;
    if (piece.kind === "offcut") usedOffcutUnits += 1;
    else usedSlabUnits += 1;
  }

  return {
    usedItems: Array.from(usedByPiece.values()),
    usedOffcutUnits,
    usedSlabUnits,
    usedMaterialAreaMm2,
  };
}

function normalizeMessages(input: unknown): IncomingMessage[] {
  if (!Array.isArray(input)) return [];

  return input
    .slice(-MAX_MESSAGES)
    .map((message) => {
      const role = (message as IncomingMessage)?.role;
      const content = (message as IncomingMessage)?.content;
      if (!role || !content) return null;
      if (!["system", "user", "assistant"].includes(role)) return null;
      if (typeof content !== "string") return null;
      const normalized = content.trim().slice(0, MAX_CONTENT_LENGTH);
      if (!normalized) return null;
      const normalizedMessage: IncomingMessage = { role, content: normalized };
      if (role === "assistant" && typeof (message as IncomingMessage).reasoning_details !== "undefined") {
        normalizedMessage.reasoning_details = (message as IncomingMessage).reasoning_details;
      }
      return normalizedMessage;
    })
    .filter((message): message is IncomingMessage => message !== null);
}

function buildContextPrompt(context: unknown): string | null {
  if (!context || typeof context !== "object") return null;

  let contextJson = "";
  try {
    contextJson = JSON.stringify(context, null, 2);
  } catch {
    return null;
  }

  if (!contextJson) return null;
  if (contextJson.length > 7_500) {
    contextJson = `${contextJson.slice(0, 7_500)}\n...truncated`;
  }

  return [
    "You are the in-app assistant for StoneNest Slab Optimizer.",
    "Ground your answers in APP_CONTEXT_JSON when relevant.",
    "If context is missing or stale for a question, say what is missing and ask a precise follow-up.",
    "Do not invent project IDs, counts, or records.",
    "APP_CONTEXT_JSON:",
    contextJson,
  ].join("\n");
}

function buildJsonPrompt(
  title: string,
  payload: unknown,
  maxChars: number,
): string | null {
  let json = "";
  try {
    json = JSON.stringify(payload, null, 2);
  } catch {
    return null;
  }
  if (!json) return null;
  if (json.length > maxChars) {
    json = `${json.slice(0, maxChars)}\n...truncated`;
  }
  return `${title}:\n${json}`;
}

async function buildInventoryOptimizationAnalysis(
  supabaseClient: ReturnType<typeof createClient>,
  supabaseUrl: string,
  authHeader: string,
  projectId: string,
): Promise<InventoryOptimizationAnalysis | null> {
  const notes: string[] = [];

  const { data: projectRow, error: projectError } = await supabaseClient
    .from("projects")
    .select("kerf_width_mm")
    .eq("id", projectId)
    .maybeSingle();
  if (projectError) {
    notes.push(`Could not read project settings: ${projectError.message}`);
  }
  const kerfWidthMm = normalizeKerfWidth((projectRow as ProjectRowForNesting | null)?.kerf_width_mm);

  const { data: parts, error: partsError } = await supabaseClient
    .from("parts")
    .select(
      "id,name,width_mm,length_mm,allow_rotation,shape_type,shape_data,is_locked,assigned_slab_id,position_x,position_y,rotation_degrees",
    )
    .eq("project_id", projectId);
  if (partsError) {
    notes.push(`Could not read project parts: ${partsError.message}`);
    return {
      projectId,
      partCount: 0,
      requiredAreaM2: 0,
      projectSelectedStoneHints: [],
      bestOption: null,
      topOptions: [],
      notes,
    };
  }

  const partRows = (parts || []) as ProjectPartRow[];
  const nestingParts = toNestingParts(partRows);
  const requiredAreaMm2 = partRows.reduce(
    (sum, part) => sum + Number(part.width_mm || 0) * Number(part.length_mm || 0),
    0,
  );

  if (partRows.length === 0 || requiredAreaMm2 <= 0) {
    notes.push("No confirmed parts found for this project.");
  }

  const [{ data: slabs, error: slabsError }, { data: offcuts, error: offcutsError }] = await Promise.all([
    supabaseClient
      .from("stock_slabs")
      .select("id,stone_name,stone_type,width_mm,length_mm,quantity,reserved_quantity,location"),
    supabaseClient
      .from("off_cuts")
      .select("id,stone_name,stone_type,width_mm,length_mm,quantity,location"),
  ]);

  if (slabsError) notes.push(`Could not read stock slabs: ${slabsError.message}`);
  if (offcutsError) notes.push(`Could not read off-cuts: ${offcutsError.message}`);

  const slabPieces: InventoryPiece[] = ((slabs || []) as Array<{
    id: string;
    stone_name: string;
    stone_type: string;
    width_mm: number;
    length_mm: number;
    quantity: number;
    reserved_quantity: number;
    location: string | null;
  }>)
    .map((slab) => {
      const availableQuantity = Math.max(
        0,
        Number(slab.quantity || 0) - Number(slab.reserved_quantity || 0),
      );
      return {
        id: slab.id,
        kind: "slab" as const,
        stoneName: slab.stone_name,
        stoneType: slab.stone_type,
        widthMm: Number(slab.width_mm || 0),
        lengthMm: Number(slab.length_mm || 0),
        areaMm2: Number(slab.width_mm || 0) * Number(slab.length_mm || 0),
        quantity: availableQuantity,
        location: slab.location ?? null,
      };
    })
    .filter((piece) => piece.quantity > 0 && piece.areaMm2 > 0);

  const offcutPieces: InventoryPiece[] = ((offcuts || []) as Array<{
    id: string;
    stone_name: string;
    stone_type: string;
    width_mm: number;
    length_mm: number;
    quantity: number;
    location: string | null;
  }>)
    .map((offcut) => ({
      id: offcut.id,
      kind: "offcut" as const,
      stoneName: offcut.stone_name,
      stoneType: offcut.stone_type,
      widthMm: Number(offcut.width_mm || 0),
      lengthMm: Number(offcut.length_mm || 0),
      areaMm2: Number(offcut.width_mm || 0) * Number(offcut.length_mm || 0),
      quantity: Math.max(0, Number(offcut.quantity || 0)),
      location: offcut.location ?? null,
    }))
    .filter((piece) => piece.quantity > 0 && piece.areaMm2 > 0);

  const allPieces = [...offcutPieces, ...slabPieces];
  if (allPieces.length === 0) {
    notes.push("No available stock slabs or off-cuts found.");
  }

  const { data: projectStoneRows, error: projectStoneError } = await (supabaseClient as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        eq: (column: string, value: string) => Promise<{
          data: Array<{ stock_slabs: { stone_name: string; stone_type: string } | null }> | null;
          error: { message: string } | null;
        }>;
      };
    };
  })
    .from("layout_slab_units")
    .select("stock_slabs(stone_name,stone_type)")
    .eq("project_id", projectId);
  if (projectStoneError) {
    notes.push(`Could not read selected project stone hints: ${projectStoneError.message}`);
  }

  const stoneHintMap = new Map<string, { stoneName: string; stoneType: string }>();
  for (const row of (projectStoneRows || []) as SupplierStoneHintRow[]) {
    const stone = row.stock_slabs;
    if (!stone) continue;
    const key = `${stone.stone_type}::${stone.stone_name}`;
    stoneHintMap.set(key, {
      stoneName: stone.stone_name,
      stoneType: stone.stone_type,
    });
  }

  const stoneHints = Array.from(stoneHintMap.values());
  let candidatePieces = allPieces;
  if (stoneHints.length > 0) {
    const selectedKeys = new Set(
      stoneHints.map((stone) => `${stone.stoneType}::${stone.stoneName}`),
    );
    const filtered = allPieces.filter((piece) =>
      selectedKeys.has(`${piece.stoneType}::${piece.stoneName}`),
    );
    if (filtered.length > 0) {
      candidatePieces = filtered;
    } else {
      notes.push(
        "No available inventory for the stone currently reserved in this project; evaluated all stones instead.",
      );
    }
  }

  const stoneGroups = buildStoneGroups(candidatePieces);
  const evaluated: Array<{ option: StoneAnalysisOption; score: [number, number, number, number] }> = [];

  for (const group of stoneGroups) {
    const totalAvailableAreaMm2 = group.pieces.reduce(
      (sum, piece) => sum + piece.areaMm2 * piece.quantity,
      0,
    );
    let bestForStone: { option: StoneAnalysisOption; score: [number, number, number, number] } | null = null;
    let anyStrategySucceeded = false;

    for (const strategy of NESTING_ORDERING_STRATEGIES) {
      const { slabs: nestingSlabs, slabToPiece } = expandPiecesToNestingSlabs(
        group.pieces,
        strategy,
      );
      if (nestingSlabs.length === 0) continue;

      const nestingResult = await runNestingOptimization(
        supabaseUrl,
        authHeader,
        nestingParts,
        nestingSlabs,
        kerfWidthMm,
      );
      if (!nestingResult) {
        continue;
      }

      anyStrategySucceeded = true;

      const usedSlabIds = new Set(
        nestingResult.placements.map((placement) => placement.slabId),
      );
      const placedAreaMm2 = nestingResult.placements.reduce(
        (sum, placement) => sum + Number(placement.width || 0) * Number(placement.height || 0),
        0,
      );
      const {
        usedItems,
        usedOffcutUnits,
        usedSlabUnits,
        usedMaterialAreaMm2,
      } = summarizeUsedItems(usedSlabIds, slabToPiece);
      const wasteAreaMm2 = Math.max(0, usedMaterialAreaMm2 - placedAreaMm2);
      const utilizationPct =
        usedMaterialAreaMm2 > 0 ? (placedAreaMm2 / usedMaterialAreaMm2) * 100 : 0;

      const option: StoneAnalysisOption = {
        stoneName: group.stoneName,
        stoneType: group.stoneType,
        algorithm: NESTING_ALGORITHM,
        orderingStrategy: strategy,
        kerfWidthMm,
        totalAvailableAreaM2: round(mm2ToM2(totalAvailableAreaMm2)),
        requiredAreaM2: round(mm2ToM2(requiredAreaMm2)),
        feasible: nestingResult.unplacedParts.length === 0,
        placedParts: nestingResult.placements.length,
        totalParts: nestingParts.length,
        unplacedParts: nestingResult.unplacedParts.length,
        usedAreaM2: round(mm2ToM2(placedAreaMm2)),
        usedMaterialAreaM2: round(mm2ToM2(usedMaterialAreaMm2)),
        utilizationPct: round(utilizationPct, 2),
        wasteAreaM2: round(mm2ToM2(wasteAreaMm2)),
        usedOffcutUnits,
        usedSlabUnits,
        usedItems: usedItems.slice(0, 12),
      };

      const scored = { option, score: scoreOption(option) };
      if (!bestForStone || compareScores(scored.score, bestForStone.score) < 0) {
        bestForStone = scored;
      }
    }

    if (!anyStrategySucceeded || !bestForStone) {
      notes.push(
        `Nesting evaluation failed for ${group.stoneType} / ${group.stoneName} across all ordering strategies.`,
      );
      continue;
    }

    evaluated.push(bestForStone);
  }

  evaluated.sort((a, b) => compareScores(a.score, b.score));
  const topOptions = evaluated.slice(0, 3).map((entry) => entry.option);
  const bestOption = topOptions[0] || null;

  return {
    projectId,
    partCount: partRows.length,
    requiredAreaM2: round(mm2ToM2(requiredAreaMm2)),
    projectSelectedStoneHints: stoneHints,
    bestOption,
    topOptions,
    notes,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Not authenticated." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabasePublishable =
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (!supabaseUrl || !supabasePublishable) {
      return jsonResponse(
        { error: "Supabase function is not configured with SUPABASE_URL and publishable key." },
        500,
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const supabaseAuth = createClient(supabaseUrl, supabasePublishable, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userError,
    } = await supabaseAuth.auth.getUser(token);

    if (userError || !user) {
      return jsonResponse({ error: "Invalid session." }, 401);
    }

    const requestBody = (await req.json()) as ChatRequest;
    const messages = normalizeMessages(requestBody.messages);
    const hasUserMessage = messages.some((message) => message.role === "user");
    if (!messages.length || !hasUserMessage) {
      return jsonResponse({ error: "Provide at least one user message." }, 400);
    }

    const openRouterKey = Deno.env.get("OPENROUTER_API_KEY");
    if (!openRouterKey) {
      return jsonResponse(
        { error: "OPENROUTER_API_KEY is not configured in Supabase Edge Function secrets." },
        500,
      );
    }

    const configuredModel = Deno.env.get("OPENROUTER_MODEL")?.trim();
    const model = requestBody.model?.trim() || configuredModel || DEFAULT_FREE_MODEL;
    if (!isFreeModel(model)) {
      return jsonResponse(
        {
          error:
            "Only free OpenRouter models are allowed. Use openrouter/free or a model ending with :free.",
        },
        400,
      );
    }

    const systemPrompt = Deno.env.get("OPENROUTER_SYSTEM_PROMPT")?.trim();
    const contextPrompt = buildContextPrompt(requestBody.context);
    const latestUserMessage = getLatestUserMessage(messages);
    const runtimeContext = (requestBody.context || {}) as RuntimeContext;
    const projectId = runtimeContext.route?.projectId ?? null;
    const shouldAnalyzeInventory =
      Boolean(projectId) && shouldRunInventoryAnalysis(latestUserMessage);
    let inventoryAnalysisPrompt: string | null = null;

    if (shouldAnalyzeInventory && projectId) {
      const analysis = await buildInventoryOptimizationAnalysis(
        supabaseAuth,
        supabaseUrl,
        authHeader,
        projectId,
      );
      inventoryAnalysisPrompt = buildJsonPrompt(
        "INVENTORY_OPTIMIZATION_ANALYSIS_JSON",
        analysis,
        8_000,
      );
    }

    const outboundMessages = [...messages];
    if (!outboundMessages.some((message) => message.role === "system")) {
      const systemMessages: IncomingMessage[] = [];
      if (systemPrompt) {
        systemMessages.push({ role: "system", content: systemPrompt.slice(0, MAX_CONTENT_LENGTH) });
      }
      if (contextPrompt) {
        systemMessages.push({ role: "system", content: contextPrompt.slice(0, MAX_CONTENT_LENGTH * 2) });
      }
      if (inventoryAnalysisPrompt) {
        systemMessages.push({ role: "system", content: inventoryAnalysisPrompt.slice(0, MAX_CONTENT_LENGTH * 2) });
      }
      if (systemMessages.length > 0) {
        outboundMessages.unshift(...systemMessages);
      }
    }

    const temperature = clamp(Number(requestBody.temperature ?? 0.4), 0, 2);
    const maxTokens = clamp(Number(requestBody.maxTokens ?? 500), 64, 2_048);
    const appTitle = Deno.env.get("OPENROUTER_APP_TITLE") || "Slab Optimizer Pro";
    const referer =
      Deno.env.get("OPENROUTER_HTTP_REFERER") || req.headers.get("origin") || "http://localhost";

    const openRouterResponse = await fetch(OPENROUTER_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": referer,
        "X-Title": appTitle,
      },
      body: JSON.stringify({
        model,
        messages: outboundMessages,
        reasoning: { enabled: true },
        temperature,
        max_tokens: maxTokens,
      }),
    });

    const responseJson = await openRouterResponse.json().catch(() => null);
    if (!openRouterResponse.ok) {
      const details =
        (responseJson as { error?: { message?: string } })?.error?.message ||
        (responseJson as { message?: string })?.message ||
        `OpenRouter request failed with status ${openRouterResponse.status}`;
      return jsonResponse({ error: details }, 502);
    }

    const assistantMessage = (responseJson as {
      choices?: Array<{ message?: { content?: string; reasoning_details?: unknown } }>;
    })?.choices?.[0]?.message;
    const reply = assistantMessage?.content;
    if (!reply || typeof reply !== "string") {
      return jsonResponse({ error: "Assistant returned an empty response." }, 502);
    }

    return jsonResponse({
      reply: reply.trim(),
      reasoningDetails: assistantMessage?.reasoning_details ?? null,
      model:
        (responseJson as { model?: string })?.model ||
        (responseJson as { usage?: { model?: string } })?.usage?.model ||
        model,
      usage: (responseJson as { usage?: unknown })?.usage ?? null,
    });
  } catch (error) {
    return jsonResponse({ error: (error as Error).message || String(error) }, 500);
  }
});
