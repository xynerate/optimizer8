import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "sonner";
import type { AppRole } from "./auth";

export interface UserWithRole {
  user_id: string;
  full_name: string | null;
  roles: AppRole[];
}

type UnitSystem = Database["public"]["Enums"]["unit_system"];

export interface OwnProfile {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  preferred_units: UnitSystem;
}

export interface UpdateOwnProfileInput {
  userId: string;
  fullName: string;
  avatarUrl: string;
  preferredUnits: UnitSystem;
}

export function useOwnProfile(userId: string | null | undefined) {
  return useQuery({
    queryKey: ["own-profile", userId],
    enabled: Boolean(userId),
    queryFn: async (): Promise<OwnProfile> => {
      if (!userId) throw new Error("Missing user id.");

      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, full_name, avatar_url, preferred_units")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) throw error;
      if (data) return data as OwnProfile;

      return {
        user_id: userId,
        full_name: null,
        avatar_url: null,
        preferred_units: "metric",
      };
    },
  });
}

export function useUpdateOwnProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ userId, fullName, avatarUrl, preferredUnits }: UpdateOwnProfileInput) => {
      const payload = {
        user_id: userId,
        full_name: fullName.trim() || null,
        avatar_url: avatarUrl.trim() || null,
        preferred_units: preferredUnits,
      };

      const { error } = await supabase.from("profiles").upsert(payload, { onConflict: "user_id" });
      if (error) throw error;

      const { error: authError } = await supabase.auth.updateUser({
        data: { full_name: payload.full_name },
      });
      if (authError) {
        console.warn("Failed to sync auth metadata full_name:", authError.message);
      }

      return payload;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["own-profile", variables.userId] });
      queryClient.invalidateQueries({ queryKey: ["users-with-roles"] });
      toast.success("Profile settings updated.");
    },
    onError: () => {
      toast.error("Failed to update profile settings.");
    },
  });
}

export function useUsersWithRoles() {
  return useQuery({
    queryKey: ["users-with-roles"],
    queryFn: async (): Promise<UserWithRole[]> => {
      const [profilesRes, rolesRes] = await Promise.all([
        supabase.from("profiles").select("user_id, full_name"),
        supabase.from("user_roles").select("user_id, role"),
      ]);
      if (profilesRes.error) throw profilesRes.error;
      if (rolesRes.error) throw rolesRes.error;

      const rolesByUser = new Map<string, AppRole[]>();
      (rolesRes.data || []).forEach((r: { user_id: string; role: AppRole }) => {
        const list = rolesByUser.get(r.user_id) || [];
        if (!list.includes(r.role)) list.push(r.role);
        rolesByUser.set(r.user_id, list);
      });

      const list: UserWithRole[] = (profilesRes.data || []).map(
        (p: { user_id: string; full_name: string | null }) => ({
          user_id: p.user_id,
          full_name: p.full_name,
          roles: rolesByUser.get(p.user_id) || [],
        })
      );
      list.sort((a, b) => (a.full_name || a.user_id).localeCompare(b.full_name || b.user_id));
      return list;
    },
  });
}

export function useUpdateUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: AppRole }) => {
      const { error: delError } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", userId);
      if (delError) throw delError;

      const { error: insertError } = await supabase.from("user_roles").insert({
        user_id: userId,
        role,
      });
      if (insertError) throw insertError;
      return { userId, role };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users-with-roles"] });
      toast.success("Role updated.");
    },
    onError: () => {
      toast.error("Failed to update role. You may need admin rights.");
    },
  });
}
