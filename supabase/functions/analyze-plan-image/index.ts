/**
 * Supabase Edge Function: analyze a 2D plan image (photo/scan) and extract
 * part dimensions via OCR, preprocessing, NLP entity extraction, and parsing.
 *
 * Request: POST JSON { imageBase64: string, scaleMmPerUnit?: number, projectId?: string }
 * Response: { parts: CsvPartRow[], message?: string, drawingId?: string }
 *
 * Pipeline: OCR → Preprocess → Entity extraction → Normalize → worktop_measurements + parts
 * Fallback: regex parser on preprocessed text when NLP yields no parts.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { parseDimensionsToParts, type CsvPartRow } from "./parser.ts";
import { normalizeOcrText } from "./preprocess.ts";
import { extractEntitiesWithNlFallback } from "./entityExtractor.ts";
import {
  normalizeToWorktopMeasurements,
  worktopMeasurementsToParts,
  type WorktopMeasurement,
} from "./normalize.ts";

// Supabase Edge Functions can expose these canvas APIs at runtime, but `deno check`
// in this environment does not include their DOM typings.
declare const OffscreenCanvas: {
  prototype: OffscreenCanvas;
  new(width: number, height: number): OffscreenCanvas;
};
declare function createImageBitmap(image: Blob): Promise<ImageBitmap>;
type OffscreenCanvasRenderingContext2D = {
  canvas: OffscreenCanvas;
  drawImage: (...args: unknown[]) => void;
  getImageData: (sx: number, sy: number, sw: number, sh: number) => ImageData;
  putImageData: (imageData: ImageData, dx: number, dy: number) => void;
  imageSmoothingEnabled: boolean;
};
type OffscreenCanvas = {
  width: number;
  height: number;
  getContext: (contextId: "2d") => OffscreenCanvasRenderingContext2D | null;
  convertToBlob: (options?: { type?: string }) => Promise<Blob>;
};
type ImageBitmap = {
  width: number;
  height: number;
  close: () => void;
};

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const LOCAL_DEBUG_LOG_PATH_ENV = "ANALYZE_PLAN_IMAGE_LOG_PATH";

interface AnalyzePlanRequest {
  imageBase64: string;
  scaleMmPerUnit?: number;
  projectId?: string;
}

interface AnalyzePlanResponse {
  parts: CsvPartRow[];
  message?: string;
  drawingId?: string;
}

interface VisionVertex {
  x?: number;
  y?: number;
}

interface VisionTextAnnotation {
  description?: string;
  boundingPoly?: {
    vertices?: VisionVertex[];
  };
}

interface GoogleVisionRawResponse {
  fullTextAnnotation?: { text?: string };
  textAnnotations?: VisionTextAnnotation[];
  error?: { message?: string };
}

interface GoogleVisionOcrResult {
  text: string;
  sourceLabel: string;
  score: number;
  measurementTokens: string[];
  raw: GoogleVisionRawResponse | null;
}

interface SpatialMeasurementToken {
  raw: string;
  normalized: string;
  valueMm: number;
  x: number;
  y: number;
  width: number;
  height: number;
  orientation: "horizontal" | "vertical" | "unknown";
  score: number;
  index: number;
}

interface SpatialPartCandidate {
  first: SpatialMeasurementToken;
  second: SpatialMeasurementToken;
  widthMm: number;
  lengthMm: number;
  confidence: number;
}

interface DetectedHorizontalBand {
  y: number;
  x1: number;
  x2: number;
  thickness: number;
  strength: number;
}

interface DetectedVerticalBand {
  x: number;
  y1: number;
  y2: number;
  thickness: number;
  strength: number;
}

interface DetectedRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

interface RegionOcrResult {
  text: string;
  measurementTokens: string[];
  regionCount: number;
  totalScans: number;
}

interface DimensionPair {
  widthMm: number;
  heightMm: number;
}

function stripDataUrlPrefix(dataUrl: string): string {
  const i = dataUrl.indexOf("base64,");
  if (i !== -1) return dataUrl.slice(i + 7);
  return dataUrl;
}

function getLocalDebugLogPath(): string | null {
  const configured = Deno.env.get(LOCAL_DEBUG_LOG_PATH_ENV)?.trim();
  return configured ? configured : null;
}

async function appendLocalDebugLog(event: string, payload: Record<string, unknown>): Promise<void> {
  const logPath = getLocalDebugLogPath();
  if (!logPath) return;

  try {
    const lastSlash = Math.max(logPath.lastIndexOf("/"), logPath.lastIndexOf("\\"));
    if (lastSlash > 0) {
      const directory = logPath.slice(0, lastSlash);
      if (directory) await Deno.mkdir(directory, { recursive: true });
    }

    const line = JSON.stringify({
      timestamp: new Date().toISOString(),
      event,
      ...payload,
    });
    await Deno.writeTextFile(logPath, `${line}\n`, { append: true, create: true });
  } catch {
    // Best-effort local logging only.
  }
}

async function runGoogleVisionOcrForImage(
  imageBase64: string,
  label: string,
): Promise<GoogleVisionOcrResult> {
  const apiKey = Deno.env.get("GOOGLE_VISION_API_KEY");
  if (!apiKey) throw new Error("GOOGLE_VISION_API_KEY is not set");
  console.info("analyze-plan-image: using Google Cloud Vision OCR", {
    variant: label,
    imageBase64Length: imageBase64.length,
  });
  await appendLocalDebugLog("vision_ocr_start", {
    variant: label,
    imageBase64Length: imageBase64.length,
  });
  const url = `https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(apiKey)}`;
  const body = {
    requests: [
      {
        image: { content: imageBase64 },
        features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
      },
    ],
  };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Vision API error ${res.status}: ${errText}`);
  }
  const data = (await res.json()) as {
    responses?: GoogleVisionRawResponse[];
  };
  const first = data.responses?.[0];
  if (first?.error) throw new Error(first.error.message || "Vision API returned an error");
  const text = first?.fullTextAnnotation?.text ?? "";
  const measurementTokens = extractMeasurementTokens(text);
  await appendLocalDebugLog("vision_ocr_complete", {
    variant: label,
    textLength: text.length,
    measurementTokens,
    measurementTokenCount: measurementTokens.length,
  });
  return {
    text,
    sourceLabel: label,
    score: scoreMeasurementRichness(text),
    measurementTokens,
    raw: first ?? null,
  };
}

function normalizeMeasurementToken(raw: string): {
  raw: string;
  normalized: string;
  valueMm: number | null;
} | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;

  const compact = trimmed
    .replace(/[–—−]/g, "-")
    .replace(/[, ](?=\d{3}\b)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const match = compact.match(/(-?\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|["'])?/i);
  if (!match) return null;

  const numeric = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(numeric) || numeric <= 0) return null;

  const unit = (match[2] ?? "mm").toLowerCase();
  let valueMm = numeric;
  if (unit === "cm") valueMm = numeric * 10;
  if (unit === "m") valueMm = numeric * 1000;
  if (unit === "in" || unit === '"' || unit === "'") valueMm = numeric * 25.4;

  if (!Number.isFinite(valueMm) || valueMm <= 0) return null;

  return {
    raw: trimmed,
    normalized: `${Math.round(valueMm * 100) / 100}mm`,
    valueMm: Math.round(valueMm * 100) / 100,
  };
}

function extractMeasurementTokens(text: string): string[] {
  if (!text) return [];

  const matches = new Map<string, string>();
  const explicitRegex = /(?:^|[^0-9])(\d{1,4}(?:[ ,]\d{3})*(?:\.\d+)?)\s*(mm|cm|m|in|["'])\b/gi;
  let match: RegExpExecArray | null;
  while ((match = explicitRegex.exec(text)) !== null) {
    const token = normalizeMeasurementToken(`${match[1]}${match[2]}`);
    if (token) matches.set(token.normalized, token.raw);
  }

  const fallbackRegex = /(?:^|[^0-9])(\d{2,5}(?:\.\d+)?)\b/g;
  while ((match = fallbackRegex.exec(text)) !== null) {
    const token = normalizeMeasurementToken(match[1]);
    if (!token || token.valueMm == null) continue;
    if (token.valueMm < 50 || token.valueMm > 10000) continue;
    matches.set(token.normalized, token.raw);
  }

  return Array.from(matches.values());
}

function scoreMeasurementRichness(text: string): number {
  const tokens = extractMeasurementTokens(text);
  if (tokens.length === 0) return 0;
  const normalized = tokens
    .map((token) => normalizeMeasurementToken(token))
    .filter((token): token is NonNullable<ReturnType<typeof normalizeMeasurementToken>> => token != null);
  const plausible = normalized.filter((token) => (token.valueMm ?? 0) >= 50 && (token.valueMm ?? 0) <= 10000).length;
  const explicitUnits = tokens.filter((token) => /(mm|cm|m|in|["'])/i.test(token)).length;
  const uniqueValues = new Set(normalized.map((token) => token.normalized)).size;
  return (plausible * 10) + (explicitUnits * 6) + uniqueValues + Math.min(text.trim().length, 200) * 0.01;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function bytesToBlob(bytes: Uint8Array, mimeType = "image/png"): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer as ArrayBuffer], { type: mimeType });
}

function canUseCanvasImageProcessing(): boolean {
  return typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function";
}

async function loadImageData(imageBase64: string): Promise<ImageData | null> {
  if (!canUseCanvasImageProcessing()) return null;
  try {
    const bytes = base64ToBytes(imageBase64);
    const blob = bytesToBlob(bytes);
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    bitmap.close();
    return imageData;
  } catch (error) {
    console.warn("analyze-plan-image: failed to load image data", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

async function withCanvasVariant(
  imageBase64: string,
  transform: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number) => Promise<OffscreenCanvas> | OffscreenCanvas,
): Promise<string | null> {
  if (!canUseCanvasImageProcessing()) return null;

  try {
    const bytes = base64ToBytes(imageBase64);
    const blob = bytesToBlob(bytes);
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    const outputCanvas = await transform(ctx, bitmap.width, bitmap.height);
    const outputBlob = await outputCanvas.convertToBlob({ type: "image/png" });
    const outputBytes = new Uint8Array(await outputBlob.arrayBuffer());
    bitmap.close();
    return bytesToBase64(outputBytes);
  } catch (error) {
    console.warn("analyze-plan-image: image preprocessing skipped", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

async function createInvertedImageVariant(imageBase64: string): Promise<string | null> {
  return withCanvasVariant(imageBase64, (ctx, width, height) => {
    const imageData = ctx.getImageData(0, 0, width, height);
    const { data } = imageData;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 255 - data[i];
      data[i + 1] = 255 - data[i + 1];
      data[i + 2] = 255 - data[i + 2];
    }
    ctx.putImageData(imageData, 0, 0);
    return ctx.canvas as OffscreenCanvas;
  });
}

async function createHighContrastVariant(imageBase64: string): Promise<string | null> {
  return withCanvasVariant(imageBase64, (ctx, width, height) => {
    const imageData = ctx.getImageData(0, 0, width, height);
    const { data } = imageData;
    const contrast = 1.6;
    for (let i = 0; i < data.length; i += 4) {
      const luminance = (0.299 * data[i]) + (0.587 * data[i + 1]) + (0.114 * data[i + 2]);
      const boosted = Math.max(0, Math.min(255, ((luminance - 128) * contrast) + 128));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }
    ctx.putImageData(imageData, 0, 0);
    return ctx.canvas as OffscreenCanvas;
  });
}

async function createUpscaledImageVariant(imageBase64: string): Promise<string | null> {
  return withCanvasVariant(imageBase64, (ctx, width, height) => {
    const sourceCanvas = ctx.canvas as OffscreenCanvas;
    const scaledCanvas = new OffscreenCanvas(width * 2, height * 2);
    const scaledCtx = scaledCanvas.getContext("2d");
    if (!scaledCtx) return sourceCanvas;
    scaledCtx.imageSmoothingEnabled = false;
    scaledCtx.drawImage(sourceCanvas, 0, 0, width * 2, height * 2);
    return scaledCanvas;
  });
}

async function cropImageRegion(imageBase64: string, x: number, y: number, width: number, height: number): Promise<string | null> {
  return withCanvasVariant(imageBase64, (ctx) => {
    const sourceCanvas = ctx.canvas as OffscreenCanvas;
    const croppedCanvas = new OffscreenCanvas(width, height);
    const croppedCtx = croppedCanvas.getContext("2d");
    if (!croppedCtx) return sourceCanvas;
    croppedCtx.drawImage(sourceCanvas, x, y, width, height, 0, 0, width, height);
    return croppedCanvas;
  });
}

async function runRegionOCR(imageBase64: string): Promise<RegionOcrResult> {
  const collectedTexts: string[] = [];
  const seenTexts = new Set<string>();
  let totalScans = 0;

  const fullImageResult = await runGoogleVisionOcrForImage(imageBase64, "region-full-image");
  totalScans += 1;
  if (fullImageResult.text.trim()) {
    const normalized = fullImageResult.text.trim();
    seenTexts.add(normalized);
    collectedTexts.push(normalized);
  }

  const imageData = await loadImageData(imageBase64);
  if (!imageData) {
    return {
      text: collectedTexts.join("\n"),
      measurementTokens: extractMeasurementTokens(collectedTexts.join("\n")),
      regionCount: 0,
      totalScans,
    };
  }

  const columns = 3;
  const rows = 3;
  const regionJobs: Array<{ label: string; x: number; y: number; width: number; height: number }> = [];
  const cellWidth = Math.ceil(imageData.width / columns);
  const cellHeight = Math.ceil(imageData.height / rows);

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      const x = col * cellWidth;
      const y = row * cellHeight;
      const width = Math.min(cellWidth, imageData.width - x);
      const height = Math.min(cellHeight, imageData.height - y);
      if (width <= 0 || height <= 0) continue;
      const verticalLabel = row === 0 ? "top" : row === 1 ? "middle" : "bottom";
      const horizontalLabel = col === 0 ? "left" : col === 1 ? "center" : "right";
      regionJobs.push({
        label: `${verticalLabel}-${horizontalLabel}`,
        x,
        y,
        width,
        height,
      });
    }
  }

  for (const region of regionJobs) {
    const croppedBase64 = await cropImageRegion(imageBase64, region.x, region.y, region.width, region.height);
    totalScans += 1;
    if (!croppedBase64) continue;
    try {
      const result = await runGoogleVisionOcrForImage(croppedBase64, `region-${region.label}`);
      const normalized = result.text.trim();
      if (!normalized || seenTexts.has(normalized)) continue;
      seenTexts.add(normalized);
      collectedTexts.push(normalized);
    } catch (error) {
      console.warn("analyze-plan-image: region OCR scan failed", {
        region: region.label,
        error: error instanceof Error ? error.message : String(error),
      });
      await appendLocalDebugLog("region_ocr_scan_failed", {
        region: region.label,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const combinedText = collectedTexts.join("\n");
  await appendLocalDebugLog("region_ocr_complete", {
    regionCount: regionJobs.length,
    totalScans,
    textLength: combinedText.length,
    measurementTokens: extractMeasurementTokens(combinedText),
  });
  return {
    text: combinedText,
    measurementTokens: extractMeasurementTokens(combinedText),
    regionCount: regionJobs.length,
    totalScans,
  };
}

function extractNumericTokens(text: string): number[] {
  if (!text) return [];

  const collected: Array<{ index: number; value: number; end: number }> = [];
  const usedRanges: Array<{ start: number; end: number }> = [];

  const mmRegex = /\d{2,5}\s*mm?/gi;
  let match: RegExpExecArray | null;
  while ((match = mmRegex.exec(text)) !== null) {
    const digits = match[0].replace(/\D+/g, "");
    const value = Number.parseInt(digits, 10);
    if (!Number.isFinite(value)) continue;
    const start = match.index;
    const end = start + match[0].length;
    usedRanges.push({ start, end });
    collected.push({ index: start, value, end });
  }

  const numericRegex = /\b\d{2,5}\b/g;
  while ((match = numericRegex.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const overlapsExisting = usedRanges.some((range) => start < range.end && end > range.start);
    if (overlapsExisting) continue;
    const value = Number.parseInt(match[0], 10);
    if (!Number.isFinite(value)) continue;
    collected.push({ index: start, value, end });
  }

  collected.sort((a, b) => a.index - b.index);
  return collected.map((item) => item.value);
}

function pairDimensions(values: number[]): DimensionPair[] {
  const plausible = values.filter((value) => Number.isFinite(value) && value >= 50 && value <= 10000);
  const pairs: DimensionPair[] = [];
  for (let index = 0; index + 1 < plausible.length; index += 2) {
    pairs.push({
      widthMm: plausible[index],
      heightMm: plausible[index + 1],
    });
  }
  return pairs;
}

function dimensionPairsToParts(pairs: DimensionPair[]): CsvPartRow[] {
  return pairs.map((pair, index) => ({
    name: `Part ${index + 1}`,
    width_mm: pair.widthMm,
    length_mm: pair.heightMm,
    quantity: 1,
    shape_type: "rectangle",
    allow_rotation: true,
    notes: "Region OCR fallback",
  }));
}

function buildRectanglePartSignature(part: CsvPartRow): string {
  const first = Math.round(Math.min(part.width_mm, part.length_mm));
  const second = Math.round(Math.max(part.width_mm, part.length_mm));
  return `${first}x${second}:${part.shape_type}`;
}

function mergeDistinctRectangleParts(existing: CsvPartRow[], incoming: CsvPartRow[]): CsvPartRow[] {
  const merged = [...existing];
  const seen = new Set(existing.map((part) => buildRectanglePartSignature(part)));

  for (const part of incoming) {
    const signature = buildRectanglePartSignature(part);
    if (seen.has(signature)) continue;
    seen.add(signature);
    merged.push({
      ...part,
      name: `Part ${merged.length + 1}`,
    });
  }

  return merged;
}

async function runGoogleVisionOcrVariants(imageBase64: string): Promise<GoogleVisionOcrResult> {
  const variantInputs: Array<{ label: string; imageBase64: string }> = [
    { label: "original", imageBase64 },
  ];

  const [inverted, highContrast, upscaled] = await Promise.all([
    createInvertedImageVariant(imageBase64),
    createHighContrastVariant(imageBase64),
    createUpscaledImageVariant(imageBase64),
  ]);

  if (inverted) variantInputs.push({ label: "inverted", imageBase64: inverted });
  if (highContrast) variantInputs.push({ label: "high-contrast", imageBase64: highContrast });
  if (upscaled) variantInputs.push({ label: "upscaled", imageBase64: upscaled });

  const results: GoogleVisionOcrResult[] = [];
  for (const variant of variantInputs) {
    const result = await runGoogleVisionOcrForImage(variant.imageBase64, variant.label);
    results.push(result);
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.measurementTokens.length !== a.measurementTokens.length) {
      return b.measurementTokens.length - a.measurementTokens.length;
    }
    return b.text.length - a.text.length;
  });

  const winner = results[0];
  console.info("analyze-plan-image: OCR variants scored", {
    winner: winner.sourceLabel,
    scores: results.map((result) => ({
      label: result.sourceLabel,
      score: result.score,
      measurementTokens: result.measurementTokens.length,
      textLength: result.text.length,
    })),
  });
  await appendLocalDebugLog("ocr_variants_scored", {
    winner: winner.sourceLabel,
    scores: results.map((result) => ({
      label: result.sourceLabel,
      score: result.score,
      measurementTokens: result.measurementTokens.length,
      textLength: result.text.length,
    })),
  });
  return winner;
}

async function storeWorktopMeasurements(
  measurements: WorktopMeasurement[],
  projectId?: string
): Promise<string | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;

  try {
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { data: drawing, error: drawErr } = await supabase
      .from("drawings")
      .insert({ project_id: projectId || null, source_type: "plan_image" })
      .select("id")
      .single();

    if (drawErr || !drawing?.id) {
      console.warn("analyze-plan-image: failed to create drawing", drawErr);
      return null;
    }

    const rows = measurements.map((m) => ({
      drawing_id: drawing.id,
      entity: m.entity,
      value: m.value ?? null,
      unit: m.unit ?? "mm",
      width_mm: m.width_mm ?? null,
      height_mm: m.height_mm ?? null,
      extra: m.extra ?? null,
    }));

    const { error: measErr } = await supabase.from("worktop_measurements").insert(rows);
    if (measErr) {
      console.warn("analyze-plan-image: failed to insert worktop_measurements", measErr);
    }

    return drawing.id;
  } catch (e) {
    console.warn("analyze-plan-image: storeWorktopMeasurements error", e);
    return null;
  }
}

function buildBinaryDiagramMask(imageData: ImageData): boolean[] {
  const { data, width, height } = imageData;
  let luminanceSum = 0;
  const luminances = new Float32Array(width * height);

  for (let i = 0, pixel = 0; i < data.length; i += 4, pixel += 1) {
    const luminance = (0.299 * data[i]) + (0.587 * data[i + 1]) + (0.114 * data[i + 2]);
    luminances[pixel] = luminance;
    luminanceSum += luminance;
  }

  const average = luminanceSum / Math.max(1, width * height);
  const darkBackground = average < 128;
  const mask = new Array<boolean>(width * height);

  for (let i = 0; i < luminances.length; i += 1) {
    const luminance = luminances[i];
    mask[i] = darkBackground ? luminance >= 180 : luminance <= 75;
  }

  return mask;
}

function detectHorizontalBands(mask: boolean[], width: number, height: number): DetectedHorizontalBand[] {
  const minRun = Math.max(24, Math.round(width * 0.12));
  const rawBands: Array<{ y: number; x1: number; x2: number; strength: number }> = [];

  for (let y = 0; y < height; y += 1) {
    let x = 0;
    while (x < width) {
      while (x < width && !mask[(y * width) + x]) x += 1;
      const start = x;
      while (x < width && mask[(y * width) + x]) x += 1;
      const end = x - 1;
      const run = end - start + 1;
      if (run >= minRun) {
        rawBands.push({ y, x1: start, x2: end, strength: run });
      }
    }
  }

  const merged: DetectedHorizontalBand[] = [];
  for (const band of rawBands) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      Math.abs(previous.y - band.y) <= Math.max(2, previous.thickness) &&
      Math.abs(previous.x1 - band.x1) <= 12 &&
      Math.abs(previous.x2 - band.x2) <= 12
    ) {
      const nextThickness = previous.thickness + 1;
      previous.y = ((previous.y * previous.thickness) + band.y) / nextThickness;
      previous.x1 = Math.min(previous.x1, band.x1);
      previous.x2 = Math.max(previous.x2, band.x2);
      previous.thickness = nextThickness;
      previous.strength = Math.max(previous.strength, band.strength);
      continue;
    }
    merged.push({
      y: band.y,
      x1: band.x1,
      x2: band.x2,
      thickness: 1,
      strength: band.strength,
    });
  }

  return merged;
}

function detectVerticalBands(mask: boolean[], width: number, height: number): DetectedVerticalBand[] {
  const minRun = Math.max(24, Math.round(height * 0.12));
  const rawBands: Array<{ x: number; y1: number; y2: number; strength: number }> = [];

  for (let x = 0; x < width; x += 1) {
    let y = 0;
    while (y < height) {
      while (y < height && !mask[(y * width) + x]) y += 1;
      const start = y;
      while (y < height && mask[(y * width) + x]) y += 1;
      const end = y - 1;
      const run = end - start + 1;
      if (run >= minRun) {
        rawBands.push({ x, y1: start, y2: end, strength: run });
      }
    }
  }

  const merged: DetectedVerticalBand[] = [];
  for (const band of rawBands) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      Math.abs(previous.x - band.x) <= Math.max(2, previous.thickness) &&
      Math.abs(previous.y1 - band.y1) <= 12 &&
      Math.abs(previous.y2 - band.y2) <= 12
    ) {
      const nextThickness = previous.thickness + 1;
      previous.x = ((previous.x * previous.thickness) + band.x) / nextThickness;
      previous.y1 = Math.min(previous.y1, band.y1);
      previous.y2 = Math.max(previous.y2, band.y2);
      previous.thickness = nextThickness;
      previous.strength = Math.max(previous.strength, band.strength);
      continue;
    }
    merged.push({
      x: band.x,
      y1: band.y1,
      y2: band.y2,
      thickness: 1,
      strength: band.strength,
    });
  }

  return merged;
}

function buildRectanglesFromBands(
  horizontals: DetectedHorizontalBand[],
  verticals: DetectedVerticalBand[],
): DetectedRectangle[] {
  const rectangles: DetectedRectangle[] = [];

  for (let topIndex = 0; topIndex < horizontals.length; topIndex += 1) {
    for (let bottomIndex = topIndex + 1; bottomIndex < horizontals.length; bottomIndex += 1) {
      const top = horizontals[topIndex];
      const bottom = horizontals[bottomIndex];
      const rectHeight = bottom.y - top.y;
      if (rectHeight < 20) continue;

      for (let leftIndex = 0; leftIndex < verticals.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < verticals.length; rightIndex += 1) {
          const left = verticals[leftIndex];
          const right = verticals[rightIndex];
          const rectWidth = right.x - left.x;
          if (rectWidth < 20) continue;

          const topAligned =
            left.y1 <= top.y + 12 &&
            right.y1 <= top.y + 12 &&
            left.y2 >= bottom.y - 12 &&
            right.y2 >= bottom.y - 12;
          if (!topAligned) continue;

          const horizontalAligned =
            top.x1 <= left.x + 12 &&
            bottom.x1 <= left.x + 12 &&
            top.x2 >= right.x - 12 &&
            bottom.x2 >= right.x - 12;
          if (!horizontalAligned) continue;

          const confidence =
            top.strength +
            bottom.strength +
            left.strength +
            right.strength +
            (Math.min(rectWidth, rectHeight) * 0.1);

          rectangles.push({
            x: Math.round(left.x),
            y: Math.round(top.y),
            width: Math.round(rectWidth),
            height: Math.round(rectHeight),
            confidence,
          });
        }
      }
    }
  }

  rectangles.sort((a, b) => b.confidence - a.confidence);
  const deduped: DetectedRectangle[] = [];
  for (const rectangle of rectangles) {
    const overlaps = deduped.some((existing) =>
      Math.abs(existing.x - rectangle.x) <= 12 &&
      Math.abs(existing.y - rectangle.y) <= 12 &&
      Math.abs(existing.width - rectangle.width) <= 12 &&
      Math.abs(existing.height - rectangle.height) <= 12
    );
    if (!overlaps) deduped.push(rectangle);
  }

  return deduped.slice(0, 20);
}

async function detectDiagramRectangles(imageBase64: string): Promise<DetectedRectangle[]> {
  const imageData = await loadImageData(imageBase64);
  if (!imageData) return [];

  const mask = buildBinaryDiagramMask(imageData);
  const horizontals = detectHorizontalBands(mask, imageData.width, imageData.height);
  const verticals = detectVerticalBands(mask, imageData.width, imageData.height);
  const rectangles = buildRectanglesFromBands(horizontals, verticals);

  console.info("analyze-plan-image: rectangle detection", {
    horizontalBands: horizontals.length,
    verticalBands: verticals.length,
    rectangles: rectangles.length,
  });

  return rectangles;
}

function buildRectangleAnchoredCandidates(
  tokens: SpatialMeasurementToken[],
  rectangles: DetectedRectangle[],
): SpatialPartCandidate[] {
  const candidates: SpatialPartCandidate[] = [];

  for (const rectangle of rectangles) {
    const marginX = Math.max(18, rectangle.width * 0.12);
    const marginY = Math.max(18, rectangle.height * 0.12);

    const horizontalTokens = tokens.filter((token) => {
      const centerX = token.x + (token.width / 2);
      const centerY = token.y + (token.height / 2);
      const nearTopOrBottom =
        Math.abs(centerY - rectangle.y) <= marginY ||
        Math.abs(centerY - (rectangle.y + rectangle.height)) <= marginY;
      const spansRectangle = centerX >= rectangle.x - marginX && centerX <= rectangle.x + rectangle.width + marginX;
      return spansRectangle && nearTopOrBottom;
    });

    const verticalTokens = tokens.filter((token) => {
      const centerX = token.x + (token.width / 2);
      const centerY = token.y + (token.height / 2);
      const nearLeftOrRight =
        Math.abs(centerX - rectangle.x) <= marginX ||
        Math.abs(centerX - (rectangle.x + rectangle.width)) <= marginX;
      const spansRectangle = centerY >= rectangle.y - marginY && centerY <= rectangle.y + rectangle.height + marginY;
      return spansRectangle && nearLeftOrRight;
    });

    for (const horizontal of horizontalTokens) {
      for (const vertical of verticalTokens) {
        if (horizontal.index === vertical.index) continue;
        const horizontalCenterY = horizontal.y + (horizontal.height / 2);
        const verticalCenterX = vertical.x + (vertical.width / 2);
        const horizontalEdgeDistance = Math.min(
          Math.abs(horizontalCenterY - rectangle.y),
          Math.abs(horizontalCenterY - (rectangle.y + rectangle.height)),
        );
        const verticalEdgeDistance = Math.min(
          Math.abs(verticalCenterX - rectangle.x),
          Math.abs(verticalCenterX - (rectangle.x + rectangle.width)),
        );
        const horizontalOrientationBonus = horizontal.orientation === "horizontal" ? 4 : 0;
        const verticalOrientationBonus = vertical.orientation === "vertical" ? 4 : 0;
        candidates.push({
          first: horizontal,
          second: vertical,
          widthMm: vertical.valueMm,
          lengthMm: horizontal.valueMm,
          confidence:
            horizontal.score +
            vertical.score +
            rectangle.confidence +
            60 -
            (horizontalEdgeDistance * 0.35) -
            (verticalEdgeDistance * 0.35) +
            horizontalOrientationBonus +
            verticalOrientationBonus,
        });
      }
    }

    const squareTokens = tokens.filter((token) => {
      const centerX = token.x + (token.width / 2);
      const centerY = token.y + (token.height / 2);
      return (
        centerX >= rectangle.x - marginX &&
        centerX <= rectangle.x + rectangle.width + marginX &&
        centerY >= rectangle.y - marginY &&
        centerY <= rectangle.y + rectangle.height + marginY
      );
    });

    for (let i = 0; i < squareTokens.length; i += 1) {
      for (let j = i + 1; j < squareTokens.length; j += 1) {
        if (squareTokens[i].valueMm !== squareTokens[j].valueMm) continue;
        candidates.push({
          first: squareTokens[i],
          second: squareTokens[j],
          widthMm: squareTokens[i].valueMm,
          lengthMm: squareTokens[j].valueMm,
          confidence: squareTokens[i].score + squareTokens[j].score + rectangle.confidence + 35,
        });
      }
    }
  }

  return candidates;
}

function extractSpatialMeasurementTokens(visionRaw: GoogleVisionRawResponse | null): SpatialMeasurementToken[] {
  const annotations = visionRaw?.textAnnotations ?? [];
  const tokens: SpatialMeasurementToken[] = [];

  for (let index = 1; index < annotations.length; index += 1) {
    const annotation = annotations[index];
    const description = String(annotation?.description ?? "").trim();
    if (!description) continue;

    const normalizedToken = normalizeMeasurementToken(description);
    if (!normalizedToken || normalizedToken.valueMm == null) continue;
    if (normalizedToken.valueMm < 50 || normalizedToken.valueMm > 10000) continue;

    const vertices = annotation.boundingPoly?.vertices ?? [];
    if (vertices.length === 0) continue;
    const xs = vertices.map((vertex) => Number(vertex.x ?? 0));
    const ys = vertices.map((vertex) => Number(vertex.y ?? 0));
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);

    let orientation: SpatialMeasurementToken["orientation"] = "unknown";
    if (width > height * 1.35) orientation = "horizontal";
    else if (height > width * 1.35) orientation = "vertical";

    tokens.push({
      raw: description,
      normalized: normalizedToken.normalized,
      valueMm: normalizedToken.valueMm,
      x: minX,
      y: minY,
      width,
      height,
      orientation,
      score: scoreMeasurementRichness(description),
      index,
    });
  }

  return tokens;
}

function pairSpatialMeasurementsIntoParts(
  tokens: SpatialMeasurementToken[],
  rectangles: DetectedRectangle[] = [],
): SpatialPartCandidate[] {
  const candidates: SpatialPartCandidate[] = [
    ...buildRectangleAnchoredCandidates(tokens, rectangles),
  ];
  for (let i = 0; i < tokens.length; i += 1) {
    for (let j = i + 1; j < tokens.length; j += 1) {
      const first = tokens[i];
      const second = tokens[j];
      const dx = Math.abs((first.x + first.width / 2) - (second.x + second.width / 2));
      const dy = Math.abs((first.y + first.height / 2) - (second.y + second.height / 2));
      const distance = Math.sqrt((dx * dx) + (dy * dy));
      const sizeScale = Math.max(first.width, first.height, second.width, second.height, 1);
      const normalizedDistance = distance / sizeScale;

      if (normalizedDistance > 30) continue;

      const oneHorizontalOneVertical =
        (first.orientation === "horizontal" && second.orientation === "vertical") ||
        (first.orientation === "vertical" && second.orientation === "horizontal");
      const allowsFallback =
        first.orientation === "unknown" ||
        second.orientation === "unknown" ||
        first.valueMm === second.valueMm;

      if (!oneHorizontalOneVertical && !allowsFallback) continue;

      const orientationPenalty =
        oneHorizontalOneVertical ? 0 :
        first.valueMm === second.valueMm ? 0.2 :
        0.35;
      const squareBoost = first.valueMm === second.valueMm ? 0.15 : 0;
      const proximityScore = 1 / Math.max(1, normalizedDistance);
      const confidence = (first.score + second.score) + (proximityScore * 10) + (squareBoost * 10) - (orientationPenalty * 10);

      let widthMm = Math.min(first.valueMm, second.valueMm);
      let lengthMm = Math.max(first.valueMm, second.valueMm);

      if (first.orientation === "vertical" && second.orientation === "horizontal") {
        widthMm = first.valueMm;
        lengthMm = second.valueMm;
      } else if (first.orientation === "horizontal" && second.orientation === "vertical") {
        widthMm = second.valueMm;
        lengthMm = first.valueMm;
      }

      candidates.push({
        first,
        second,
        widthMm,
        lengthMm,
        confidence,
      });
    }
  }

  candidates.sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    const areaA = a.widthMm * a.lengthMm;
    const areaB = b.widthMm * b.lengthMm;
    return areaB - areaA;
  });

  const used = new Set<number>();
  const selected: SpatialPartCandidate[] = [];
  for (const candidate of candidates) {
    if (used.has(candidate.first.index) || used.has(candidate.second.index)) continue;
    used.add(candidate.first.index);
    used.add(candidate.second.index);
    selected.push(candidate);
  }

  return selected;
}

function spatialPairsToParts(pairs: SpatialPartCandidate[]): CsvPartRow[] {
  return pairs.map((pair, index) => ({
    name: `Part ${index + 1}`,
    width_mm: Math.round(pair.widthMm * 100) / 100,
    length_mm: Math.round(pair.lengthMm * 100) / 100,
    quantity: 1,
    shape_type: "rectangle",
    allow_rotation: true,
    notes: "Spatial OCR fallback",
  }));
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Method not allowed. Use POST." }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const body = (await req.json()) as AnalyzePlanRequest;
    const rawBase64 = body?.imageBase64;
    if (!rawBase64 || typeof rawBase64 !== "string") {
      return new Response(
        JSON.stringify({ error: "Missing or invalid imageBase64 in request body." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const imageBase64 = stripDataUrlPrefix(rawBase64);
    const scaleMmPerUnit = body.scaleMmPerUnit;
    const projectId = body.projectId;
    console.info("analyze-plan-image: request received", {
      imageBytesBase64Length: imageBase64.length,
      scaleMmPerUnit: scaleMmPerUnit ?? null,
      hasGoogleVisionKey: Boolean(Deno.env.get("GOOGLE_VISION_API_KEY")),
    });
    await appendLocalDebugLog("request_received", {
      imageBytesBase64Length: imageBase64.length,
      scaleMmPerUnit: scaleMmPerUnit ?? null,
      hasGoogleVisionKey: Boolean(Deno.env.get("GOOGLE_VISION_API_KEY")),
      projectId: projectId ?? null,
    });

    const apiKey = Deno.env.get("GOOGLE_VISION_API_KEY");
    if (!apiKey) {
      const response: AnalyzePlanResponse = {
        parts: [],
        message:
          "OCR is not configured. Set GOOGLE_VISION_API_KEY in Supabase Edge Function secrets. Add parts manually below.",
      };
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let ocrResult: GoogleVisionOcrResult;
    try {
      ocrResult = await runGoogleVisionOcrVariants(imageBase64);
      console.info("analyze-plan-image: OCR completed", {
        sourceLabel: ocrResult.sourceLabel,
        ocrTextLength: ocrResult.text.length,
        measurementTokenCount: ocrResult.measurementTokens.length,
      });
      await appendLocalDebugLog("ocr_completed", {
        sourceLabel: ocrResult.sourceLabel,
        ocrTextLength: ocrResult.text.length,
        measurementTokenCount: ocrResult.measurementTokens.length,
      });
    } catch (ocrErr) {
      const msg = ocrErr instanceof Error ? ocrErr.message : String(ocrErr);
      console.error("OCR failed:", msg);
      await appendLocalDebugLog("ocr_failed", { error: msg });
      const response: AnalyzePlanResponse = {
        parts: [],
        message: `OCR failed: ${msg}. Add parts manually below.`,
      };
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const ocrText = ocrResult.text;
    const preprocessedText = normalizeOcrText(ocrText);
    const measurementTokens = extractMeasurementTokens(preprocessedText);
    const rawEntities = await extractEntitiesWithNlFallback(
      preprocessedText,
      Deno.env.get("GOOGLE_NL_API_KEY") ?? undefined
    );
    const measurements = normalizeToWorktopMeasurements(rawEntities);
    let parts = worktopMeasurementsToParts(measurements);
    let detectedRectangles: DetectedRectangle[] = [];
    let rectangleCountHint = 0;

    let drawingId: string | null = null;
    let extractionSource: "nlp" | "regex" | "region" | "spatial" | "none" = "none";

    if (parts.length > 0 && measurements.length > 0) {
      drawingId = await storeWorktopMeasurements(measurements, projectId);
      extractionSource = "nlp";
      console.info("analyze-plan-image: NLP path", {
        partsCount: parts.length,
        measurementsCount: measurements.length,
        measurementTokenCount: measurementTokens.length,
        drawingId,
      });
    }

    if (parts.length === 0) {
      parts = parseDimensionsToParts(preprocessedText, {
        scaleMmPerUnit: scaleMmPerUnit ?? 1,
      });
      if (parts.length > 0) extractionSource = "regex";
      console.info("analyze-plan-image: regex fallback", {
        partsCount: parts.length,
        totalQuantity: parts.reduce((sum, p) => sum + p.quantity, 0),
        measurementTokenCount: measurementTokens.length,
      });
      await appendLocalDebugLog("regex_fallback", {
        partsCount: parts.length,
        totalQuantity: parts.reduce((sum, p) => sum + p.quantity, 0),
        measurementTokenCount: measurementTokens.length,
      });
    }

    detectedRectangles = await detectDiagramRectangles(imageBase64);
    rectangleCountHint = detectedRectangles.length;

    const shouldTryRegionFallback =
      parts.length === 0 ||
      (rectangleCountHint > 0 && parts.length < rectangleCountHint);

    if (shouldTryRegionFallback) {
      const partsBeforeRegionFallback = parts.length;
      const regionOcr = await runRegionOCR(imageBase64);
      const regionPreprocessedText = normalizeOcrText(regionOcr.text);
      const regionNumericTokens = extractNumericTokens(regionPreprocessedText);
      const regionPairs = pairDimensions(regionNumericTokens);
      const regionParts = dimensionPairsToParts(regionPairs);
      const mergedRegionParts =
        parts.length === 0 ? regionParts : mergeDistinctRectangleParts(parts, regionParts);
      const addedRegionParts = mergedRegionParts.length - parts.length;

      console.info("analyze-plan-image: region OCR fallback", {
        rectangleCountHint,
        partsBeforeRegionFallback,
        regionsScanned: regionOcr.regionCount,
        totalOcrPasses: regionOcr.totalScans,
        numericTokens: regionNumericTokens,
        numericTokenCount: regionNumericTokens.length,
        inferredPartsCount: regionParts.length,
        addedRegionParts,
      });
      await appendLocalDebugLog("region_ocr_fallback", {
        rectangleCountHint,
        partsBeforeRegionFallback,
        regionsScanned: regionOcr.regionCount,
        totalOcrPasses: regionOcr.totalScans,
        numericTokens: regionNumericTokens,
        numericTokenCount: regionNumericTokens.length,
        inferredPartsCount: regionParts.length,
        addedRegionParts,
      });

      if (mergedRegionParts.length > parts.length) {
        parts = mergedRegionParts;
        extractionSource = "region";
        drawingId = null;
      }
    }

    const shouldTrySpatialFallback =
      parts.length === 0 ||
      (rectangleCountHint > 0 && parts.length < rectangleCountHint) ||
      (parts.length < 2 && measurementTokens.length >= 4);
    if (shouldTrySpatialFallback) {
      const spatialTokens = extractSpatialMeasurementTokens(ocrResult.raw);
      const spatialPairs = pairSpatialMeasurementsIntoParts(spatialTokens, detectedRectangles);
      const spatialParts = spatialPairsToParts(spatialPairs);
      const mergedSpatialParts =
        parts.length === 0 ? spatialParts : mergeDistinctRectangleParts(parts, spatialParts);
      if (mergedSpatialParts.length > parts.length) {
        parts = mergedSpatialParts;
        extractionSource = "spatial";
        drawingId = null;
      }
      console.info("analyze-plan-image: spatial fallback", {
        spatialTokenCount: spatialTokens.length,
        rectangleCount: detectedRectangles.length,
        spatialPairCount: spatialPairs.length,
        partsCount: spatialParts.length,
        mergedPartsCount: mergedSpatialParts.length,
        accepted: extractionSource === "spatial",
      });
      await appendLocalDebugLog("spatial_fallback", {
        spatialTokenCount: spatialTokens.length,
        rectangleCount: detectedRectangles.length,
        spatialPairCount: spatialPairs.length,
        partsCount: spatialParts.length,
        mergedPartsCount: mergedSpatialParts.length,
        accepted: extractionSource === "spatial",
      });
    }

    const totalPieces = parts.reduce((sum, p) => sum + p.quantity, 0);
    const message =
      parts.length > 0
        ? `Extracted ${totalPieces} part(s). Review and edit below, then add to layout.`
        : "No dimensions detected. Add parts manually below from your plan.";

    if (parts.length === 0) {
      console.warn("analyze-plan-image: extraction failed", {
        winningOcrVariant: ocrResult.sourceLabel,
        measurementTokenCount: measurementTokens.length,
        rawAnnotationCount: ocrResult.raw?.textAnnotations?.length ?? 0,
      });
      await appendLocalDebugLog("extraction_failed", {
        winningOcrVariant: ocrResult.sourceLabel,
        measurementTokenCount: measurementTokens.length,
        rawAnnotationCount: ocrResult.raw?.textAnnotations?.length ?? 0,
      });
    } else {
      console.info("analyze-plan-image: extraction succeeded", {
        source: extractionSource,
        partsCount: parts.length,
        totalPieces,
      });
      await appendLocalDebugLog("extraction_succeeded", {
        source: extractionSource,
        partsCount: parts.length,
        totalPieces,
      });
    }

    const response: AnalyzePlanResponse = {
      parts,
      message,
      ...(drawingId && { drawingId }),
    };

    return new Response(JSON.stringify(response), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("analyze-plan-image error:", err);
    await appendLocalDebugLog("function_error", {
      error: err instanceof Error ? err.message : String(err),
    });
    const response: AnalyzePlanResponse = {
      parts: [],
      message: `Analysis failed: ${err instanceof Error ? err.message : String(err)}. Add parts manually below.`,
    };
    return new Response(JSON.stringify(response), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
