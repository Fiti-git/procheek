"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Target,
  Wallet,
  TrendingUp,
  Briefcase,
  CircleDollarSign,
  ArrowRight,
} from "lucide-react";
import { apiGet, getCurrentUser } from "@/lib/api";
import KpiCard from "@/components/KpiCard";
import { RoleGate } from "@/components/RoleGate";

type Summary = {
  scope?: "all" | "vendedor";
  vendedor_id?: string | null;
  quota_mtd: number;
  sold_mtd: number;
  pipeline_value: number;
  active_leads: number;
  commission_pending: number;
  commission_paid_ytd: number;
};

type Vendor = {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  role: string;
};

type Deal = {
  id: string;
  buyerName: string;
  package: string;
  amount: number;
  commissionAmount: number;
  closedAt: string;
};

function mx(n: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0);
}

function SalesDashboardPageInner() {
  const currentUser = useMemo(() => getCurrentUser(), []);
  const isAdmin = currentUser?.role === "principal_admin";

  const [summary, setSummary] = useState<Summary | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  // "" = all sellers (admin default). The admin has no deals of their own,
  // so the aggregate is the only number that means anything to them.
  const [vendedorId, setVendedorId] = useState("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      try {
        // Backend GET /users returns all users for principal_admin.
        // Filter client-side to vendedor role since there is no ?role= param.
        const users = await apiGet<Vendor[]>("/users");
        const list = Array.isArray(users) ? users : [];
        setVendors(list.filter((u) => u.role === "vendedor"));
      } catch (e) {
        console.error("[sales] failed to load vendors:", (e as Error).message);
      }
    })();
  }, [isAdmin]);

  useEffect(() => {
    (async () => {
      try {
        const qs = isAdmin && vendedorId ? `?vendedor_id=${vendedorId}` : "";
        const [s, d] = await Promise.all([
          apiGet<Summary>(`/sales/dashboard/summary${qs}`),
          apiGet<Deal[]>("/sales/deals"),
        ]);
        setSummary(s);
        setDeals(Array.isArray(d) ? d.slice(0, 5) : []);
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
  }, [isAdmin, vendedorId]);

  const pct =
    summary && summary.quota_mtd > 0
      ? Math.min(100, Math.round((summary.sold_mtd / summary.quota_mtd) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <p className="kicker mb-2">Panel de ventas</p>
          <h1 className="font-display text-3xl md:text-4xl font-semibold text-ink-900 tracking-tight">
            {isAdmin ? "Resumen del equipo." : "Buenas, aquí tu resumen."}
          </h1>
        </div>
        {isAdmin && (
          <div>
            <label
              htmlFor="sales-vendedor-filter"
              className="block text-xs uppercase tracking-widest text-ink-500 font-medium mb-1.5"
            >
              Vendedor
            </label>
            <select
              id="sales-vendedor-filter"
              value={vendedorId}
              onChange={(e) => setVendedorId(e.target.value)}
              className="bg-white border border-line rounded-lg px-3.5 py-2.5 text-sm text-ink-800 focus:outline-none focus:border-ink focus:ring-4 focus:ring-ink/10"
            >
              <option value="">Todo el equipo</option>
              {vendors.map((v) => {
                const name =
                  [v.firstName, v.lastName].filter(Boolean).join(" ") || v.email;
                return (
                  <option key={v.id} value={v.id}>
                    {name}
                  </option>
                );
              })}
            </select>
          </div>
        )}
      </div>

      {err && (
        <div className="card-enterprise p-4 text-sm text-ink-700">
          No pudimos cargar el resumen. {err}
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-4">
        <KpiCard
          label={
            summary?.scope === "all" ? "Cuota mensual del equipo" : "Cuota mensual"
          }
          value={mx(summary?.quota_mtd ?? 0)}
          icon={Target}
          hint={`Vendido ${mx(summary?.sold_mtd ?? 0)}`}
        />
        <KpiCard
          label="Pipeline activo"
          value={mx(summary?.pipeline_value ?? 0)}
          icon={Briefcase}
          hint={`${summary?.active_leads ?? 0} prospectos`}
        />
        <KpiCard
          label="Comisión pendiente"
          value={mx(summary?.commission_pending ?? 0)}
          icon={Wallet}
          tone="coral"
          hint={`Pagado YTD ${mx(summary?.commission_paid_ytd ?? 0)}`}
        />
      </div>

      <div className="card-enterprise p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-xs uppercase tracking-widest text-ink-500 font-medium">
              Avance de cuota
            </p>
            <p className="font-display text-2xl text-ink-900 mt-1">
              {pct}% del mes
            </p>
          </div>
          <TrendingUp className="h-5 w-5 text-coral-500" />
        </div>
        <div className="w-full h-2 bg-canvas-2 rounded-full overflow-hidden">
          <div
            className="h-full bg-coral-500 rounded-full transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="card-enterprise overflow-hidden">
        <div className="p-5 flex items-center justify-between border-b border-line">
          <div>
            <p className="text-xs uppercase tracking-widest text-ink-500 font-medium">
              Últimas ventas cerradas
            </p>
            <h2 className="font-display text-xl tracking-tight text-ink-900 mt-1">
              Actividad reciente
            </h2>
          </div>
          <Link
            href="/dashboard/sales/deals"
            className="text-sm link-inline inline-flex items-center gap-1"
          >
            Ver todas <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-canvas-2">
            <tr className="text-xs uppercase tracking-widest text-ink-500">
              <th className="text-left px-5 py-3 font-medium">Cliente</th>
              <th className="text-left px-5 py-3 font-medium">Paquete</th>
              <th className="text-right px-5 py-3 font-medium">Monto</th>
              <th className="text-right px-5 py-3 font-medium">Comisión</th>
              <th className="text-left px-5 py-3 font-medium">Cerrada</th>
            </tr>
          </thead>
          <tbody>
            {deals.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-6 text-ink-500 text-center">
                  Sin ventas registradas todavía.
                </td>
              </tr>
            )}
            {deals.map((d) => (
              <tr key={d.id} className="border-t border-line">
                <td className="px-5 py-3 text-ink-900">{d.buyerName}</td>
                <td className="px-5 py-3 text-ink-700">{d.package}</td>
                <td className="px-5 py-3 text-right field-mono text-ink-900">
                  {mx(d.amount)}
                </td>
                <td className="px-5 py-3 text-right field-mono text-coral-600">
                  {mx(d.commissionAmount)}
                </td>
                <td className="px-5 py-3 text-ink-500">
                  {d.closedAt
                    ? new Date(d.closedAt).toLocaleDateString("es-MX")
                    : "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function SalesDashboardPage() {
  return (
    <RoleGate allow={["principal_admin","vendedor"]}>
      <SalesDashboardPageInner />
    </RoleGate>
  );
}
