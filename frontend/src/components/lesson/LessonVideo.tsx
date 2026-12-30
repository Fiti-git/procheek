"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { apiPatch } from "@/lib/api";
import { cn } from "@/lib/cn";

/**
 * Video player for a module whose content is a video rather than interactive
 * blocks ("Módulo 3 — Contenido técnico y procedimientos" on every real
 * course).
 *
 * Two problems this fixes:
 *
 * 1. The interactive lesson player rendered nothing for a video module, so a
 *    learner entering Módulo 3 the normal way saw "esta lección aún no tiene
 *    contenido interactivo" while a real narrated video sat unplayed on disk.
 * 2. Nothing ever reported watch progress. The backend has had
 *    PATCH /enrollments/:id/modules/:moduleId/watch with a 90%-watched
 *    auto-complete rule all along, and no caller — which is also why the
 *    reports had no video data to show (BUG-050).
 *
 * Progress is reported on a throttle while playing, and once on pause/ended so
 * a learner who stops at 95% is still credited. Reporting failures are
 * deliberately silent: watching must never be interrupted by a failed POST,
 * and the next tick retries anyway.
 */

/** Report at most this often while playing, to avoid a request per timeupdate. */
const REPORT_EVERY_MS = 10_000;

export function LessonVideo({
  enrollmentId,
  moduleId,
  src,
  poster,
  onComplete,
  className,
}: {
  enrollmentId: string | null;
  moduleId: string;
  src: string;
  poster?: string | null;
  /** Called once, when the backend reports the module auto-completed. */
  onComplete?: () => void;
  /** Extra classes for the wrapper, e.g. to control spacing in a card. */
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSentAt = useRef(0);
  const completedRef = useRef(false);
  const [watchedPct, setWatchedPct] = useState(0);
  const [completed, setCompleted] = useState(false);

  const report = useCallback(
    async (force = false) => {
      const el = videoRef.current;
      if (!el || !enrollmentId) return;
      const durationSec = Number.isFinite(el.duration) ? el.duration : 0;
      const positionSec = el.currentTime;
      if (!durationSec || positionSec <= 0) return;

      const now = Date.now();
      if (!force && now - lastSentAt.current < REPORT_EVERY_MS) return;
      lastSentAt.current = now;

      try {
        const res = await apiPatch<{
          watchedPct?: number;
          autoCompleted?: boolean;
        }>(`/enrollments/${enrollmentId}/modules/${moduleId}/watch`, {
          positionSec: Math.floor(positionSec),
          durationSec: Math.floor(durationSec),
        });
        if (typeof res?.watchedPct === "number") setWatchedPct(res.watchedPct);
        if (res?.autoCompleted && !completedRef.current) {
          completedRef.current = true;
          setCompleted(true);
          onComplete?.();
        }
      } catch {
        /* Never interrupt playback for a failed report; the next tick retries. */
      }
    },
    [enrollmentId, moduleId, onComplete],
  );

  // Send a final position when the learner navigates away mid-video, so
  // progress is not lost on a tab close.
  useEffect(() => {
    const flush = () => void report(true);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [report]);

  const shownPct = Math.min(100, Math.round(watchedPct));

  return (
    <div className={cn("space-y-3", className)}>
      <div className="relative aspect-video rounded-xl overflow-hidden bg-ink-900">
        <video
          ref={videoRef}
          key={moduleId}
          src={src}
          controls
          playsInline
          preload="metadata"
          poster={poster || undefined}
          onTimeUpdate={() => void report()}
          onPause={() => void report(true)}
          onEnded={() => void report(true)}
          className="absolute inset-0 w-full h-full object-contain bg-ink-900"
        />
      </div>

      {enrollmentId && (
        <div className="flex items-center gap-3">
          <div
            className="h-2 flex-1 rounded-full bg-ink-100 overflow-hidden"
            role="progressbar"
            aria-valuenow={shownPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Avance del video"
          >
            <div
              className="h-full bg-brand-600 transition-all"
              style={{ width: `${shownPct}%` }}
            />
          </div>
          {completed ? (
            <span className="flex items-center gap-1 text-sm font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Visto
            </span>
          ) : (
            <span className="text-sm text-ink-500 tabular-nums">
              {shownPct}%
            </span>
          )}
        </div>
      )}
    </div>
  );
}
