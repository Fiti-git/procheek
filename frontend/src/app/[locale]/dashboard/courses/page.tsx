"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, CheckCircle2, PlayCircle, Loader2 } from "lucide-react";
import { fetchCourses, type Course } from "@/lib/course-types";
import { cn } from "@/lib/cn";
import { imageForCourse } from "@/lib/images";
import { CourseImage } from "@/components/CourseImage";
import { apiGet, apiPost } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import { RoleGate } from "@/components/RoleGate";
import { LearnerStatsBar } from "@/components/LearnerStatsBar";
import { ResumeBanner } from "@/components/ResumeBanner";
import { NudgeBanner } from "@/components/NudgeBanner";
import { StreakCalendar } from "@/components/StreakCalendar";
import { CertificateCountdown } from "@/components/CertificateCountdown";

type EnrollmentRow = {
  id: string;
  courseId?: string;
  courseCode?: string;
  courseTitle?: string;
  /** Canonical, per-user percentage from GET /enrollments/me. */
  progressPct?: number;
  /** Legacy alias the backend also emits; same value as progressPct. */
  progress?: number;
  modulesCompleted?: number;
  totalModules?: number;
  isCompleted?: boolean;
  status?: string;
};

/**
 * Progress shown here comes from the backend ONLY.
 *
 * It used to be `Math.max(localStorage[`procheck_progress_${courseId}`],
 * backend)`. That key is scoped to the course, not to the signed-in user, so
 * on a shared browser one user's locally-cached module list was rendered as
 * the next user's progress — a cross-user data leak that showed a brand-new
 * learner "Completado 100% · Aprobado" with a "Ver certificado" link
 * (BUG-031), and disagreed with every backend-driven screen (BUG-018).
 * The server already scopes progress per enrollment, so it is the only
 * source of truth here.
 */
function progressOf(e: EnrollmentRow): number {
  const pct = typeof e.progressPct === "number" ? e.progressPct : e.progress;
  if (typeof pct !== "number" || Number.isNaN(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function isCourseDone(e: EnrollmentRow): boolean {
  if (typeof e.isCompleted === "boolean") return e.isCompleted;
  return e.status === "completed" || progressOf(e) >= 100;
}

function MyCoursesPageInner() {
  const [tab, setTab] = useState<"mis" | "disponibles">("mis");
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [catalog, setCatalog] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [enrolledCourseIds, setEnrolledCourseIds] = useState<Set<string>>(
    new Set(),
  );
  const { toast } = useToast();
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        // Fetch enrollments + catalog in parallel so the "disponibles" tab
        // has real data regardless of which tab the user lands on first.
        const [enrRes, catalogRes] = await Promise.all([
          apiGet<EnrollmentRow[] | { data: EnrollmentRow[] }>("/enrollments/me")
            .catch(() => [] as EnrollmentRow[]),
          fetchCourses().catch(() => [] as Course[]),
        ]);
        if (cancelled) return;
        const list = Array.isArray(enrRes)
          ? enrRes
          : Array.isArray((enrRes as { data?: EnrollmentRow[] }).data)
          ? (enrRes as { data: EnrollmentRow[] }).data
          : [];
        setEnrollments(list);
        setEnrolledCourseIds(
          new Set(list.map((e) => e.courseId || "").filter(Boolean)),
        );
        setCatalog(catalogRes.filter((c) => c.isActive !== false));
      } catch (err) {
        if (!cancelled) {
          setLoadError((err as Error).message || "No pudimos cargar los cursos.");
          setEnrollments([]);
          setEnrolledCourseIds(new Set());
          setCatalog([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const [enrolling, setEnrolling] = useState<string | null>(null);

  // Both the free "Enrolarme gratis" and the paid "Comprar" paths enroll the
  // student instantly inside the dashboard (demo mode: no real charge, no
  // bounce to the public marketing page).
  const purchaseCourse = async (course: Course, redirect = true) => {
    setEnrolling(course.id);
    try {
      await apiPost("/enrollments", { courseId: course.id });
      setEnrolledCourseIds((prev) => new Set(prev).add(course.id));
      toast({
        title: course.tier === "basico" ? "Inscripción exitosa" : "Compra confirmada",
        description: course.title,
        variant: "success",
      });
      if (redirect) router.push(`/dashboard/courses/${course.id}`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "No se pudo completar la inscripción";
      toast({
        title: "Error",
        description: msg,
        variant: "error",
      });
    } finally {
      setEnrolling(null);
    }
  };

  const mineList =
    enrollments.length > 0
      ? enrollments.map((e) => {
          const course =
            catalog.find((c) => c.id === e.courseId) ||
            catalog.find((c) => c.code === e.courseCode);
          return { enrollment: e, course };
        })
      : [];

  const available = catalog.filter((c) => !enrolledCourseIds.has(c.id));

  return (
    <div className="max-w-6xl mx-auto">
      <div className="mb-6">
        <p className="kicker mb-2">Mi capacitación</p>
        <h1 className="font-display text-3xl md:text-4xl font-semibold text-ink-900 tracking-tight">
          Mis cursos.
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Consulta tu avance y descarga certificados DC-3.
        </p>
      </div>

      <NudgeBanner />

      <LearnerStatsBar />

      <CertificateCountdown />

      <StreakCalendar />

      <ResumeBanner />

      <div className="inline-flex rounded-lg border border-line p-1 mb-6 bg-white">
        {(
          [
            { key: "mis", label: "Mis cursos" },
            { key: "disponibles", label: "Cursos disponibles" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "px-4 h-9 rounded-md text-sm font-medium transition-colors",
              tab === t.key
                ? "bg-ink-900 text-white"
                : "text-ink-700 hover:bg-canvas-2",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "mis" ? (
        loading ? (
          <div className="bg-white border border-line rounded-xl p-10 text-center">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-ink-400 mb-2" />
            <p className="text-sm text-ink-500">Cargando tus cursos…</p>
          </div>
        ) : loadError ? (
          <div className="bg-white border border-danger rounded-xl p-10 text-center text-sm text-danger">
            {loadError}
          </div>
        ) : mineList.length === 0 ? (
          <div className="bg-white border border-line rounded-xl p-10 text-center">
            <p className="kicker mb-2">Sin inscripciones</p>
            <h3 className="font-display text-xl font-semibold text-ink-900 tracking-tight">
              Aún no tienes cursos.
            </h3>
            <p className="mt-2 text-sm text-ink-700">
              Explora el catálogo y comienza tu certificación STPS.
            </p>
            <button
              onClick={() => setTab("disponibles")}
              className="btn-primary mt-5"
            >
              Ver cursos disponibles
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {mineList.map(({ enrollment, course }) => {
              if (!course) return null;
              const progress = progressOf(enrollment);
              const isDone = isCourseDone(enrollment);
              return (
                <Link
                  key={enrollment.id || course.id}
                  // Link by COURSE id, never the enrollment id. The player page
                  // resolves its `id` param against /courses/:id first, so an
                  // enrollment id made every course open fire two doomed
                  // requests (/courses/{enrollmentId} and
                  // /courses/code/{enrollmentId}, both 404) before falling back
                  // to /enrollments/me — BUG-032.
                  href={`/dashboard/courses/${course.id}`}
                  className="bg-white border border-line rounded-xl overflow-hidden hover:border-line-strong transition-colors"
                >
                  <div className="relative aspect-video overflow-hidden bg-ink-100">
                    <CourseImage
                      src={course.imageUrl || imageForCourse(course.code)}
                      code={course.code}
                      alt={course.title}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      className="object-cover"
                      quality={90}
                    />
                    <span className="absolute top-3 left-3 inline-flex items-center bg-white text-ink-900 border border-line rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold uppercase">
                      {course.code}
                    </span>
                    {isDone && (
                      <span className="absolute top-3 right-3 badge-status-success">
                        <CheckCircle2 className="h-3 w-3" /> Completado
                      </span>
                    )}
                  </div>
                  <div className="p-4">
                    <h3 className="font-display text-base font-semibold text-ink-900 tracking-tight line-clamp-2 mb-2">
                      {course.title}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-ink-500 mb-4">
                      <Clock className="h-3.5 w-3.5" /> {course.hours} h
                    </div>
                    <div className="space-y-2">
                      <div className="h-1.5 bg-canvas-2 rounded-full overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            isDone ? "bg-success" : "bg-coral-500",
                          )}
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                      <div className="text-xs text-ink-500">
                        Progreso {progress}% ·{" "}
                        {isDone
                          ? "Aprobado"
                          : progress === 0
                          ? "Sin comenzar"
                          : "En curso"}
                        {typeof enrollment.totalModules === "number" &&
                          enrollment.totalModules > 0 &&
                          !isDone && (
                            <>
                              {" · "}
                              Módulo{" "}
                              {Math.min(
                                (enrollment.modulesCompleted ?? 0) + 1,
                                enrollment.totalModules,
                              )}{" "}
                              de {enrollment.totalModules}
                            </>
                          )}
                      </div>
                      <div className="pt-2 inline-flex items-center gap-2 text-sm font-medium text-coral-600">
                        <PlayCircle className="h-4 w-4" />
                        {isDone
                          ? "Ver certificado"
                          : progress === 0
                          ? "Comenzar"
                          : "Continuar"}
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )
      ) : loading ? (
        <div className="bg-white border border-line rounded-xl p-10 text-center">
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-ink-400 mb-2" />
          <p className="text-sm text-ink-500">Cargando catálogo…</p>
        </div>
      ) : loadError ? (
        <div className="bg-white border border-danger rounded-xl p-10 text-center text-sm text-danger">
          {loadError}
        </div>
      ) : available.length === 0 ? (
        <div className="bg-white border border-line rounded-xl p-10 text-center">
          <p className="kicker mb-2">Sin cursos disponibles</p>
          <h3 className="font-display text-xl font-semibold text-ink-900 tracking-tight">
            Ya estás inscrito en todo el catálogo.
          </h3>
          <p className="mt-2 text-sm text-ink-700">
            Vuelve pronto para nuevos cursos NOM.
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {available.map((c) => (
            <div
              key={c.id}
              className="bg-white border border-line rounded-xl overflow-hidden"
            >
              <div className="relative aspect-video overflow-hidden bg-ink-100 block img-vivid">
                <CourseImage
                  src={c.imageUrl || imageForCourse(c.code)}
                  code={c.code}
                  alt={c.title}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  className="object-cover"
                  quality={90}
                />
                <span className="absolute top-3 left-3 inline-flex items-center bg-white text-ink-900 border border-line rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold uppercase">
                  {c.code}
                </span>
              </div>
              <div className="p-4">
                <h3 className="font-display text-base font-semibold text-ink-900 tracking-tight line-clamp-2 mb-2">
                  {c.title}
                </h3>
                <div className="flex items-center gap-2 text-xs text-ink-500 mb-4">
                  <Clock className="h-3.5 w-3.5" /> {c.hours} h
                </div>
                <div className="flex items-center justify-between pt-2">
                  <span className="font-display text-xl font-semibold text-ink-900">
                    ${c.price.toLocaleString("es-MX")}
                  </span>
                  <button
                    className="btn-primary text-xs py-2 px-3 inline-flex items-center gap-1.5 disabled:opacity-60"
                    onClick={() => purchaseCourse(c)}
                    disabled={enrolling === c.id}
                  >
                    {enrolling === c.id && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {c.tier === "basico" ? "Enrolarme gratis" : "Comprar"}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function MyCoursesPage() {
  return (
    <RoleGate allow={["principal_admin","client","client_admin","subcontractor","employee"]}>
      <MyCoursesPageInner />
    </RoleGate>
  );
}
