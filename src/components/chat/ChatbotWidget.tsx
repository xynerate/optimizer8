import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, SendHorizontal, Trash2, X } from "lucide-react";
import { useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useChatbot } from "@/state";
import { useAuth } from "@/contexts/AuthContext";

const routeTitles: Record<string, string> = {
  "/": "Dashboard",
  "/clients": "Clients",
  "/projects": "Projects",
  "/inventory/slabs": "Stock Slabs",
  "/inventory/offcuts": "Off-Cuts",
  "/optimizer": "Nesting Optimizer",
  "/reports": "Reports",
  "/settings": "Settings",
  "/settings/profile": "Profile Settings",
};

export function ChatbotWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();
  const { roles, isAdmin, isManager, supervisorOverride } = useAuth();
  const { messages, isSending, sendMessage, clearMessages } = useChatbot();

  useEffect(() => {
    if (!isOpen) return;
    endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending, isOpen]);

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || isSending) return;
    setInput("");
    const projectId = new URLSearchParams(location.search).get("projectId") || undefined;
    const pageTitle = routeTitles[location.pathname] || "App";
    try {
      await sendMessage(trimmed, {
        route: {
          pathname: location.pathname,
          search: location.search,
          pageTitle,
          projectId,
        },
        user: {
          roles,
          isAdmin,
          isManager,
          supervisorOverride,
        },
      });
    } catch {
      // Error bubble is added in state layer.
    }
  };

  return (
    <>
      {isOpen && (
        <Card className="fixed inset-x-2 bottom-20 z-50 flex h-[70vh] max-h-[640px] flex-col border-border/80 shadow-xl md:inset-x-auto md:right-4 md:w-[420px]">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle className="text-base">Assistant</CardTitle>
                <CardDescription>
                  Ask about workflows, slab setup, and optimization.
                </CardDescription>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={clearMessages}
                  disabled={messages.length === 0 || isSending}
                  aria-label="Clear conversation"
                  title="Clear conversation"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close assistant"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
            <ScrollArea className="min-h-0 flex-1 rounded-md border bg-muted/25 px-3 py-3">
              <div className="space-y-3">
                {messages.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    Start by asking what you want to do in the app.
                  </p>
                )}
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}
                  >
                    <div
                      className={cn(
                        "max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm",
                        message.role === "user"
                          ? "bg-primary text-primary-foreground"
                          : "bg-background border",
                      )}
                    >
                      {message.content}
                    </div>
                  </div>
                ))}
                {isSending && (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Thinking...
                    </div>
                  </div>
                )}
                <div ref={endOfMessagesRef} />
              </div>
            </ScrollArea>

            <div className="space-y-2">
              <Textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Type your message. Press Enter to send."
                className="min-h-[92px] resize-none"
                disabled={isSending}
              />
              <div className="flex justify-end">
                <Button onClick={() => void handleSend()} disabled={isSending || !input.trim()}>
                  {isSending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <SendHorizontal className="mr-2 h-4 w-4" />}
                  Send
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Button
        type="button"
        size="icon"
        className="fixed bottom-4 right-4 z-50 h-12 w-12 rounded-full shadow-lg"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? "Close assistant" : "Open assistant"}
      >
        <MessageCircle className="h-5 w-5" />
      </Button>
    </>
  );
}
