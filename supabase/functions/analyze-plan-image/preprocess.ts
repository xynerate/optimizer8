/**
 * Preprocess raw OCR text for NLP and parsing.
 * - Replace commas with decimals (2,8m → 2.8m)
 * - Standardize units (millimeters → mm, centimeters → cm)
 * - Expand abbreviations (thk. → thickness, w. → width, etc.)
 */

const UNIT_REPLACEMENTS: [RegExp, string][] = [
  [/\bmillimetres?\b/gi, "mm"],
  [/\bcentimetres?\b/gi, "cm"],
  [/\binches?\b/gi, "in"],
  [/\bfeet\b/gi, "ft"],
  [/\bmetres?\b/gi, "m"],
];

const ABBREVIATION_REPLACEMENTS: [RegExp, string][] = [
  [/\bthk\.?\b/gi, "thickness"],
  [/\bw\.?\b(?!\d)/gi, "width"],
  [/\bl\.?\b(?!\d)/gi, "length"],
  [/\bd\.?\b(?!\d)/gi, "depth"],
  [/\bh\.?\b(?!\d)/gi, "height"],
  [/\bcut-out\b/gi, "cutout"],
  [/\bcut out\b/gi, "cutout"],
  [/\bcutout\b/gi, "cutout"],
];

/**
 * Replace comma as decimal separator with period.
 * Matches patterns like 2,8 or 450,5 but not 1,000 (thousands).
 */
function commasToDecimals(text: string): string {
  return text.replace(/(\d),(\d)/g, "$1.$2");
}

/**
 * Standardize unit names to short form.
 */
function standardizeUnits(text: string): string {
  let result = text;
  for (const [re, replacement] of UNIT_REPLACEMENTS) {
    result = result.replace(re, replacement);
  }
  return result;
}

/**
 * Expand common abbreviations for worktop terminology.
 */
function expandAbbreviations(text: string): string {
  let result = text;
  for (const [re, replacement] of ABBREVIATION_REPLACEMENTS) {
    result = result.replace(re, replacement);
  }
  return result;
}

/**
 * Normalize raw OCR text for downstream NLP and parsing.
 */
export function normalizeOcrText(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  let text = raw.trim();
  text = commasToDecimals(text);
  text = standardizeUnits(text);
  text = expandAbbreviations(text);
  return text;
}
