"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Sparkles,
  ShieldCheck,
  Save,
  Check,
  Loader2,
  Activity,
  Ban,
  TrendingUp,
} from "lucide-react";
import { apiGet, apiPut } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import { RoleGate } from "@/components/RoleGate";
import { cn } from "@/lib/cn";

interface Policy {
  coachEnabled: boolean;
  generatorEnabled: boolean;
  strictMode: boolean;
  coachDailyLimit: number;
  generatorMaxBlocks: number;
  requireApproval: boolean;
  customRules: string;
}

interface UsageRow {
  id: string;
  kind: string;
  input: string | null;
  summary: string | null;
  createdAt: string;
}

interface Spend {
  monthLabel: string;
  usdToMxn: number;
  actions: number;
  spentUsd: number;
  spentMxn: number;
  projectedUsd: number;
  projectedMxn: number;
  breakdownUsd: {
    coach: number;
    generator: number;
    voice: number;
    studyPlan: number;
    nudge: number;
    practice: number;
    other: number;
  };
}

interface UsageResponse {
  stats: {
    windowHours: number;
    coach: number;
    generator: number;
    coachBlocked: number;
    generatorBlocked: number;
    total: number;
  };
  spend: Spend;
  recent: UsageRow[];
}

// Every spend bucket the backend reports, so the breakdown always reconciles
// with the monthly total shown above it.
const BREAKDOWN_LABELS: [keyof Spend["breakdownUsd"], string][] = [
  ["coach", "Coach IA"],
  ["generator", "Generador de lecciones"],
  ["practice", "Exámenes de práctica"],
  ["studyPlan", "Mi ruta (plan de estudio)"],
  ["nudge", "Mensajes del tablero"],
  ["voice", "Voz (narración)"],
  ["other", "Otros"],
];

function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={cn(
        "flex items-start justify-between gap-4 py-3",
        disabled ? "cursor-wait opacity-60" : "cursor-pointer",
      )}
    >
      <div>
        <div className="text-sm font-medium text-ink-900">{label}</div>
        <div className="text-xs text-ink-500">{hint}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-wait",
          checked ? "bg-brand-600" : "bg-ink-200",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all",
            checked ? "left-[22px]" : "left-0.5",
          )}
        />
      </button>
    </label>
  );
}

function AiSettingsInner() {
  const { toast } = useToast();
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // True while a switch or limit is being written. Switches save on change.
  const [autoSaving, setAutoSaving] = useState(false);
  // The policy as last confirmed by the server. Used to tell a real change
  // from a no-op and to warn when the rules text has edits still to save.
  const [savedPolicy, setSavedPolicy] = useState<Policy | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, u] = await Promise.all([
        apiGet<Policy>("/admin/ai-policy"),
        apiGet<UsageResponse>("/admin/ai-policy/usage").catch(() => null),
      ]);
      setPolicy(p);
      setSavedPolicy(p);
      setUsage(u);
    } catch (e) {
      toast({
        title: "No se pudo cargar",
        description: (e as Error).message,
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const rulesDirty =
    !!policy && !!savedPolicy && policy.customRules !== savedPolicy.customRules;

  // Warn before leaving with unsaved custom rules. The switches and limits
  // save on change, so only this free-text field can hold pending edits.
  useEffect(() => {
    if (!rulesDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [rulesDirty]);

  const patch = (p: Partial<Policy>) =>
    setPolicy((cur) => (cur ? { ...cur, ...p } : cur));

  /**
   * Switches and limits save the moment they change. Previously they only
   * updated local state, so an admin could turn off strict mode, leave the
   * page, and come back to find it still on — the change was never sent.
   * The new value is shown immediately and rolled back if the server
   * rejects it, so what is on screen is always what is stored.
   */
  const applyNow = async (p: Partial<Policy>, label: string) => {
    if (!policy || autoSaving) return;
    // Nothing to send when the value already matches what is stored — this is
    // what keeps a limit field that was focused and left alone from saving.
    const alreadyStored =
      !!savedPolicy &&
      (Object.keys(p) as (keyof Policy)[]).every((k) => savedPolicy[k] === p[k]);
    if (alreadyStored) return;
    const previous = policy;
    patch(p);
    setAutoSaving(true);
    try {
      const saved = await apiPut<Policy>("/admin/ai-policy", p);
      setPolicy(saved);
      setSavedPolicy(saved);
      toast({ title: `${label} se guardó`, variant: "success" });
    } catch (e) {
      setPolicy(previous);
      toast({
        title: "No se pudo guardar el cambio",
        description:
          (e as Error).message ||
          "Revisa tu conexión e inténtalo de nuevo. El ajuste quedó como estaba.",
        variant: "error",
      });
    } finally {
      setAutoSaving(false);
    }
  };

  const save = async () => {
    if (!policy) return;
    setSaving(true);
    try {
      const saved = await apiPut<Policy>("/admin/ai-policy", policy);
      setPolicy(saved);
      setSavedPolicy(saved);
      toast({ title: "Reglas personalizadas guardadas", variant: "success" });
    } catch (e) {
      toast({
        title: "Error al guardar",
        description: (e as Error).message,
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !policy) {
    return (
      <div className="rounded-xl border border-line bg-white p-10 text-center">
        <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-ink-400" />
        <p className="text-sm text-ink-500">Cargando…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <p className="kicker mb-2">Administración</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink-900">
          Reglas y control de la IA.
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Controla cómo se comportan el Coach IA y el generador de lecciones.
          Estas reglas protegen el alcance de PROCHECK y tu presupuesto.
        </p>
      </div>

      {/* Usage snapshot */}
      {usage && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric
            icon={<Bot className="h-4 w-4 text-brand-500" />}
            value={usage.stats.coach}
            label="Preguntas al Coach (24h)"
          />
          <Metric
            icon={<Sparkles className="h-4 w-4 text-brand-500" />}
            value={usage.stats.generator}
            label="Lecciones generadas (24h)"
          />
          <Metric
            icon={<Ban className="h-4 w-4 text-amber-500" />}
            value={usage.stats.coachBlocked + usage.stats.generatorBlocked}
            label="Bloqueadas (24h)"
          />
          <Metric
            icon={<Activity className="h-4 w-4 text-emerald-500" />}
            value={usage.stats.total}
            label="Total acciones (24h)"
          />
        </div>
      )}

      {/* Monthly spend estimate */}
      {usage?.spend && (
        <section className="mb-6 rounded-xl border border-line bg-gradient-to-r from-brand-50 to-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
              <TrendingUp className="h-4 w-4 text-brand-600" /> Gasto estimado de
              IA — {usage.spend.monthLabel}
            </h2>
            <span className="text-xs text-ink-400">
              {usage.spend.actions} acciones este mes
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <div className="text-2xl font-bold text-ink-900">
                ${usage.spend.spentMxn.toLocaleString("es-MX")}
                <span className="ml-1 text-sm font-normal text-ink-400">
                  MXN
                </span>
              </div>
              <div className="text-xs text-ink-500">
                Gastado (≈ ${usage.spend.spentUsd.toFixed(4)} USD)
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold text-brand-700">
                ${usage.spend.projectedMxn.toLocaleString("es-MX")}
                <span className="ml-1 text-sm font-normal text-ink-400">
                  MXN
                </span>
              </div>
              <div className="text-xs text-ink-500">
                Proyección del mes (≈ ${usage.spend.projectedUsd.toFixed(4)}{" "}
                USD)
              </div>
            </div>
            <div className="col-span-2 flex items-end">
              <div className="w-full text-xs text-ink-500">
                {BREAKDOWN_LABELS.map(([key, label]) => (
                  <div key={key} className="flex justify-between">
                    <span>{label}</span>
                    <span>
                      ${usage.spend.breakdownUsd[key].toFixed(4)} USD
                    </span>
                  </div>
                ))}
                <div className="mt-1 flex justify-between border-t border-ink-100 pt-1 font-medium text-ink-700">
                  <span>Total</span>
                  <span>${usage.spend.spentUsd.toFixed(4)} USD</span>
                </div>
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-ink-400">
            Estimación aproximada para presupuesto (tipo de cambio ≈{" "}
            {usage.spend.usdToMxn} MXN/USD). No es una factura exacta.
          </p>
        </section>
      )}

      {/* Switches */}
      <section className="mb-5 rounded-xl border border-line bg-white p-5">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink-900">
          <ShieldCheck className="h-4 w-4 text-brand-600" /> Activación y límites
        </h2>
        <p className="mb-3 flex items-center gap-1.5 text-xs text-ink-500">
          {autoSaving ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-brand-500" />
              Guardando tu cambio…
            </>
          ) : (
            <>
              <Check className="h-3 w-3 text-emerald-600" />
              Los cambios de esta sección se guardan solos.
            </>
          )}
        </p>
        <div className="divide-y divide-ink-100">
          <Toggle
            checked={policy.coachEnabled}
            disabled={autoSaving}
            onChange={(v) => applyNow({ coachEnabled: v }, "Coach IA")}
            label="Coach IA activado"
            hint="Permite a los estudiantes hacer preguntas dentro de la lección."
          />
          <Toggle
            checked={policy.generatorEnabled}
            disabled={autoSaving}
            onChange={(v) =>
              applyNow({ generatorEnabled: v }, "Generador de lecciones")
            }
            label="Generador de lecciones activado"
            hint="Permite a los administradores crear lecciones con IA."
          />
          <Toggle
            checked={policy.strictMode}
            disabled={autoSaving}
            onChange={(v) => applyNow({ strictMode: v }, "Modo estricto")}
            label="Modo estricto (solo temas de seguridad)"
            hint="El Coach rechaza preguntas fuera de seguridad laboral. Recomendado."
          />
          <Toggle
            checked={policy.requireApproval}
            disabled={autoSaving}
            onChange={(v) =>
              applyNow({ requireApproval: v }, "Revisión antes de publicar")
            }
            label="Revisar lecciones antes de publicar"
            hint="Las lecciones generadas con IA deben guardarse manualmente antes de que las vean los estudiantes."
          />
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-sm font-medium text-ink-900">
                Límite diario del Coach por estudiante
              </div>
              <div className="text-xs text-ink-500">
                Máximo de preguntas por día. Controla el costo.
              </div>
            </div>
            <input
              type="number"
              min={1}
              max={1000}
              value={policy.coachDailyLimit}
              onChange={(e) =>
                patch({ coachDailyLimit: Number(e.target.value) })
              }
              onBlur={() =>
                applyNow(
                  { coachDailyLimit: policy.coachDailyLimit },
                  "Límite diario del Coach",
                )
              }
              className="w-20 rounded-lg border border-ink-200 px-2 py-1 text-sm"
            />
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-sm font-medium text-ink-900">
                Máximo de bloques por lección generada
              </div>
              <div className="text-xs text-ink-500">
                Limita el tamaño (y el costo) de cada generación.
              </div>
            </div>
            <input
              type="number"
              min={3}
              max={30}
              value={policy.generatorMaxBlocks}
              onChange={(e) =>
                patch({ generatorMaxBlocks: Number(e.target.value) })
              }
              onBlur={() =>
                applyNow(
                  { generatorMaxBlocks: policy.generatorMaxBlocks },
                  "Máximo de bloques",
                )
              }
              className="w-20 rounded-lg border border-ink-200 px-2 py-1 text-sm"
            />
          </div>
        </div>
      </section>

      {/* Custom rules */}
      <section className="mb-5 rounded-xl border border-line bg-white p-5">
        <h2 className="mb-1 text-sm font-semibold text-ink-900">
          Reglas personalizadas
        </h2>
        <p className="mb-3 text-xs text-ink-500">
          Instrucciones que la IA debe seguir SIEMPRE (Coach y generador). Por
          ejemplo: «Cita siempre la norma NOM correspondiente», «Nunca des
          consejo médico o legal», «Usa un tono formal».
        </p>
        <textarea
          value={policy.customRules}
          onChange={(e) => patch({ customRules: e.target.value })}
          rows={6}
          placeholder="Escribe aquí las reglas que la IA debe cumplir…"
          className="w-full rounded-lg border border-ink-200 p-3 text-sm focus:border-brand-400 focus:outline-none"
        />
        <div className="mt-1 text-right text-xs text-ink-400">
          {policy.customRules.length}/4000
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-3">
          <p className="text-xs text-ink-500">
            {rulesDirty ? (
              <span className="font-medium text-amber-700">
                Tienes cambios sin guardar en este texto.
              </span>
            ) : (
              "Este texto no tiene cambios pendientes."
            )}
          </p>
          <button
            onClick={save}
            disabled={saving || !rulesDirty}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Guardar reglas personalizadas
          </button>
        </div>
      </section>

      {/* Audit log */}
      {usage && usage.recent.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-semibold text-ink-900">
            Registro de actividad de IA
          </h2>
          <div className="overflow-hidden rounded-xl border border-line bg-white">
            <table className="w-full text-sm">
              <thead className="bg-canvas-2 text-xs text-ink-500">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Tipo</th>
                  <th className="px-3 py-2 text-left font-medium">Entrada</th>
                  <th className="px-3 py-2 text-left font-medium">Resultado</th>
                  <th className="px-3 py-2 text-left font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {usage.recent.slice(0, 50).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-xs font-medium",
                          r.kind.includes("blocked")
                            ? "bg-amber-50 text-amber-700"
                            : "bg-emerald-50 text-emerald-700",
                        )}
                      >
                        {r.kind}
                      </span>
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-2 text-ink-700">
                      {r.input || "—"}
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-2 text-ink-500">
                      {r.summary || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-400">
                      {new Date(r.createdAt).toLocaleString("es-MX")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function Metric({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-white p-3">
      <div className="mb-1 flex items-center gap-1.5">{icon}</div>
      <div className="text-xl font-bold text-ink-900">{value}</div>
      <div className="text-xs text-ink-500">{label}</div>
    </div>
  );
}

export default function AiSettingsPage() {
  return (
    <RoleGate allow={["principal_admin"]}>
      <AiSettingsInner />
    </RoleGate>
  );
}
