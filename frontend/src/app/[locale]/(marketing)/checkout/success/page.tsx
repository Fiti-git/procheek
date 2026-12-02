"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, AlertTriangle } from "lucide-react";

function SuccessContent() {
  const params = useSearchParams();
  const paymentId = params.get("paymentId") || "";
  const isNewAccount = params.get("newAccount") === "1";

  const [creds, setCreds] = useState<{ email: string; password: string } | null>(
    null,
  );

  // Read the just-created account credentials from sessionStorage (set by the
  // checkout page) and immediately clear them so they're shown only once.
  useEffect(() => {
    if (!isNewAccount) return;
    try {
      const raw = window.sessionStorage.getItem("procheck_new_account");
      if (raw) {
        setCreds(JSON.parse(raw));
        window.sessionStorage.removeItem("procheck_new_account");
      }
    } catch {
      /* ignore */
    }
  }, [isNewAccount]);

  return (
    <div className="bg-canvas min-h-screen">
      <div className="container-page py-16 md:py-24">
        <div className="max-w-xl mx-auto text-center">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 mb-6">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
          </div>
          <p className="kicker mb-3">Confirmación</p>
          <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-semibold text-ink-900 tracking-tight leading-[1.08] [hyphens:none] break-words">
            ¡Pedido confirmado!
          </h1>
          <p className="mt-4 text-sm text-ink-700 leading-relaxed">
            Tu inscripción a los cursos comprados se activa de forma automática,
            así que puedes comenzar de inmediato desde tu panel.
          </p>

          {creds && (
            <div className="mt-8 bg-white border-2 border-coral-300 rounded-xl p-5 text-left">
              <div className="flex items-center gap-2 mb-3">
                <KeyRound className="h-4 w-4 text-coral-600" />
                <span className="text-sm font-semibold text-ink-900">
                  Tu cuenta de alumno
                </span>
              </div>
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-ink-500 font-medium">
                    Correo
                  </dt>
                  <dd className="font-mono text-ink-900 break-all">
                    {creds.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-ink-500 font-medium">
                    Contraseña
                  </dt>
                  <dd className="font-mono text-ink-900 break-all">
                    {creds.password}
                  </dd>
                </div>
              </dl>
              <div className="mt-3 flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>
                  Guarda estos datos ahora: por seguridad no se muestran de
                  nuevo. Ya iniciaste sesión en este dispositivo. Para descargar
                  tu certificado DC-3 deberás verificar tu cuenta.
                </span>
              </div>
            </div>
          )}

          {paymentId && (
            <div className="mt-8 bg-white border border-line rounded-xl p-5 text-left">
              <div className="text-[10px] uppercase tracking-widest text-ink-500 font-medium mb-1.5">
                ID de pago
              </div>
              <div className="font-mono text-sm text-ink-900 break-all">
                {paymentId}
              </div>
            </div>
          )}

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link href="/dashboard/courses" className="btn-primary w-full sm:w-auto">
              Ver mis cursos
            </Link>
            <Link href="/courses" className="btn-secondary w-full sm:w-auto">
              Volver al catálogo
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense fallback={<div className="bg-canvas min-h-screen" />}>
      <SuccessContent />
    </Suspense>
  );
}
