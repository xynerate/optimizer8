import React, { createContext, useContext, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

interface ActiveProjectContextType {
  activeProjectId: string | null;
  activeProjectSource: "route" | "manual" | null;
  setActiveProjectId: (projectId: string | null) => void;
  clearActiveProject: () => void;
}

const ActiveProjectContext = createContext<ActiveProjectContextType | undefined>(undefined);

export function ActiveProjectProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [manualProjectId, setManualProjectId] = useState<string | null>(null);
  const routeProjectId = useMemo(() => {
    const fromQuery = new URLSearchParams(location.search).get("projectId");
    const fromLocationState = extractProjectIdFromLocationState(location.state);
    return normalizeProjectId(fromQuery) ?? normalizeProjectId(fromLocationState);
  }, [location.search, location.state]);

  const activeProjectId = routeProjectId ?? manualProjectId;
  const activeProjectSource: "route" | "manual" | null = routeProjectId
    ? "route"
    : manualProjectId
      ? "manual"
      : null;

  const setActiveProjectId = (projectId: string | null) => {
    setManualProjectId(normalizeProjectId(projectId));
  };

  const clearActiveProject = () => {
    setManualProjectId(null);
  };

  const value = useMemo(
    () => ({ activeProjectId, activeProjectSource, setActiveProjectId, clearActiveProject }),
    [activeProjectId, activeProjectSource],
  );

  return <ActiveProjectContext.Provider value={value}>{children}</ActiveProjectContext.Provider>;
}

export function useActiveProject() {
  const context = useContext(ActiveProjectContext);
  if (!context) {
    throw new Error("useActiveProject must be used within an ActiveProjectProvider");
  }
  return context;
}

function extractProjectIdFromLocationState(state: unknown): string | null {
  if (!state || typeof state !== "object") return null;
  const record = state as Record<string, unknown>;
  return typeof record.projectId === "string" ? record.projectId : null;
}

function normalizeProjectId(projectId: string | null | undefined): string | null {
  if (typeof projectId !== "string") return null;
  const trimmed = projectId.trim();
  if (!trimmed) return null;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidPattern.test(trimmed) ? trimmed : null;
}
