"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Send, X, Loader2 } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { CoachMessage } from "@/lib/block-types";

export function CoachDrawer({ moduleId }: { moduleId: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && !loaded) {
      apiGet<CoachMessage[]>(`/ai-coach/modules/${moduleId}/history`)
        .then((h) => setMessages(Array.isArray(h) ? h : []))
        .catch(() => {})
        .finally(() => setLoaded(true));
    }
  }, [open, loaded, moduleId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, loading]);

  const send = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    setMessages((m) => [
      ...m,
      { id: `u-${Date.now()}`, role: "user", content: text },
    ]);
    setLoading(true);
    try {
      const res = await apiPost<{ reply: string }>(
        `/ai-coach/modules/${moduleId}/message`,
        { message: text },
      );
      setMessages((m) => [
        ...m,
        { id: `a-${Date.now()}`, role: "assistant", content: res.reply },
      ]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content:
            (e as Error).message ||
            "No pude responder ahora. Intenta de nuevo.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Floating button */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-brand-600 px-5 py-3 text-white shadow-lg hover:bg-brand-700 transition-all",
          open && "hidden",
        )}
      >
        <Bot className="h-5 w-5" />
        <span className="text-sm font-medium">Coach IA</span>
      </button>

      {/* Drawer */}
      <div
        className={cn(
          "fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col transition-transform",
          open ? "translate-x-0" : "translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-ink-100 p-4">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-brand-100">
              <Bot className="h-5 w-5 text-brand-600" />
            </div>
            <div>
              <div className="text-sm font-semibold text-ink-900">Coach IA</div>
              <div className="text-xs text-ink-400">
                Pregúntame sobre esta lección
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-2 hover:bg-ink-50"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5 text-ink-500" />
          </button>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 && !loading && (
            <div className="text-center text-sm text-ink-400 mt-8">
              <Bot className="h-10 w-10 mx-auto mb-2 text-ink-200" />
              Hazme una pregunta sobre el contenido de esta lección.
            </div>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={cn(
                "max-w-[85%] rounded-2xl px-4 py-2 text-sm",
                m.role === "user"
                  ? "ml-auto bg-brand-600 text-white"
                  : "bg-ink-50 text-ink-800",
              )}
            >
              {m.content}
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-ink-400 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" /> Pensando…
            </div>
          )}
        </div>

        <div className="border-t border-ink-100 p-3">
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
              placeholder="Escribe tu pregunta…"
              className="flex-1 rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={send}
              disabled={loading || !input.trim()}
              className="rounded-lg bg-brand-600 px-3 text-white disabled:opacity-40 hover:bg-brand-700"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
