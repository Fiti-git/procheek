"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Award, ArrowRight, PartyPopper } from "lucide-react";
import { apiGet } from "@/lib/api";

interface Item {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  totalLessons: number;
  doneLessons: number;
  remainingLessons: number;
  pct: number;
  earned: boolean;
}

interface Progress {
  earnedCount: number;
  closest: Item | null;
  items: Item[];
}

/**
 * "You're N lessons from your DC-3" — a progress ring toward the student's
 * closest certificate. Makes the goal feel reachable.
 */
export function CertificateCountdown() {
  const [data, setData] = useState<Progress | null>(null);

  useEffect(() => {
    apiGet<Progress>("/study-plan/certificate-progress")
      .then(setData)
      .catch(() => {});
  }, []);

  if (!data || !data.closest) return null;
  const c = data.closest;
  const circumference = 2 * Math.PI * 30;
  const dash = (c.pct / 100) * circumference;

  const line =
    c.remainingLessons === 0
      ? "¡Solo falta aprobar el examen!"
      : c.remainingLessons === 1
      ? "¡Estás a 1 lección de tu certificado!"
      : `Estás a ${c.remainingLessons} lecciones de tu certificado.`;

  return (
    <div className="mb-6 flex items-center gap-4 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white p-4 md:p-5">
      {/* Ring */}
      <div className="relative grid h-20 w-20 shrink-0 place-items-center">
        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 72 72">
          <circle
            cx="36"
            cy="36"
            r="30"
            fill="none"
            stroke="#fde68a"
            strokeWidth="6"
          />
          <circle
            cx="36"
            cy="36"
            r="30"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference}`}
          />
        </svg>
        <Award className="h-8 w-8 text-amber-600" />
      </div>

      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium uppercase tracking-wide text-amber-700">
          Camino a tu certificado DC-3
        </div>
        <div className="truncate text-sm font-semibold text-ink-900">
          {line}
        </div>
        <div className="text-xs text-ink-500">
          {c.courseCode || c.courseTitle} · {c.doneLessons}/{c.totalLessons}{" "}
          lecciones · {c.pct}%
        </div>
      </div>

      <Link
        href={`/dashboard/courses/${c.courseId}`}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600"
      >
        Avanzar <ArrowRight className="h-4 w-4" />
      </Link>

      {data.earnedCount > 0 && (
        <span className="hidden shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 lg:inline-flex">
          <PartyPopper className="h-3.5 w-3.5" /> {data.earnedCount} obtenido
          {data.earnedCount === 1 ? "" : "s"}
        </span>
      )}
    </div>
  );
}
