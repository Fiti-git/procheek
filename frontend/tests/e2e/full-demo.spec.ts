import { test } from "@playwright/test";

// Full product walkthrough recorded to a real MP4 for the client.
// Covers: student interactive lesson (all block types), gamification,
// live AI Coach, and the admin AI governance + spend dashboard.
test.use({ video: "on", viewport: { width: 1366, height: 900 } });

const BASE = "http://localhost:3000";
const API = "http://localhost:4000/api";
const STUDENT = { email: "student@test.mx", password: "Test1234!" };
const ADMIN = { email: "admin@test.mx", password: "Test1234!" };

const pause = (page: any, ms = 1100) => page.waitForTimeout(ms);

async function login(page: any, request: any, creds: any) {
  const res = await request.post(`${API}/auth/login`, { data: creds });
  const body = await res.json();
  await page.addInitScript(
    ([token, user]) => {
      localStorage.setItem("procheck_token", token);
      localStorage.setItem("procheck_user", JSON.stringify(user));
    },
    [body.accessToken, body.user],
  );
}

test("PROCHECK full demo — student + AI + admin", async ({ page, request }) => {
  test.setTimeout(180000);

  // Resolve the NOM-002 course + its first module.
  const coursesRaw = await (await request.get(`${API}/courses`)).json();
  const courses = Array.isArray(coursesRaw) ? coursesRaw : coursesRaw.data || [];
  const nom002 = courses.find((c: any) => (c.code || "").includes("002"));
  const mods = await (
    await request.get(`${API}/courses/${nom002.id}/modules`)
  ).json();
  const m1 = mods.find((m: any) => m.position === 1);

  // ---------- PART 1: STUDENT ----------
  await login(page, request, STUDENT);

  // Courses dashboard: gamification stats + resume banner.
  await page.goto(`${BASE}/es/dashboard/courses`);
  await page.waitForLoadState("networkidle");
  await pause(page, 1600);

  // Open the interactive lesson.
  await page.goto(
    `${BASE}/es/dashboard/courses/${nom002.id}/learn/${m1.id}`,
  );
  await page.waitForLoadState("networkidle");
  await pause(page, 1400);

  // Dismiss cookie banner if present.
  const accept = page.getByRole("button", { name: /Aceptar/i });
  if (await accept.isVisible().catch(() => false)) {
    await accept.click();
    await pause(page, 500);
  }

  // Play the natural-voice narration briefly.
  const listen = page.getByRole("button", { name: /Escuchar/i });
  if (await listen.isVisible().catch(() => false)) {
    await listen.click();
    await pause(page, 2600);
    const pauseBtn = page.getByRole("button", { name: /Pausar/i });
    if (await pauseBtn.isVisible().catch(() => false)) await pauseBtn.click();
  }
  await pause(page, 800);

  // Flip the reveal card.
  const card = page.getByText(/Toca para revelar/i).first();
  if (await card.isVisible().catch(() => false)) {
    await card.click();
    await pause(page, 1200);
  }

  // Answer the question correctly (Nitrógeno).
  const nitrogeno = page.getByRole("button", { name: "Nitrógeno", exact: true });
  if (await nitrogeno.isVisible().catch(() => false)) {
    await nitrogeno.click();
    await pause(page, 500);
    const responder = page.getByRole("button", { name: /^Responder/i });
    if (await responder.isVisible().catch(() => false)) {
      await responder.click();
      await pause(page, 1400);
    }
  }

  // Scroll through the ordering, flashcards, matching and scenario blocks.
  await page.mouse.wheel(0, 500);
  await pause(page, 1200);
  await page.mouse.wheel(0, 500);
  await pause(page, 1200);

  // Flip a flashcard.
  const flashcard = page.getByText(/toca para voltear/i).first();
  if (await flashcard.isVisible().catch(() => false)) {
    await flashcard.click();
    await pause(page, 1200);
  }
  await page.mouse.wheel(0, 500);
  await pause(page, 1400);

  // Open the AI Coach and ask a real question (live Claude).
  const coachBtn = page.getByRole("button", { name: /Coach IA/i });
  if (await coachBtn.isVisible().catch(() => false)) {
    await coachBtn.click();
    await pause(page, 1000);
    const starter = page
      .getByRole("button", { name: /resumir esta lección/i })
      .first();
    if (await starter.isVisible().catch(() => false)) {
      await starter.click();
      // Wait for the live AI reply to stream in.
      await pause(page, 6000);
    }
    const closeCoach = page.getByRole("button", { name: /Cerrar/i }).first();
    if (await closeCoach.isVisible().catch(() => false)) {
      await closeCoach.click();
      await pause(page, 600);
    }
  }

  // ---------- PART 2: ADMIN AI CONTROLS ----------
  await login(page, request, ADMIN);
  await page.goto(`${BASE}/es/dashboard/admin/ai-settings`);
  await page.waitForLoadState("networkidle");
  await pause(page, 2000);

  // Scroll through the governance controls.
  await page.mouse.wheel(0, 600);
  await pause(page, 1600);
  await page.mouse.wheel(0, 600);
  await pause(page, 1600);
  await page.mouse.wheel(0, 600);
  await pause(page, 2000);

  // Show the Integrations page (keys configured).
  await page.goto(`${BASE}/es/dashboard/admin/integrations`);
  await page.waitForLoadState("networkidle");
  await pause(page, 2400);
});
