import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export interface Client {
  id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateClientInput {
  name: string;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
}

export type UpdateClientInput = Partial<CreateClientInput> & { id: string };

const QUERY_KEY = "clients";

export function useClients() {
  return useQuery({
    queryKey: [QUERY_KEY],
    queryFn: async (): Promise<Client[]> => {
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Client[];
    },
  });
}

export function useClient(clientId: string | null) {
  return useQuery({
    queryKey: [QUERY_KEY, clientId],
    enabled: !!clientId,
    queryFn: async (): Promise<Client | null> => {
      if (!clientId) return null;
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .eq("id", clientId)
        .single();
      if (error) throw error;
      return data as Client;
    },
  });
}

export function useCreateClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateClientInput) => {
      const payload: Record<string, unknown> = { name: input.name.trim() };
      if (input.contact_name?.trim()) payload.contact_name = input.contact_name.trim();
      if (input.email?.trim()) payload.email = input.email.trim();
      if (input.phone?.trim()) payload.phone = input.phone.trim();
      if (input.address?.trim()) payload.address = input.address.trim();
      if (input.notes?.trim()) payload.notes = input.notes.trim();

      const { data, error } = await supabase
        .from("clients")
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return data as Client;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-counts"] });
      toast.success("Client created.");
    },
    onError: (error: unknown) => {
      const msg = (error as Error)?.message ?? "Unknown error";
      toast.error(`Failed to create client: ${msg}`);
    },
  });
}

export function useUpdateClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...input }: UpdateClientInput) => {
      const payload: Record<string, unknown> = {};
      if (input.name !== undefined) payload.name = input.name.trim();
      if (input.contact_name !== undefined) payload.contact_name = input.contact_name?.trim() || null;
      if (input.email !== undefined) payload.email = input.email?.trim() || null;
      if (input.phone !== undefined) payload.phone = input.phone?.trim() || null;
      if (input.address !== undefined) payload.address = input.address?.trim() || null;
      if (input.notes !== undefined) payload.notes = input.notes?.trim() || null;

      const { error } = await supabase.from("clients").update(payload).eq("id", id);
      if (error) throw error;
      return { id };
    },
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, variables.id] });
      toast.success("Client updated.");
    },
    onError: (error: unknown) => {
      const msg = (error as Error)?.message ?? "Unknown error";
      toast.error(`Failed to update client: ${msg}`);
    },
  });
}

export function useDeleteClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (clientId: string) => {
      const { error } = await supabase.from("clients").delete().eq("id", clientId);
      if (error) throw error;
      return clientId;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-counts"] });
      toast.success("Client deleted.");
    },
    onError: (error: Error) => {
      if (error.message?.includes("foreign key")) {
        toast.error("Cannot delete a client that has projects. Remove the projects first.");
      } else {
        toast.error("Failed to delete client.");
      }
    },
  });
}
