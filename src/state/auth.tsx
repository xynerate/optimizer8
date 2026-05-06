import React, { createContext, useContext, useEffect, useState } from "react";
import type { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export type AppRole = "admin" | "manager" | "operator";

export interface AuthContextType {
  user: User | null;
  session: Session | null;
  roles: AppRole[];
  isLoading: boolean;
  hasRole: (role: AppRole) => boolean;
  isAdmin: boolean;
  isManager: boolean;
  isOperator: boolean;
  /** True when user unlocked via supervisor password (no admin in DB). */
  supervisorOverride: boolean;
  signOut: () => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, options?: { fullName?: string }) => Promise<{ error: Error | null }>;
  /** Refetch roles from DB (e.g. after supervisor grant). */
  refetchRoles: () => Promise<void>;
  /** Unlock admin with supervisor password. Returns error message or null on success. */
  unlockWithSupervisorPassword: (password: string) => Promise<string | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SUPERVISOR_STORAGE_KEY = "slab_optimizer_supervisor_override";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [supervisorOverride, setSupervisorOverride] = useState(() => {
    try {
      return sessionStorage.getItem(SUPERVISOR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const fetchUserRoles = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);

      if (error) {
        console.error("Error fetching roles:", error);
        return [];
      }

      return (data || []).map((r) => r.role as AppRole);
    } catch (error) {
      console.error("Error fetching roles:", error);
      return [];
    }
  };

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);

      if (session?.user) {
        setTimeout(async () => {
          const userRoles = await fetchUserRoles(session.user.id);
          setRoles(userRoles);
          setIsLoading(false);
        }, 0);
      } else {
        setRoles([]);
        setIsLoading(false);
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);

      if (session?.user) {
        fetchUserRoles(session.user.id).then((userRoles) => {
          setRoles(userRoles);
          setIsLoading(false);
        });
      } else {
        setIsLoading(false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const hasRole = (role: AppRole) => roles.includes(role);

  const refetchRoles = async () => {
    if (!session?.user) return;
    const userRoles = await fetchUserRoles(session.user.id);
    setRoles(userRoles);
  };

  const unlockWithSupervisorPassword = async (password: string): Promise<string | null> => {
    const url = import.meta.env.VITE_SUPABASE_URL;
    if (!url || typeof url !== "string") {
      return "Missing VITE_SUPABASE_URL in .env. Add your Supabase project URL.";
    }
    const { data, error } = await supabase.functions.invoke("supervisor-grant-admin", {
      body: { password },
    });
    const functionSucceeded = data && (data as { success?: boolean }).success === true;
    if (functionSucceeded) {
      try {
        sessionStorage.setItem(SUPERVISOR_STORAGE_KEY, "1");
      } catch {}
      setSupervisorOverride(true);
      await refetchRoles();
      toast.success("Full access granted. You can now delete and edit slabs.");
      return null;
    }
    // Fallback: client-side env password (unlocks UI only; delete/edit will still fail RLS until function is deployed)
    const envPassword = import.meta.env.VITE_SUPERVISOR_PASSWORD as string | undefined;
    if (envPassword && password === envPassword) {
      try {
        sessionStorage.setItem(SUPERVISOR_STORAGE_KEY, "1");
      } catch {}
      setSupervisorOverride(true);
      toast.info(
        "Unlocked for this session. To delete or edit slabs, deploy the 'supervisor-grant-admin' Edge Function and use the same password so you get full access."
      );
      return null;
    }
    if (data?.error) return (data as { error?: string }).error ?? "Incorrect supervisor password.";
    if (error) {
      const msg = (error as Error)?.message ?? String(error);
      if (/failed to send request|fetch|network|Failed to fetch/i.test(msg)) {
        return "Cannot reach Edge Function. Check .env: VITE_SUPABASE_URL must be your project URL (https://xxx.supabase.co). Run: supabase functions deploy supervisor-grant-admin";
      }
      if (/non-2xx|status code/i.test(msg)) {
        return "Edge Function returned an error. Be sure you’re signed in, the supervisor-grant-admin function is deployed, and SUPERVISOR_PASSWORD is set in Supabase (Project Settings → Edge Functions → secrets).";
      }
      return "Incorrect supervisor password.";
    }
    return "Incorrect supervisor password.";
  };

  const signOut = async () => {
    try {
      sessionStorage.removeItem(SUPERVISOR_STORAGE_KEY);
    } catch {}
    setSupervisorOverride(false);
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setRoles([]);
  };

  const signInWithPassword = async (
    email: string,
    password: string
  ): Promise<{ error: Error | null }> => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signUp = async (
    email: string,
    password: string,
    options?: { fullName?: string }
  ): Promise<{ error: Error | null }> => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo:
          typeof window !== "undefined"
            ? `${window.location.origin}${import.meta.env.BASE_URL}`
            : undefined,
        data: options?.fullName ? { full_name: options.fullName } : undefined,
      },
    });
    return { error: error as Error | null };
  };

  const value: AuthContextType = {
    user,
    session,
    roles,
    isLoading,
    hasRole,
    isAdmin: hasRole("admin") || supervisorOverride,
    isManager: hasRole("manager") || supervisorOverride,
    isOperator: hasRole("operator"),
    supervisorOverride,
    signOut,
    signInWithPassword,
    signUp,
    refetchRoles,
    unlockWithSupervisorPassword,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
