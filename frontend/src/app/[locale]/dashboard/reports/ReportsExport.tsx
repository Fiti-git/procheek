"use client";

import * as React from "react";
import { Download, FileText, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { getFreshAccessToken } from "@/lib/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

const CSV_OPTIONS = [
  { key: "overview", label: "Resumen", file: "resumen.csv" },
  { key: "courses", label: "Cursos", file: "cursos.csv" },
  { key: "learners", label: "Alumnos", file: "alumnos.csv" },
];

export function ReportsExport() {
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [open]);

  const [busy, setBusy] = React.useState<string | null>(null);

  /**
   * Downloads an authenticated export. The endpoints require a Bearer token,
   * so we fetch the bytes and save them from a blob rather than navigating.
   */
  const download = async (path: string, file: string) => {
    setBusy(path);
    try {
      // Renew first when the access token is near expiry, so a long reporting
      // session can still download (BUG-059).
      const token = await getFreshAccessToken();
      const res = await fetch(`${API_URL}/analytics/${path}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`${res.status}`);
      const blob = await res.blob();
      if (blob.size === 0) throw new Error("El archivo llegó vacío");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: unknown) {
      toast({
        title: "No se pudo descargar",
        description: e instanceof Error ? e.message : undefined,
        variant: "error",
      });
    } finally {
      setBusy(null);
    }
  };

  const downloadCsv = (key: string, file: string) => {
    setOpen(false);
    return download(`${key}.csv`, file);
  };

  // BUG-047: this used to only show a "próximamente" toast even though
  // GET /analytics/report.pdf already renders the report.
  const exportPdf = () => download("report.pdf", "reporte-procheck.pdf");

  return (
    <div className="flex items-center gap-2">
      <div className="relative" ref={ref}>
        <Button
          variant="secondary"
          onClick={() => setOpen((v) => !v)}
          className="text-xs"
        >
          <Download className="h-4 w-4 mr-2 inline" />
          Exportar CSV
          <ChevronDown className="h-3 w-3 ml-1 inline" />
        </Button>
        {open && (
          <div className="absolute right-0 top-full mt-2 w-48 bg-white border border-line rounded-xl shadow-xl overflow-hidden z-40">
            {CSV_OPTIONS.map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => downloadCsv(o.key, o.file)}
                className="w-full text-left px-4 py-2.5 text-sm text-ink-800 hover:bg-canvas-2 border-b border-line last:border-b-0"
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <Button
        variant="secondary"
        onClick={exportPdf}
        disabled={busy === "report.pdf"}
        className="text-xs"
      >
        <FileText className="h-4 w-4 mr-2 inline" />
        {busy === "report.pdf" ? "Generando…" : "Exportar PDF"}
      </Button>
    </div>
  );
}

export default ReportsExport;
