"use client";

import AppointmentsList from "@/components/AppointmentsList";
import { RoleGate } from "@/components/RoleGate";

function SalesAppointmentsPageInner() {
  // Sales-assigned appointments only. /training/appointments returns the
  // capacitador agenda, which would mix the two profiles.
  return (
    <AppointmentsList
      endpoint="/sales/appointments"
      title="Mis citas."
      kicker="Citas"
    />
  );
}

export default function SalesAppointmentsPage() {
  return (
    <RoleGate allow={["principal_admin","vendedor"]}>
      <SalesAppointmentsPageInner />
    </RoleGate>
  );
}
