/**
 * Plan image / photo / scan import: extract 2D parts with dimensions.
 * Accepts a photo or scan of a furniture/parts plan and returns part-like rows
 * for review and adding to the layout.
 *
 * Extraction can be extended with:
 * - OCR (e.g. Tesseract.js) to read dimension labels from the image
 * - Backend API (Document AI, Form Recognizer, custom ML) for layout understanding
 * - Client-side shape detection (e.g. contour finding) + scale calibration
 */

import type { CsvPartRow } from "./partsCsv";

export interface PlanExtractionOptions {
  /** If the plan has a scale (e.g. 1 square = 100mm), conversion to mm */
  scaleMmPerUnit?: number;
}

export interface PlanExtractionResult {
  parts: CsvPartRow[];
  /** Message to show (e.g. "No dimensions detected - add parts manually below") */
  message?: string;
  /** Drawing ID when worktop_measurements were stored (for quoting/reporting) */
  drawingId?: string;
}

const ACCEPT_IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/gif";

/**
 * Extract part dimensions from a plan image (photo or scan).
 * No OCR/vision is implemented yet—returns no parts so the user adds them manually.
 * To add automatic extraction: integrate OCR (e.g. Tesseract.js) or call the
 * analyze-plan-image Edge Function (which can call Document AI / Form Recognizer).
 */
export async function extractPartsFromPlanImage(
  file: File,
  _options?: PlanExtractionOptions
): Promise<PlanExtractionResult> {
  if (!file.type.match(/^image\//)) {
    return { parts: [], message: "Please upload an image (JPEG, PNG, or WebP)." };
  }
  await readFileAsDataUrl(file); // ensure file is valid
  return {
    parts: [],
    message: "No automatic extraction yet. Add parts manually below using dimensions from your plan.",
  };
}

export function getPlanImageAcceptTypes(): string {
  return ACCEPT_IMAGE_TYPES;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Create a data URL for the given file (for preview in the dialog).
 */
export function readPlanImageAsDataUrl(file: File): Promise<string> {
  return readFileAsDataUrl(file);
}

/**
 * Read file as raw base64 (no data URL prefix). Use when sending to the
 * analyze-plan-image Edge Function.
 */
export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const i = dataUrl.indexOf("base64,");
      resolve(i !== -1 ? dataUrl.slice(i + 7) : dataUrl);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
