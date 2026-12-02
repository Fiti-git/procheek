"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { apiPost, getCurrentUser } from "@/lib/api";

type State = "verifying" | "ok" | "error";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [state, setState] = useState<State>("verifying");
  const [message, setMessage] = useState("");
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // avoid double-run in strict mode
    ran.current = true;
    if (!token) {
      setState("error");
      setMessage("El enlace de verificación es inválido o está incompleto.");
      return;
    }
    apiPost<{ ok: boolean }>("/auth/verify-email", { token })
      .then(() => {
        setState("ok");
        // Reflect verification in the locally stored session so gated features
        // (DC-3 download) unlock immediately without re-login.
        try {
          const u = getCurrentUser();
          if (u) {
            window.localStorage.setItem(
              "procheck_user",
              JSON.stringify({ ...u, isVerified: true }),
            );
          }
        } catch {
          /* ignore */
        }
      })
      .catch((e: unknown) => {
        setState("error");
        setMessage(
          (e as Error)?.message ||
            "No pudimos verificar tu cuenta. El enlace pudo expirar.",
        );
      });
  }, [token]);

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-white border border-line rounded-2xl p-8 text-center">
        {state === "verifying" && (
          <>
            <Loader2 className="h-10 w-10 mx-auto text-ink-400 animate-spin mb-4" />
            <h1 className="font-display text-xl font-semibold text-ink-900">
              Verificando tu cuenta…
            </h1>
          </>
        )}
        {state === "ok" && (
          <>
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 mb-4">
              <CheckCircle2 className="h-7 w-7 text-emerald-600" />
            </div>
            <h1 className="font-display text-xl font-semibold text-ink-900 mb-2">
              ¡Cuenta verificada!
            </h1>
            <p className="text-sm text-ink-600 mb-6">
              Tu cuenta está verificada. Ya puedes descargar tus certificados
              DC-3.
            </p>
            <Link href="/dashboard/certificates" className="btn-primary w-full">
              Ir a mis certificados
            </Link>
          </>
        )}
        {state === "error" && (
          <>
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-red-50 border border-red-200 mb-4">
              <XCircle className="h-7 w-7 text-red-600" />
            </div>
            <h1 className="font-display text-xl font-semibold text-ink-900 mb-2">
              No se pudo verificar
            </h1>
            <p className="text-sm text-ink-600 mb-6">{message}</p>
            <Link href="/dashboard/certificates" className="btn-secondary w-full">
              Ir a mi panel y reenviar
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <VerifyEmailInner />
    </Suspense>
  );
}
