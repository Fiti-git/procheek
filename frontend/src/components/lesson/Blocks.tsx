"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Info,
  HelpCircle,
  RotateCw,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Layers,
  ChevronLeft,
  ChevronRight,
  Link2,
  GitBranch,
  AlertTriangle,
  CheckCircle2,
  Search,
  FolderInput,
  Pencil,
  Clock,
  Tag,
  SlidersHorizontal,
  Film,
  Play,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type {
  StudentBlock,
  HotspotRegion,
  QuestionOption,
  OrderingItem,
  Flashcard,
  MatchingColumnItem,
  ScenarioStep,
  ScenarioOption,
  HazardRegion,
  SortBucket,
  SortItem,
  FillSegment,
  FillBlank,
  LabelTarget,
  DragLabel,
  VideoCheckpoint,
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

// ---- question (optionally timed + confidence rating) ----
export function QuestionBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const options = (block.payload.options as QuestionOption[]) || [];
  const multi = !!block.payload.multi;
  const timed = !!block.payload.timed;
  const timeSeconds =
    typeof block.payload.timeSeconds === "number"
      ? (block.payload.timeSeconds as number)
      : 20;
  const askConfidence = !!block.payload.confidence;

  const [selected, setSelected] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(block.completed);
  const [confidence, setConfidence] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(timeSeconds);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    msg: string;
  } | null>(null);

  // Countdown for timed questions (stops once submitted/answered correctly).
  useEffect(() => {
    if (!timed || (submitted && feedback?.correct)) return;
    if (timeLeft <= 0) {
      // Time's up → auto-submit whatever is selected (counts as an attempt).
      void submit(true);
      return;
    }
    const t = setTimeout(() => setTimeLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timed, timeLeft, submitted, feedback?.correct]);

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

  const submit = async (timeout = false) => {
    if (!timeout && selected.length === 0) return;
    if (askConfidence && !confidence && !timeout) return;
    const result = {
      chosen: multi ? selected : selected[0] ?? null,
      confidence,
      timedOut: timeout,
      timeLeft: timed ? timeLeft : undefined,
    };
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
          setConfidence(null);
          if (timed) setTimeLeft(timeSeconds);
        }, 2200);
      }
    } catch {
      setFeedback({ correct: false, msg: "Error al enviar. Intenta de nuevo." });
      setSubmitted(false);
    }
  };

  const timePct = Math.round((timeLeft / timeSeconds) * 100);
  const answered = submitted && !!feedback?.correct;

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-4 flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <HelpCircle className="h-5 w-5 shrink-0 text-brand-500 mt-0.5" />
          <p className="font-medium text-ink-900">{prompt}</p>
        </div>
        {timed && !answered && (
          <span
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums",
              timeLeft <= 5
                ? "bg-red-50 text-red-600"
                : "bg-ink-100 text-ink-600",
            )}
          >
            <Clock className="h-3.5 w-3.5" /> {timeLeft}s
          </span>
        )}
      </div>
      {timed && !answered && (
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-ink-100">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-1000 ease-linear",
              timeLeft <= 5 ? "bg-red-500" : "bg-brand-500",
            )}
            style={{ width: `${timePct}%` }}
          />
        </div>
      )}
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
      {/* Confidence rating — shown once an option is picked, before submit. */}
      {askConfidence && !answered && selected.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-ink-500">
            ¿Qué tan seguro estás?
          </p>
          <div className="flex gap-2">
            {[
              { id: "low", label: "Adivinando" },
              { id: "medium", label: "Más o menos" },
              { id: "high", label: "Muy seguro" },
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setConfidence(c.id)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs transition-colors",
                  confidence === c.id
                    ? "border-brand-500 bg-brand-50 text-brand-700"
                    : "border-ink-200 text-ink-600 hover:border-ink-300",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!answered && (
        <button
          type="button"
          onClick={() => submit()}
          disabled={
            selected.length === 0 || (askConfidence && !confidence)
          }
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-brand-700"
        >
          Responder
        </button>
      )}
    </div>
  );
}

// ---- ordering (drag & drop sequence) ----
export function OrderingBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const initial = (block.payload.items as OrderingItem[]) || [];
  const [order, setOrder] = useState<OrderingItem[]>(initial);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [solved, setSolved] = useState(block.completed);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    msg: string;
  } | null>(null);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setOrder(next);
    setFeedback(null);
  };

  const submit = async () => {
    const result = { order: order.map((it) => it.id) };
    try {
      const res = await onCompleteReturn(onComplete, result);
      const correct = res?.correct !== false;
      if (correct) {
        setSolved(true);
        setFeedback({ correct: true, msg: "¡Secuencia correcta! 🎉" });
      } else {
        setFeedback({
          correct: false,
          msg: "Ese orden no es correcto. Reacomoda los pasos e inténtalo de nuevo.",
        });
      }
    } catch {
      setFeedback({ correct: false, msg: "Error al enviar. Intenta de nuevo." });
    }
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-4 flex items-start gap-2">
        <Layers className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <div>
          <p className="font-medium text-ink-900">{prompt}</p>
          <p className="mt-0.5 text-xs text-ink-400">
            Arrastra o usa las flechas para ordenar los pasos.
          </p>
        </div>
      </div>

      <ul className="space-y-2">
        {order.map((item, i) => (
          <li
            key={item.id}
            draggable={!solved}
            onDragStart={() => setDragIdx(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIdx !== null && dragIdx !== i) move(dragIdx, i);
              setDragIdx(null);
            }}
            onDragEnd={() => setDragIdx(null)}
            className={cn(
              "flex items-center gap-3 rounded-lg border-2 bg-white px-3 py-3 transition-all",
              solved
                ? "border-emerald-300 bg-emerald-50"
                : "border-ink-100 hover:border-brand-300",
              dragIdx === i && "opacity-50",
              !solved && "cursor-grab active:cursor-grabbing",
            )}
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-brand-50 font-mono text-xs font-bold text-brand-700">
              {i + 1}
            </span>
            {!solved && (
              <GripVertical className="h-4 w-4 shrink-0 text-ink-300" />
            )}
            <span className="flex-1 text-sm text-ink-800">{item.text}</span>
            {!solved && (
              <span className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => move(i, i - 1)}
                  disabled={i === 0}
                  className="rounded p-0.5 text-ink-400 hover:bg-ink-50 disabled:opacity-30"
                  aria-label="Subir"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => move(i, i + 1)}
                  disabled={i === order.length - 1}
                  className="rounded p-0.5 text-ink-400 hover:bg-ink-50 disabled:opacity-30"
                  aria-label="Bajar"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </span>
            )}
            {solved && <Check className="h-5 w-5 shrink-0 text-emerald-600" />}
          </li>
        ))}
      </ul>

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

      {!solved && (
        <button
          type="button"
          onClick={submit}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Verificar orden
        </button>
      )}
    </div>
  );
}

// ---- flashcard deck (review mode, non-graded) ----
export function FlashcardDeckBlock({ block, onComplete }: BlockProps) {
  const title = (block.payload.title as string) || "Tarjetas de repaso";
  const cards = (block.payload.cards as Flashcard[]) || [];
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [seen, setSeen] = useState<Set<number>>(
    new Set(block.completed ? cards.map((_, i) => i) : [0]),
  );

  if (cards.length === 0) return null;
  const card = cards[idx];

  const go = (dir: 1 | -1) => {
    const next = Math.min(Math.max(idx + dir, 0), cards.length - 1);
    setIdx(next);
    setFlipped(false);
    const s = new Set(seen).add(next);
    setSeen(s);
    if (s.size >= cards.length && !block.completed) {
      onComplete({ reviewedAll: true });
    }
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-2 text-sm font-medium text-ink-700">
          <Layers className="h-4 w-4 text-brand-500" /> {title}
        </span>
        <span className="text-xs font-mono text-ink-400">
          {idx + 1} / {cards.length}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        className={cn(
          "grid min-h-[140px] w-full place-items-center rounded-xl border-2 p-6 text-center transition-all",
          flipped
            ? "border-emerald-300 bg-emerald-50"
            : "border-brand-200 bg-brand-50/40 hover:border-brand-400",
        )}
      >
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">
            {flipped ? "Respuesta" : "Concepto · toca para voltear"}
          </div>
          <div className="text-base font-medium text-ink-900">
            {flipped ? card.back : card.front}
          </div>
        </div>
      </button>

      <div className="mt-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={idx === 0}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-ink-600 hover:bg-ink-50 disabled:opacity-30"
        >
          <ChevronLeft className="h-4 w-4" /> Anterior
        </button>
        <div className="flex gap-1">
          {cards.map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                seen.has(i) ? "bg-brand-500" : "bg-ink-200",
              )}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => go(1)}
          disabled={idx === cards.length - 1}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-ink-600 hover:bg-ink-50 disabled:opacity-30"
        >
          Siguiente <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

// ---- matching (pair left to right) ----
export function MatchingBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const lefts = (block.payload.lefts as MatchingColumnItem[]) || [];
  const rights = (block.payload.rights as MatchingColumnItem[]) || [];
  const [matches, setMatches] = useState<Record<string, string>>({});
  const [activeLeft, setActiveLeft] = useState<string | null>(null);
  const [solved, setSolved] = useState(block.completed);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    msg: string;
  } | null>(null);

  const rightForLeft = (leftId: string) => matches[leftId];
  const usedRights = new Set(Object.values(matches));

  const pickRight = (rightId: string) => {
    if (solved || !activeLeft) return;
    setMatches((m) => {
      const next = { ...m };
      // Remove any existing use of this right, then assign.
      for (const k of Object.keys(next))
        if (next[k] === rightId) delete next[k];
      next[activeLeft] = rightId;
      return next;
    });
    setActiveLeft(null);
    setFeedback(null);
  };

  const submit = async () => {
    const result = { matches };
    try {
      const res = await onCompleteReturn(onComplete, result);
      const correct = res?.correct !== false;
      if (correct) {
        setSolved(true);
        setFeedback({ correct: true, msg: "¡Todo correcto! 🎉" });
      } else {
        setFeedback({
          correct: false,
          msg: "Algunas parejas no coinciden. Revisa e inténtalo de nuevo.",
        });
      }
    } catch {
      setFeedback({ correct: false, msg: "Error al enviar. Intenta de nuevo." });
    }
  };

  const allMatched = lefts.every((l) => matches[l.id]);

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-4 flex items-start gap-2">
        <Link2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <div>
          <p className="font-medium text-ink-900">{prompt}</p>
          <p className="mt-0.5 text-xs text-ink-400">
            Toca un elemento de la izquierda y luego su pareja a la derecha.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          {lefts.map((l) => {
            const matched = rightForLeft(l.id);
            return (
              <button
                key={l.id}
                type="button"
                disabled={solved}
                onClick={() => setActiveLeft(l.id)}
                className={cn(
                  "w-full rounded-lg border-2 px-3 py-2.5 text-left text-sm transition-all",
                  activeLeft === l.id
                    ? "border-brand-500 bg-brand-50"
                    : matched
                    ? "border-emerald-200 bg-emerald-50/50"
                    : "border-ink-100 hover:border-ink-200",
                )}
              >
                {l.text}
                {matched && (
                  <span className="mt-1 block text-xs font-medium text-emerald-600">
                    → {rights.find((r) => r.id === matched)?.text}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          {rights.map((r) => {
            const used = usedRights.has(r.id);
            return (
              <button
                key={r.id}
                type="button"
                disabled={solved || !activeLeft}
                onClick={() => pickRight(r.id)}
                className={cn(
                  "w-full rounded-lg border-2 px-3 py-2.5 text-left text-sm transition-all",
                  used
                    ? "border-emerald-200 bg-emerald-50/50 text-ink-500"
                    : activeLeft
                    ? "border-ink-200 hover:border-brand-400 hover:bg-brand-50"
                    : "border-ink-100",
                )}
              >
                {r.text}
              </button>
            );
          })}
        </div>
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

      {!solved && (
        <button
          type="button"
          onClick={submit}
          disabled={!allMatched}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-brand-700"
        >
          Verificar parejas
        </button>
      )}
    </div>
  );
}

// ---- scenario (branching decision tree) ----
export function ScenarioBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const steps = (block.payload.steps as ScenarioStep[]) || [];
  const startStepId =
    (block.payload.startStepId as string) || (steps[0]?.id ?? "");
  const [currentId, setCurrentId] = useState<string>(startStepId);
  const [picked, setPicked] = useState<ScenarioOption | null>(null);
  const [finished, setFinished] = useState(block.completed);

  const step = steps.find((s) => s.id === currentId) || steps[0];

  const choose = (opt: ScenarioOption) => {
    setPicked(opt);
    const isTerminal = !opt.next;
    if (!isTerminal || finished) return;
    const outcome = opt.outcome ?? "good";
    // Only a safe ending completes the scenario (BUG-037). Reaching a "bad"
    // ending is the wrong answer, so the learner must restart and choose
    // again rather than have the block marked done.
    if (outcome === "bad") return;
    setFinished(true);
    onComplete({ outcome, stepId: step?.id });
  };

  const advance = () => {
    if (picked?.next) {
      setCurrentId(picked.next);
      setPicked(null);
    }
  };

  const restart = () => {
    setCurrentId(startStepId);
    setPicked(null);
  };

  if (!step) return null;

  return (
    <div className="rounded-xl border-2 border-brand-100 bg-brand-50/30 p-5">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-brand-700">
        <GitBranch className="h-4 w-4" /> {prompt || "Escenario"}
      </div>

      <p className="mb-4 font-medium text-ink-900">{step.text}</p>

      {!picked && (
        <div className="space-y-2">
          {step.options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => choose(opt)}
              className="w-full rounded-lg border-2 border-ink-100 bg-white px-4 py-3 text-left text-sm transition-all hover:border-brand-400 hover:bg-brand-50"
            >
              {opt.text}
            </button>
          ))}
        </div>
      )}

      {picked && (
        <div
          className={cn(
            "rounded-lg border-2 p-4",
            picked.outcome === "bad"
              ? "border-red-200 bg-red-50"
              : "border-emerald-200 bg-emerald-50",
          )}
        >
          <div className="mb-1 flex items-center gap-2 font-semibold">
            {picked.outcome === "bad" ? (
              <>
                <AlertTriangle className="h-4 w-4 text-red-600" />
                <span className="text-red-700">Consecuencia</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span className="text-emerald-700">Buena decisión</span>
              </>
            )}
          </div>
          {picked.feedback && (
            <p className="text-sm text-ink-700">{picked.feedback}</p>
          )}

          <div className="mt-3 flex gap-2">
            {picked.next ? (
              <button
                type="button"
                onClick={advance}
                className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
              >
                Continuar <ChevronRight className="h-4 w-4" />
              </button>
            ) : picked.outcome === "bad" ? (
              <button
                type="button"
                onClick={restart}
                className="inline-flex items-center gap-1 rounded-lg border border-ink-200 px-4 py-2 text-sm font-medium text-ink-700 hover:bg-white"
              >
                <RotateCw className="h-4 w-4" /> Reintentar
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700">
                <Check className="h-4 w-4" /> Escenario completado
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- find hazards (tap every danger in an image) ----
export function FindHazardsBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const imageUrl = (block.payload.imageUrl as string) || "";
  const hazards = (block.payload.hazards as HazardRegion[]) || [];
  const [found, setFound] = useState<Set<string>>(new Set());
  const [missClicks, setMissClicks] = useState(0);

  const tap = (id: string) => {
    if (found.has(id)) return;
    const next = new Set(found).add(id);
    setFound(next);
    if (next.size >= hazards.length && !block.completed) {
      onComplete({ foundAll: true, misses: missClicks });
    }
  };

  const done = found.size >= hazards.length;

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-3 flex items-start gap-2">
        <Search className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <div>
          <p className="font-medium text-ink-900">{prompt}</p>
          <p className="mt-0.5 text-xs text-ink-400">
            Toca cada peligro en la imagen.
          </p>
        </div>
      </div>
      <div
        className="relative overflow-hidden rounded-lg border border-ink-100 bg-ink-50"
        onClick={() => setMissClicks((m) => m + 1)}
      >
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="block w-full select-none" />
        ) : (
          <div className="grid aspect-video place-items-center text-sm text-ink-300">
            (imagen)
          </div>
        )}
        {hazards.map((h) => {
          const hit = found.has(h.id);
          return (
            <button
              key={h.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                tap(h.id);
              }}
              style={{
                left: `${h.x}%`,
                top: `${h.y}%`,
                width: `${h.w}%`,
                height: `${h.h}%`,
              }}
              className={cn(
                "absolute rounded-md border-2 transition-all",
                hit
                  ? "border-emerald-500 bg-emerald-400/30"
                  : "border-transparent hover:border-brand-300",
              )}
              aria-label={h.label}
            >
              {hit && (
                <span className="absolute -top-2 -right-2 grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-white">
                  <Check className="h-3 w-3" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-ink-500">
          Peligros encontrados: {found.size}/{hazards.length}
        </span>
        {done && (
          <span className="font-medium text-emerald-600">
            ¡Los encontraste todos! 🎉
          </span>
        )}
      </div>
    </div>
  );
}

// ---- sorting (drag items into buckets) ----
export function SortingBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const buckets = (block.payload.buckets as SortBucket[]) || [];
  const items = (block.payload.items as SortItem[]) || [];
  const [placed, setPlaced] = useState<Record<string, string>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [solved, setSolved] = useState(block.completed);
  const [feedback, setFeedback] = useState<string | null>(null);

  const unplaced = items.filter((it) => !placed[it.id]);

  const place = (itemId: string, bucketId: string) => {
    if (solved) return;
    setPlaced((p) => ({ ...p, [itemId]: bucketId }));
    setFeedback(null);
  };
  const unplace = (itemId: string) => {
    if (solved) return;
    setPlaced((p) => {
      const n = { ...p };
      delete n[itemId];
      return n;
    });
  };

  const submit = async () => {
    try {
      const res = await onCompleteReturn(onComplete, { placements: placed });
      if (res?.correct !== false) {
        setSolved(true);
        setFeedback("¡Clasificación correcta! 🎉");
      } else {
        setFeedback("Algunos elementos no están en su lugar. Inténtalo de nuevo.");
      }
    } catch {
      setFeedback("Error al enviar. Intenta de nuevo.");
    }
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-3 flex items-start gap-2">
        <FolderInput className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <div>
          <p className="font-medium text-ink-900">{prompt}</p>
          <p className="mt-0.5 text-xs text-ink-400">
            Arrastra o toca cada elemento para clasificarlo.
          </p>
        </div>
      </div>

      {/* Unplaced items */}
      {unplaced.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2 rounded-lg bg-ink-50 p-3">
          {unplaced.map((it) => (
            <button
              key={it.id}
              type="button"
              draggable={!solved}
              onDragStart={() => setDragId(it.id)}
              onClick={() => {
                // tap-to-place: put in the first bucket then let user move
                if (buckets[0]) place(it.id, buckets[0].id);
              }}
              className="cursor-grab rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm text-ink-800 active:cursor-grabbing"
            >
              {it.text}
            </button>
          ))}
        </div>
      )}

      {/* Buckets */}
      <div className="grid gap-3 sm:grid-cols-2">
        {buckets.map((b) => (
          <div
            key={b.id}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragId) place(dragId, b.id);
              setDragId(null);
            }}
            className={cn(
              "min-h-[80px] rounded-xl border-2 border-dashed p-3",
              solved ? "border-emerald-200 bg-emerald-50/40" : "border-ink-200",
            )}
          >
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
              {b.label}
            </div>
            <div className="flex flex-wrap gap-2">
              {items
                .filter((it) => placed[it.id] === b.id)
                .map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => unplace(it.id)}
                    className="rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 text-sm text-ink-800"
                  >
                    {it.text}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>

      {feedback && (
        <div
          className={cn(
            "mt-3 rounded-lg p-3 text-sm font-medium",
            solved ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700",
          )}
        >
          {feedback}
        </div>
      )}

      {!solved && (
        <button
          type="button"
          onClick={submit}
          disabled={unplaced.length > 0}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-brand-700"
        >
          Verificar clasificación
        </button>
      )}
    </div>
  );
}

// ---- fill in the blank ----
export function FillBlankBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const segments = (block.payload.segments as FillSegment[]) || [];
  const blanks = (block.payload.blanks as FillBlank[]) || [];
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [solved, setSolved] = useState(block.completed);
  const [feedback, setFeedback] = useState<string | null>(null);

  const blankById = Object.fromEntries(blanks.map((b) => [b.id, b]));
  const allFilled = blanks.every((b) => (answers[b.id] || "").trim());

  const submit = async () => {
    try {
      const res = await onCompleteReturn(onComplete, { answers });
      if (res?.correct !== false) {
        setSolved(true);
        setFeedback("¡Correcto! 🎉");
      } else {
        setFeedback("Revisa tus respuestas e inténtalo de nuevo.");
      }
    } catch {
      setFeedback("Error al enviar. Intenta de nuevo.");
    }
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-3 flex items-start gap-2">
        <Pencil className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <p className="font-medium text-ink-900">{prompt}</p>
      </div>

      <p className="leading-loose text-ink-800">
        {segments.map((seg, i) => {
          if (seg.text) return <span key={i}>{seg.text}</span>;
          const bl = seg.blankId ? blankById[seg.blankId] : null;
          if (!bl) return null;
          if (bl.options && bl.options.length) {
            return (
              <select
                key={i}
                disabled={solved}
                value={answers[bl.id] || ""}
                onChange={(e) =>
                  setAnswers((a) => ({ ...a, [bl.id]: e.target.value }))
                }
                className={cn(
                  "mx-1 rounded-md border-2 px-2 py-0.5 text-sm",
                  solved
                    ? "border-emerald-300 bg-emerald-50"
                    : "border-brand-300 bg-brand-50",
                )}
              >
                <option value="">…</option>
                {bl.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            );
          }
          return (
            <input
              key={i}
              disabled={solved}
              value={answers[bl.id] || ""}
              onChange={(e) =>
                setAnswers((a) => ({ ...a, [bl.id]: e.target.value }))
              }
              placeholder="…"
              className={cn(
                "mx-1 w-32 rounded-md border-2 px-2 py-0.5 text-sm",
                solved
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-brand-300 bg-brand-50",
              )}
            />
          );
        })}
      </p>

      {feedback && (
        <div
          className={cn(
            "mt-3 rounded-lg p-3 text-sm font-medium",
            solved ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700",
          )}
        >
          {feedback}
        </div>
      )}

      {!solved && (
        <button
          type="button"
          onClick={submit}
          disabled={!allFilled}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-brand-700"
        >
          Verificar
        </button>
      )}
    </div>
  );
}

// ---- label the diagram (drag labels onto image targets) ----
export function LabelDiagramBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const imageUrl = (block.payload.imageUrl as string) || "";
  const targets = (block.payload.targets as LabelTarget[]) || [];
  const labels = (block.payload.labels as DragLabel[]) || [];
  const [placed, setPlaced] = useState<Record<string, string>>({}); // labelId -> targetId
  const [dragId, setDragId] = useState<string | null>(null);
  const [solved, setSolved] = useState(block.completed);
  const [feedback, setFeedback] = useState<string | null>(null);

  const labelOnTarget = (targetId: string) =>
    Object.entries(placed).find(([, t]) => t === targetId)?.[0];
  const unplaced = labels.filter((l) => !placed[l.id]);

  const dropOnTarget = (targetId: string) => {
    if (solved || !dragId) return;
    setPlaced((p) => {
      const next = { ...p };
      for (const k of Object.keys(next)) if (next[k] === targetId) delete next[k];
      next[dragId] = targetId;
      return next;
    });
    setDragId(null);
    setFeedback(null);
  };

  const submit = async () => {
    try {
      const res = await onCompleteReturn(onComplete, { placements: placed });
      if (res?.correct !== false) {
        setSolved(true);
        setFeedback("¡Etiquetas correctas! 🎉");
      } else {
        setFeedback("Algunas etiquetas no están en su lugar. Inténtalo de nuevo.");
      }
    } catch {
      setFeedback("Error al enviar. Intenta de nuevo.");
    }
  };

  const allPlaced = labels.every((l) => placed[l.id]);

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-3 flex items-start gap-2">
        <Tag className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <div>
          <p className="font-medium text-ink-900">{prompt}</p>
          <p className="mt-0.5 text-xs text-ink-400">
            Arrastra cada etiqueta al punto correcto de la imagen.
          </p>
        </div>
      </div>

      {/* Image with numbered targets */}
      <div className="relative overflow-hidden rounded-lg border border-ink-100 bg-ink-50">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="block w-full select-none" />
        ) : (
          <div className="grid aspect-video place-items-center text-sm text-ink-300">
            (imagen)
          </div>
        )}
        {targets.map((t, i) => {
          const lid = labelOnTarget(t.id);
          const label = labels.find((l) => l.id === lid);
          const correct = solved && lid === t.id;
          return (
            <div
              key={t.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dropOnTarget(t.id)}
              style={{ left: `${t.x}%`, top: `${t.y}%` }}
              className={cn(
                "absolute -translate-x-1/2 -translate-y-1/2 rounded-md border-2 px-2 py-1 text-xs font-medium",
                label
                  ? correct
                    ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                    : "border-brand-400 bg-white text-ink-800"
                  : "border-dashed border-brand-400 bg-white/80 text-brand-600",
              )}
            >
              {label ? label.text : i + 1}
            </div>
          );
        })}
      </div>

      {/* Draggable labels */}
      {unplaced.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {unplaced.map((l) => (
            <button
              key={l.id}
              type="button"
              draggable={!solved}
              onDragStart={() => setDragId(l.id)}
              className="cursor-grab rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm text-ink-800 active:cursor-grabbing"
            >
              {l.text}
            </button>
          ))}
        </div>
      )}

      {feedback && (
        <div
          className={cn(
            "mt-3 rounded-lg p-3 text-sm font-medium",
            solved ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700",
          )}
        >
          {feedback}
        </div>
      )}

      {!solved && (
        <button
          type="button"
          onClick={submit}
          disabled={!allPlaced}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-brand-700"
        >
          Verificar etiquetas
        </button>
      )}
    </div>
  );
}

// ---- slider / estimate ----
export function SliderBlock({ block, onComplete }: BlockProps) {
  const prompt = (block.payload.prompt as string) || "";
  const min = (block.payload.min as number) ?? 0;
  const max = (block.payload.max as number) ?? 100;
  const step = (block.payload.step as number) ?? 1;
  const unit = (block.payload.unit as string) || "";
  const [value, setValue] = useState<number>(Math.round((min + max) / 2));
  const [solved, setSolved] = useState(block.completed);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    msg: string;
  } | null>(null);

  const submit = async () => {
    try {
      const res = await onCompleteReturn(onComplete, { value });
      const correct = res?.correct !== false;
      if (correct) {
        setSolved(true);
        setFeedback({ correct: true, msg: "¡Correcto! 🎉" });
      } else {
        setFeedback({
          correct: false,
          msg: "No es el valor correcto. Ajusta e inténtalo de nuevo.",
        });
      }
    } catch {
      setFeedback({ correct: false, msg: "Error al enviar. Intenta de nuevo." });
    }
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-4 flex items-start gap-2">
        <SlidersHorizontal className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <p className="font-medium text-ink-900">{prompt}</p>
      </div>

      <div className="mb-2 text-center">
        <span className="text-3xl font-bold text-brand-700 tabular-nums">
          {value}
        </span>
        {unit && <span className="ml-1 text-sm text-ink-500">{unit}</span>}
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={solved}
        onChange={(e) => {
          setValue(Number(e.target.value));
          setFeedback(null);
        }}
        className="w-full accent-brand-600"
      />
      <div className="mt-1 flex justify-between text-xs text-ink-400">
        <span>
          {min}
          {unit}
        </span>
        <span>
          {max}
          {unit}
        </span>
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

      {!solved && (
        <button
          type="button"
          onClick={submit}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Confirmar valor
        </button>
      )}
    </div>
  );
}

// ---- interactive video (pause-and-answer at checkpoints) ----
export function InteractiveVideoBlock({ block, onComplete }: BlockProps) {
  const videoUrl = (block.payload.videoUrl as string) || "";
  const checkpoints = ([...(block.payload.checkpoints as VideoCheckpoint[]) || []]).sort(
    (a, b) => a.atSeconds - b.atSeconds,
  );
  const videoRef = useRef<HTMLVideoElement>(null);
  const [answered, setAnswered] = useState<Record<string, string>>({});
  const [active, setActive] = useState<VideoCheckpoint | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [done, setDone] = useState(block.completed);

  // Watch playback; pause at the next unanswered checkpoint.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (active) return;
      const next = checkpoints.find(
        (c) => !answered[c.id] && v.currentTime >= c.atSeconds,
      );
      if (next) {
        v.pause();
        setActive(next);
        setSelected(null);
        setWrong(false);
      }
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, answered]);

  const submitCheckpoint = async () => {
    if (!active || !selected) return;
    const nextAnswered = { ...answered, [active.id]: selected };
    const allAnswered =
      checkpoints.length > 0 && checkpoints.every((c) => nextAnswered[c.id]);

    // On the final checkpoint, ask the server to grade all answers. If any are
    // wrong, keep the student on this checkpoint to try again. Correctness is
    // never sent to the client, so grading must happen server-side.
    if (allAnswered) {
      const res = await onCompleteReturn(onComplete, {
        checkpointAnswers: nextAnswered,
      });
      if (res?.correct === false) {
        setWrong(true);
        return;
      }
      setDone(true);
    }
    setAnswered(nextAnswered);
    setActive(null);
    setWrong(false);
    videoRef.current?.play().catch(() => {});
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-5">
      <div className="mb-3 flex items-start gap-2">
        <Film className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
        <div>
          <p className="font-medium text-ink-900">Video interactivo</p>
          <p className="mt-0.5 text-xs text-ink-400">
            El video se detendrá para hacerte preguntas. Respóndelas para
            continuar.
          </p>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-lg bg-black">
        {videoUrl ? (
          <video
            ref={videoRef}
            src={videoUrl}
            controls={!active}
            playsInline
            className="block w-full"
          />
        ) : (
          <div className="grid aspect-video place-items-center text-sm text-ink-400">
            <span className="flex items-center gap-2">
              <Play className="h-5 w-5" /> (video)
            </span>
          </div>
        )}

        {/* Checkpoint question overlay */}
        {active && (
          <div className="absolute inset-0 grid place-items-center bg-black/70 p-4">
            <div className="w-full max-w-md rounded-xl bg-white p-5">
              <p className="mb-3 font-medium text-ink-900">{active.prompt}</p>
              <div className="space-y-2">
                {active.options.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setSelected(o.id);
                      setWrong(false);
                    }}
                    className={cn(
                      "w-full rounded-lg border-2 px-4 py-2.5 text-left text-sm transition-all",
                      selected === o.id
                        ? "border-brand-400 bg-brand-50"
                        : "border-ink-100 hover:border-ink-200",
                    )}
                  >
                    {o.text}
                  </button>
                ))}
              </div>
              {wrong && (
                <div className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">
                  No es correcto. Inténtalo de nuevo.
                </div>
              )}
              <button
                type="button"
                onClick={submitCheckpoint}
                disabled={!selected}
                className="mt-4 w-full rounded-lg bg-brand-600 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-brand-700"
              >
                Responder y continuar
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mt-2 text-xs text-ink-400">
        Puntos de control: {Object.keys(answered).length}/{checkpoints.length}
        {done && (
          <span className="ml-2 font-medium text-emerald-600">
            ¡Completado! 🎉
          </span>
        )}
      </div>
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
    case "ordering":
      return <OrderingBlock block={block} onComplete={onComplete} />;
    case "flashcard_deck":
      return <FlashcardDeckBlock block={block} onComplete={onComplete} />;
    case "matching":
      return <MatchingBlock block={block} onComplete={onComplete} />;
    case "scenario":
      return <ScenarioBlock block={block} onComplete={onComplete} />;
    case "find_hazards":
      return <FindHazardsBlock block={block} onComplete={onComplete} />;
    case "sorting":
      return <SortingBlock block={block} onComplete={onComplete} />;
    case "fill_blank":
      return <FillBlankBlock block={block} onComplete={onComplete} />;
    case "label_diagram":
      return <LabelDiagramBlock block={block} onComplete={onComplete} />;
    case "slider":
      return <SliderBlock block={block} onComplete={onComplete} />;
    case "interactive_video":
      return <InteractiveVideoBlock block={block} onComplete={onComplete} />;
    case "image": {
      const url = (block.payload.url as string) || "";
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={url} alt="" className="w-full rounded-xl" />;
    }
    default:
      return null;
  }
}
