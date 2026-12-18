"use client";

import { useCallback, useEffect, useState } from "react";
import {
  KeyRound,
  Check,
  ShieldAlert,
  Loader2,
  Save,
  Eye,
  EyeOff,
} from "lucide-react";
import { apiGet, apiPut } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import { RoleGate } from "@/components/RoleGate";
import { cn } from "@/lib/cn";

interface Provider {
  key: string;
  label: string;
  docsHint: string;
  configured: boolean;
  source: "db" | "env" | "none";
  masked: string;
  updatedAt: string | null;
}

interface IntegrationsResponse {
  encryptionAvailable: boolean;
  providers: Provider[];
}

function IntegrationsInner() {
  const { toast } = useToast();
  const [data, setData] = useState<IntegrationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reveal, setReveal] = useState<Record<string, boolean>>({});
  // Campo de solo lectura hasta que el usuario lo enfoca: evita que Chrome
  // autocomplete la contraseña guardada de la sesión dentro de la clave API.
  const [readyToEdit, setReadyToEdit] = useState<Record<string, boolean>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<IntegrationsResponse>(
        "/admin/settings/integrations",
      );
      setData(res);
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

  const save = async (key: string) => {
    const value = drafts[key] ?? "";
    setSavingKey(key);
    try {
      await apiPut(`/admin/settings/integrations/${key}`, { value });
      toast({
        title: value ? "Clave guardada" : "Clave eliminada",
        variant: "success",
      });
      setDrafts((d) => {
        const next = { ...d };
        delete next[key];
        return next;
      });
      setReadyToEdit((r) => {
        const next = { ...r };
        delete next[key];
        return next;
      });
      await load();
    } catch (e) {
      toast({
        title: "Error al guardar",
        description: (e as Error).message,
        variant: "error",
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <p className="kicker mb-2">Administración</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink-900">
          Integraciones y claves API.
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Administra las claves de los servicios externos que usa la plataforma.
          Las claves se guardan cifradas y nunca se muestran completas.
        </p>
      </div>

      {loading ? (
        <div className="rounded-xl border border-line bg-white p-10 text-center">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-ink-400" />
          <p className="text-sm text-ink-500">Cargando…</p>
        </div>
      ) : !data ? null : (
        <>
          {!data.encryptionAvailable && (
            <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="text-sm text-amber-900">
                <strong>Cifrado no disponible.</strong> Falta configurar{" "}
                <code className="rounded bg-amber-100 px-1">
                  APP_ENCRYPTION_KEY
                </code>{" "}
                en el servidor. No se pueden guardar claves de forma segura hasta
                configurarla.
              </div>
            </div>
          )}

          <div className="space-y-4">
            {data.providers.map((p) => {
              const draft = drafts[p.key];
              const editing = draft !== undefined;
              const isSaving = savingKey === p.key;
              return (
                <div
                  key={p.key}
                  className="rounded-xl border border-line bg-white p-5"
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50">
                        <KeyRound className="h-5 w-5 text-brand-600" />
                      </div>
                      <div>
                        <div className="font-semibold text-ink-900">
                          {p.label}
                        </div>
                        <div className="text-xs text-ink-500">{p.docsHint}</div>
                      </div>
                    </div>
                    {p.configured ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                        <Check className="h-3.5 w-3.5" />
                        {p.source === "env" ? "Desde servidor" : "Configurada"}
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center rounded-full bg-ink-100 px-2.5 py-1 text-xs font-medium text-ink-500">
                        Sin configurar
                      </span>
                    )}
                  </div>

                  {p.configured && !editing && (
                    <div className="mb-3 font-mono text-sm text-ink-400">
                      {p.masked}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={reveal[p.key] ? "text" : "password"}
                        value={draft ?? ""}
                        onChange={(e) =>
                          setDrafts((d) => ({ ...d, [p.key]: e.target.value }))
                        }
                        name={`integration-key-${p.key}`}
                        id={`integration-key-${p.key}`}
                        autoComplete="new-password"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        readOnly={readyToEdit[p.key] !== true}
                        onFocus={() =>
                          setReadyToEdit((r) =>
                            r[p.key] ? r : { ...r, [p.key]: true },
                          )
                        }
                        placeholder={
                          p.configured
                            ? "Pega una nueva clave para reemplazar…"
                            : "Pega la clave aquí…"
                        }
                        disabled={!data.encryptionAvailable}
                        className="w-full rounded-lg border border-ink-200 px-3 py-2 pr-10 text-sm focus:border-brand-400 focus:outline-none disabled:bg-ink-50"
                      />
                      {draft ? (
                        <button
                          type="button"
                          onClick={() =>
                            setReveal((r) => ({ ...r, [p.key]: !r[p.key] }))
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-600"
                          aria-label="Mostrar/ocultar"
                        >
                          {reveal[p.key] ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => save(p.key)}
                      disabled={
                        isSaving || !editing || !data.encryptionAvailable
                      }
                      className={cn(
                        "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors",
                        "bg-brand-600 hover:bg-brand-700 disabled:opacity-40",
                      )}
                    >
                      {isSaving ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Guardar
                    </button>
                  </div>

                  {p.configured && (
                    <button
                      type="button"
                      onClick={() => {
                        setDrafts((d) => ({ ...d, [p.key]: "" }));
                        save(p.key);
                      }}
                      disabled={isSaving || !data.encryptionAvailable}
                      className="mt-2 text-xs text-red-500 hover:underline disabled:opacity-40"
                    >
                      Eliminar clave
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <p className="mt-6 text-xs text-ink-400">
            Las claves se almacenan cifradas (AES-256) en la base de datos. Una
            clave guardada aquí tiene prioridad sobre la variable de entorno del
            servidor.
          </p>
        </>
      )}
    </div>
  );
}

export default function IntegrationsPage() {
  return (
    <RoleGate allow={["principal_admin"]}>
      <IntegrationsInner />
    </RoleGate>
  );
}
