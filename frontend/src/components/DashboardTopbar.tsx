"use client";

import * as React from "react";
import {
  Bell,
  Search,
  BellRing,
  Trophy,
  AlertCircle,
  Info,
  LogOut,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { apiGet, apiPatch, getCurrentUser, logoutAndRedirect } from "@/lib/api";
import { cn } from "@/lib/cn";

type Notif = {
  id: string;
  title: string;
  body: string | null;
  kind: string;
  link?: string | null;
  readAt: string | null;
  createdAt: string;
};

const ROLE_LABEL: Record<string, string> = {
  principal_admin: "Administrador",
  vendedor: "Vendedor",
  capacitador: "Capacitador",
  client: "Cliente",
  client_admin: "Administrador de cliente",
  subcontractor: "Subcontratista",
  employee: "Empleado",
};

function relativeTime(iso: string): string {
  const now = Date.now();
  const then = new Date(iso).getTime();
  const diff = Math.max(0, now - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "hace un momento";
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "ayer";
  if (days < 30) return `hace ${days} d`;
  const months = Math.floor(days / 30);
  return `hace ${months} mes${months > 1 ? "es" : ""}`;
}

function kindIcon(kind: string) {
  if (kind.includes("certificate_issued") || kind === "quiz_passed") return Trophy;
  if (kind.includes("expiring") || kind.includes("revoked") || kind === "quiz_failed") return AlertCircle;
  if (kind === "invite" || kind === "enrolled") return BellRing;
  return Info;
}

type SearchHit = {
  type: "course" | "certificate" | "member" | "document";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
};

type SearchResults = {
  query: string;
  courses: SearchHit[];
  certificates: SearchHit[];
  members: SearchHit[];
  documents: SearchHit[];
  total: number;
};

const SEARCH_GROUPS: Array<{ key: keyof SearchResults; label: string }> = [
  { key: "courses", label: "Cursos" },
  { key: "certificates", label: "Certificados" },
  { key: "members", label: "Equipo" },
  { key: "documents", label: "Biblioteca" },
];

/**
 * Global search in the top bar. Queries /search (courses, certificates, team
 * members and library documents, scoped to the caller's role) after a short
 * debounce and lets the user open a result. Previously the input was inert —
 * typing and pressing Enter did nothing at all (BUG-027).
 */
function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<SearchResults | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const boxRef = React.useRef<HTMLDivElement | null>(null);

  const flat = React.useMemo(() => {
    if (!results) return [] as SearchHit[];
    return SEARCH_GROUPS.flatMap(
      (g) => (results[g.key] as SearchHit[] | undefined) ?? [],
    );
  }, [results]);

  React.useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const data = await apiGet<SearchResults>(
          `/search?q=${encodeURIComponent(term)}`,
        );
        if (!cancelled) {
          setResults(data);
          setActive(0);
        }
      } catch {
        if (!cancelled) setResults(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [q]);

  React.useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [open]);

  const go = (hit: SearchHit) => {
    setOpen(false);
    setQ("");
    setResults(null);
    router.push(hit.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (flat.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + flat.length) % flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = flat[active] ?? flat[0];
      if (hit) go(hit);
    }
  };

  const showPanel = open && q.trim().length >= 2;

  return (
    <div className="hidden md:flex flex-1 max-w-md" ref={boxRef}>
      <div className="relative w-full">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-400" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls="global-search-results"
          aria-label="Buscar en PROCHECK"
          placeholder="Buscar cursos, certificados, equipo..."
          className="w-full h-10 rounded-lg border border-line bg-white pl-9 pr-3 text-sm text-ink-800 placeholder:text-ink-400 focus:outline-none focus:border-ink focus:ring-4 focus:ring-ink/10 transition-colors"
        />
        {showPanel && (
          <div
            id="global-search-results"
            role="listbox"
            className="absolute left-0 right-0 top-full mt-2 max-h-96 overflow-y-auto rounded-xl border border-line bg-white shadow-xl z-40"
          >
            {loading && (
              <div className="px-4 py-3 text-xs text-ink-500">Buscando…</div>
            )}
            {!loading && (!results || results.total === 0) && (
              <div className="px-4 py-6 text-center">
                <p className="text-sm text-ink-700 font-medium">Sin resultados</p>
                <p className="mt-1 text-xs text-ink-500">
                  No encontramos nada para «{q.trim()}».
                </p>
              </div>
            )}
            {!loading &&
              results &&
              results.total > 0 &&
              SEARCH_GROUPS.map((g) => {
                const hits = (results[g.key] as SearchHit[] | undefined) ?? [];
                if (hits.length === 0) return null;
                return (
                  <div key={g.key}>
                    <div className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-widest text-ink-400 font-medium">
                      {g.label}
                    </div>
                    {hits.map((hit) => {
                      const idx = flat.indexOf(hit);
                      return (
                        <button
                          type="button"
                          key={`${hit.type}-${hit.id}`}
                          role="option"
                          aria-selected={idx === active}
                          onMouseEnter={() => setActive(idx)}
                          onClick={() => go(hit)}
                          className={cn(
                            "w-full px-4 py-2.5 text-left transition-colors",
                            idx === active ? "bg-canvas-2" : "hover:bg-canvas-2",
                          )}
                        >
                          <div className="truncate text-sm text-ink-900">
                            {hit.title}
                          </div>
                          {hit.subtitle && (
                            <div className="truncate text-xs text-ink-500">
                              {hit.subtitle}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
}

export function DashboardTopbar() {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<Notif[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [user, setUser] = React.useState<ReturnType<typeof getCurrentUser>>(null);
  const [mounted, setMounted] = React.useState(false);
  const panelRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    setMounted(true);
    setUser(getCurrentUser());
  }, []);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGet<any[]>("/notifications");
      const mapped: Notif[] = (data || []).map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        kind: n.kind,
        link: n.link,
        readAt: n.readAt ?? n.read_at ?? null,
        createdAt: n.createdAt ?? n.created_at,
      }));
      setItems(mapped);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
    const t = window.setInterval(load, 60000);
    return () => window.clearInterval(t);
  }, [load]);

  React.useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [open]);

  const unreadCount = items.filter((n) => !n.readAt).length;

  const markAll = async () => {
    try {
      await apiPatch("/notifications/read-all");
      setItems((prev) =>
        prev.map((n) => (n.readAt ? n : { ...n, readAt: new Date().toISOString() })),
      );
    } catch {
      // ignore
    }
  };

  const markOne = async (id: string) => {
    try {
      await apiPatch(`/notifications/${id}/read`);
      setItems((prev) =>
        prev.map((n) =>
          n.id === id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n,
        ),
      );
    } catch {
      // ignore
    }
  };

  const initials = user?.name
    ? user.name
        .split(" ")
        .map((s) => s[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : (user?.email?.[0] || "·").toUpperCase();
  const displayName = user?.name || user?.email || "Mi cuenta";
  const roleLabel = user ? ROLE_LABEL[user.role] || "Empleado" : "";

  const shown = items.slice(0, 8);

  if (!mounted) {
    return (
      <header
        className="sticky top-0 z-30 h-16 border-b border-line bg-canvas/85 backdrop-blur"
        suppressHydrationWarning
      />
    );
  }

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-line bg-canvas/85 backdrop-blur">
      <div className="flex h-full items-center gap-4 px-6">
        <GlobalSearch />

        <div className="ml-auto flex items-center gap-3">
          <div className="relative" ref={panelRef}>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-700 hover:bg-canvas-2 transition-colors"
              aria-label="Notificaciones"
              aria-expanded={open}
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-coral-500 ring-2 ring-canvas" />
              )}
            </button>
            {open && (
              <div className="absolute right-0 top-full mt-2 w-80 bg-white border border-line rounded-xl shadow-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-line">
                  <p className="font-display text-sm font-semibold text-ink-900">
                    Notificaciones
                  </p>
                  <span className="text-xs text-ink-500">
                    {unreadCount > 0 ? `${unreadCount} sin leer` : "Todo al día"}
                  </span>
                </div>
                <div className="max-h-96 overflow-y-auto">
                  {loading && items.length === 0 && (
                    <div className="p-6 text-center text-xs text-ink-500">
                      Cargando...
                    </div>
                  )}
                  {!loading && shown.length === 0 && (
                    <div className="p-8 text-center">
                      <Bell className="h-8 w-8 mx-auto text-ink-300 mb-2" />
                      <p className="text-sm text-ink-700 font-medium">
                        Todo al día
                      </p>
                      <p className="text-xs text-ink-500 mt-1">
                        No tienes notificaciones nuevas.
                      </p>
                    </div>
                  )}
                  {shown.map((n) => {
                    const Icon = kindIcon(n.kind);
                    const unread = !n.readAt;
                    return (
                      <button
                        type="button"
                        key={n.id}
                        onClick={() => markOne(n.id)}
                        className={cn(
                          "w-full text-left flex items-start gap-3 px-4 py-3 border-b border-line last:border-b-0 hover:bg-canvas-2 transition-colors",
                          unread && "bg-canvas-2/50",
                        )}
                      >
                        <div className="mt-0.5 shrink-0 h-8 w-8 rounded-lg bg-canvas-2 flex items-center justify-center">
                          <Icon className="h-4 w-4 text-coral-500" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p
                              className={cn(
                                "text-sm truncate",
                                unread
                                  ? "font-semibold text-ink-900"
                                  : "text-ink-800",
                              )}
                            >
                              {n.title}
                            </p>
                            {unread && (
                              <span className="h-1.5 w-1.5 rounded-full bg-coral-500 shrink-0" />
                            )}
                          </div>
                          {n.body && (
                            <p className="text-xs text-ink-500 mt-0.5 line-clamp-2">
                              {n.body}
                            </p>
                          )}
                          <p className="text-[11px] text-ink-400 mt-1">
                            {relativeTime(n.createdAt)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {items.length > 0 && (
                  <div className="border-t border-line px-4 py-2.5">
                    <button
                      type="button"
                      onClick={markAll}
                      className="text-xs text-coral-600 hover:text-coral-700 font-medium"
                    >
                      Marcar todas como leídas
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 pl-3 border-l border-line">
            <div className="h-9 w-9 rounded-full bg-ink-100 text-ink-900 border border-line flex items-center justify-center text-sm font-semibold">
              {initials}
            </div>
            <div className="hidden sm:block text-sm">
              <div className="font-medium text-ink-900 leading-tight">
                {displayName}
              </div>
              <div className="text-xs text-ink-500 leading-tight mt-0.5">
                {roleLabel}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => logoutAndRedirect()}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-medium text-ink-700 hover:bg-canvas-2 hover:text-ink-900 transition-colors"
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden md:inline">Cerrar sesión</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export default DashboardTopbar;
