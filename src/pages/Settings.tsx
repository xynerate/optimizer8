import React, { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useUsersWithRoles, useUpdateUserRole, type UserWithRole } from "@/state/settings";
import type { AppRole } from "@/state/auth";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Loader2, Users, ShieldCheck } from "lucide-react";

export default function Settings() {
  const { isAdmin, supervisorOverride } = useAuth();
  const { data: users = [], isLoading: loading, error } = useUsersWithRoles();
  const updateUserRole = useUpdateUserRole();
  const [updating, setUpdating] = useState<string | null>(null);

  const handleRoleChange = async (userId: string, newRole: AppRole) => {
    if (!isAdmin) return;
    setUpdating(userId);
    try {
      await updateUserRole.mutateAsync({ userId, role: newRole });
    } catch {
      // Toast from mutation onError
    } finally {
      setUpdating(null);
    }
  };

  const currentUserRole = (userId: string): AppRole => {
    const u = users.find((x) => x.user_id === userId);
    if (!u || u.roles.length === 0) return "operator";
    return u.roles[0];
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground">Manage app and user roles.</p>
      </div>

      {supervisorOverride && (
        <Card className="border-amber-500/50 bg-amber-500/5">
          <CardContent className="flex items-center gap-2 pt-6">
            <ShieldCheck className="h-5 w-5 text-amber-600" />
            <p className="text-sm text-amber-700 dark:text-amber-400">
              You are using supervisor unlock. Assign yourself or another user as Admin in User roles below to retain access after you sign out.
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            User roles
          </CardTitle>
          <CardDescription>
            Change a user&apos;s role. Only admins (or supervisor unlock) can manage roles.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : error ? (
            <p className="text-destructive text-sm">Failed to load users and roles.</p>
          ) : (
            <div className="space-y-4">
              {users.map((u) => (
                <div
                  key={u.user_id}
                  className="flex flex-wrap items-center gap-4 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0 flex-1">
                    <Label className="text-muted-foreground text-xs">User</Label>
                    <p className="font-medium truncate">
                      {u.full_name || u.user_id}
                    </p>
                    <p className="text-xs text-muted-foreground truncate font-mono">
                      {u.user_id}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Label className="text-muted-foreground text-xs whitespace-nowrap">Role</Label>
                    <Select
                      value={currentUserRole(u.user_id)}
                      onValueChange={(value) => handleRoleChange(u.user_id, value as AppRole)}
                      disabled={updating === u.user_id}
                    >
                      <SelectTrigger className="w-[140px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="manager">Manager</SelectItem>
                        <SelectItem value="operator">Operator</SelectItem>
                      </SelectContent>
                    </Select>
                    {updating === u.user_id && (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    )}
                  </div>
                </div>
              ))}
              {users.length === 0 && (
                <p className="text-muted-foreground text-sm">No users found.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
