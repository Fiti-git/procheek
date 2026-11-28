"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles, ArrowRight, PartyPopper, Hand } from "lucide-react";
import { apiGet } from "@/lib/api";
import { cn } from "@/lib/cn";

interface Nudge {
  headline: string;
  body: string;
  cta: { label: string; courseId: string } | null;
  tone: "celebrate" | "encourage" | "welcome";
}

const TONE_ICON = {
  celebrate: PartyPopper,
  encourage: Sparkles,
  welcome: Hand,
};

/**
 * A personalized, AI-written motivational nudge on the student dashboard.
 * Reacts to the learner's real progress and streak. Always renders something
 * (AI or a sensible fallback); hides only if the request outright fails.
 */
export function NudgeBanner() {
  const [nudge, setNudge] = useState<Nudge | null>(null);

  useEffect(() => {
    apiGet<Nudge>("/nudge/me")
      .then(setNudge)
      .catch(() => {});
  }, []);

  if (!nudge) return null;
  const Icon = TONE_ICON[nudge.tone] || Sparkles;

  return (
    <div
      className={cn(
        "mb-6 flex items-center gap-4 rounded-2xl border p-4 md:p-5",
        nudge.tone === "celebrate"
          ? "border-emerald-200 bg-gradient-to-r from-emerald-50 to-white"
          : nudge.tone === "welcome"
          ? "border-brand-200 bg-gradient-to-r from-brand-50 to-white"
          : "border-amber-200 bg-gradient-to-r from-amber-50 to-white",
      )}
    >
      <div
        className={cn(
          "grid h-12 w-12 shrink-0 place-items-center rounded-full text-white",
          nudge.tone === "celebrate"
            ? "bg-emerald-600"
            : nudge.tone === "welcome"
            ? "bg-brand-600"
            : "bg-amber-500",
        )}
      >
        <Icon className="h-6 w-6" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-ink-900">{nudge.headline}</div>
        <div className="text-sm text-ink-600">{nudge.body}</div>
      </div>
      {nudge.cta && (
        <Link
          href={`/dashboard/courses/${nudge.cta.courseId}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-ink-900 px-4 py-2 text-sm font-medium text-white hover:bg-ink-800"
        >
          {nudge.cta.label} <ArrowRight className="h-4 w-4" />
        </Link>
      )}
    </div>
  );
}
