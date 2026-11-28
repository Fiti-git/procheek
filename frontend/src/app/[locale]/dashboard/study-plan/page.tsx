"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Loader2,
  BookOpen,
  Brain,
  GraduationCap,
  Award,
  PlusCircle,
  Check,
  ArrowRight,
  Route,
} from "lucide-react";
import { apiGet } from "@/lib/api";
import { cn } from "@/lib/cn";
import { RoleGate } from "@/components/RoleGate";

type StepKind = "lesson" | "practice" | "exam" | "certificate" | "enroll";

interface Step {
  kind: StepKind;
  title: string;
  detail: string;
  courseId: string | null;
  moduleId: string | null;
  done: boolean;
  current: boolean;
}

interface Plan {
  intro: string;
  totalSteps: number;
  completedSteps: number;
  steps: Step[];
}

const KIND_ICON: Record<StepKind, typeof BookOpen> = {
  lesson: BookOpen,
  practice: Brain,
  exam: GraduationCap,
  certificate: Award,
  enroll: PlusCircle,
};

function stepHref(s: Step): string | null {
  if (!s.courseId && s.kind === "enroll") return "/dashboard/courses";
  if (!s.courseId) return null;
  if (s.kind === "lesson" && s.moduleId)
    return `/dashboard/courses/${s.courseId}/learn/${s.moduleId}`;
  if (s.kind === "practice")
    return `/dashboard/courses/${s.courseId}/practice`;
  if (s.kind === "exam") return `/dashboard/courses/${s.courseId}/quiz`;
  return `/dashboard/courses/${s.courseId}`;
}

function StudyPlanInner() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiGet<Plan>("/study-plan/me")
      .then(setPlan)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="rounded-xl border border-line bg-white p-10 text-center">
        <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-ink-400" />
        <p className="text-sm text-ink-500">Armando tu plan…</p>
      </div>
    );
  }
  if (!plan) return null;

  const pct =
    plan.totalSteps > 0
      ? Math.round((plan.completedSteps / plan.totalSteps) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <p className="kicker mb-2 inline-flex items-center gap-1">
          <Route className="h-3.5 w-3.5" /> Mi ruta
        </p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink-900">
          Mi plan de estudio.
        </h1>
        <p className="mt-2 text-sm text-ink-600">{plan.intro}</p>
      </div>

      {/* Overall progress */}
      <div className="mb-6 rounded-2xl border border-ink-100 bg-gradient-to-r from-brand-50 to-white p-4">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="font-medium text-ink-700">Avance del plan</span>
          <span className="font-semibold text-brand-700">
            {plan.completedSteps}/{plan.totalSteps} pasos · {pct}%
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-ink-100">
          <div
            className="h-full rounded-full bg-brand-500 transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Steps timeline */}
      <div className="relative">
        {/* vertical line */}
        <div className="absolute bottom-4 left-5 top-4 w-px bg-ink-100" />
        <ul className="space-y-3">
          {plan.steps.map((s, i) => {
            const Icon = KIND_ICON[s.kind];
            const href = stepHref(s);
            const inner = (
              <div
                className={cn(
                  "relative flex items-center gap-4 rounded-xl border p-4 transition-colors",
                  s.current
                    ? "border-brand-400 bg-brand-50 shadow-sm"
                    : s.done
                    ? "border-emerald-100 bg-white"
                    : "border-ink-100 bg-white",
                )}
              >
                <div
                  className={cn(
                    "z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full",
                    s.done
                      ? "bg-emerald-500 text-white"
                      : s.current
                      ? "bg-brand-600 text-white"
                      : "bg-ink-100 text-ink-400",
                  )}
                >
                  {s.done ? (
                    <Check className="h-5 w-5" />
                  ) : (
                    <Icon className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "text-sm font-semibold",
                      s.done ? "text-ink-500" : "text-ink-900",
                    )}
                  >
                    {s.title}
                  </div>
                  <div className="text-xs text-ink-500">{s.detail}</div>
                </div>
                {s.current && (
                  <span className="shrink-0 rounded-full bg-brand-600 px-2.5 py-1 text-xs font-medium text-white">
                    Ahora
                  </span>
                )}
                {href && (s.current || (!s.done && i > 0)) && (
                  <ArrowRight className="h-4 w-4 shrink-0 text-brand-600" />
                )}
              </div>
            );
            return (
              <li key={i}>
                {href && !s.done ? (
                  <Link href={href} className="block">
                    {inner}
                  </Link>
                ) : (
                  inner
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export default function StudyPlanPage() {
  return (
    <RoleGate
      allow={[
        "principal_admin",
        "client",
        "client_admin",
        "subcontractor",
        "employee",
      ]}
    >
      <StudyPlanInner />
    </RoleGate>
  );
}
