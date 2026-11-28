import { CheckCircle2, XCircle, Server, Database, BookOpen, Clock } from "lucide-react";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const BUILD_TAG = "2026-11-28-01";

type HealthResponse = {
  status?: string;
  service?: string;
  db?: string;
  time?: string;
};

type Course = {
  id?: string;
  title?: string;
  slug?: string;
  isPublished?: boolean;
  createdAt?: string;
};

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export default async function StatusPage() {
  const base = "https://procheck.mx";
  const [health, coursesRaw] = await Promise.all([
    fetchJson<HealthResponse>(`${base}/api/health`),
    fetchJson<Course[] | { data?: Course[] }>(`${base}/api/courses`),
  ]);

  const courses: Course[] = Array.isArray(coursesRaw)
    ? coursesRaw
    : (coursesRaw?.data ?? []);

  const checked = new Date().toISOString();

  const Row = ({
    ok,
    icon: Icon,
    label,
    value,
  }: {
    ok: boolean;
    icon: typeof Server;
    label: string;
    value: string;
  }) => (
    <li className="flex items-start gap-3 py-3 border-b border-ink-100 last:border-0">
      <Icon className="h-5 w-5 text-ink-500 mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-ink-700">{label}</div>
        <div className="text-xs text-ink-500 truncate">{value}</div>
      </div>
      {ok ? (
        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
      ) : (
        <XCircle className="h-5 w-5 text-red-600 shrink-0" />
      )}
    </li>
  );

  return (
    <main className="min-h-[60vh] py-16">
      <div className="mx-auto max-w-2xl px-4">
        <div className="mb-8">
          <h1 className="text-2xl font-semibold text-ink-900">
            Estado de la plataforma
          </h1>
          <p className="text-sm text-ink-500 mt-1">
            Verificación en tiempo real de los servicios de PROCHECK.
          </p>
        </div>

        <div className="rounded-lg border border-ink-100 bg-white p-5">
          <ul>
            <Row
              ok={!!health && health.status === "ok"}
              icon={Server}
              label="API"
              value={health?.service ?? "No responde"}
            />
            <Row
              ok={health?.db === "up"}
              icon={Database}
              label="Base de datos"
              value={health?.db === "up" ? "Conectada" : "Sin conexión"}
            />
            <Row
              ok={courses.length > 0}
              icon={BookOpen}
              label="Catálogo de cursos"
              value={`${courses.length} curso${courses.length === 1 ? "" : "s"} publicado${courses.length === 1 ? "" : "s"}`}
            />
            <Row
              ok={true}
              icon={Clock}
              label="Última verificación"
              value={checked}
            />
          </ul>
        </div>

        <div className="mt-6 text-xs text-ink-400 text-center">
          Build: {BUILD_TAG}
        </div>
      </div>
    </main>
  );
}
