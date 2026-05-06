import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert, TablesUpdate } from "@/types/supabase";
import { toast } from "sonner";

type Project = Tables<"projects">;
type ProjectInsert = TablesInsert<"projects">;
type ProjectUpdate = TablesUpdate<"projects">;
type ProjectStatus = Project["status"];

export interface ProjectWithClient extends Project {
  clients: Pick<Tables<"clients">, "id" | "name"> | null;
}

export function useProjects() {
  const queryClient = useQueryClient();

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("*, clients(id, name)")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ProjectWithClient[];
    },
  });

  const createProject = useMutation({
    mutationFn: async (
      project: Omit<ProjectInsert, "id" | "created_at" | "updated_at">,
    ) => {
      const { data, error } = await supabase
        .from("projects")
        .insert(project)
        .select("*, clients(id, name)")
        .single();
      if (error) throw error;
      return data as ProjectWithClient;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-counts"] });
      toast.success("Project created successfully");
    },
    onError: (error: unknown) => {
      const message = (error as Error)?.message ?? "Failed to create project.";
      toast.error(message);
    },
  });

  const updateProject = useMutation({
    mutationFn: async ({ id, ...updates }: ProjectUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from("projects")
        .update(updates)
        .eq("id", id)
        .select("*, clients(id, name)")
        .single();
      if (error) throw error;
      return data as ProjectWithClient;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-counts"] });
      toast.success("Project updated successfully");
    },
    onError: (error: unknown) => {
      const message = (error as Error)?.message ?? "Failed to update project.";
      toast.error(message);
    },
  });

  const deleteProject = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("projects").delete().eq("id", id);
      if (error) throw error;
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-counts"] });
      queryClient.invalidateQueries({ queryKey: ["project-parts"] });
      queryClient.invalidateQueries({ queryKey: ["project-settings"] });
      queryClient.invalidateQueries({ queryKey: ["project-layout-slab-units"] });
      toast.success("Project deleted successfully");
    },
    onError: (error: unknown) => {
      const message = (error as Error)?.message ?? "Failed to delete project.";
      toast.error(message);
    },
  });

  return {
    projects: projectsQuery.data ?? [],
    isLoading: projectsQuery.isLoading,
    error: projectsQuery.error,
    createProject,
    updateProject,
    deleteProject,
  };
}

export const PROJECT_STATUSES: ProjectStatus[] = [
  "draft",
  "in_progress",
  "completed",
  "cancelled",
];
