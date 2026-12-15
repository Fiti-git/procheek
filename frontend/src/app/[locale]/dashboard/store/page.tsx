"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Clock, CheckCircle2, PlayCircle, Loader2, ShoppingBag } from "lucide-react";
import { fetchCourses, type Course } from "@/lib/course-types";
import { imageForCourse } from "@/lib/images";
import { CourseImage } from "@/components/CourseImage";
import { apiGet, apiPost } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import { RoleGate } from "@/components/RoleGate";

type EnrollmentRow = {
  id: string;
  courseId?: string;
  courseCode?: string;
};

function StorePageInner() {
  const [catalog, setCatalog] = useState<Course[]>([]);
  const [enrolledCourseIds, setEnrolledCourseIds] = useState<Set<string>>(
    new Set(),
  );
  const [enrollmentIdByCourse, setEnrollmentIdByCourse] = useState<
    Map<string, string>
  >(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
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
        const ids = new Set<string>();
        const map = new Map<string, string>();
        list.forEach((e) => {
          if (e.courseId) {
            ids.add(e.courseId);
            map.set(e.courseId, e.id);
          }
        });
        setEnrolledCourseIds(ids);
        setEnrollmentIdByCourse(map);
        setCatalog(catalogRes.filter((c) => c.isActive !== false));
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            (err as Error).message || "No pudimos cargar el catálogo.",
          );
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

  // Demo mode: enroll instantly, no real charge, no redirect. The card flips
  // to the "owned" state in place so the student sees their new course.
  const buy = async (course: Course) => {
    setEnrolling(course.id);
    try {
      const res = await apiPost<{ id?: string }>("/enrollments", {
        courseId: course.id,
      });
      setEnrolledCourseIds((prev) => new Set(prev).add(course.id));
      if (res?.id) {
        setEnrollmentIdByCourse((prev) =>
          new Map(prev).set(course.id, res.id as string),
        );
      }
      toast({
        title: course.tier === "basico" ? "Inscripción exitosa" : "Compra confirmada",
        description: course.title,
        variant: "success",
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo completar la inscripción";
      toast({ title: "Error", description: msg, variant: "error" });
    } finally {
      setEnrolling(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto">
      <div className="mb-6">
        <p className="kicker mb-2">Tienda</p>
        <h1 className="font-display text-3xl md:text-4xl font-semibold text-ink-900 tracking-tight">
          Catálogo de cursos.
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Inscríbete en los cursos STPS que necesitas. Los cursos que ya tienes
          aparecen marcados como adquiridos.
        </p>
      </div>

      {loading ? (
        <div className="bg-white border border-line rounded-xl p-10 text-center">
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-ink-400 mb-2" />
          <p className="text-sm text-ink-500">Cargando catálogo…</p>
        </div>
      ) : loadError ? (
        <div className="bg-white border border-danger rounded-xl p-10 text-center text-sm text-danger">
          {loadError}
        </div>
      ) : catalog.length === 0 ? (
        <div className="bg-white border border-line rounded-xl p-10 text-center">
          <p className="kicker mb-2">Sin cursos</p>
          <h3 className="font-display text-xl font-semibold text-ink-900 tracking-tight">
            No hay cursos disponibles.
          </h3>
          <p className="mt-2 text-sm text-ink-700">
            Vuelve pronto para nuevos cursos NOM.
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {catalog.map((c) => {
            const owned = enrolledCourseIds.has(c.id);
            const enrollmentId = enrollmentIdByCourse.get(c.id) || c.id;
            return (
              <div
                key={c.id}
                className="bg-white border border-line rounded-xl overflow-hidden flex flex-col"
              >
                <div className="relative aspect-video overflow-hidden bg-ink-100 img-vivid">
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
                  {owned && (
                    <span className="absolute top-3 right-3 badge-status-success">
                      <CheckCircle2 className="h-3 w-3" /> Adquirido
                    </span>
                  )}
                </div>
                <div className="p-4 flex flex-col flex-1">
                  <h3 className="font-display text-base font-semibold text-ink-900 tracking-tight line-clamp-2 mb-2">
                    {c.title}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-ink-500 mb-4">
                    <Clock className="h-3.5 w-3.5" /> {c.hours} h
                  </div>
                  <div className="mt-auto flex items-center justify-between pt-2">
                    <span className="font-display text-xl font-semibold text-ink-900">
                      {c.tier === "basico"
                        ? "Gratis"
                        : `$${c.price.toLocaleString("es-MX")}`}
                    </span>
                    {owned ? (
                      <Link
                        href={`/dashboard/courses/${enrollmentId}`}
                        className="btn-secondary text-xs py-2 px-3 inline-flex items-center gap-1.5"
                      >
                        <PlayCircle className="h-4 w-4" /> Continuar
                      </Link>
                    ) : (
                      <button
                        className="btn-primary text-xs py-2 px-3 inline-flex items-center gap-1.5 disabled:opacity-60"
                        onClick={() => buy(c)}
                        disabled={enrolling === c.id}
                      >
                        {enrolling === c.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShoppingBag className="h-3.5 w-3.5" />
                        )}
                        {c.tier === "basico" ? "Inscribirme" : "Comprar"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-6 text-xs text-ink-400">
        Modo de demostración: las inscripciones se activan al instante y no se
        procesan cargos reales. La pasarela de pago en vivo (Stripe / Mercado
        Pago) se conectará en producción.
      </p>
    </div>
  );
}

export default function StorePage() {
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
      <StorePageInner />
    </RoleGate>
  );
}
