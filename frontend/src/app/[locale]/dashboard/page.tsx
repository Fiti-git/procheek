"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getCurrentUser } from "@/lib/api";
import { roleHomePath } from "@/lib/role-home";

/**
 * /dashboard is only an entry point: it sends each role to its own home.
 * Sending everyone to "Mis cursos" left vendedor and capacitador on the
 * "Acceso restringido" screen right after login (BUG-030).
 */
export default function DashboardHome() {
  const router = useRouter();

  useEffect(() => {
    const user = getCurrentUser();
    if (!user) {
      router.replace("/login?returnTo=/dashboard");
      return;
    }
    router.replace(roleHomePath(user.role));
  }, [router]);

  return null;
}
