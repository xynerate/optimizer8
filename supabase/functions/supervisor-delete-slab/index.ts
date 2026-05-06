import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: "Not authenticated." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const token = authHeader.replace("Bearer ", "");
    const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseAuth = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      anonKey ?? "",
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: userError } = await supabaseAuth.auth.getUser(token);
    if (userError || !user) {
      return new Response(
        JSON.stringify({ success: false, error: "Invalid session." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = (await req.json()) as { password?: string; slabId?: string };
    const { password, slabId } = body;
    const supervisorPassword = Deno.env.get("SUPERVISOR_PASSWORD");
    if (!supervisorPassword || password !== supervisorPassword) {
      return new Response(
        JSON.stringify({ success: false, error: "Incorrect supervisor password." }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!slabId || typeof slabId !== "string") {
      return new Response(
        JSON.stringify({ success: false, error: "Missing slabId." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { data: slab, error: fetchErr } = await supabaseAdmin
      .from("stock_slabs")
      .select("id, stone_name, reserved_quantity")
      .eq("id", slabId)
      .maybeSingle();

    if (fetchErr) {
      return new Response(
        JSON.stringify({ success: false, error: fetchErr.message }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!slab) {
      return new Response(
        JSON.stringify({ success: false, error: "Slab not found." }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const reserved = Number((slab as { reserved_quantity?: number }).reserved_quantity ?? 0);
    if (reserved > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Cannot delete: slab has ${reserved} reserved. Return them to stock first.`,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { error: deleteErr } = await supabaseAdmin
      .from("stock_slabs")
      .delete()
      .eq("id", slabId);

    if (deleteErr) {
      return new Response(
        JSON.stringify({ success: false, error: deleteErr.message }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ success: false, error: String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
