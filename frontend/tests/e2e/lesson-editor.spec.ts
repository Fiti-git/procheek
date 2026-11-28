import { test, expect } from "@playwright/test";

const BASE = "http://localhost:3000";
const API = "http://localhost:4000/api";

const ADMIN = { email: "admin@test.mx", password: "Test1234!" };

test("admin opens the lesson editor and adds a block", async ({
  page,
  request,
}) => {
  // Resolve NOM-002 module 1.
  const courses = await (await request.get(`${API}/courses`)).json();
  const list = Array.isArray(courses) ? courses : courses.data || [];
  const nom002 = list.find((c: any) => (c.code || "").includes("002"));
  const mods = await (
    await request.get(`${API}/courses/${nom002.id}/modules`)
  ).json();
  const m1 = mods.find((m: any) => m.position === 1);

  // Log in as admin via API, inject token.
  const loginRes = await request.post(`${API}/auth/login`, {
    data: ADMIN,
    headers: { "Content-Type": "application/json" },
  });
  const body = await loginRes.json();
  const token = body.accessToken || body.token;
  const user = { ...body.user, name: body.user.email };

  await page.goto(`${BASE}/es`);
  await page.evaluate(
    ({ t, u }) => {
      window.localStorage.setItem("procheck_token", t);
      window.localStorage.setItem("procheck_user", u);
    },
    { t: token, u: JSON.stringify(user) },
  );

  // Open the editor.
  await page.goto(
    `${BASE}/es/dashboard/admin/courses/${nom002.id}/lessons/${m1.id}/editor`,
  );

  await expect(
    page.getByRole("heading", { name: /editor de lección interactiva/i }),
  ).toBeVisible({ timeout: 15000 });

  // The add-block palette is present.
  await expect(page.getByText(/agregar bloque/i)).toBeVisible();

  // Add a "Texto" block.
  await page.getByRole("button", { name: /^texto$/i }).click();

  // Preview works.
  await page.getByRole("button", { name: /vista previa/i }).click();
  await expect(page.getByText(/vista previa del alumno/i)).toBeVisible();

  console.log("Lesson editor flow passed");
});
