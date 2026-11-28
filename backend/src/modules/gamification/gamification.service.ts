import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { LearnerStats } from './learner-stats.entity';
import { LearnerActivity } from './learner-activity.entity';

const XP_PER_LESSON = 50;
const XP_PER_BLOCK = 10;
const DAILY_GOAL_ACTIONS = 3; // actions that count as "goal met" for the day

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
    @InjectRepository(LearnerActivity)
    private readonly activity: Repository<LearnerActivity>,
  ) {}

  /** Records (or increments) today's activity row for the streak calendar. */
  private async recordActivity(userId: string) {
    const day = todayStr();
    const existing = await this.activity.findOne({ where: { userId, day } });
    if (existing) {
      existing.actions += 1;
      await this.activity.save(existing);
    } else {
      await this.activity.save(
        this.activity.create({ userId, day, actions: 1 }),
      );
    }
  }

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

  /**
   * Study-streak calendar: a map of day -> actions for the last `days` days,
   * plus today's daily-goal status.
   */
  async calendar(userId: string, days = 70) {
    const end = new Date();
    const start = new Date(end.getTime() - (days - 1) * 86400000);
    const startStr = start.toISOString().slice(0, 10);
    const endStr = end.toISOString().slice(0, 10);
    const rows = await this.activity.find({
      where: { userId, day: Between(startStr, endStr) },
    });
    const byDay: Record<string, number> = {};
    for (const r of rows) byDay[r.day] = r.actions;

    const today = todayStr();
    const todayActions = byDay[today] ?? 0;
    const s = await this.get(userId);

    return {
      startDate: startStr,
      endDate: endStr,
      days: byDay,
      activeDays: rows.length,
      streakDays: s.streakDays,
      dailyGoal: {
        target: DAILY_GOAL_ACTIONS,
        progress: Math.min(todayActions, DAILY_GOAL_ACTIONS),
        met: todayActions >= DAILY_GOAL_ACTIONS,
      },
    };
  }

  /** Called when a block is completed. Awards XP + updates streak. */
  async onBlockComplete(userId: string) {
    const s = await this.get(userId);
    s.xp += XP_PER_BLOCK;
    this.touchStreak(s);
    const newBadges = this.evaluateBadges(s);
    await this.stats.save(s);
    await this.recordActivity(userId);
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
    await this.recordActivity(userId);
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
