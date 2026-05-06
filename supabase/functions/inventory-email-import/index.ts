import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ImportRequest {
  secret?: string;
  csv_text?: string;
  source?: string;
  email_metadata?: Record<string, unknown>;
}

interface CsvRowError {
  rowIndex: number;
  message: string;
}

interface StockSlabInsert {
  stone_name: string;
  stone_type: string;
  width_mm: number;
  length_mm: number;
  thickness_mm: number;
  quantity: number;
  primary_color: string | null;
  secondary_color: string | null;
  location: string | null;
  notes: string | null;
  cost_per_unit: number | null;
  charge_per_unit: number | null;
}

function detectDelimiter(firstLine: string): string {
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  return tabCount >= commaCount && tabCount > 0 ? "\t" : ",";
}

function parseCsvLine(line: string, delimiter: string = ","): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === delimiter && !inQuotes) {
      out.push(current.trim());
      current = "";
    } else {
      current += c;
    }
  }
  out.push(current.trim());
  return out;
}

function parseInventoryCsv(text: string): Record<string, string>[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map((h) =>
    h
      .replace(/^"|"$/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_")
  );

  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i], delimiter).map((v) =>
      v.replace(/^"|"$/g, "").trim()
    );
    const row: Record<string, string> = {};
    headers.forEach((h, j) => {
      row[h] = values[j] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function validateInventoryCsvRow(
  raw: Record<string, string>
): { valid: true; slab: StockSlabInsert } | { valid: false; error: string } {
  const get = (key: string) => raw[key] ?? raw[key.toLowerCase()] ?? "";
  const stone_name = get("stone_name").trim();
  const stone_type = get("stone_type").trim();
  const width_mmRaw = get("width_mm").trim();
  const length_mmRaw = get("length_mm").trim();
  const thickness_mmRaw = get("thickness_mm").trim();
  const quantityRaw = get("quantity").trim();
  const primary_color = get("primary_color").trim() || null;
  const secondary_color = get("secondary_color").trim() || null;
  const location = get("location").trim() || null;
  const notes = get("notes").trim() || null;
  const costRaw = get("cost_per_unit").trim();
  const chargeRaw = get("charge_per_unit").trim();

  if (!stone_name) return { valid: false, error: "stone_name is required" };

  const width_mm = width_mmRaw ? Number(width_mmRaw) : NaN;
  const length_mm = length_mmRaw ? Number(length_mmRaw) : NaN;
  if (Number.isNaN(width_mm) || width_mm <= 0) {
    return { valid: false, error: "width_mm must be a positive number" };
  }
  if (Number.isNaN(length_mm) || length_mm <= 0) {
    return { valid: false, error: "length_mm must be a positive number" };
  }

  let thickness_mm = 20;
  if (thickness_mmRaw) {
    const t = Number(thickness_mmRaw);
    if (!Number.isNaN(t) && t > 0) thickness_mm = t;
    else return { valid: false, error: "thickness_mm must be a positive number" };
  }

  let quantity = 1;
  if (quantityRaw !== "") {
    const q = Number(quantityRaw);
    if (Number.isNaN(q) || q < 0) {
      return { valid: false, error: "quantity must be a non-negative integer" };
    }
    quantity = Math.floor(q);
  }

  let cost_per_unit: number | null = null;
  if (costRaw !== "") {
    const c = Number(costRaw);
    if (Number.isNaN(c) || c < 0) {
      return { valid: false, error: "cost_per_unit must be a non-negative number" };
    }
    cost_per_unit = c;
  }

  let charge_per_unit: number | null = null;
  if (chargeRaw !== "") {
    const ch = Number(chargeRaw);
    if (Number.isNaN(ch) || ch < 0) {
      return { valid: false, error: "charge_per_unit must be a non-negative number" };
    }
    charge_per_unit = ch;
  }

  return {
    valid: true,
    slab: {
      stone_name,
      stone_type: stone_type || "",
      width_mm,
      length_mm,
      thickness_mm,
      quantity,
      primary_color,
      secondary_color,
      location,
      notes,
      cost_per_unit,
      charge_per_unit,
    },
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ success: false, error: "Method not allowed" }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const body = (await req.json()) as ImportRequest;
    const secret = body.secret ?? "";
    const configuredSecret = Deno.env.get("INVENTORY_IMPORT_SECRET") ?? Deno.env.get("N8N_IMPORT_SECRET") ?? "";

    if (!configuredSecret || secret !== configuredSecret) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const csvText = body.csv_text ?? "";
    if (!csvText.trim()) {
      return new Response(
        JSON.stringify({ success: false, error: "csv_text is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (csvText.length > 2_000_000) {
      return new Response(
        JSON.stringify({ success: false, error: "CSV payload too large" }),
        { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const rows = parseInventoryCsv(csvText);
    const validSlabs: StockSlabInsert[] = [];
    const rowErrors: CsvRowError[] = [];

    rows.forEach((raw, index) => {
      const lineNumber = index + 2;
      const result = validateInventoryCsvRow(raw);
      if (result.valid) {
        validSlabs.push(result.slab);
      } else {
        rowErrors.push({ rowIndex: lineNumber, message: result.error });
      }
    });

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ success: false, error: "Supabase service configuration missing" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    let insertedCount = 0;
    const batchSize = 200;

    for (let i = 0; i < validSlabs.length; i += batchSize) {
      const batch = validSlabs.slice(i, i + batchSize);
      const { data, error } = await supabaseAdmin
        .from("stock_slabs")
        .insert(batch)
        .select("id");

      if (error) {
        rowErrors.push({
          rowIndex: 0,
          message: `Database insert error: ${error.message}`,
        });
        break;
      }

      insertedCount += data?.length ?? batch.length;
    }

    const { error: logError } = await supabaseAdmin.from("inventory_import_logs").insert({
      source: body.source ?? "inventory-email",
      imported_count: insertedCount,
      error_count: rowErrors.length,
      email_metadata: body.email_metadata ?? null,
    });
    if (logError) {
      console.error("Failed to write inventory_import_logs entry:", logError.message);
    }

    return new Response(
      JSON.stringify({
        success: rowErrors.length === 0,
        importedCount: insertedCount,
        totalRows: rows.length,
        errorCount: rowErrors.length,
        errors: rowErrors,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("inventory-email-import error:", e);
    return new Response(
      JSON.stringify({ success: false, error: "Import failed", details: String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});


