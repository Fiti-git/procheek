"use client";

import { useState } from "react";
import { Check, Info, HelpCircle, RotateCw } from "lucide-react";
import { cn } from "@/lib/cn";
import type {
  StudentBlock,
  HotspotRegion,
  QuestionOption,
} from "@/lib/block-types";

interface BlockProps {
  block: StudentBlock;
  onComplete: (result?: Record<string, unknown>) => void;
}

// ---- text ----
export function TextBlock({ block }: { block: StudentBlock }) {
  const body = (block.payload.body as string) || "";
  return (
    <div className="prose prose-sm max-w-none text-ink-700 leading-relaxed">
      {body.split("\n").filter(Boolean).map((p, i) => (
        <p key={i} className="mb-3">
          {p}
        </p>
      ))}
    </div>
  );
}

// ---- callout ----
export function CalloutBlock({ block }: { block: StudentBlock }) {
  const body = (block.payload.body as string) || "";
  return (
    <div className="rounded-lg border-l-4 border-amber-400 bg-amber-50 p-4 flex gap-3">
      <Info className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
      <p className="text-sm text-amber-900">{body}</p>
    </div>
  );
}

// ---- reveal card ----
export function RevealCardBlock({ block, onComplete }: BlockProps) {
  const [flipped, setFlipped] = useState(block.completed);
  const front = (block.payload.front as string) || "";
  const back = (block.payload.back as string) || "";

  const flip = () => {
    if (!flipped) {
      setFlipped(true);
      onComplete({ opened: true });
    } else {
      setFlipped(false);
    }
  };

  return (
    <button
      type="button"
      onClick={flip}
      className={cn(
        "w-full text-left rounded-xl border-2 p-5 transition-all",
        flipped
          ? "border-emerald-300 bg-emerald-50"
          : "border-brand-200 bg-white hover:border-brand-400 hover:shadow-sm",
      )}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
          {flipped ? "Respuesta" : "Toca para revelar"}
        </span>
        {flipped ? (
          <Check className="h-4 w-4 text-emerald-600" />
        ) : (
          <RotateCw className="h-4 w-4 text-brand-500" />
        )}
      </div>
      <p className="font-medium text-ink-900">{front}</p>
      {flipped && <p className="mt-3 text-sm text-ink-700">{back}</p>}
    </button>
  );
}

// ---- hotspot ----
export function HotspotBlock({ block, onComplete }: BlockProps) {
  const imageUrl = (block.payload.imageUrl as string) || "";
  const regions = (block.payload.regions as HotspotRegion[]) || [];
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const [active, setActive] = useState<number | null>(null);

  const clickRegion = (i: number) => {
    setActive(i);
    const next = new Set(opened);
    next.add(i);
    setOpened(next);
    if (next.size >= regions.length && !block.completed) {
      onComplete({ exploredAll: true });
    }
  };

  return (
    <div>
      <div className="relative rounded-xl overflow-hidden border border-ink-100 bg-ink-50">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="w-full block" />
        ) : (
          <div className="aspect-video grid place-items-center text-ink-300 text-sm">
            (imagen)
          </div>
        )}
        {regions.map((r, i) => (
          <button
            key={i}
            type="button"
            onClick={() => clickRegion(i)}
            style={{
              left: `${r.x}%`,
              top: `${r.y}%`,
              width: `${r.w}%`,
              height: `${r.h}%`,
            }}
            className={cn(
              "absolute rounded-md border-2 transition-all",
              opened.has(i)
                ? "border-emerald-400 bg-emerald-400/20"
                : "border-brand-400 bg-brand-400/10 hover:bg-brand-400/25 animate-pulse",
            )}
            aria-label={r.label}
          />
        ))}
      </div>
      <div className="mt-2 text-xs text-ink-400">
        Explora {opened.size}/{regions.length} zonas
      </div>
      {active !== null && regions[active] && (
        <div className="mt-3 rounded-lg bg-brand-50 border border-brand-100 p-4">
          <p className="font-semibold text-ink-900">{regions[active].label}</p>
          <p className="text-sm text-ink-700 mt-1">{regions[active].info}</p>
        </div>
      )}
    </div>
  );
}

// ---- question ----
export function QuestionBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const options = (block.payload.options as QuestionOption[]) || [];
  const multi = !!block.payload.multi;
  const [selected, setSelected] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(block.completed);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    msg: string;
  } | null>(null);

  const toggle = (id: string) => {
    if (submitted && feedback?.correct) return;
    if (multi) {
      setSelected((s) =>
        s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
      );
    } else {
      setSelected([id]);
    }
  };

  const submit = async () => {
    if (selected.length === 0) return;
    const result = { chosen: multi ? selected : selected[0] };
    try {
      const res = await onCompleteReturn(onComplete, result);
      const correct = res?.correct !== false;
      setSubmitted(true);
      setFeedback({
        correct,
        msg: correct
          ? "¡Correcto! 🎉"
          : "No es correcto. Revisa la lección e inténtalo de nuevo.",
      });
      if (!correct) {
        setTimeout(() => {
          setSubmitted(false);
          setFeedback(null);
          setSelected([]);
        }, 2200);
      }
    } catch {
      setFeedback({ correct: false, msg: "Error al enviar. Intenta de nuevo." });
      setSubmitted(false);
    }
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="flex gap-2 items-start mb-4">
        <HelpCircle className="h-5 w-5 text-brand-500 shrink-0 mt-0.5" />
        <p className="font-medium text-ink-900">{prompt}</p>
      </div>
      <div className="space-y-2">
        {options.map((o) => {
          const isSel = selected.includes(o.id);
          const locked = submitted && !!feedback?.correct;
          return (
            <button
              key={o.id}
              type="button"
              disabled={locked}
              onClick={() => toggle(o.id)}
              className={cn(
                "w-full text-left rounded-lg border-2 px-4 py-3 text-sm transition-all",
                isSel
                  ? "border-brand-400 bg-brand-50"
                  : "border-ink-100 hover:border-ink-200",
                locked && "opacity-60 cursor-default",
              )}
            >
              <span
                className={cn(
                  "inline-flex h-5 w-5 rounded-full border-2 mr-2 align-middle",
                  isSel ? "border-brand-500 bg-brand-500" : "border-ink-300",
                )}
              />
              {o.text}
            </button>
          );
        })}
      </div>
      {feedback && (
        <div
          className={cn(
            "mt-3 rounded-lg p-3 text-sm font-medium",
            feedback.correct
              ? "bg-emerald-50 text-emerald-800"
              : "bg-red-50 text-red-700",
          )}
        >
          {feedback.msg}
        </div>
      )}
      {!(submitted && feedback?.correct) && (
        <button
          type="button"
          onClick={submit}
          disabled={selected.length === 0}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-brand-700"
        >
          Responder
        </button>
      )}
    </div>
  );
}

// Helper: onComplete may be fire-and-forget; wrap so QuestionBlock can read
// the correctness result the backend returns.
async function onCompleteReturn(
  onComplete: BlockProps["onComplete"],
  result: Record<string, unknown>,
): Promise<{ correct?: boolean } | void> {
  return onComplete(result) as unknown as Promise<{ correct?: boolean } | void>;
}

// ---- dispatcher ----
export function BlockRenderer({ block, onComplete }: BlockProps) {
  switch (block.blockType) {
    case "text":
      return <TextBlock block={block} />;
    case "callout":
      return <CalloutBlock block={block} />;
    case "reveal_card":
      return <RevealCardBlock block={block} onComplete={onComplete} />;
    case "hotspot":
      return <HotspotBlock block={block} onComplete={onComplete} />;
    case "question":
      return <QuestionBlock block={block} onComplete={onComplete} />;
    case "image": {
      const url = (block.payload.url as string) || "";
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={url} alt="" className="w-full rounded-xl" />;
    }
    default:
      return null;
  }
}
