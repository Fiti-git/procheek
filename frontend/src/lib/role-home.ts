// Home page for each role. Single source of truth so the login redirect, the
// /dashboard entry point and the public header all land on a page the role can
// actually open (otherwise vendedor/capacitador hit "Acceso restringido").

export type AppRole =
  | "principal_admin"
  | "vendedor"
  | "capacitador"
  | "client"
  | "client_admin"
  | "subcontractor"
  | "employee";

export function roleHomePath(role: string | null | undefined): string {
  switch (role) {
    case "vendedor":
      return "/dashboard/sales";
    case "capacitador":
      return "/dashboard/trainer";
    case "principal_admin":
      return "/dashboard/reports";
    // Only client_admin can open /dashboard/team — its RoleGate allows
    // principal_admin and client_admin only. Routing `client` or
    // `subcontractor` there would land them on the same "Acceso restringido"
    // screen this mapping exists to prevent; they are students, so they go to
    // their courses.
    case "client_admin":
      return "/dashboard/team";
    case "client":
    case "subcontractor":
      return "/dashboard/courses";
    default:
      return "/dashboard/courses";
  }
}
