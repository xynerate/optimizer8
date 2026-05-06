import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export type ProjectStatus = "draft" | "in_progress" | "optimized" | "cutting" | "completed" | "cancelled" | "archived";

export interface ProjectRow {
  id: string;
  client_id: string;
  name: string;
  description: string | null;
  room_location: string | null;
  status: ProjectStatus;
  locked: boolean;
  kerf_width_mm: number;
  assigned_user_id: string | null;
  created_at: string;
  updated_at: string;
  client_name?: string;
}

export interface CreateProjectInput {
  client_id: string;
  name: string;
  description?: string | null;
  room_location?: string | null;
  status?: ProjectStatus;
  kerf_width_mm?: number;
}

export type UpdateProjectInput = Partial<CreateProjectInput> & { id: string };

const QUERY_KEY = "projects";

export function useProjects(filters?: { clientId?: string; status?: ProjectStatus }) {
  return useQuery({
    queryKey: [QUERY_KEY, filters],
    queryFn: async (): Promise<ProjectRow[]> => {
      let query = supabase
        .from("projects")
        .select("*, clients(name)")
        .order("updated_at", { ascending: false });

      if (filters?.clientId) {
        query = query.eq("client_id", filters.clientId);
      }
      if (filters?.status) {
        query = query.eq("status", filters.status);
      }

      const { data, error } = await query;
      if (error) throw error;

      return (data ?? []).map((row: any) => ({
        ...row,
        client_name: row.clients?.name ?? null,
        clients: undefined,
      })) as ProjectRow[];
    },
  });
}

export function useProject(projectId: string | null) {
  return useQuery({
    queryKey: [QUERY_KEY, projectId],
    enabled: !!projectId,
    queryFn: async (): Promise<ProjectRow | null> => {
      if (!projectId) return null;
      const { data, error } = await supabase
        .from("projects")
        .select("*, clients(name)")
        .eq("id", projectId)
        .single();
      if (error) throw error;
      return {
        ...(data as any),
        client_name: (data as any).clients?.name ?? null,
        clients: undefined,
      } as ProjectRow;
    },
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateProjectInput) => {
      const payload: Record<string, unknown> = {
        client_id: input.client_id,
        name: input.name.trim(),
      };
      if (input.description?.trim()) payload.description = input.description.trim();
      if (input.room_location?.trim()) payload.room_location = input.room_location.trim();
      if (input.status) payload.status = input.status;
      if (input.kerf_width_mm !== undefined) payload.kerf_width_mm = input.kerf_width_mm;

      // #region agent log
      console.error('[DEBUG-1bc395] createProject payload:', JSON.stringify({payload, inputRaw:{client_id:input.client_id, name:input.name, status:input.status, kerf_width_mm:input.kerf_width_mm, kerfType:typeof input.kerf_width_mm}}));
      // #endregion

      const { data, error } = await supabase
        .from("projects")
        .insert(payload)
        .select()
        .single();

      // #region agent log
      console.error('[DEBUG-1bc395] createProject result:', JSON.stringify({hasData:!!data, errorCode:error?.code, errorMsg:error?.message, errorDetails:error?.details, errorHint:error?.hint}));
      // #endregion

      if (error) throw error;
      return data as ProjectRow;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-counts"] });
      toast.success("Project created.");
    },
    onError: (error: unknown) => {
      const msg = (error as Error)?.message ?? "Unknown error";
      toast.error(`Failed to create project: ${msg}`);
    },
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...input }: UpdateProjectInput) => {
      const payload: Record<string, unknown> = {};
      if (input.client_id !== undefined) payload.client_id = input.client_id;
      if (input.name !== undefined) payload.name = input.name.trim();
      if (input.description !== undefined) payload.description = input.description?.trim() || null;
      if (input.room_location !== undefined) payload.room_location = input.room_location?.trim() || null;
      if (input.status !== undefined) payload.status = input.status;
      if (input.kerf_width_mm !== undefined) payload.kerf_width_mm = input.kerf_width_mm;

      const { error } = await supabase.from("projects").update(payload).eq("id", id);
      if (error) throw error;
      return { id };
    },
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, variables.id] });
      queryClient.invalidateQueries({ queryKey: ["project-settings", variables.id] });
      toast.success("Project updated.");
    },
    onError: (error: unknown) => {
      const msg = (error as Error)?.message ?? "Unknown error";
      toast.error(`Failed to update project: ${msg}`);
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (projectId: string) => {
      const { error } = await supabase.from("projects").delete().eq("id", projectId);
      if (error) throw error;
      return projectId;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-counts"] });
      toast.success("Project deleted.");
    },
    onError: (error: unknown) => {
      const msg = (error as Error)?.message ?? "Unknown error";
      toast.error(`Failed to delete project: ${msg}`);
    },
  });
}

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: "Draft",
  in_progress: "In Progress",
  optimized: "Optimized",
  cutting: "Cutting",
  completed: "Completed",
  cancelled: "Cancelled",
  archived: "Archived",
};

export const PROJECT_STATUS_OPTIONS = Object.entries(PROJECT_STATUS_LABELS).map(
  ([value, label]) => ({ value: value as ProjectStatus, label })
);
