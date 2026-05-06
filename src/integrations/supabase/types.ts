export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      clients: {
        Row: {
          address: string | null
          contact_name: string | null
          created_at: string | null
          email: string | null
          id: string
          name: string
          notes: string | null
          organization_id: string | null
          phone: string | null
          updated_at: string | null
        }
        Insert: {
          address?: string | null
          contact_name?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          organization_id?: string | null
          phone?: string | null
          updated_at?: string | null
        }
        Update: {
          address?: string | null
          contact_name?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          organization_id?: string | null
          phone?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clients_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      job_settings: {
        Row: {
          blade_kerf_mm: number
          created_at: string
          default_edge_profile: Database["public"]["Enums"]["edge_profile"]
          id: string
          project_id: string
          unit_preference: Database["public"]["Enums"]["unit_system"]
          updated_at: string
        }
        Insert: {
          blade_kerf_mm?: number
          created_at?: string
          default_edge_profile?: Database["public"]["Enums"]["edge_profile"]
          id?: string
          project_id: string
          unit_preference?: Database["public"]["Enums"]["unit_system"]
          updated_at?: string
        }
        Update: {
          blade_kerf_mm?: number
          created_at?: string
          default_edge_profile?: Database["public"]["Enums"]["edge_profile"]
          id?: string
          project_id?: string
          unit_preference?: Database["public"]["Enums"]["unit_system"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_settings_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      layout_slab_reservations: {
        Row: {
          created_at: string
          id: string
          project_id: string
          reserved_qty: number
          slab_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          project_id: string
          reserved_qty?: number
          slab_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          project_id?: string
          reserved_qty?: number
          slab_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "layout_slab_reservations_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layout_slab_reservations_slab_id_fkey"
            columns: ["slab_id"]
            isOneToOne: false
            referencedRelation: "stock_slabs"
            referencedColumns: ["id"]
          },
        ]
      }
      layout_slab_units: {
        Row: {
          created_at: string
          id: string
          project_id: string
          slab_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          project_id: string
          slab_id: string
        }
        Update: {
          created_at?: string
          id?: string
          project_id?: string
          slab_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "layout_slab_units_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layout_slab_units_slab_id_fkey"
            columns: ["slab_id"]
            isOneToOne: false
            referencedRelation: "stock_slabs"
            referencedColumns: ["id"]
          },
        ]
      }
      layouts: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          is_current: boolean | null
          layout_data: Json
          material_utilization: number | null
          organization_id: string | null
          project_id: string | null
          slab_id: string | null
          version: number | null
          waste_percentage: number | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_current?: boolean | null
          layout_data: Json
          material_utilization?: number | null
          organization_id?: string | null
          project_id?: string | null
          slab_id?: string | null
          version?: number | null
          waste_percentage?: number | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_current?: boolean | null
          layout_data?: Json
          material_utilization?: number | null
          organization_id?: string | null
          project_id?: string | null
          slab_id?: string | null
          version?: number | null
          waste_percentage?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "layouts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layouts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layouts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layouts_slab_id_fkey"
            columns: ["slab_id"]
            isOneToOne: false
            referencedRelation: "stock_slabs"
            referencedColumns: ["id"]
          },
        ]
      }
      material_brands: {
        Row: {
          created_at: string
          id: string
          name: string
          sort_order: number
          stone_type: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          sort_order?: number
          stone_type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
          stone_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      material_definitions: {
        Row: {
          brand_id: string
          can_buy_more: boolean | null
          created_at: string
          force_part_rotation: boolean
          grain_direction: string
          has_grain: boolean
          id: string
          inventory_count: number
          length_mm: number
          markup_percentage: number
          material_name: string
          part_padding_mm: number
          preferred_layout_mode: string
          reorder_threshold: number
          tax_rate_1: number
          tax_rate_2: number
          thickness_mm: number
          trim_left_right_mm: number
          trim_top_bottom_mm: number
          unit_cost: number
          unit_type: string
          updated_at: string
          vendor_name: string | null
          width_mm: number
        }
        Insert: {
          brand_id: string
          can_buy_more?: boolean | null
          created_at?: string
          force_part_rotation?: boolean
          grain_direction?: string
          has_grain?: boolean
          id?: string
          inventory_count?: number
          length_mm?: number
          markup_percentage?: number
          material_name: string
          part_padding_mm?: number
          preferred_layout_mode?: string
          reorder_threshold?: number
          tax_rate_1?: number
          tax_rate_2?: number
          thickness_mm?: number
          trim_left_right_mm?: number
          trim_top_bottom_mm?: number
          unit_cost?: number
          unit_type?: string
          updated_at?: string
          vendor_name?: string | null
          width_mm?: number
        }
        Update: {
          brand_id?: string
          can_buy_more?: boolean | null
          created_at?: string
          force_part_rotation?: boolean
          grain_direction?: string
          has_grain?: boolean
          id?: string
          inventory_count?: number
          length_mm?: number
          markup_percentage?: number
          material_name?: string
          part_padding_mm?: number
          preferred_layout_mode?: string
          reorder_threshold?: number
          tax_rate_1?: number
          tax_rate_2?: number
          thickness_mm?: number
          trim_left_right_mm?: number
          trim_top_bottom_mm?: number
          unit_cost?: number
          unit_type?: string
          updated_at?: string
          vendor_name?: string | null
          width_mm?: number
        }
        Relationships: [
          {
            foreignKeyName: "material_definitions_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "material_brands"
            referencedColumns: ["id"]
          },
        ]
      }
      off_cuts: {
        Row: {
          created_at: string
          id: string
          length_mm: number
          location: string | null
          notes: string | null
          parent_slab_id: string | null
          primary_color: string | null
          quantity: number
          secondary_color: string | null
          shape_data: Json | null
          shape_type: Database["public"]["Enums"]["shape_type"]
          stone_name: string
          stone_type: string
          thickness_mm: number
          updated_at: string
          width_mm: number
        }
        Insert: {
          created_at?: string
          id?: string
          length_mm: number
          location?: string | null
          notes?: string | null
          parent_slab_id?: string | null
          primary_color?: string | null
          quantity?: number
          secondary_color?: string | null
          shape_data?: Json | null
          shape_type?: Database["public"]["Enums"]["shape_type"]
          stone_name: string
          stone_type: string
          thickness_mm?: number
          updated_at?: string
          width_mm: number
        }
        Update: {
          created_at?: string
          id?: string
          length_mm?: number
          location?: string | null
          notes?: string | null
          parent_slab_id?: string | null
          primary_color?: string | null
          quantity?: number
          secondary_color?: string | null
          shape_data?: Json | null
          shape_type?: Database["public"]["Enums"]["shape_type"]
          stone_name?: string
          stone_type?: string
          thickness_mm?: number
          updated_at?: string
          width_mm?: number
        }
        Relationships: [
          {
            foreignKeyName: "off_cuts_parent_slab_id_fkey"
            columns: ["parent_slab_id"]
            isOneToOne: false
            referencedRelation: "stock_slabs"
            referencedColumns: ["id"]
          },
        ]
      }
      offcuts: {
        Row: {
          created_at: string | null
          id: string
          length: number
          location_code: string | null
          organization_id: string | null
          parent_slab_id: string | null
          slab_number: string
          status: string | null
          thickness: number
          width: number
        }
        Insert: {
          created_at?: string | null
          id?: string
          length: number
          location_code?: string | null
          organization_id?: string | null
          parent_slab_id?: string | null
          slab_number: string
          status?: string | null
          thickness: number
          width: number
        }
        Update: {
          created_at?: string | null
          id?: string
          length?: number
          location_code?: string | null
          organization_id?: string | null
          parent_slab_id?: string | null
          slab_number?: string
          status?: string | null
          thickness?: number
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "offcuts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offcuts_parent_slab_id_fkey"
            columns: ["parent_slab_id"]
            isOneToOne: false
            referencedRelation: "stock_slabs"
            referencedColumns: ["id"]
          },
        ]
      }
      optimization_history: {
        Row: {
          algorithm: string | null
          client_id: string | null
          client_name_snapshot: string | null
          computation_time_ms: number | null
          created_at: string | null
          id: string
          input_data: Json | null
          kerf_width_mm: number | null
          material_summary: Json | null
          organization_id: string | null
          parts_count: number
          placed_area_mm2: number | null
          placed_parts_count: number
          project_name_snapshot: string | null
          project_id: string | null
          result_data: Json | null
          slab_count: number
          slab_summary: Json | null
          trigger_type: string | null
          triggered_by: string | null
          total_slab_area_mm2: number | null
          unplaced_parts_count: number
          waste_area_mm2: number | null
          waste_percentage: number | null
        }
        Insert: {
          algorithm?: string | null
          client_id?: string | null
          client_name_snapshot?: string | null
          computation_time_ms?: number | null
          created_at?: string | null
          id?: string
          input_data?: Json | null
          kerf_width_mm?: number | null
          material_summary?: Json | null
          organization_id?: string | null
          parts_count?: number
          placed_area_mm2?: number | null
          placed_parts_count?: number
          project_name_snapshot?: string | null
          project_id?: string | null
          result_data?: Json | null
          slab_count?: number
          slab_summary?: Json | null
          trigger_type?: string | null
          triggered_by?: string | null
          total_slab_area_mm2?: number | null
          unplaced_parts_count?: number
          waste_area_mm2?: number | null
          waste_percentage?: number | null
        }
        Update: {
          algorithm?: string | null
          client_id?: string | null
          client_name_snapshot?: string | null
          computation_time_ms?: number | null
          created_at?: string | null
          id?: string
          input_data?: Json | null
          kerf_width_mm?: number | null
          material_summary?: Json | null
          organization_id?: string | null
          parts_count?: number
          placed_area_mm2?: number | null
          placed_parts_count?: number
          project_name_snapshot?: string | null
          project_id?: string | null
          result_data?: Json | null
          slab_count?: number
          slab_summary?: Json | null
          trigger_type?: string | null
          triggered_by?: string | null
          total_slab_area_mm2?: number | null
          unplaced_parts_count?: number
          waste_area_mm2?: number | null
          waste_percentage?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "optimization_history_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "optimization_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "optimization_history_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "optimization_history_triggered_by_fkey"
            columns: ["triggered_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string | null
          id: string
          name: string
          settings: Json | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          settings?: Json | null
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          settings?: Json | null
        }
        Relationships: []
      }
      parts: {
        Row: {
          allow_rotation: boolean
          assigned_offcut_id: string | null
          assigned_slab_id: string | null
          created_at: string | null
          cutout_data: Json | null
          cutout_details: Json | null
          edge_profiles: Json | null
          id: string
          is_locked: boolean
          length: number
          length_mm: number
          locked: boolean
          material_definition_id: string | null
          material_name: string | null
          material_notes: string | null
          name: string
          notes: string | null
          organization_id: string | null
          position_x: number | null
          position_y: number | null
          project_id: string | null
          rotation_degrees: number | null
          shape_data: Json | null
          shape_type: string
          sort_order: number | null
          stone_type: string | null
          thickness_mm: number | null
          updated_at: string | null
          width: number
          width_mm: number
        }
        Insert: {
          allow_rotation?: boolean
          assigned_offcut_id?: string | null
          assigned_slab_id?: string | null
          created_at?: string | null
          cutout_data?: Json | null
          cutout_details?: Json | null
          edge_profiles?: Json | null
          id?: string
          is_locked?: boolean
          length?: number
          length_mm?: number
          locked?: boolean
          material_definition_id?: string | null
          material_name?: string | null
          material_notes?: string | null
          name: string
          notes?: string | null
          organization_id?: string | null
          position_x?: number | null
          position_y?: number | null
          project_id?: string | null
          rotation_degrees?: number | null
          shape_data?: Json | null
          shape_type?: string
          sort_order?: number | null
          stone_type?: string | null
          thickness_mm?: number | null
          updated_at?: string | null
          width?: number
          width_mm?: number
        }
        Update: {
          allow_rotation?: boolean
          assigned_offcut_id?: string | null
          assigned_slab_id?: string | null
          created_at?: string | null
          cutout_data?: Json | null
          cutout_details?: Json | null
          edge_profiles?: Json | null
          id?: string
          is_locked?: boolean
          length?: number
          length_mm?: number
          locked?: boolean
          material_definition_id?: string | null
          material_name?: string | null
          material_notes?: string | null
          name?: string
          notes?: string | null
          organization_id?: string | null
          position_x?: number | null
          position_y?: number | null
          project_id?: string | null
          rotation_degrees?: number | null
          shape_data?: Json | null
          shape_type?: string
          sort_order?: number | null
          stone_type?: string | null
          thickness_mm?: number | null
          updated_at?: string | null
          width?: number
          width_mm?: number
        }
        Relationships: [
          {
            foreignKeyName: "parts_assigned_offcut_id_fkey"
            columns: ["assigned_offcut_id"]
            isOneToOne: false
            referencedRelation: "off_cuts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parts_assigned_slab_id_fkey"
            columns: ["assigned_slab_id"]
            isOneToOne: false
            referencedRelation: "stock_slabs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parts_material_definition_id_fkey"
            columns: ["material_definition_id"]
            isOneToOne: false
            referencedRelation: "material_definitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      price_templates: {
        Row: {
          created_at: string | null
          cut_complexity_factors: Json | null
          edge_profiles: Json | null
          id: string
          is_default: boolean | null
          labor_rate_per_hour: number | null
          material_markup_percentage: number | null
          name: string
          organization_id: string | null
        }
        Insert: {
          created_at?: string | null
          cut_complexity_factors?: Json | null
          edge_profiles?: Json | null
          id?: string
          is_default?: boolean | null
          labor_rate_per_hour?: number | null
          material_markup_percentage?: number | null
          name: string
          organization_id?: string | null
        }
        Update: {
          created_at?: string | null
          cut_complexity_factors?: Json | null
          edge_profiles?: Json | null
          id?: string
          is_default?: boolean | null
          labor_rate_per_hour?: number | null
          material_markup_percentage?: number | null
          name?: string
          organization_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "price_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          full_name: string | null
          id: string
          preferred_units: Database["public"]["Enums"]["unit_system"]
          updated_at: string
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id?: string
          preferred_units?: Database["public"]["Enums"]["unit_system"]
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id?: string
          preferred_units?: Database["public"]["Enums"]["unit_system"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          assigned_user_id: string | null
          client_id: string | null
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          kerf_width_mm: number
          locked: boolean
          name: string
          organization_id: string | null
          room_location: string | null
          settings: Json | null
          status: string | null
          total_waste_percentage: number | null
          updated_at: string | null
        }
        Insert: {
          assigned_user_id?: string | null
          client_id?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          kerf_width_mm?: number
          locked?: boolean
          name: string
          organization_id?: string | null
          room_location?: string | null
          settings?: Json | null
          status?: string | null
          total_waste_percentage?: number | null
          updated_at?: string | null
        }
        Update: {
          assigned_user_id?: string | null
          client_id?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          kerf_width_mm?: number
          locked?: boolean
          name?: string
          organization_id?: string | null
          room_location?: string | null
          settings?: Json | null
          status?: string | null
          total_waste_percentage?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          client_id: string | null
          created_at: string | null
          expires_at: string | null
          id: string
          organization_id: string | null
          pdf_url: string | null
          project_id: string | null
          quote_number: string
          sent_at: string | null
          status: string | null
          total_amount: number | null
          updated_at: string | null
        }
        Insert: {
          client_id?: string | null
          created_at?: string | null
          expires_at?: string | null
          id?: string
          organization_id?: string | null
          pdf_url?: string | null
          project_id?: string | null
          quote_number: string
          sent_at?: string | null
          status?: string | null
          total_amount?: number | null
          updated_at?: string | null
        }
        Update: {
          client_id?: string | null
          created_at?: string | null
          expires_at?: string | null
          id?: string
          organization_id?: string | null
          pdf_url?: string | null
          project_id?: string | null
          quote_number?: string
          sent_at?: string | null
          status?: string | null
          total_amount?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_slabs: {
        Row: {
          charge_per_unit: number | null
          charge_price: number | null
          cost: number | null
          cost_per_unit: number | null
          created_at: string | null
          height: number
          id: string
          image_url: string | null
          length: number
          length_mm: number
          location: string | null
          name: string
          notes: string | null
          organization_id: string | null
          primary_color: string | null
          quantity: number | null
          reserved_quantity: number
          secondary_color: string | null
          slab_number: string
          status: string | null
          stone_name: string
          stone_type: string
          thickness: number
          thickness_mm: number
          type: string
          updated_at: string | null
          width: number
          width_mm: number
        }
        Insert: {
          charge_per_unit?: number | null
          charge_price?: number | null
          cost?: number | null
          cost_per_unit?: number | null
          created_at?: string | null
          height?: number
          id?: string
          image_url?: string | null
          length?: number
          length_mm?: number
          location?: string | null
          name?: string
          notes?: string | null
          organization_id?: string | null
          primary_color?: string | null
          quantity?: number | null
          reserved_quantity?: number
          secondary_color?: string | null
          slab_number?: string
          status?: string | null
          stone_name?: string
          stone_type?: string
          thickness?: number
          thickness_mm?: number
          type?: string
          updated_at?: string | null
          width?: number
          width_mm?: number
        }
        Update: {
          charge_per_unit?: number | null
          charge_price?: number | null
          cost?: number | null
          cost_per_unit?: number | null
          created_at?: string | null
          height?: number
          id?: string
          image_url?: string | null
          length?: number
          length_mm?: number
          location?: string | null
          name?: string
          notes?: string | null
          organization_id?: string | null
          primary_color?: string | null
          quantity?: number | null
          reserved_quantity?: number
          secondary_color?: string | null
          slab_number?: string
          status?: string | null
          stone_name?: string
          stone_type?: string
          thickness?: number
          thickness_mm?: number
          type?: string
          updated_at?: string | null
          width?: number
          width_mm?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_slabs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      users: {
        Row: {
          created_at: string | null
          id: string
          organization_id: string | null
          role: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          id: string
          organization_id?: string | null
          role?: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          organization_id?: string | null
          role?: string
          updated_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      calculate_waste_percentage: {
        Args: { p_project_id: string }
        Returns: number
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_registered_user: { Args: { _user_id: string }; Returns: boolean }
      manage_slab_reservations: {
        Args: {
          p_operation: string
          p_quantity?: number
          p_slab_ids: string[]
          p_user_id?: string
        }
        Returns: Json
      }
      release_all_reservations_for_slab: {
        Args: { p_slab_id: string }
        Returns: undefined
      }
      release_layout_slab_units: {
        Args: { p_project_id: string; p_unit_ids: string[] }
        Returns: undefined
      }
      release_slabs_from_layout: {
        Args: { p_items: Json; p_project_id: string }
        Returns: undefined
      }
      reserve_slabs_for_layout: {
        Args: { p_items: Json; p_project_id: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "manager" | "operator"
      edge_profile:
        | "raw"
        | "polished"
        | "bullnose"
        | "bevel"
        | "eased"
        | "ogee"
        | "waterfall"
      project_status:
        | "draft"
        | "in_progress"
        | "completed"
        | "cancelled"
        | "optimized"
        | "cutting"
        | "archived"
      shape_type: "rectangle" | "l_shape" | "circle" | "arc"
      unit_system: "metric" | "imperial"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "manager", "operator"],
      edge_profile: [
        "raw",
        "polished",
        "bullnose",
        "bevel",
        "eased",
        "ogee",
        "waterfall",
      ],
      project_status: [
        "draft",
        "in_progress",
        "completed",
        "cancelled",
        "optimized",
        "cutting",
        "archived",
      ],
      shape_type: ["rectangle", "l_shape", "circle", "arc"],
      unit_system: ["metric", "imperial"],
    },
  },
} as const
