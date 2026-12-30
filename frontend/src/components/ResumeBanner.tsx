"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PlayCircle, ArrowRight, Loader2 } from "lucide-react";
import { apiGet } from "@/lib/api";

interface Enrollment {
  id: string;
  courseId?: string;
  courseTitle?: string;
  courseCode?: string;
  progressPct?: number;
  progress?: number;
  status?: string;
  /** Real per-user completion counts from GET /enrollments/me. */
  modulesCompleted?: number;
  totalModules?: number;
  isCompleted?: boolean;
  /** ISO timestamp of the learner's most recent completion in this course. */
  lastActivityAt?: string | null;
}

interface Completion {
  moduleId: string;
}

interface ApiModule {
  id: string;
  position: number;
  titleEs: string;
  /** Authored interactive blocks; 0 means there is nothing to study. */
  blockCount?: number;
}

interface Target {
  courseId: string;
  courseTitle: string;
  moduleId: string;
  moduleTitle: string;
  position: number;
  total: number;
}

/**
 * "Continue where you left off" — finds the learner's most-advanced
 * in-progress course and deep-links straight to the next incomplete
 * interactive lesson. Renders nothing if there's nothing to resume.
 */
export function ResumeBanner() {
  const [target, setTarget] = useState<Target | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const enrsRaw = await apiGet<Enrollment[] | { data: Enrollment[] }>(
          "/enrollments/me",
        );
        const enrs = Array.isArray(enrsRaw)
          ? enrsRaw
          : Array.isArray((enrsRaw as { data?: Enrollment[] }).data)
          ? (enrsRaw as { data: Enrollment[] }).data
          : [];

        // In-progress = started but not finished. A course the learner has
        // passed must never be offered to "continue" (BUG-033), so honour the
        // server's isCompleted/status as well as the percentage.
        //
        // Order by RECENCY, not percentage. "Continúa donde te quedaste" means
        // the course last studied; sorting by progress pointed at whichever
        // course happened to be furthest along, so a learner who had just
        // studied NOM-017 was sent back to NOM-001 (BUG-033). Percentage is
        // only the tie-breaker when nothing has been studied yet.
        const inProgress = enrs
          .map((e) => ({
            e,
            pct: e.progressPct ?? e.progress ?? 0,
            lastActivity: e.lastActivityAt
              ? new Date(e.lastActivityAt).getTime()
              : 0,
          }))
          .filter(
            ({ pct, e }) =>
              !!e.courseId &&
              pct < 100 &&
              e.isCompleted !== true &&
              e.status !== "completed",
          )
          .sort((a, b) => {
            if (a.lastActivity !== b.lastActivity) {
              return b.lastActivity - a.lastActivity;
            }
            return b.pct - a.pct;
          });

        if (inProgress.length === 0) {
          if (!cancelled) setLoading(false);
          return;
        }

        const best = inProgress[0].e;
        const courseId = best.courseId!;

        // Enrollment payload has no title; resolve it from the course itself
        // (falls back to the enrollment hint, then a generic label).
        let courseTitle = best.courseTitle || "";
        try {
          const course = await apiGet<{ title?: string; titleEs?: string }>(
            `/courses/${courseId}`,
          );
          courseTitle = course.title || course.titleEs || courseTitle;
        } catch {
          /* non-fatal */
        }

        const mods = await apiGet<ApiModule[]>(`/courses/${courseId}/modules`);
        const sorted = [...(mods || [])].sort((a, b) => a.position - b.position);
        if (sorted.length === 0) {
          if (!cancelled) setLoading(false);
          return;
        }

        // Only modules with authored blocks are worth resuming into: an empty
        // one renders "esta lección aún no tiene contenido interactivo", a
        // dead end. Every real course on production has an empty "Módulo 3".
        const studiable = sorted.filter((m) => (m.blockCount ?? 0) > 0);
        if (studiable.length === 0) {
          if (!cancelled) setLoading(false);
          return;
        }

        // Resume at the first module this user has NOT completed. Reading the
        // actual completion rows (keyed by enrollment, so per user) instead of
        // guessing from a percentage is what stops the banner pointing at
        // "Module 1" of a course the learner is 80% through (BUG-033/BUG-018).
        let nextModule = studiable[0];
        let resolved = false;
        try {
          const comps = await apiGet<Completion[]>(
            `/enrollments/${best.id}/completions`,
          );
          const doneIds = new Set(
            (Array.isArray(comps) ? comps : []).map((c) => c.moduleId),
          );
          const firstPending = studiable.find((m) => !doneIds.has(m.id));
          if (firstPending) {
            nextModule = firstPending;
            resolved = true;
          }
        } catch {
          /* fall back to the percentage below */
        }
        if (!resolved) {
          const pct = best.progressPct ?? best.progress ?? 0;
          const doneCount =
            typeof best.modulesCompleted === "number"
              ? best.modulesCompleted
              : Math.floor((pct / 100) * studiable.length);
          nextModule = studiable[Math.min(doneCount, studiable.length - 1)];
        }
        // Don't point resume at the final exam module.
        const examId = sorted[sorted.length - 1].id;
        const resumeModule =
          nextModule.id === examId && studiable.length > 1
            ? studiable[studiable.length - 2]
            : nextModule;

        if (!cancelled) {
          setTarget({
            courseId,
            courseTitle: courseTitle || "Tu curso",
            moduleId: resumeModule.id,
            moduleTitle: resumeModule.titleEs,
            position: resumeModule.position,
            // Count the lessons, not every module: the last module is the
            // final exam, and reporting it here made the banner say "Module 1
            // of 5" beside a course card saying "of 4" (BUG-033/BUG-018).
            total: Math.max(0, sorted.length - 1),
          });
          setLoading(false);
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="mb-6 flex items-center gap-2 rounded-2xl border border-ink-100 bg-white px-5 py-4 text-sm text-ink-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        Buscando dónde te quedaste…
      </div>
    );
  }

  if (!target) return null;

  return (
    <Link
      href={`/dashboard/courses/${target.courseId}/learn/${target.moduleId}`}
      className="group mb-6 flex items-center gap-4 rounded-2xl border border-brand-200 bg-gradient-to-r from-brand-50 to-white px-5 py-4 transition-colors hover:border-brand-400"
    >
      <div className="grid h-12 w-12 flex-none place-items-center rounded-full bg-brand-600 text-white shadow-sm">
        <PlayCircle className="h-6 w-6" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium uppercase tracking-wide text-brand-600">
          Continúa donde te quedaste
        </div>
        <div className="truncate text-sm font-semibold text-ink-900">
          {target.courseTitle}
        </div>
        <div className="truncate text-xs text-ink-500">
          Módulo {target.position} de {target.total} · {target.moduleTitle}
        </div>
      </div>
      <ArrowRight className="h-5 w-5 flex-none text-brand-600 transition-transform group-hover:translate-x-1" />
    </Link>
  );
}
