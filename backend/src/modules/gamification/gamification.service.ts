import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LearnerStats } from './learner-stats.entity';

const XP_PER_LESSON = 50;
const XP_PER_BLOCK = 10;

export interface BadgeDef {
  code: string;
  label: string;
  description: string;
  icon: string;
}

export const BADGES: BadgeDef[] = [
  {
    code: 'first_lesson',
    label: 'Primer paso',
    description: 'Completaste tu primera lección',
    icon: 'sparkles',
  },
  {
    code: 'streak_3',
    label: 'Constante',
    description: '3 días seguidos aprendiendo',
    icon: 'flame',
  },
  {
    code: 'streak_7',
    label: 'Imparable',
    description: '7 días seguidos aprendiendo',
    icon: 'flame',
  },
  {
    code: 'lessons_10',
    label: 'Dedicado',
    description: 'Completaste 10 lecciones',
    icon: 'award',
  },
  {
    code: 'xp_500',
    label: 'Experto en formación',
    description: 'Alcanzaste 500 XP',
    icon: 'star',
  },
];

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  const da = new Date(a + 'T00:00:00Z').getTime();
  const db = new Date(b + 'T00:00:00Z').getTime();
  return Math.round((db - da) / 86400000);
}

@Injectable()
export class GamificationService {
  constructor(
    @InjectRepository(LearnerStats)
    private readonly stats: Repository<LearnerStats>,
  ) {}

  async get(userId: string): Promise<LearnerStats> {
    let s = await this.stats.findOne({ where: { userId } });
    if (!s) {
      s = this.stats.create({
        userId,
        xp: 0,
        streakDays: 0,
        lastActiveDate: null,
        lessonsCompleted: 0,
        badges: [],
      });
      await this.stats.save(s);
    }
    return s;
  }

  async summary(userId: string) {
    const s = await this.get(userId);
    const nextBadge = BADGES.find((b) => !s.badges.includes(b.code));
    return {
      xp: s.xp,
      streakDays: s.streakDays,
      lessonsCompleted: s.lessonsCompleted,
      badges: s.badges.map((code) => BADGES.find((b) => b.code === code)).filter(Boolean),
      allBadges: BADGES,
      nextBadge: nextBadge || null,
      level: Math.floor(s.xp / 200) + 1,
      xpIntoLevel: s.xp % 200,
      xpForLevel: 200,
    };
  }

  /** Called when a block is completed. Awards XP + updates streak. */
  async onBlockComplete(userId: string) {
    const s = await this.get(userId);
    s.xp += XP_PER_BLOCK;
    this.touchStreak(s);
    const newBadges = this.evaluateBadges(s);
    await this.stats.save(s);
    return { awarded: XP_PER_BLOCK, newBadges };
  }

  /** Called when a whole module/lesson completes. Bigger XP + badge checks. */
  async onLessonComplete(userId: string) {
    const s = await this.get(userId);
    s.xp += XP_PER_LESSON;
    s.lessonsCompleted += 1;
    this.touchStreak(s);
    const newBadges = this.evaluateBadges(s);
    await this.stats.save(s);
    return {
      awarded: XP_PER_LESSON,
      newBadges,
      xp: s.xp,
      streakDays: s.streakDays,
      lessonsCompleted: s.lessonsCompleted,
    };
  }

  private touchStreak(s: LearnerStats) {
    const today = todayStr();
    if (s.lastActiveDate === today) return; // already counted today
    if (s.lastActiveDate) {
      const gap = daysBetween(s.lastActiveDate, today);
      if (gap === 1) s.streakDays += 1;
      else if (gap > 1) s.streakDays = 1; // streak broken → restart
    } else {
      s.streakDays = 1;
    }
    s.lastActiveDate = today;
  }

  private evaluateBadges(s: LearnerStats): BadgeDef[] {
    const earned: BadgeDef[] = [];
    const award = (code: string) => {
      if (!s.badges.includes(code)) {
        s.badges = [...s.badges, code];
        const def = BADGES.find((b) => b.code === code);
        if (def) earned.push(def);
      }
    };
    if (s.lessonsCompleted >= 1) award('first_lesson');
    if (s.lessonsCompleted >= 10) award('lessons_10');
    if (s.streakDays >= 3) award('streak_3');
    if (s.streakDays >= 7) award('streak_7');
    if (s.xp >= 500) award('xp_500');
    return earned;
  }
}
