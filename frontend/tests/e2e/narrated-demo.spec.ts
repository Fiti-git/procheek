import { test } from "@playwright/test";

// Longer, narrated product tour with on-screen captions, recorded to MP4.
// Captions are injected as a fixed banner so they are burned into the video.
test.use({ video: "on", viewport: { width: 1366, height: 900 } });

const BASE = "http://localhost:3000";
const API = "http://localhost:4000/api";
const STUDENT = { email: "student@test.mx", password: "Test1234!" };
const ADMIN = { email: "admin@test.mx", password: "Test1234!" };

const wait = (page: any, ms: number) => page.waitForTimeout(ms);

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

// Injects (or updates) a fixed caption banner at the bottom of the page.
async function caption(page: any, title: string, body: string) {
  await page.evaluate(
    ([t, b]: [string, string]) => {
      let el = document.getElementById("__demo_caption__");
      if (!el) {
        el = document.createElement("div");
        el.id = "__demo_caption__";
        el.style.cssText = [
          "position:fixed",
          "left:0",
          "right:0",
          "bottom:0",
          "z-index:2147483647",
          "background:linear-gradient(to top, rgba(10,12,20,0.94), rgba(10,12,20,0.80))",
          "color:#fff",
          "padding:18px 32px 22px",
          "font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif",
          "box-shadow:0 -8px 30px rgba(0,0,0,0.25)",
          "pointer-events:none",
        ].join(";");
        document.body.appendChild(el);
      }
      el.innerHTML =
        `<div style="font-size:20px;font-weight:700;letter-spacing:-0.01em;margin-bottom:4px">${t}</div>` +
        `<div style="font-size:15px;line-height:1.45;opacity:0.9;max-width:900px">${b}</div>`;
    },
    [title, body],
  );
}

async function clearCaption(page: any) {
  await page
    .evaluate(() => document.getElementById("__demo_caption__")?.remove())
    .catch(() => {});
}

test("PROCHECK narrated tour", async ({ page, request }) => {
  test.setTimeout(300000);

  const coursesRaw = await (await request.get(`${API}/courses`)).json();
  const courses = Array.isArray(coursesRaw) ? coursesRaw : coursesRaw.data || [];
  const nom002 = courses.find((c: any) => (c.code || "").includes("002"));
  const mods = await (
    await request.get(`${API}/courses/${nom002.id}/modules`)
  ).json();
  const m1 = mods.find((m: any) => m.position === 1);

  // ---------- INTRO ----------
  await login(page, request, STUDENT);
  await page.goto(`${BASE}/es/dashboard/courses`);
  await page.waitForLoadState("networkidle");
  await caption(
    page,
    "PROCHECK — Plataforma de cursos interactivos",
    "Un recorrido por las nuevas funciones: lecciones interactivas, voz natural, Coach con IA y control total para administradores.",
  );
  await wait(page, 4500);

  await caption(
    page,
    "1. Motivación del estudiante",
    "Puntos (XP), niveles, rachas diarias e insignias para que los estudiantes terminen sus cursos. Y un botón para continuar donde se quedaron.",
  );
  await wait(page, 5000);

  // ---------- LESSON ----------
  await clearCaption(page);
  await page.goto(`${BASE}/es/dashboard/courses/${nom002.id}/learn/${m1.id}`);
  await page.waitForLoadState("networkidle");
  const accept = page.getByRole("button", { name: /Aceptar/i });
  if (await accept.isVisible().catch(() => false)) await accept.click();
  await wait(page, 800);

  await caption(
    page,
    "2. Narración con voz natural",
    "Cada lección se puede escuchar con voz natural (ElevenLabs), con una barra de progreso que sigue la voz.",
  );
  const listen = page.getByRole("button", { name: /Escuchar/i });
  if (await listen.isVisible().catch(() => false)) {
    await listen.click();
    await wait(page, 4500);
    const pauseBtn = page.getByRole("button", { name: /Pausar/i });
    if (await pauseBtn.isVisible().catch(() => false)) await pauseBtn.click();
  }
  await wait(page, 800);

  await caption(
    page,
    "3. Tarjetas para revelar",
    "El estudiante toca una tarjeta para descubrir la respuesta — participa en lugar de solo leer.",
  );
  const card = page.getByText(/Toca para revelar/i).first();
  if (await card.isVisible().catch(() => false)) {
    await card.click();
    await wait(page, 3500);
  }

  await caption(
    page,
    "4. Preguntas de verificación",
    "Preguntas dentro de la lección. Si el estudiante se equivoca, no avanza hasta responder correctamente.",
  );
  const nitrogeno = page.getByRole("button", { name: "Nitrógeno", exact: true });
  if (await nitrogeno.isVisible().catch(() => false)) {
    await nitrogeno.click();
    await wait(page, 700);
    const responder = page.getByRole("button", { name: /^Responder/i });
    if (await responder.isVisible().catch(() => false)) await responder.click();
    await wait(page, 3200);
  }

  await caption(
    page,
    "5. Ordenar pasos (arrastrar y soltar)",
    "El estudiante acomoda pasos en el orden correcto — por ejemplo la técnica PASO para usar un extintor.",
  );
  await page.mouse.wheel(0, 460);
  await wait(page, 4200);

  await caption(
    page,
    "6. Tarjetas de repaso",
    "Un mazo de conceptos clave para repasar antes del examen.",
  );
  await page.mouse.wheel(0, 420);
  await wait(page, 1200);
  const flashcard = page.getByText(/toca para voltear/i).first();
  if (await flashcard.isVisible().catch(() => false)) {
    await flashcard.click();
    await wait(page, 3200);
  }

  await caption(
    page,
    "7. Relacionar parejas",
    "El estudiante une cada concepto con su pareja — por ejemplo, cada clase de fuego con su extintor.",
  );
  await page.mouse.wheel(0, 460);
  await wait(page, 4200);

  await caption(
    page,
    "8. Escenarios con decisiones",
    "Situaciones reales con consecuencias: «Se inicia un incendio, ¿qué haces?». El formato más efectivo para seguridad.",
  );
  await page.mouse.wheel(0, 420);
  await wait(page, 4800);

  // ---------- AI COACH ----------
  await caption(
    page,
    "9. Coach con IA dentro de la lección",
    "El estudiante pregunta lo que no entiende y recibe una respuesta basada en el contenido de la lección.",
  );
  const coachBtn = page.getByRole("button", { name: /Coach IA/i });
  if (await coachBtn.isVisible().catch(() => false)) {
    await coachBtn.click();
    await wait(page, 1200);
    const starter = page
      .getByRole("button", { name: /resumir esta lección/i })
      .first();
    if (await starter.isVisible().catch(() => false)) {
      await starter.click();
      await wait(page, 7000);
    }
    const closeCoach = page.getByRole("button", { name: /Cerrar/i }).first();
    if (await closeCoach.isVisible().catch(() => false)) await closeCoach.click();
  }
  await wait(page, 800);

  // ---------- ADMIN ----------
  await clearCaption(page);
  await login(page, request, ADMIN);
  await page.goto(`${BASE}/es/dashboard/admin/ai-settings`);
  await page.waitForLoadState("networkidle");

  await caption(
    page,
    "10. Control total de la IA (administrador)",
    "El administrador decide las reglas: activar o apagar la IA, modo estricto solo para seguridad, y reglas personalizadas.",
  );
  await wait(page, 5500);

  await caption(
    page,
    "11. Gasto estimado + protección de presupuesto",
    "Límites diarios, tamaño máximo por lección, y un cálculo del gasto mensual en pesos. Nada de sorpresas en la factura.",
  );
  await page.mouse.wheel(0, 420);
  await wait(page, 5500);

  await caption(
    page,
    "12. Registro de actividad (auditoría)",
    "Cada pregunta y cada lección generada queda registrada — incluidas las preguntas bloqueadas fuera de tema.",
  );
  await page.mouse.wheel(0, 900);
  await wait(page, 5500);

  // ---------- GENERATOR + CLOSE ----------
  await clearCaption(page);
  await page.goto(`${BASE}/es/dashboard/admin/integrations`);
  await page.waitForLoadState("networkidle");
  await caption(
    page,
    "13. Claves seguras + generador con IA",
    "Las claves se guardan cifradas. Y desde el editor, pegar un texto genera una lección interactiva completa en segundos.",
  );
  await wait(page, 5500);

  await caption(
    page,
    "PROCHECK está listo",
    "Lecciones interactivas, voz natural, Coach con IA y control total — todo probado y funcionando.",
  );
  await wait(page, 5000);
});
