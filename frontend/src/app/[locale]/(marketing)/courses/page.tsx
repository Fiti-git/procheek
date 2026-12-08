"use client";

import { useEffect, useMemo, useState } from "react";
import { ShieldAlert, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import CourseCard from "@/components/CourseCard";
import CourseFilters, {
  emptyFilterState,
  type CourseFilterState,
  type DurationKey,
} from "@/components/CourseFilters";
import {
  fetchCourses,
  type Course,
  type Industry,
} from "@/lib/course-types";

const industryOrder: Industry[] = [
  "construccion",
  "quimica",
  "metalmecanica",
  "mineria",
  "general",
];

type SortKey = "relevance" | "priceAsc" | "priceDesc" | "duration";
type TabKey = "todos" | "basicos" | "compl";

function inDurationBucket(hours: number, bucket: DurationKey | null): boolean {
  if (!bucket) return true;
  switch (bucket) {
    case "lt2":
      return hours < 2;
    case "2-4":
      return hours >= 2 && hours <= 4;
    case "4-8":
      return hours > 4 && hours <= 8;
    case "gt8":
      return hours > 8;
    default:
      return true;
  }
}

export default function CoursesPage() {
  const t = useTranslations("Courses");
  const [items, setItems] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<CourseFilterState>(emptyFilterState);
  const [sort, setSort] = useState<SortKey>("relevance");
  const [tab, setTab] = useState<TabKey>("todos");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const rows = await fetchCourses();
        // Public catalog: only published/active courses.
        const visible = rows.filter((c) => c.isActive !== false);
        if (!cancelled) setItems(visible);
      } catch (err) {
        if (!cancelled) {
          setError(
            (err as Error).message ||
              "No pudimos cargar el catálogo. Intenta de nuevo.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Apply tab + sidebar filters.
  const filtered = useMemo(() => {
    return items.filter((c) => {
      // Tab (level) filter.
      if (tab === "basicos" && c.tier !== "basico") return false;
      if (tab === "compl" && c.tier !== "complementario") return false;

      // Sidebar tier checkboxes.
      if (filters.tiers.length > 0 && !filters.tiers.includes(c.tier))
        return false;

      // Industry checkboxes.
      if (
        filters.industries.length > 0 &&
        !filters.industries.includes(c.industry)
      )
        return false;

      // Price ceiling (free courses always pass).
      if (c.price > filters.price) return false;

      // Duration bucket.
      if (!inDurationBucket(c.hours, filters.duration)) return false;

      return true;
    });
  }, [items, tab, filters]);

  const sortCourses = (list: Course[]): Course[] => {
    const copy = [...list];
    switch (sort) {
      case "priceAsc":
        return copy.sort((a, b) => a.price - b.price);
      case "priceDesc":
        return copy.sort((a, b) => b.price - a.price);
      case "duration":
        return copy.sort((a, b) => a.hours - b.hours);
      case "relevance":
      default:
        return copy.sort((a, b) => {
          if (a.tier === b.tier) return a.code.localeCompare(b.code);
          return a.tier === "basico" ? -1 : 1;
        });
    }
  };

  const grouped = industryOrder
    .map((industry) => {
      const subset = sortCourses(
        filtered.filter((c) => c.industry === industry),
      );
      return { industry, items: subset };
    })
    .filter((g) => g.items.length > 0);

  const clearAll = () => {
    setFilters(emptyFilterState);
    setTab("todos");
    setSort("relevance");
  };

  const industryLabel = (i: Industry) =>
    ({
      construccion: t("industryConstruccion"),
      quimica: t("industryQuimica"),
      metalmecanica: t("industryMetalmecanica"),
      mineria: t("industryMineria"),
      general: t("industryGeneral"),
    })[i];

  const industryDesc = (i: Industry) =>
    ({
      construccion: t("industryConstruccionDesc"),
      quimica: t("industryQuimicaDesc"),
      metalmecanica: t("industryMetalmecanicaDesc"),
      mineria: t("industryMineriaDesc"),
      general: t("industryGeneralDesc"),
    })[i];

  const tabs: { key: TabKey; label: string }[] = [
    { key: "todos", label: t("tabAll") },
    { key: "basicos", label: t("tabBasic") },
    { key: "compl", label: t("tabComplementary") },
  ];

  return (
    <div className="bg-canvas min-h-screen">
      {/* NAVY HERO BAND */}
      <section className="bg-gradient-to-br from-navy-900 via-navy-900 to-[#0A1628] text-white">
        <div className="container-page py-14 md:py-20">
          <div className="max-w-3xl">
            <p className="text-[11px] md:text-xs font-semibold uppercase tracking-[0.18em] text-[#FBB601] mb-3">
              {t("kicker")}
            </p>
            <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-semibold text-white tracking-tight leading-[1.08] [hyphens:none] break-words">
              {t("title")}
            </h1>
            <p className="mt-4 text-lg text-white/80 leading-relaxed">
              {t("subtitle")}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#FBB601]/15 border border-[#FBB601]/40 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-[#FBB601]">
                STPS · NOM
              </span>
              <span className="text-xs text-white/60">
                DC-3 · {t("showing", { count: filtered.length })}
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="container-page py-12 md:py-16">
        <div className="mb-6 flex flex-wrap gap-2">
          {tabs.map((tb) => (
            <button
              key={tb.key}
              onClick={() => setTab(tb.key)}
              className={
                tab === tb.key
                  ? "px-4 h-9 rounded-full font-medium text-sm bg-ink-900 text-white"
                  : "px-4 h-9 rounded-full font-medium text-sm bg-white border border-line text-ink-700 hover:border-line-strong"
              }
            >
              {tb.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col lg:flex-row gap-8">
          <CourseFilters
            industries={Array.from(new Set(items.map((c) => c.industry)))}
            value={filters}
            onChange={setFilters}
            onClear={clearAll}
          />
          <div className="flex-1">
            <div className="mb-4 flex items-center justify-between text-sm">
              <span className="text-ink-500">
                {t("showing", { count: filtered.length })}
              </span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink-800 focus:outline-none focus:border-ink"
              >
                <option value="relevance">{t("sortRelevance")}</option>
                <option value="priceAsc">{t("sortPriceAsc")}</option>
                <option value="priceDesc">{t("sortPriceDesc")}</option>
                <option value="duration">{t("sortDuration")}</option>
              </select>
            </div>

            {loading ? (
              <div className="bg-white border border-line rounded-xl p-12 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin text-ink-400 mb-3" />
                <p className="text-sm text-ink-500">Cargando catálogo…</p>
              </div>
            ) : error ? (
              <div className="bg-white border border-danger rounded-xl p-10 text-center">
                <div className="mx-auto h-12 w-12 rounded-full border border-danger flex items-center justify-center text-danger mb-4">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <h3 className="font-display text-xl font-semibold text-ink-900 tracking-tight">
                  No pudimos cargar el catálogo.
                </h3>
                <p className="mt-2 text-sm text-ink-700">{error}</p>
              </div>
            ) : grouped.length === 0 ? (
              <div className="bg-white border border-line rounded-xl p-12 text-center">
                <div className="mx-auto h-12 w-12 rounded-full border border-line flex items-center justify-center text-ink-400 mb-4">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <h3 className="font-display text-xl font-semibold text-ink-900 tracking-tight">
                  {t("noResults")}
                </h3>
                <p className="mt-2 text-sm text-ink-700">{t("noResultsHint")}</p>
                <button onClick={clearAll} className="btn-ghost mt-4">
                  {t("clearFilters")}
                </button>
              </div>
            ) : (
              <div className="space-y-12">
                {grouped.map(({ industry, items: subset }) => (
                  <section key={industry}>
                    <div className="mb-5 pb-4 border-b border-line">
                      <h2 className="font-display text-2xl md:text-3xl font-semibold text-ink-900 tracking-tight leading-tight">
                        {industryLabel(industry)}
                      </h2>
                      <p className="mt-1 text-sm text-ink-500">
                        {industryDesc(industry)} ·{" "}
                        {t("coursesCount", { count: subset.length })}
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-6">
                      {subset.map((c) => (
                        <CourseCard key={c.id} course={c} />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
