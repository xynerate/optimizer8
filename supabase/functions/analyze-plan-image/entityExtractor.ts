/**
 * Entity extraction for worktop/kitchen plan terminology.
 * Uses Google Cloud Natural Language API when available, combined with
 * domain-specific regex patterns for worktop_length, depth, thickness,
 * sink_cutout, hob_cutout, edge_profile.
 */

export interface RawEntity {
  entity: string;
  value?: number;
  unit?: string;
  width?: number;
  height?: number;
  type?: string;
  extra?: Record<string, unknown>;
}

const MM_PER_CM = 10;
const MM_PER_IN = 25.4;

function parseUnitToMm(value: number, unit: string | undefined): number {
  if (!unit) return value;
  const u = unit.toLowerCase().trim();
  if (u === "mm") return value;
  if (u === "cm") return value * MM_PER_CM;
  if (u === "in" || u === '"') return value * MM_PER_IN;
  return value;
}

/**
 * Domain-specific patterns for worktop terminology.
 * Each pattern captures: label context, numeric value(s), unit.
 */
const ENTITY_PATTERNS: Array<{
  entity: string;
  regex: RegExp;
  captureCompound?: boolean; // true = capture W x H
}> = [
  {
    entity: "worktop_length",
    regex: /(?:worktop\s+length|length|worktop\s+l\.?)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in|")?/gi,
  },
  {
    entity: "depth",
    regex: /(?:depth|d\.?)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in|")?/gi,
  },
  {
    entity: "width",
    regex: /(?:width|w\.?)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in|")?/gi,
  },
  {
    entity: "thickness",
    regex: /(?:thickness|thk\.?)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in|")?/gi,
  },
  {
    entity: "sink_cutout",
    regex: /(?:sink\s*(?:cut[- ]?out|cutout)|sink)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*[x×X]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in|")?/gi,
    captureCompound: true,
  },
  {
    entity: "hob_cutout",
    regex: /(?:hob\s*(?:cut[- ]?out|cutout)|hob)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*[x×X]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in|")?/gi,
    captureCompound: true,
  },
  {
    entity: "tap_cutout",
    regex: /(?:tap\s*(?:hole|cut[- ]?out)|tap\s*hole)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:[x×X]\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|in|")?/gi,
    captureCompound: true,
  },
  {
    entity: "edge_profile",
    regex: /(?:edge\s*profile|edge)\s*[:\-]?\s*(bullnose|bevel|eased|ogee|waterfall|polished|raw)/gi,
  },
];

/**
 * Extract domain entities from preprocessed text using regex patterns.
 * Contextual classification: assigns meaning based on label (worktop length vs cutout).
 */
export function extractEntitiesFromText(text: string): RawEntity[] {
  const entities: RawEntity[] = [];
  const seen = new Set<string>();

  for (const { entity, regex, captureCompound } of ENTITY_PATTERNS) {
    let match: RegExpExecArray | null;
    const re = new RegExp(regex.source, "gi");
    while ((match = re.exec(text)) !== null) {
      if (entity === "edge_profile") {
        const profile = match[1]?.toLowerCase();
        if (profile && !seen.has(`${entity}:${profile}`)) {
          seen.add(`${entity}:${profile}`);
          entities.push({ entity, type: profile, extra: { profile } as Record<string, unknown> });
        }
        continue;
      }

      const v1 = match[1] ? parseFloat(match[1].replace(",", ".")) : NaN;
      const v2 = match[2] && captureCompound ? parseFloat(match[2].replace(",", ".")) : NaN;
      const unit = match[captureCompound ? 3 : 2];

      if (!Number.isFinite(v1) || v1 <= 0) continue;

      const key = `${entity}:${v1}:${v2 || 0}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (captureCompound && Number.isFinite(v2) && v2 > 0) {
        const wMm = parseUnitToMm(v1, unit);
        const hMm = parseUnitToMm(v2, unit);
        entities.push({
          entity,
          width: Math.round(wMm * 100) / 100,
          height: Math.round(hMm * 100) / 100,
          unit: unit || "mm",
          type: entity.includes("sink") ? "sink" : entity.includes("hob") ? "hob" : "custom",
        });
      } else {
        const valueMm = parseUnitToMm(v1, unit);
        entities.push({
          entity,
          value: Math.round(valueMm * 100) / 100,
          unit: unit || "mm",
        });
      }
    }
  }

  return entities;
}

/** NL API entity with mentions and metadata for context mapping */
export interface NlApiEntity {
  name: string;
  type: string;
  metadata?: Record<string, string>;
  mentions?: Array<{ text?: { content?: string; beginOffset?: number } }>;
}

export interface NlApiResponse {
  entities: NlApiEntity[];
  language?: string;
}

/**
 * Call Google Cloud Natural Language API analyzeEntities.
 * Returns full response with entities, mentions (offsets), and metadata.
 */
export async function callGoogleNlApi(
  text: string,
  apiKey: string
): Promise<NlApiResponse> {
  const url = `https://language.googleapis.com/v1/documents:analyzeEntities?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      document: { type: "PLAIN_TEXT", content: text },
      encodingType: "UTF8",
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Natural Language API error ${res.status}: ${errText}`);
  }
  const data = (await res.json()) as NlApiResponse;
  return { entities: data.entities ?? [], language: data.language };
}

const CONTEXT_RADIUS = 60;
const LABEL_PATTERNS: Array<{ entity: string; keywords: RegExp }> = [
  { entity: "worktop_length", keywords: /worktop\s+length|\blength\b|worktop\s+l\.?/i },
  { entity: "depth", keywords: /\bdepth\b|^d\.\s*$/i },
  { entity: "width", keywords: /\bwidth\b|^w\.\s*$/i },
  { entity: "thickness", keywords: /\bthickness\b|thk\.?/i },
  { entity: "hob_cutout", keywords: /\bhob\b|hob\s+cut/i },
  { entity: "tap_cutout", keywords: /tap\s*hole|tap\s*cut/i },
  { entity: "sink_cutout", keywords: /\bsink\b|sink\s+cut/i },
  { entity: "edge_profile", keywords: /edge\s*profile|edge\s*:/i },
];

function detectEntityFromContext(context: string): string | null {
  const ctx = context.toLowerCase();
  for (const { entity, keywords } of LABEL_PATTERNS) {
    if (keywords.test(ctx)) return entity;
  }
  return null;
}

function parseUnitFromContext(context: string): string {
  if (/\bmm\b|\bmm\./i.test(context)) return "mm";
  if (/\bcm\b|\bcm\./i.test(context)) return "cm";
  if (/\bin\b|"\s*\)|"\s*$|inches/i.test(context)) return "in";
  return "mm";
}

/**
 * Parse NL API entities into RawEntity[] using context (surrounding text).
 * Maps NUMBER/QUANTITY entities to domain terms via label proximity.
 */
export function parseNlEntitiesToRaw(text: string, nlResponse: NlApiResponse): RawEntity[] {
  const entities: RawEntity[] = [];
  const seen = new Set<string>();
  const numberEntities = (nlResponse.entities ?? []).filter(
    (e) => e.type === "NUMBER" || e.type === "QUANTITY" || e.type === "PRICE"
  );

  for (const ent of numberEntities) {
    const numStr = ent.metadata?.value ?? ent.name;
    const numVal = parseFloat(String(numStr).replace(",", "."));
    if (!Number.isFinite(numVal) || numVal <= 0) continue;

    let mentions = ent.mentions ?? [];
    if (mentions.length === 0) {
      const idx = text.indexOf(ent.name);
      if (idx >= 0) {
        mentions = [{ text: { content: ent.name, beginOffset: idx } }];
      }
    }
    for (const m of mentions) {
      const offset = m.text?.beginOffset ?? 0;
      const start = Math.max(0, offset - CONTEXT_RADIUS);
      const end = Math.min(text.length, offset + (m.text?.content?.length ?? 0) + CONTEXT_RADIUS);
      const context = text.substring(start, end);
      const domainEntity = detectEntityFromContext(context);
      if (!domainEntity) continue;

      const unit = parseUnitFromContext(context);

      if (domainEntity === "edge_profile") continue;

      const isCutout =
        domainEntity === "sink_cutout" ||
        domainEntity === "hob_cutout" ||
        domainEntity === "tap_cutout";

      if (isCutout) {
        const compoundMatch = context.match(
          /(\d+(?:[.,]\d+)?)\s*[x×X]\s*(\d+(?:[.,]\d+)?)/
        );
        if (compoundMatch) {
          const w = parseFloat(compoundMatch[1].replace(",", "."));
          const h = parseFloat(compoundMatch[2].replace(",", "."));
          if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
            const key = `${domainEntity}:${w}:${h}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const wMm = parseUnitToMm(w, unit);
            const hMm = parseUnitToMm(h, unit);
            entities.push({
              entity: domainEntity,
              width: Math.round(wMm * 100) / 100,
              height: Math.round(hMm * 100) / 100,
              unit,
              type:
                domainEntity === "sink_cutout"
                  ? "sink"
                  : domainEntity === "hob_cutout"
                    ? "hob"
                    : "custom",
            });
          }
        } else {
          const key = `${domainEntity}:${numVal}`;
          if (seen.has(key)) continue;
          seen.add(key);
          entities.push({
            entity: domainEntity,
            value: Math.round(parseUnitToMm(numVal, unit) * 100) / 100,
            unit,
          });
        }
      } else {
        const key = `${domainEntity}:${numVal}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entities.push({
          entity: domainEntity,
          value: Math.round(parseUnitToMm(numVal, unit) * 100) / 100,
          unit,
        });
      }
    }
  }

  return entities;
}

function hasMainSlabFromRegex(entities: RawEntity[]): boolean {
  const hasLength = entities.some((e) => e.entity === "worktop_length");
  const hasDepth = entities.some((e) => e.entity === "depth" || e.entity === "width");
  return hasLength && hasDepth;
}

/**
 * Extract entities with NL API fallback when regex misses.
 * Regex is primary; NL API fills gaps when regex returns empty or missing main slab.
 */
export async function extractEntitiesWithNlFallback(
  text: string,
  nlApiKey?: string
): Promise<RawEntity[]> {
  const regexEntities = extractEntitiesFromText(text);

  if (hasMainSlabFromRegex(regexEntities)) {
    return regexEntities;
  }

  if (!nlApiKey || text.trim().length === 0) {
    return regexEntities;
  }

  try {
    const nlResponse = await callGoogleNlApi(text, nlApiKey);
    const nlEntities = parseNlEntitiesToRaw(text, nlResponse);

    const regexTypes = new Set(regexEntities.map((e) => e.entity));
    const merged = [...regexEntities];

    for (const nlEnt of nlEntities) {
      if (regexTypes.has(nlEnt.entity)) continue;
      merged.push(nlEnt);
      regexTypes.add(nlEnt.entity);
    }

    return merged;
  } catch (_err) {
    return regexEntities;
  }
}
