import { test, expect } from "@playwright/test";

// Full narrated walkthrough recorded to video for the client demo.
test.use({ video: "on", viewport: { width: 1280, height: 800 } });

const BASE = "http://localhost:3000";
const API = "http://localhost:4000/api";
const STUDENT = { email: "student@test.mx", password: "Test1234!" };

const pause = (page: any, ms = 900) => page.waitForTimeout(ms);

test("interactive lesson full walkthrough", async ({ page, request }) => {
  // Resolve ids.
  const courses = await (await request.get(`${API}/courses`)).json();
  const list = Array.isArray(courses) ? courses : courses.data || [];
  const nom002 = list.find((c: any) => (c.code || "").includes("002"));
  const mods = await (
    await request.get(`${API}/courses/${nom002.id}/modules`)
  ).json();
  const m1 = mods.find((m: any) => m.position === 1);

  // Login + ensure enrolled + reset progress for a clean demo.
  const lr = await request.post(`${API}/auth/login`, {
    data: STUDENT,
    headers: { "Content-Type": "application/json" },
  });
  const b = await lr.json();
  const token = b.accessToken || b.token;
  const user = { ...b.user, name: b.user.email };
  await request.post(`${API}/enrollments`, {
    data: { courseId: nom002.id },
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });

  await page.goto(`${BASE}/es`);
  await page.evaluate(
    ({ t, u }) => {
      localStorage.setItem("procheck_token", t);
      localStorage.setItem("procheck_user", u);
    },
    { t: token, u: JSON.stringify(user) },
  );

  // Open the lesson.
  await page.goto(
    `${BASE}/es/dashboard/courses/${nom002.id}/learn/${m1.id}`,
  );
  await expect(page.getByText("Volver al curso")).toBeVisible({
    timeout: 15000,
  });
  await pause(page);

  // Dismiss cookie banner.
  const accept = page.getByRole("button", { name: /^aceptar$/i });
  if (await accept.isVisible().catch(() => false)) {
    await accept.click();
    await pause(page, 500);
  }

  // Show locked Next.
  await page.getByRole("button", { name: /bloqueado/i }).scrollIntoViewIfNeeded();
  await pause(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await pause(page);

  // Flip the reveal card.
  const fresh = page.getByText(/toca para revelar/i).first();
  if (await fresh.isVisible().catch(() => false)) {
    await fresh.scrollIntoViewIfNeeded();
    await pause(page, 600);
    await fresh.click();
    await pause(page, 1200);
  }

  // Answer: wrong first (to show rejection), then correct.
  const responder = page.getByRole("button", { name: /^responder$/i });
  if (await responder.isVisible().catch(() => false)) {
    const wrong = page.getByRole("button", { name: "Combustible", exact: true });
    await wrong.scrollIntoViewIfNeeded();
    await pause(page, 700);
    await wrong.click();
    await pause(page, 500);
    await responder.click();
    await expect(page.getByText(/no es correcto/i)).toBeVisible();
    await pause(page, 1800);

    const right = page.getByRole("button", { name: "Nitrógeno", exact: true });
    await right.scrollIntoViewIfNeeded();
    await pause(page, 600);
    await right.click();
    await pause(page, 500);
    await page.getByRole("button", { name: /^responder$/i }).click();
    await expect(page.getByText(/¡correcto!/i)).toBeVisible();
    await pause(page, 1500);
  }

  // Open the AI Coach drawer and send a question.
  const coachBtn = page.getByRole("button", { name: /coach ia/i });
  await coachBtn.scrollIntoViewIfNeeded();
  await pause(page, 600);
  await coachBtn.click();
  await pause(page, 1000);
  const coachInput = page.getByPlaceholder(/escribe tu pregunta/i);
  if (await coachInput.isVisible().catch(() => false)) {
    await coachInput.fill("¿Qué es el triángulo del fuego?");
    await pause(page, 700);
    await coachInput.press("Enter");
    // Wait for either a reply or the fallback message.
    await pause(page, 3500);
  }

  // Show Next now (likely unlocked after narration completes in real use; here
  // we just show the state).
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }),
  );
  await pause(page, 1500);

  console.log("Walkthrough recorded");
});
