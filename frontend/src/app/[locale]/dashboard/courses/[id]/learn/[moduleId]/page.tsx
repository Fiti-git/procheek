"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import { isInteractiveBlock } from "@/lib/interactive-blocks";
import { useRouter } from "next/navigation";
import {
  Play,
  Pause,
  RotateCcw,
  ChevronRight,
  Lock,
  Check,
  ArrowLeft,
  Volume2,
  Loader2,
} from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useNarration } from "@/lib/useNarration";
import { BlockRenderer } from "@/components/lesson/Blocks";
import { CoachDrawer } from "@/components/lesson/CoachDrawer";
import { Celebration, type EarnedBadge } from "@/components/lesson/Celebration";
import { LessonVideo } from "@/components/lesson/LessonVideo";
import type { StudentBlock, BlocksResponse } from "@/lib/block-types";

interface CompleteResult {
  ok: boolean;
  correct: boolean;
  moduleComplete?: boolean;
  xpAwarded?: number;
  newBadges?: EarnedBadge[];
  stats?: { xp: number; streakDays: number; lessonsCompleted: number } | null;
}

export default function LearnPage({
  params,
}: {
  params: Promise<{ id: string; moduleId: string; locale: string }>;
}) {
  const { id: courseId, moduleId } = use(params);
  const router = useRouter();

  const [blocks, setBlocks] = useState<StudentBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());
  const [celebration, setCelebration] = useState<CompleteResult | null>(null);
  // A video module has no blocks, so its content lives on the module record.
  const [videoModule, setVideoModule] = useState<{
    titleEs: string;
    contentUrl: string;
  } | null>(null);
  const [enrollmentId, setEnrollmentId] = useState<string | null>(null);
  const narration = useNarration();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<BlocksResponse>(`/modules/${moduleId}/blocks`);
      setBlocks(res.blocks);
      setEnrollmentId(res.enrollmentId ?? null);
      setDoneIds(
        new Set(res.blocks.filter((b) => b.completed).map((b) => b.id)),
      );

      // No interactive blocks does not mean no content: every real course has a
      // "Módulo 3 — Contenido técnico" whose content is a video. This page used
      // to dead-end there with "esta lección aún no tiene contenido
      // interactivo" while the video sat unplayed.
      if (res.blocks.length === 0) {
        try {
          const mods = await apiGet<
            Array<{
              id: string;
              titleEs: string;
              contentType?: string | null;
              contentUrl?: string | null;
            }>
          >(`/courses/${courseId}/modules`);
          const me = mods.find((m) => m.id === moduleId);
          if (me?.contentType === "video" && me.contentUrl) {
            setVideoModule({ titleEs: me.titleEs, contentUrl: me.contentUrl });
          }
        } catch {
          /* fall through to the empty state below */
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [moduleId, courseId]);

  useEffect(() => {
    load();
  }, [load]);

  // Narrate the whole lesson text (concatenate narration of each block).
  const fullNarration = useMemo(
    () =>
      blocks
        .map((b) => b.narrationEs || (b.payload.body as string) || "")
        .filter(Boolean)
        .join(". "),
    [blocks],
  );

  const markComplete = useCallback(
    async (blockId: string, result?: Record<string, unknown>) => {
      try {
        const res = await apiPost<CompleteResult>(
          `/blocks/${blockId}/complete`,
          { result: result ?? null },
        );
        if (res.ok) {
          setDoneIds((s) => new Set(s).add(blockId));
          // Fire the celebration overlay when the whole lesson completes.
          if (res.moduleComplete) {
            setCelebration(res);
          }
        }
        return res;
      } catch {
        return { ok: false, correct: false };
      }
    },
    [],
  );

  // Required blocks that are interactive must all be done; narration must finish.
  const requiredBlocks = blocks.filter((b) => b.required);
  // Shared with the backend so the lesson bar and the module-completion rule
  // can never disagree again (BUG-056).
  const requiredInteractive = requiredBlocks.filter((b) =>
    isInteractiveBlock(b.blockType),
  );
  const allInteractiveDone = requiredInteractive.every((b) =>
    doneIds.has(b.id),
  );

  /**
   * Advancing depends ONLY on the learning activities (BUG-036).
   *
   * Narration used to be part of this condition. When the natural voice
   * endpoint failed (502) the browser-speech fallback could stop without
   * firing `onend`, leaving `narration.done` false forever: the bar froze at
   * 75%, "Siguiente" never unlocked, the module never completed and the final
   * exam stayed locked. Gating on audio is also an accessibility failure —
   * a deaf learner, a muted tab or a browser without speech synthesis must
   * still be able to finish the lesson. Audio is now an aid, never a gate.
   */
  const canAdvance = allInteractiveDone;

  const completedCount = requiredInteractive.filter((b) =>
    doneIds.has(b.id),
  ).length;

  // The lesson bar tracks the activities, which is what actually gates the
  // module, so it can always reach 100%. Narration has its own indicator.
  const overallPct = requiredInteractive.length
    ? Math.round((completedCount / requiredInteractive.length) * 100)
    : 100;

  const goNext = async () => {
    // Fetch sibling modules to find the next one.
    try {
      const mods = await apiGet<
        Array<{ id: string; position: number; blockCount?: number }>
      >(`/courses/${courseId}/modules`);
      const current = mods.find((m) => m.id === moduleId);
      // Skip modules with no authored blocks: their lesson page has nothing to
      // show ("Esta lección aún no tiene contenido interactivo"), which would
      // dead-end the learner mid-course. On production every real course has an
      // empty "Módulo 3", so this path is hit constantly.
      const next = mods
        .filter(
          (m) =>
            current &&
            m.position > current.position &&
            (m.blockCount ?? 0) > 0,
        )
        .sort((a, b) => a.position - b.position)[0];
      narration.stop();
      if (next) {
        router.push(`/dashboard/courses/${courseId}/learn/${next.id}`);
      } else {
        // Last lesson → go to quiz.
        router.push(`/dashboard/courses/${courseId}/quiz`);
      }
    } catch {
      router.push(`/dashboard/courses/${courseId}`);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center text-ink-400">
        Cargando lección…
      </div>
    );
  }

  // A video module: play it and record watch progress, instead of telling the
  // learner the lesson is empty.
  if (!error && blocks.length === 0 && videoModule) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
        <button
          onClick={() => router.push(`/dashboard/courses/${courseId}`)}
          className="inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Volver al curso
        </button>
        <h1 className="font-display text-2xl md:text-3xl font-semibold text-ink-900 tracking-tight">
          {videoModule.titleEs}
        </h1>
        <LessonVideo
          enrollmentId={enrollmentId}
          moduleId={moduleId}
          src={videoModule.contentUrl}
          onComplete={() => void load()}
        />
        <p className="text-sm text-ink-500">
          Tu avance se guarda solo. El módulo se marca como completado cuando
          ves el video casi por completo.
        </p>
      </div>
    );
  }

  if (error || blocks.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-ink-500 mb-4">
          {error || "Esta lección aún no tiene contenido interactivo."}
        </p>
        <button
          onClick={() => router.push(`/dashboard/courses/${courseId}`)}
          className="text-brand-600 hover:underline"
        >
          ← Volver al curso
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 pb-32">
      <button
        onClick={() => {
          narration.stop();
          router.push(`/dashboard/courses/${courseId}`);
        }}
        className="mb-6 inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-700"
      >
        <ArrowLeft className="h-4 w-4" /> Volver al curso
      </button>

      {/* Narration bar */}
      <div className="sticky top-0 z-20 -mx-4 mb-6 border-b border-ink-100 bg-white/90 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          {narration.preparing ? (
            /*
             * BUG-055: the button used to flip straight to "Pausar" because
             * `speaking` was set optimistically on click. While the audio is
             * still being prepared we say so instead of claiming it plays.
             */
            <button
              disabled
              className="flex items-center gap-2 rounded-full bg-brand-600/70 px-4 py-2 text-sm font-medium text-white"
            >
              <Loader2 className="h-4 w-4 animate-spin" /> Preparando audio…
            </button>
          ) : !narration.speaking ? (
            <button
              onClick={() => narration.speak(fullNarration)}
              className="flex items-center gap-2 rounded-full bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
              disabled={!narration.supported}
            >
              <Play className="h-4 w-4" />{" "}
              {narration.failed ? "Reintentar audio" : "Escuchar"}
            </button>
          ) : narration.paused ? (
            <button
              onClick={narration.resume}
              className="flex items-center gap-2 rounded-full bg-brand-600 px-4 py-2 text-sm font-medium text-white"
            >
              <Play className="h-4 w-4" /> Continuar
            </button>
          ) : (
            <button
              onClick={narration.pause}
              className="flex items-center gap-2 rounded-full bg-ink-700 px-4 py-2 text-sm font-medium text-white"
            >
              <Pause className="h-4 w-4" /> Pausar
            </button>
          )}
          {narration.speaking && (
            <button
              onClick={() => narration.speak(fullNarration)}
              className="rounded-full p-2 text-ink-500 hover:bg-ink-50"
              aria-label="Reiniciar"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          <div className="flex-1">
            <div
              className="h-2 rounded-full bg-ink-100 overflow-hidden"
              role="progressbar"
              aria-valuenow={overallPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Avance de las actividades de la lección"
            >
              <div
                className="h-full bg-brand-500 transition-all duration-300"
                style={{ width: `${overallPct}%` }}
              />
            </div>
          </div>
          <span className="text-xs font-medium text-ink-400 tabular-nums">
            {overallPct}%
          </span>
        </div>
        {!narration.supported ? (
          <p className="mt-1 text-xs text-ink-400">
            <Volume2 className="inline h-3 w-3" /> La narración por voz no está
            disponible en este navegador. Puedes leer la lección y continuar
            normalmente.
          </p>
        ) : narration.failed ? (
          <p
            className="mt-1 flex items-start gap-1 text-xs text-amber-700"
            role="status"
          >
            <Volume2 className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              La narración no está disponible en este momento. Puedes leer la
              lección y completarla normalmente; tu avance no se ve afectado.
            </span>
          </p>
        ) : null}
      </div>

      {/* Blocks */}
      <div className="space-y-6">
        {blocks.map((b) => (
          <div key={b.id} className="relative">
            <BlockRenderer
              block={{ ...b, completed: doneIds.has(b.id) }}
              onComplete={(result) => markComplete(b.id, result)}
            />
          </div>
        ))}
      </div>

      {/* Locked Next */}
      <div className="mt-10 border-t border-ink-100 pt-6">
        {!canAdvance && (
          <div className="mb-3 flex items-center gap-2 text-sm text-ink-400">
            <Lock className="h-4 w-4" />
            {`Completa las actividades (${completedCount}/${requiredInteractive.length}) para continuar.`}
          </div>
        )}
        <button
          onClick={goNext}
          disabled={!canAdvance}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3 font-medium transition-all",
            canAdvance
              ? "bg-brand-600 text-white hover:bg-brand-700"
              : "bg-ink-100 text-ink-400 cursor-not-allowed",
          )}
        >
          {canAdvance ? (
            <>
              Siguiente <ChevronRight className="h-5 w-5" />
            </>
          ) : (
            <>
              <Lock className="h-4 w-4" /> Siguiente bloqueado
            </>
          )}
        </button>
      </div>

      <CoachDrawer moduleId={moduleId} />

      {celebration && (
        <Celebration
          xpAwarded={celebration.xpAwarded ?? 50}
          newBadges={celebration.newBadges ?? []}
          streakDays={celebration.stats?.streakDays}
          onClose={() => setCelebration(null)}
        />
      )}
    </div>
  );
}
