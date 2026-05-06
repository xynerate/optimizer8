import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Bot, Check, ChevronDown, ChevronUp, MessageCircle, Search, Send, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLocation, useNavigate } from "react-router-dom";
import { useActiveProject } from "@/contexts/ActiveProjectContext";
import { useAssistantChat, useProject, useProjects } from "@/state";
import type { AssistantChatOptimizationResult } from "@/state/assistant-chat";

function asBool(value: string | undefined, fallback: boolean): boolean {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return fallback;
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

type ChatRole = "user" | "assistant";

interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  optimization?: AssistantChatOptimizationResult;
}

const CHAT_ENABLED = asBool(import.meta.env.VITE_CHAT_ENABLED, true);
const CHAT_TITLE = (import.meta.env.VITE_CHAT_TITLE ?? "").trim() || "Cutlist Assistant";
const CHAT_WELCOME = (import.meta.env.VITE_CHAT_WELCOME ?? "").trim() ||
  "Ask me about parts, slabs, optimization, and workflow steps.";
const CHAT_INPUT_PLACEHOLDER = (import.meta.env.VITE_CHAT_INPUT_PLACEHOLDER ?? "").trim() || "Ask a question...";
const CHAT_HISTORY_LIMIT = 12;
const RECOMMEND_STONE_PROMPT = "Scan suppliers stock listings and offcuts for this project and recommend the optimal stone usage.";
const WORKFLOW_GUIDE_PROMPT =
  "Give me a concise step-by-step workflow for this project from slab selection, to adding parts, to optimization.";

export function AssistantChatWidget() {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { sendMessage } = useAssistantChat();
  const { activeProjectId, activeProjectSource, setActiveProjectId, clearActiveProject } = useActiveProject();
  const { data: projects = [], isLoading: projectsLoading } = useProjects();
  const { data: activeProject } = useProject(activeProjectId);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isProjectPickerOpen, setIsProjectPickerOpen] = useState(false);
  const [isTasksOpen, setIsTasksOpen] = useState(true);
  const [projectSearch, setProjectSearch] = useState("");
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "welcome", role: "assistant", text: CHAT_WELCOME },
  ]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [isOpen, isSending, messages]);

  useEffect(() => {
    if (!isOpen) return;
    setIsTasksOpen(true);
  }, [isOpen]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((project) => {
      return (
        project.name.toLowerCase().includes(q) ||
        (project.client_name ?? "").toLowerCase().includes(q)
      );
    });
  }, [projectSearch, projects]);

  if (!CHAT_ENABLED || isLoading || !user) {
    return null;
  }

  function ensureProjectSelected(): boolean {
    if (!activeProjectId) {
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: "assistant",
          text: "A project must be selected before I can analyze stock, off-cuts, and layout context.",
        },
      ]);
      setIsProjectPickerOpen(true);
      return false;
    }
    return true;
  }

  function openOptimizerShortcut(extraParams: Record<string, string>) {
    if (!ensureProjectSelected()) return;
    const params = new URLSearchParams({ projectId: activeProjectId! });
    Object.entries(extraParams).forEach(([key, value]) => params.set(key, value));
    setIsTasksOpen(false);
    navigate({ pathname: "/optimizer", search: `?${params.toString()}` });
    setIsOpen(false);
  }

  async function sendUserMessage(rawText: string) {
    const userText = rawText.trim();
    if (!userText || isSending) return;
    if (!ensureProjectSelected()) return;

    const userMessage: ChatMessage = { id: makeId(), role: "user", text: userText };
    const history = [...messages, userMessage]
      .slice(-CHAT_HISTORY_LIMIT)
      .map(({ role, text }) => ({ role, content: text }));

    setMessages((prev) => [...prev, userMessage]);
    setIsTasksOpen(false);
    setInput("");
    setIsSending(true);

    try {
      const data = await sendMessage({
        message: userText,
        history,
        context: {
          projectId: activeProjectId ?? undefined,
          pathname: location.pathname,
        },
      });

      const reply = typeof data?.reply === "string" ? data.reply.trim() : "";
      if (!reply) {
        throw new Error("Assistant returned an empty response.");
      }

      setMessages((prev) => [
        ...prev,
        { id: makeId(), role: "assistant", text: reply, optimization: data.optimization },
      ]);
    } catch (error) {
      const details = error instanceof Error ? error.message : "Unexpected assistant error.";
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: "assistant",
          text: `I could not complete that request right now. ${details}`,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await sendUserMessage(input);
  }

  const commonTasks = [
    {
      id: "recommend-stone",
      label: "Recommend Best Stone",
      description: "Agent: scan stock/offcuts and suggest best material.",
      onClick: () => void sendUserMessage(RECOMMEND_STONE_PROMPT),
    },
    {
      id: "workflow-guide",
      label: "Guide Full Workflow",
      description: "Agent: explain best steps from slabs to optimization.",
      onClick: () => void sendUserMessage(WORKFLOW_GUIDE_PROMPT),
    },
    {
      id: "select-slabs",
      label: "Select Slabs",
      description: "Manual: open slab selector in optimizer.",
      onClick: () => openOptimizerShortcut({ openSlabSelector: "1" }),
    },
    {
      id: "add-parts",
      label: "Add Parts",
      description: "Manual: open add-part form in optimizer.",
      onClick: () => openOptimizerShortcut({ openPartForm: "1" }),
    },
    {
      id: "run-optimize",
      label: "Run Optimization",
      description: "Manual: open optimizer and run optimize.",
      onClick: () => openOptimizerShortcut({ autoOptimize: "1" }),
    },
  ] as const;

  return (
    <>
      {isOpen ? (
        <div className="fixed bottom-24 right-4 z-[120] flex h-[min(520px,calc(100vh-7rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              <p className="text-sm font-semibold">{CHAT_TITLE}</p>
            </div>
            <div className="flex items-center gap-1">
              {activeProjectSource !== "route" ? (
                <button
                  type="button"
                  onClick={() => setIsProjectPickerOpen((prev) => !prev)}
                  className="rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  {activeProjectId ? "Change Project" : "Select Project"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                aria-label="Close chat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="border-b border-border px-3 py-2">
            {activeProjectId ? (
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs text-foreground">
                  Active: <span className="font-semibold">{activeProject?.name ?? activeProjectId}</span>
                </p>
                {activeProjectSource === "manual" ? (
                  <button
                    type="button"
                    className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() => {
                      clearActiveProject();
                      setMessages((prev) => [
                        ...prev,
                        {
                          id: makeId(),
                          role: "assistant",
                          text: "Project selection cleared. Select a project to continue.",
                        },
                      ]);
                    }}
                  >
                    Clear
                  </button>
                ) : (
                  <p className="shrink-0 text-[11px] text-muted-foreground">From page</p>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-amber-600">No project active. Select one to continue.</p>
                <button
                  type="button"
                  onClick={() => setIsProjectPickerOpen(true)}
                  className="shrink-0 rounded-md px-2 py-1 text-xs text-primary hover:bg-muted"
                >
                  Select
                </button>
              </div>
            )}
          </div>

          {isProjectPickerOpen ? (
            <div className="shrink-0 border-b border-border p-3">
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  value={projectSearch}
                  onChange={(event) => setProjectSearch(event.target.value)}
                  placeholder="Search projects..."
                  className="h-8 w-full rounded-md border border-input bg-background pl-7 pr-2 text-xs outline-none"
                />
              </div>
              <div className="max-h-32 space-y-1 overflow-y-auto">
                {projectsLoading ? (
                  <p className="text-xs text-muted-foreground">Loading projects...</p>
                ) : filteredProjects.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No projects found.</p>
                ) : (
                  filteredProjects.slice(0, 30).map((project) => (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => {
                        setActiveProjectId(project.id);
                        setIsProjectPickerOpen(false);
                        setIsTasksOpen(false);
                        setMessages((prev) => [
                          ...prev,
                          {
                            id: makeId(),
                            role: "assistant",
                            text: `Project selected: ${project.name}. I will use this as the active context.`,
                          },
                        ]);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs transition ${
                        project.id === activeProjectId ? "bg-primary/10 text-foreground" : "hover:bg-muted"
                      }`}
                    >
                      <span className="truncate">{project.name}</span>
                      {project.id === activeProjectId ? <Check className="h-3.5 w-3.5" /> : null}
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : null}

          <div className="shrink-0 border-b border-border px-3 py-2">
            <button
              type="button"
              onClick={() => setIsTasksOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-left transition hover:bg-muted"
              aria-expanded={isTasksOpen}
              aria-controls="assistant-common-tasks"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Common Tasks</p>
              {isTasksOpen ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
            </button>
            {isTasksOpen ? (
              <div id="assistant-common-tasks" className="mt-2 grid max-h-40 gap-1.5 overflow-y-auto">
                {commonTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={task.onClick}
                    disabled={isSending}
                    className="rounded-md border border-border px-2 py-1.5 text-left transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <p className="text-xs font-medium text-foreground">{task.label}</p>
                    <p className="text-[11px] text-muted-foreground">{task.description}</p>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            <div ref={listRef} className="h-full space-y-3 overflow-y-auto px-3 py-3">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`max-w-[88%] rounded-lg px-3 py-2 text-sm ${
                    message.role === "user"
                      ? "ml-auto bg-primary text-primary-foreground"
                      : "bg-muted text-foreground"
                  }`}
                >
                  {message.text}
                  {message.role === "assistant" && message.optimization ? (
                    <div className="mt-3 rounded-md border border-border/70 bg-background/70 p-2 text-xs text-muted-foreground">
                      <p>
                        Off-cuts: {sumSelectedQty(message.optimization.selectedOffcuts)} | Stock slabs: {sumSelectedQty(message.optimization.selectedSlabs)}
                      </p>
                      <p>
                        Applied: {message.optimization.layoutApplication?.appliedCount ?? 0} | Failed reservations: {message.optimization.layoutApplication?.failedCount ?? 0}
                      </p>
                      <p>Parts in optimization: {message.optimization.optimization?.partsCount ?? 0}</p>
                      {message.optimization.reasons.slice(0, 2).map((reason) => (
                        <p key={reason}>{reason}</p>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
              {isSending ? (
                <div className="max-w-[88%] rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
                  Thinking...
                </div>
              ) : null}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="border-t border-border p-3">
            <div className="flex items-center gap-2">
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={activeProjectId ? CHAT_INPUT_PLACEHOLDER : "Select a project to start chatting..."}
                disabled={!activeProjectId}
                className="h-10 flex-1 rounded-md border border-input bg-background px-3 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                type="submit"
                disabled={isSending || !input.trim() || !activeProjectId}
                className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="fixed bottom-5 right-5 z-[120] inline-flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl transition hover:bg-primary/90"
          aria-label="Open chat"
        >
          <MessageCircle className="h-5 w-5" />
        </button>
      ) : null}
    </>
  );
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function sumSelectedQty(items: Array<{ selectedQty: number }>): number {
  return items.reduce((sum, item) => sum + (Number(item.selectedQty) || 0), 0);
}
