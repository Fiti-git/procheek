"use client";

import { useEffect, useState } from "react";
import { Star, Flame, Award, TrendingUp } from "lucide-react";
import { apiGet } from "@/lib/api";

interface Summary {
  xp: number;
  streakDays: number;
  lessonsCompleted: number;
  level: number;
  xpIntoLevel: number;
  xpForLevel: number;
  badges: { code: string; label: string }[];
  nextBadge: { label: string; description: string } | null;
}

export function LearnerStatsBar() {
  const [s, setS] = useState<Summary | null>(null);

  useEffect(() => {
    apiGet<Summary>("/gamification/me")
      .then(setS)
      .catch(() => {});
  }, []);

  if (!s) return null;

  const pct = Math.round((s.xpIntoLevel / s.xpForLevel) * 100);

  return (
    <div className="mb-6 rounded-2xl border border-ink-100 bg-gradient-to-r from-brand-50 to-white p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-4 md:gap-6">
        {/* Level + XP ring */}
        <div className="flex items-center gap-3">
          <div className="relative grid h-14 w-14 place-items-center">
            <svg className="absolute inset-0 -rotate-90" viewBox="0 0 36 36">
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="none"
                stroke="#e5e7eb"
                strokeWidth="3"
              />
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="3"
                strokeDasharray={`${pct} 100`}
                strokeLinecap="round"
                pathLength={100}
              />
            </svg>
            <span className="text-sm font-bold text-ink-800">{s.level}</span>
          </div>
          <div>
            <div className="text-xs text-ink-400">Nivel</div>
            <div className="text-sm font-semibold text-ink-700">
              {s.xpIntoLevel}/{s.xpForLevel} XP
            </div>
          </div>
        </div>

        <div className="h-10 w-px bg-ink-100 hidden md:block" />

        {/* XP total */}
        <Stat
          icon={<Star className="h-5 w-5 text-amber-500" />}
          value={`${s.xp}`}
          label="XP total"
        />
        {/* Streak */}
        <Stat
          icon={<Flame className="h-5 w-5 text-orange-500" />}
          value={`${s.streakDays}`}
          label={s.streakDays === 1 ? "día de racha" : "días de racha"}
        />
        {/* Lessons */}
        <Stat
          icon={<TrendingUp className="h-5 w-5 text-emerald-500" />}
          value={`${s.lessonsCompleted}`}
          label="lecciones"
        />
        {/* Badges */}
        <Stat
          icon={<Award className="h-5 w-5 text-brand-500" />}
          value={`${s.badges.length}`}
          label="insignias"
        />

        {s.nextBadge && (
          <div className="ml-auto hidden lg:block text-right">
            <div className="text-xs text-ink-400">Próxima insignia</div>
            <div className="text-sm font-medium text-ink-700">
              {s.nextBadge.label}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2">
      {icon}
      <div>
        <div className="text-sm font-bold leading-none text-ink-800">
          {value}
        </div>
        <div className="text-xs text-ink-400">{label}</div>
      </div>
    </div>
  );
}
