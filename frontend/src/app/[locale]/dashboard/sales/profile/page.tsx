"use client";

import { useEffect, useState } from "react";
import { apiGet, apiPatch, getCurrentUser } from "@/lib/api";
import CommissionCalculator, {
  type CommissionRule,
} from "@/components/CommissionCalculator";
import { Input, Label, HelperText } from "@/components/ui/Input";
import { RoleGate } from "@/components/RoleGate";

type VendorProfile = {
  userId: string;
  quotaMonthly: number;
  commissionRule: CommissionRule | null;
  bio: string;
  specialties: string[];
};

function VendorProfilePageInner() {
  const [profile, setProfile] = useState<VendorProfile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [specialtyInput, setSpecialtyInput] = useState("");
  // The quota is held as text so an unset quota shows an empty field instead
  // of a literal 0, which made typed digits read as "050000".
  const [quotaMonthly, setQuotaMonthly] = useState("");
  const user = typeof window !== "undefined" ? getCurrentUser() : null;

  useEffect(() => {
    (async () => {
      try {
        const d = await apiGet<VendorProfile>("/sales/vendor-profile/me");
        setProfile(d);
        setQuotaMonthly(d.quotaMonthly ? String(d.quotaMonthly) : "");
      } catch (e) {
        const msg = (e as Error).message || "";
        if (/not found|404/i.test(msg)) {
          setErr(
            "Aún no tienes un perfil de vendedor. Solicita al administrador que te asigne el rol de vendedor.",
          );
        } else {
          setErr(`No pudimos cargar tu perfil. ${msg}`);
        }
      }
    })();
  }, []);

  const isAdmin = user?.role === "principal_admin";
  const isSelf = !!user && !!profile && user.id === profile.userId;

  const set = <K extends keyof VendorProfile>(k: K, v: VendorProfile[K]) => {
    if (!profile) return;
    setProfile({ ...profile, [k]: v });
  };

  const save = async () => {
    if (!profile) return;
    setSaving(true);
    setToast(null);
    try {
      // Quota is a management figure: the backend only accepts it from the
      // principal admin, so a vendedor saves bio + specialties.
      const payload: Record<string, unknown> = {
        bio: profile.bio || "",
        specialties: profile.specialties || [],
      };
      if (isAdmin) payload.quotaMonthly = Number(quotaMonthly) || 0;
      await apiPatch(`/sales/vendor-profile/${profile.userId}`, payload);
      setToast("Perfil actualizado.");
    } catch (e) {
      setToast(`No pudimos guardar los cambios. ${(e as Error).message}`);
    } finally {
      setSaving(false);
      setTimeout(() => setToast(null), 3500);
    }
  };

  const addSpecialty = () => {
    if (!profile || !specialtyInput.trim()) return;
    const value = specialtyInput.trim();
    if ((profile.specialties || []).includes(value)) return;
    set("specialties", [...(profile.specialties || []), value]);
    setSpecialtyInput("");
  };

  const removeSpecialty = (s: string) => {
    if (!profile) return;
    set("specialties", (profile.specialties || []).filter((x) => x !== s));
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="kicker mb-2">Perfil de vendedor</p>
        <h1 className="font-display text-3xl md:text-4xl font-semibold text-ink-900 tracking-tight">
          Tu configuración.
        </h1>
      </div>

      {err && (
        <div className="card-enterprise p-4 text-sm text-ink-700">{err}</div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <div className="card-enterprise p-6">
          <h2 className="font-display text-xl text-ink-900 mb-4">Datos</h2>
          <div className="space-y-4">
            <div>
              <Label>Nombre</Label>
              <Input value={user?.name || user?.email || ""} disabled />
              <HelperText>
                Cámbialo desde la configuración de tu cuenta.
              </HelperText>
            </div>
            <div>
              <Label>Cuota mensual (MXN)</Label>
              <Input
                type="text"
                inputMode="decimal"
                value={quotaMonthly}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^\d.]/g, "");
                  const [whole, ...rest] = cleaned.split(".");
                  setQuotaMonthly(
                    rest.length
                      ? `${whole}.${rest.join("").slice(0, 2)}`
                      : whole,
                  );
                }}
                placeholder="0"
                disabled={!profile || !isAdmin}
              />
              {!isAdmin && (
                <HelperText>La cuota la define el administrador.</HelperText>
              )}
            </div>
            <div>
              <Label>Bio</Label>
              <textarea
                value={profile?.bio || ""}
                onChange={(e) => set("bio", e.target.value)}
                rows={3}
                disabled={!profile}
                placeholder="Experiencia, industrias y tipo de cliente que atiendes."
                className="w-full bg-white border border-line rounded-lg px-3.5 py-2.5 text-sm text-ink-800 focus:outline-none focus:border-ink focus:ring-4 focus:ring-ink/10 disabled:opacity-60"
              />
            </div>
            <div>
              <Label>Especialidades</Label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(profile?.specialties || []).map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-full bg-canvas-2 border border-line text-ink-700"
                  >
                    {s}
                    <button
                      type="button"
                      onClick={() => removeSpecialty(s)}
                      className="text-ink-500 hover:text-red-600"
                      aria-label={`Quitar ${s}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {(!profile?.specialties || profile.specialties.length === 0) && (
                  <span className="text-xs text-ink-500">
                    Sin especialidades configuradas.
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  value={specialtyInput}
                  onChange={(e) => setSpecialtyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addSpecialty();
                    }
                  }}
                  placeholder="Ej. Constructoras medianas"
                  disabled={!profile}
                />
                <button
                  type="button"
                  onClick={addSpecialty}
                  disabled={!profile}
                  className="btn-secondary shrink-0"
                >
                  Agregar
                </button>
              </div>
            </div>
          </div>

          <div className="divider-hair my-6" />
          <div className="flex items-center justify-between gap-4">
            <div className="text-xs text-ink-500">{toast}</div>
            <button
              type="button"
              onClick={save}
              disabled={saving || !profile}
              className="btn-primary"
            >
              {saving ? "Guardando..." : "Guardar cambios"}
            </button>
          </div>
        </div>

        <div>
          {profile && (
            <CommissionCalculator
              userId={profile.userId}
              initialRule={profile.commissionRule}
              isAdmin={isAdmin}
              isSelf={isSelf}
            />
          )}
          {!profile && !err && (
            <div className="card-enterprise p-6 text-sm text-ink-500">
              Cargando calculadora...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function VendorProfilePage() {
  return (
    <RoleGate allow={["principal_admin","vendedor"]}>
      <VendorProfilePageInner />
    </RoleGate>
  );
}
