"use client";

import { useEffect, useState } from "react";
import { apiGet, apiPatch, getCurrentUser } from "@/lib/api";
import { Input, Label, HelperText } from "@/components/ui/Input";
import { RoleGate } from "@/components/RoleGate";

type TrainerProfile = {
  userId: string;
  stpsRegistration: string;
  rfc: string;
  hourlyRate: number;
  bio: string;
  specialties: string[];
};

// RFC (Registro Federal de Contribuyentes): 4 letters + YYMMDD + 3-char
// homoclave for a persona física (13), 3 letters for a persona moral (12).
// Mirrors the backend rule in update-trainer-profile.dto.ts.
const RFC_REGEX =
  /^([A-ZÑ&]{3,4})\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z\d]{2}[A-Z\d]$/;
// The STPS registration is intentionally NOT format-enforced. Research into the
// Agente Capacitador Externo number (Dec 2026) found that the official DC-3
// format has no field for it at all -- it asks only for the agent's NAME -- so
// there is no authoritative spec to validate against. STPS's own SIRCE guide
// does establish the usual shape (the agent's RFC plus a 4-digit terminacion,
// e.g. GOML-910814-KU3-0005) but contradicts itself on the suffix, writing both
// "0005" and "005". Rejecting a valid registration would put a wrong value on a
// legal constancia, which is far worse than accepting an unusual one -- so the
// pattern below only drives a SOFT hint and never blocks saving.
const STPS_MAX_LEN = 64;

/** The common shape: RFC (12-13 chars) + 4 digits, hyphens optional. */
const STPS_HINT_REGEX = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\d{4}$/;

/** Uppercase and strip spaces/hyphens, so punctuation variants compare equal. */
function plainStps(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, "");
}

/** True when the value is present but does not look like the usual shape.
 *  Advisory only -- callers must not use this to prevent a save. */
function stpsLooksUnusual(raw: string): boolean {
  const v = plainStps(raw.trim());
  if (!v) return false; // empty is fine: the field is optional
  return !STPS_HINT_REGEX.test(v);
}

function TrainerProfilePageInner() {
  const [profile, setProfile] = useState<TrainerProfile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [fieldErrs, setFieldErrs] = useState<Record<string, string>>({});
  const [specialtyInput, setSpecialtyInput] = useState("");
  // The hourly rate is held as text so an unset rate shows an empty field
  // instead of a literal 0, which made typed digits read as "0450".
  const [hourlyRate, setHourlyRate] = useState("");
  const user = typeof window !== "undefined" ? getCurrentUser() : null;

  useEffect(() => {
    (async () => {
      try {
        const d = await apiGet<TrainerProfile>("/training/trainer-profile/me");
        setProfile(d);
        setHourlyRate(d.hourlyRate ? String(d.hourlyRate) : "");
      } catch (e) {
        const msg = (e as Error).message || "";
        if (/not found|404/i.test(msg)) {
          setErr(
            "Aún no tienes un perfil de capacitador. Solicita al administrador que te asigne el rol de capacitador.",
          );
        } else {
          setErr(msg);
        }
      }
    })();
  }, []);

  const set = <K extends keyof TrainerProfile>(k: K, v: TrainerProfile[K]) => {
    if (!profile) return;
    setProfile({ ...profile, [k]: v });
  };

  // RFC and STPS registration end up printed on the DC-3 constancia, so the
  // format is validated before saving instead of being accepted as free text.
  const validate = (p: TrainerProfile) => {
    const errs: Record<string, string> = {};
    // Only validated when non-empty: a trainer with a blank (or legacy
    // malformed) RFC must still be able to edit the other fields on this form.
    const rfc = (p.rfc || "").trim().toUpperCase();
    if (rfc && !RFC_REGEX.test(rfc)) {
      // A profile saved before this validation existed can hold a malformed
      // RFC. The form resends every field, so that stored value would block
      // unrelated edits — say so, and point at the way out (correct it, or
      // clear the field to save the rest).
      errs.rfc =
        "RFC inválido. Debe tener 12 caracteres (persona moral) o 13 (persona física), p. ej. XAXX010101000. Corrígelo o deja el campo vacío para guardar los demás cambios.";
    }
    const stps = (p.stpsRegistration || "").trim();
    if (stps.length > STPS_MAX_LEN) {
      errs.stpsRegistration = "El registro STPS es demasiado largo.";
    }
    setFieldErrs(errs);
    return Object.keys(errs).length === 0;
  };

  const save = async () => {
    if (!profile) return;
    if (!validate(profile)) {
      setToast("Revisa los campos marcados.");
      setTimeout(() => setToast(null), 3500);
      return;
    }
    setSaving(true);
    setToast(null);
    try {
      await apiPatch(`/training/trainer-profile/${profile.userId}`, {
        stpsRegistration: (profile.stpsRegistration || "").trim(),
        rfc: (profile.rfc || "").trim().toUpperCase(),
        hourlyRate: Number(hourlyRate) || 0,
        bio: profile.bio,
        specialties: profile.specialties,
      });
      setToast("Perfil actualizado.");
    } catch (e) {
      setToast(`Error: ${(e as Error).message}`);
    } finally {
      setSaving(false);
      setTimeout(() => setToast(null), 3500);
    }
  };

  const addSpecialty = () => {
    if (!profile || !specialtyInput.trim()) return;
    if (profile.specialties.includes(specialtyInput.trim())) return;
    set("specialties", [...profile.specialties, specialtyInput.trim()]);
    setSpecialtyInput("");
  };

  const removeSpecialty = (s: string) => {
    if (!profile) return;
    set(
      "specialties",
      profile.specialties.filter((x) => x !== s),
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="kicker mb-2">Perfil de capacitador</p>
        <h1 className="font-display text-3xl md:text-4xl font-semibold text-ink-900 tracking-tight">
          Tu registro STPS.
        </h1>
      </div>

      {err && (
        <div className="card-enterprise p-4 text-sm text-ink-700">{err}</div>
      )}

      {profile && (
        <div className="card-enterprise p-6 max-w-3xl">
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label>Nombre</Label>
              <Input value={user?.name || user?.email || ""} disabled />
            </div>
            <div>
              <Label>Registro STPS</Label>
              <Input
                value={profile.stpsRegistration || ""}
                onChange={(e) => set("stpsRegistration", e.target.value)}
                placeholder="GOML-910814-KU3-0005"
                maxLength={STPS_MAX_LEN}
                aria-invalid={!!fieldErrs.stpsRegistration}
                className={fieldErrs.stpsRegistration ? "border-red-400" : ""}
              />
              {fieldErrs.stpsRegistration ? (
                <HelperText className="text-red-600">
                  {fieldErrs.stpsRegistration}
                </HelperText>
              ) : stpsLooksUnusual(profile.stpsRegistration || "") ? (
                // Advisory only. The value saves exactly as typed -- see the
                // note on STPS_HINT_REGEX for why this never blocks.
                <HelperText className="text-amber-700">
                  Normalmente el registro es el RFC del agente seguido de 4
                  dígitos, p. ej. GOML-910814-KU3-0005. Puedes guardarlo tal
                  como está; si no coincide, verifícalo en agentes.stps.gob.mx.
                </HelperText>
              ) : (
                <HelperText>
                  Constancia como Agente Capacitador Externo.
                </HelperText>
              )}
            </div>
            <div>
              <Label>RFC</Label>
              <Input
                value={profile.rfc || ""}
                onChange={(e) => set("rfc", e.target.value.toUpperCase())}
                placeholder="XAXX010101000"
                maxLength={13}
                aria-invalid={!!fieldErrs.rfc}
                className={`field-mono ${
                  fieldErrs.rfc ? "border-red-400" : ""
                }`}
              />
              {fieldErrs.rfc ? (
                <HelperText className="text-red-600">{fieldErrs.rfc}</HelperText>
              ) : (
                <HelperText>
                  12 caracteres (persona moral) o 13 (persona física). Se imprime
                  en la constancia DC-3.
                </HelperText>
              )}
            </div>
            <div>
              <Label>Tarifa por hora (MXN)</Label>
              <Input
                type="text"
                inputMode="decimal"
                value={hourlyRate}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^\d.]/g, "");
                  const [whole, ...rest] = cleaned.split(".");
                  setHourlyRate(
                    rest.length
                      ? `${whole}.${rest.join("").slice(0, 2)}`
                      : whole,
                  );
                }}
                placeholder="0"
              />
            </div>
            <div className="md:col-span-2">
              <Label>Bio</Label>
              <textarea
                value={profile.bio || ""}
                onChange={(e) => set("bio", e.target.value)}
                rows={4}
                className="w-full bg-white border border-line rounded-lg px-3.5 py-2.5 text-sm text-ink-800 focus:outline-none focus:border-ink focus:ring-4 focus:ring-ink/10"
                placeholder="Experiencia, industrias, NOM que dominas."
              />
            </div>
            <div className="md:col-span-2">
              <Label>Especialidades</Label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {profile.specialties.map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-full bg-canvas-2 border border-line text-ink-700"
                  >
                    {s}
                    <button
                      type="button"
                      onClick={() => removeSpecialty(s)}
                      className="text-ink-500 hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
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
                  placeholder="Ej. NOM-009 trabajos en altura"
                />
                <button
                  type="button"
                  onClick={addSpecialty}
                  className="btn-secondary shrink-0"
                >
                  Agregar
                </button>
              </div>
            </div>
          </div>

          <div className="divider-hair my-6" />
          <div className="flex items-center justify-between">
            <div className="text-xs text-ink-500">{toast}</div>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="btn-primary"
            >
              {saving ? "Guardando..." : "Guardar cambios"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TrainerProfilePage() {
  return (
    <RoleGate allow={["principal_admin","capacitador"]}>
      <TrainerProfilePageInner />
    </RoleGate>
  );
}
