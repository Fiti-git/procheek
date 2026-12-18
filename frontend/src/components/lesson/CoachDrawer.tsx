"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Send, X, Loader2, Sparkles } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { CoachMessage } from "@/lib/block-types";

// Starter prompts shown in the empty state to lower the blank-page barrier.
const STARTERS = [
  "¿Me puedes resumir esta lección?",
  "¿Qué es lo más importante que debo recordar?",
  "Dame un ejemplo de la vida real.",
  "¿Qué puede venir en el examen?",
];

// Quick-action chips always available above the input. Each turns the last
// assistant answer into a follow-up without the learner having to type.
const QUICK_ACTIONS = [
  "Explícalo más simple",
  "Dame un ejemplo",
  "¿Por qué es importante?",
];

// Mirrors GET /ai-coach/availability. The admin can turn the Coach off and
// set a daily message quota; both must be reflected in the UI instead of
// letting the student hit an error on send (BUG-008 / BUG-009).
type Availability = {
  available: boolean;
  reason: "disabled" | "daily_limit" | null;
  message: string | null;
};

export function CoachDrawer({ moduleId }: { moduleId: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Checked on mount so the launcher is hidden when the admin has disabled
  // the Coach, rather than appearing and then failing.
  useEffect(() => {
    let active = true;
    apiGet<Availability>("/ai-coach/availability")
      .then((a) => {
        if (active && a && typeof a.available === "boolean") setAvailability(a);
      })
      .catch(() => {
        // Availability is a hint only; the server still enforces the policy.
        if (active)
          setAvailability({ available: true, reason: null, message: null });
      });
    return () => {
      active = false;
    };
  }, []);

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

  const blocked = availability !== null && !availability.available;

  const send = async (preset?: string) => {
    const text = (preset ?? input).trim();
    if (!text || loading || blocked) return;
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
      // The backend sends a clear Spanish reason (Coach disabled, daily limit
      // reached, service unavailable) — show it verbatim.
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
      // The policy may have changed since mount (or this message hit the daily
      // quota): re-check so the composer locks instead of failing again.
      apiGet<Availability>("/ai-coach/availability")
        .then((a) => {
          if (a && typeof a.available === "boolean") setAvailability(a);
        })
        .catch(() => {});
    } finally {
      setLoading(false);
    }
  };

  // Admin turned the Coach off: don't render it at all. (The server blocks it
  // too — this just avoids offering a feature that cannot work.)
  if (availability?.reason === "disabled") return null;

  return (
    <>
      {/* Floating button */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ bottom: "calc(5rem + env(safe-area-inset-bottom, 0px))" }}
        className={cn(
          "fixed right-6 z-50 flex items-center gap-2 rounded-full bg-brand-600 px-5 py-3 text-white shadow-lg hover:bg-brand-700 transition-all",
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
          {messages.length === 0 && !loading && !blocked && (
            <div className="mt-6 text-center">
              <Bot className="mx-auto mb-2 h-10 w-10 text-ink-200" />
              <p className="mb-4 text-sm text-ink-400">
                Hazme una pregunta sobre el contenido de esta lección, o empieza
                con una de estas:
              </p>
              <div className="space-y-2 text-left">
                {STARTERS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => send(q)}
                    className="flex w-full items-center gap-2 rounded-xl border border-ink-100 bg-white px-3 py-2.5 text-left text-sm text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50"
                  >
                    <Sparkles className="h-4 w-4 shrink-0 text-brand-400" />
                    {q}
                  </button>
                ))}
              </div>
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
          {/* Daily quota reached: explain it instead of letting the student
              send a message that the server will reject. */}
          {blocked && (
            <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {availability?.message ??
                "El Coach IA no está disponible en este momento."}
            </div>
          )}
          {/* Quick-action chips — only once a conversation has started. */}
          {!blocked && messages.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {QUICK_ACTIONS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => send(a)}
                  disabled={loading}
                  className="rounded-full border border-ink-200 bg-white px-3 py-1 text-xs text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 disabled:opacity-40"
                >
                  {a}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
              disabled={blocked}
              placeholder={
                blocked
                  ? "No disponible por ahora"
                  : "Escribe tu pregunta…"
              }
              className="flex-1 rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none disabled:bg-ink-50 disabled:text-ink-400"
            />
            <button
              type="button"
              onClick={() => send()}
              disabled={loading || blocked || !input.trim()}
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
