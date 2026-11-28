"use client";

import { useEffect, useState } from "react";
import { Sparkles, Flame, Award, Star, X } from "lucide-react";

export interface EarnedBadge {
  code: string;
  label: string;
  description: string;
  icon: string;
}

interface CelebrationProps {
  xpAwarded: number;
  newBadges: EarnedBadge[];
  streakDays?: number;
  onClose: () => void;
}

const ICONS: Record<string, typeof Sparkles> = {
  sparkles: Sparkles,
  flame: Flame,
  award: Award,
  star: Star,
};

function Confetti() {
  // Lightweight CSS confetti — 40 pieces, randomized.
  const pieces = Array.from({ length: 40 });
  const colors = ["#f59e0b", "#10b981", "#3b82f6", "#ef4444", "#8b5cf6"];
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden z-[90]">
      {pieces.map((_, i) => {
        const left = Math.random() * 100;
        const delay = Math.random() * 0.6;
        const dur = 1.8 + Math.random() * 1.4;
        const color = colors[i % colors.length];
        const size = 6 + Math.random() * 8;
        return (
          <span
            key={i}
            style={{
              position: "absolute",
              left: `${left}%`,
              top: "-5%",
              width: size,
              height: size * 0.6,
              background: color,
              borderRadius: 2,
              animation: `confetti-fall ${dur}s linear ${delay}s forwards`,
              transform: `rotate(${Math.random() * 360}deg)`,
            }}
          />
        );
      })}
      <style>{`
        @keyframes confetti-fall {
          to { transform: translateY(110vh) rotate(720deg); opacity: 0.8; }
        }
      `}</style>
    </div>
  );
}

export function Celebration({
  xpAwarded,
  newBadges,
  streakDays,
  onClose,
}: CelebrationProps) {
  const [show, setShow] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {}, 100);
    return () => clearTimeout(t);
  }, []);

  if (!show) return null;

  const close = () => {
    setShow(false);
    onClose();
  };

  return (
    <>
      <Confetti />
      <div className="fixed inset-0 z-[91] grid place-items-center bg-black/40 p-4">
        <div className="relative w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
          <button
            onClick={close}
            className="absolute right-3 top-3 rounded-lg p-1.5 text-ink-400 hover:bg-ink-50"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="mx-auto mb-3 grid h-16 w-16 place-items-center rounded-full bg-emerald-100">
            <Sparkles className="h-8 w-8 text-emerald-600" />
          </div>
          <h3 className="text-xl font-bold text-ink-900">¡Lección completada!</h3>

          <div className="my-4 inline-flex items-center gap-2 rounded-full bg-amber-50 px-4 py-2">
            <Star className="h-5 w-5 text-amber-500" />
            <span className="font-semibold text-amber-700">
              +{xpAwarded} XP
            </span>
          </div>

          {typeof streakDays === "number" && streakDays > 1 && (
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-orange-50 px-4 py-2 ml-2">
              <Flame className="h-5 w-5 text-orange-500" />
              <span className="font-semibold text-orange-700">
                Racha de {streakDays} días
              </span>
            </div>
          )}

          {newBadges.length > 0 && (
            <div className="mt-4 border-t border-ink-100 pt-4">
              <p className="mb-3 text-sm font-medium text-ink-500">
                ¡Nuevas insignias!
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {newBadges.map((b) => {
                  const Icon = ICONS[b.icon] || Award;
                  return (
                    <div key={b.code} className="flex flex-col items-center w-24">
                      <div className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-lg">
                        <Icon className="h-7 w-7" />
                      </div>
                      <span className="mt-1 text-xs font-semibold text-ink-700">
                        {b.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            onClick={close}
            className="mt-6 w-full rounded-xl bg-brand-600 py-3 font-medium text-white hover:bg-brand-700"
          >
            Continuar
          </button>
        </div>
      </div>
    </>
  );
}
