import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { AppRole } from "./auth";

export interface UserWithRole {
  user_id: string;
  full_name: string | null;
  roles: AppRole[];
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
