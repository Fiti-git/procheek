import { launch, loginAs, runFlow, dismissCookieBanner, waitForContent } from '../helpers.mjs';
import { BASE_URL, USERS } from '../config.mjs';

const flow = {
  slug: 'cursos',
  title: 'Cursos y aprendizaje',
  roleAudience: ['employee', 'clientAdmin'],
  steps: [
    {
      title: 'Mis cursos inscritos',
      descEs: 'Al abrir Cursos verás primero los cursos en los que estás inscrito. Desde aquí puedes retomar tu avance o revisar tu catálogo asignado.',
      setup: async (page) => {
        await page.goto(`${BASE_URL}/dashboard/courses`, { waitUntil: 'networkidle' });
        await dismissCookieBanner(page);
      },
      waitMs: 800,
      selectors: {
        a: 'main [class*="grid" i], main ul, main section:has(a[href*="/dashboard/courses/"])',
        b: 'button:has-text("Cursos disponibles"), [role="tab"]:has-text("disponibles")',
        c: 'a[href*="/dashboard/courses/"]',
      },
      labels: {
        a: { es: 'Cursos inscritos', desc: 'Listado de los cursos en los que ya estás participando.', color: '#059669' },
        b: { es: 'Cursos disponibles', desc: 'Cambia a la pestaña del catálogo para inscribirte a nuevos cursos.', color: '#2563EB' },
        c: { es: 'Tarjeta de curso', desc: 'Abre el curso para retomar tu progreso o iniciar el temario.', color: '#DC2626' },
      },
    },
    {
      title: 'Catálogo de cursos disponibles',
      descEs: 'En Cursos disponibles verás el catálogo completo de la organización. Cada tarjeta te permite inscribirte con un solo clic.',
      setup: async (page) => {
        try {
          await page.locator('button:has-text("Cursos disponibles"), [role="tab"]:has-text("disponibles")').first().click({ timeout: 3000 });
        } catch {}
        await page.waitForTimeout(600);
      },
      waitMs: 800,
      selectors: {
        a: 'main [class*="grid" i], main section',
        b: 'main a[href*="/dashboard/courses/"], main [class*="card" i]',
        c: 'button:has-text("Inscribirme"), button:has-text("Inscribir"), a:has-text("Inscribirme")',
      },
      labels: {
        a: { es: 'Catálogo disponible', desc: 'Cursos ofertados por tu organización según tu perfil.', color: '#059669' },
        b: { es: 'Tarjeta de curso', desc: 'Muestra título, duración, nivel y estado de inscripción.', color: '#FBB601' },
        c: { es: 'Botón Inscribirme', desc: 'Te inscribe al curso al momento y agrega el temario a tus cursos.', color: '#DC2626' },
      },
    },
    {
      title: 'Página del curso',
      descEs: 'La página del curso muestra el encabezado con metadatos y el temario dividido en módulos.',
      setup: async (page) => {
        // Open the first enrolled course. This is a client-side nav, so wait
        // for the course content to render (not just networkidle) — otherwise
        // we snapshot the "Cargando curso…" placeholder.
        await page
          .locator('main a[href*="/dashboard/courses/"]')
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForURL(/\/dashboard\/courses\/[^/]+$/, { timeout: 10000 }).catch(() => {});
        await waitForContent(page, 'main h1');
        // Remember the course URL so the quiz step can build a correct path.
        flow._courseUrl = page.url();
      },
      waitMs: 400,
      selectors: {
        a: 'main h1, main header',
        b: 'main ol, main ul:has(a), main [class*="module" i]',
        c: 'main ol a, main ul a, main [class*="module" i] a',
      },
      labels: {
        a: { es: 'Encabezado del curso', desc: 'Nombre, duración, nivel y descripción general del curso.', color: '#059669' },
        b: { es: 'Temario', desc: 'Lista de módulos ordenados que debes completar.', color: '#2563EB' },
        c: { es: 'Primer módulo', desc: 'Abre el primer módulo para comenzar a estudiar.', color: '#DC2626' },
      },
    },
    {
      title: 'Contenido del módulo',
      descEs: 'Al abrir un módulo verás el contenido de estudio (texto o video) y los controles para marcarlo como completado o avanzar al siguiente.',
      setup: async (page) => {
        // Open the first module/lesson. Prefer a real learn link; fall back to
        // the first in-content link. Then wait for the lesson body to render.
        const moduleLink = page
          .locator('main a[href*="/learn/"], main ol a, main ul a, main [class*="module" i] a')
          .first();
        await moduleLink.click({ timeout: 5000 }).catch(() => {});
        await page.waitForURL(/\/learn\//, { timeout: 10000 }).catch(() => {});
        await waitForContent(page, 'main h1, main h2, main article, main [class*="prose" i]');
      },
      waitMs: 400,
      selectors: {
        a: 'main h1, main h2',
        b: 'main article, main [class*="prose" i], main [class*="content" i]',
        c: 'button:has-text("Marcar"), button:has-text("completado")',
        d: 'a:has-text("Siguiente"), button:has-text("Siguiente")',
      },
      labels: {
        a: { es: 'Título del módulo', desc: 'Identifica el módulo que estás estudiando.', color: '#059669' },
        b: { es: 'Contenido del módulo', desc: 'Cuerpo con lectura o video de estudio.', color: '#2563EB' },
        c: { es: 'Marcar como completado', desc: 'Registra tu avance en el módulo actual.', color: '#DC2626' },
        d: { es: 'Siguiente módulo', desc: 'Continúa con el siguiente módulo del temario.', color: '#FBB601' },
      },
    },
    {
      title: 'Evaluación del curso',
      descEs: 'Al final del temario deberás responder la evaluación. Cada pregunta tiene opciones de respuesta única; envía tus respuestas al terminar.',
      setup: async (page) => {
        // Build the quiz URL from the COURSE url captured in step 3, not from
        // whatever /learn/<module> page we happen to be on (the old code stripped
        // the last segment, producing .../learn/quiz and crashing the renderer).
        const courseUrl =
          flow._courseUrl ||
          (page.url().match(/^(.*\/dashboard\/courses\/[^/]+)/) || [])[1] ||
          `${BASE_URL}/dashboard/courses`;
        const quizUrl = `${courseUrl.replace(/\/+$/, '')}/quiz`;
        // `domcontentloaded` (not networkidle) + a content wait: the quiz page
        // streams questions client-side, and networkidle can hang or crash on it.
        await page.goto(quizUrl, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        await waitForContent(page, 'main [class*="question" i], main [role="radiogroup"], main form, main h1, main h2');
      },
      waitMs: 400,
      selectors: {
        a: 'main h1, main h2, main [class*="question" i]',
        b: 'main [role="radiogroup"], main ul:has(input), main form',
        c: 'button[type="submit"], button:has-text("Enviar"), button:has-text("Finalizar")',
      },
      labels: {
        a: { es: 'Pregunta', desc: 'Enunciado de la pregunta actual.', color: '#059669' },
        b: { es: 'Opciones de respuesta', desc: 'Selecciona la respuesta que consideres correcta.', color: '#2563EB' },
        c: { es: 'Enviar evaluación', desc: 'Envía tus respuestas para calificar el examen.', color: '#DC2626' },
      },
    },
  ],
};

const { browser, page } = await launch();
try {
  await loginAs(page, USERS.employee);
  await runFlow(flow, page);
} finally {
  await browser.close();
}
