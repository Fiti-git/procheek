import { test, expect } from "@playwright/test";

const BASE = "http://localhost:3000";
const API = "http://localhost:4000/api";

const STUDENT = { email: "student@test.mx", password: "Test1234!" };

// Resolve NOM-002 course + module 1 ids at runtime.
async function resolveIds(request: any) {
  const courses = await (await request.get(`${API}/courses`)).json();
  const list = Array.isArray(courses) ? courses : courses.data || [];
  const nom002 = list.find((c: any) => (c.code || "").includes("002"));
  const mods = await (
    await request.get(`${API}/courses/${nom002.id}/modules`)
  ).json();
  const m1 = mods.find((m: any) => m.position === 1);
  return { courseId: nom002.id, moduleId: m1.id };
}

test("student completes an interactive lesson", async ({ page, request }) => {
  const { courseId, moduleId } = await resolveIds(request);

  // 1. Log in through the API and inject the token (fast, deterministic).
  const loginRes = await request.post(`${API}/auth/login`, {
    data: STUDENT,
    headers: { "Content-Type": "application/json" },
  });
  expect(loginRes.ok()).toBeTruthy();
  const body = await loginRes.json();
  const token = body.accessToken || body.token;
  const user = {
    ...body.user,
    name:
      body.user.name ||
      [body.user.firstName, body.user.lastName].filter(Boolean).join(" ") ||
      body.user.email,
  };

  // Ensure enrolled.
  await request.post(`${API}/enrollments`, {
    data: { courseId },
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });

  await page.goto(`${BASE}/es`);
  await page.evaluate(
    ({ t, u }) => {
      window.localStorage.setItem("procheck_token", t);
      window.localStorage.setItem("procheck_user", u);
    },
    { t: token, u: JSON.stringify(user) },
  );

  // 2. Open the interactive lesson.
  await page.goto(`${BASE}/es/dashboard/courses/${courseId}/learn/${moduleId}`);
  await expect(page.getByText("Volver al curso")).toBeVisible({
    timeout: 15000,
  });

  // Dismiss the cookie banner so it doesn't cover the answer options.
  const accept = page.getByRole("button", { name: /^aceptar$/i });
  if (await accept.isVisible().catch(() => false)) {
    await accept.click();
  }

  // 3. The narration/listen control should be present.
  await expect(page.getByRole("button", { name: /escuchar/i })).toBeVisible();

  // 4. Next button should be LOCKED initially.
  const lockedNext = page.getByRole("button", { name: /bloqueado/i });
  await expect(lockedNext).toBeVisible();

  // 5. The reveal card content is present (either "toca para revelar" if fresh,
  //    or "RESPUESTA" if already completed in a prior run). Flip if fresh.
  const fresh = page.getByText(/toca para revelar/i).first();
  if (await fresh.isVisible().catch(() => false)) {
    await fresh.click();
  }
  await expect(page.getByText(/triángulo del fuego/i).first()).toBeVisible();

  // 6. The question is rendered.
  await expect(
    page.getByText(/no forma parte del triángulo del fuego/i),
  ).toBeVisible();

  // If the question wasn't already answered in a prior run, test the answer flow.
  const responder = page.getByRole("button", { name: /^responder$/i });
  if (await responder.isVisible().catch(() => false)) {
    // Wrong answer first → rejected. Exact match avoids the reveal-card button,
    // whose answer text also contains the word "combustible".
    const combustible = page.getByRole("button", {
      name: "Combustible",
      exact: true,
    });
    await combustible.scrollIntoViewIfNeeded();
    await combustible.click();
    // If the question asks for a confidence rating, pick one.
    const conf1 = page.getByRole("button", { name: /más o menos/i });
    if (await conf1.isVisible().catch(() => false)) await conf1.click();
    await responder.click();
    await expect(page.getByText(/no es correcto/i)).toBeVisible();

    // Correct answer (Nitrógeno) → accepted.
    await page.waitForTimeout(2500);
    const nitrogeno = page.getByRole("button", {
      name: "Nitrógeno",
      exact: true,
    });
    await nitrogeno.scrollIntoViewIfNeeded();
    await nitrogeno.click();
    const conf2 = page.getByRole("button", { name: /muy seguro/i });
    if (await conf2.isVisible().catch(() => false)) await conf2.click();
    await page.getByRole("button", { name: /^responder$/i }).click();
    await expect(page.getByText(/¡correcto!/i)).toBeVisible();
  }

  // 7. Coach IA floating button present.
  await expect(page.getByRole("button", { name: /coach ia/i })).toBeVisible();

  console.log("Interactive lesson flow passed");
});
