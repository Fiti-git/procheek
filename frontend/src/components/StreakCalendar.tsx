"use client";

import { useEffect, useState } from "react";
import { Flame, Target, Check } from "lucide-react";
import { apiGet } from "@/lib/api";
import { cn } from "@/lib/cn";

interface Calendar {
  startDate: string;
  endDate: string;
  days: Record<string, number>;
  activeDays: number;
  streakDays: number;
  dailyGoal: { target: number; progress: number; met: boolean };
}

function dateStr(d: Date) {
  return d.toISOString().slice(0, 10);
}

/**
 * A compact study-streak calendar (contribution-grid style) plus today's
 * daily goal. Builds habit, which is the biggest driver of completion.
 */
export function StreakCalendar() {
  const [cal, setCal] = useState<Calendar | null>(null);

  useEffect(() => {
    apiGet<Calendar>("/gamification/calendar")
      .then(setCal)
      .catch(() => {});
  }, []);

  if (!cal) return null;

  // Build a grid of the last 10 weeks (70 days), columns = weeks.
  const end = new Date(cal.endDate + "T00:00:00");
  const cells: { date: string; count: number }[] = [];
  for (let i = 69; i >= 0; i--) {
    const d = new Date(end.getTime() - i * 86400000);
    const ds = dateStr(d);
    cells.push({ date: ds, count: cal.days[ds] ?? 0 });
  }
  // Group into weeks of 7 (columns).
  const weeks: { date: string; count: number }[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  const shade = (count: number) => {
    if (count === 0) return "bg-ink-100";
    if (count === 1) return "bg-brand-200";
    if (count <= 3) return "bg-brand-400";
    return "bg-brand-600";
  };

  const goalPct = Math.round(
    (cal.dailyGoal.progress / cal.dailyGoal.target) * 100,
  );

  return (
    <div className="mb-6 rounded-2xl border border-ink-100 bg-white p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Flame className="h-5 w-5 text-orange-500" />
          <span className="text-sm font-semibold text-ink-900">
            Racha de estudio
          </span>
          <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">
            {cal.streakDays} {cal.streakDays === 1 ? "día" : "días"}
          </span>
        </div>

        {/* Daily goal */}
        <div className="flex items-center gap-2">
          {cal.dailyGoal.met ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" /> Meta de hoy cumplida
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 text-xs text-ink-600">
              <Target className="h-4 w-4 text-brand-500" />
              Meta de hoy: {cal.dailyGoal.progress}/{cal.dailyGoal.target}
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-ink-100">
                <span
                  className="block h-full rounded-full bg-brand-500"
                  style={{ width: `${goalPct}%` }}
                />
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Contribution grid */}
      <div className="flex gap-1 overflow-x-auto pb-1">
        {weeks.map((week, wi) => (
          <div key={wi} className="flex flex-col gap-1">
            {week.map((cell) => (
              <div
                key={cell.date}
                title={`${cell.date}: ${cell.count} actividad(es)`}
                className={cn("h-3 w-3 rounded-sm", shade(cell.count))}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-ink-400">
        <span>{cal.activeDays} días activos en 10 semanas</span>
        <span className="flex items-center gap-1">
          Menos
          <span className="h-2.5 w-2.5 rounded-sm bg-ink-100" />
          <span className="h-2.5 w-2.5 rounded-sm bg-brand-200" />
          <span className="h-2.5 w-2.5 rounded-sm bg-brand-400" />
          <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" />
          Más
        </span>
      </div>
    </div>
  );
}
