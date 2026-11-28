import { Repository } from 'typeorm';
import { Course } from './course.entity';
import { CourseModule as CourseModuleEntity } from './course-module.entity';
import { ModuleBlock } from './module-block.entity';

/**
 * Seeds a reference set of interactive blocks onto the NOM-002 course modules
 * so there is a real end-to-end interactive lesson to demo. Idempotent: only
 * seeds a module that has zero blocks yet.
 */
export async function seedNom002Blocks(
  courses: Repository<Course>,
  modules: Repository<CourseModuleEntity>,
  blocks: Repository<ModuleBlock>,
): Promise<{ modulesSeeded: number }> {
  const course = await courses
    .createQueryBuilder('c')
    .where('c.code ILIKE :code', { code: '%002%' })
    .getOne();
  if (!course) return { modulesSeeded: 0 };

  const mods = await modules.find({
    where: { courseId: course.id },
    order: { position: 'ASC' },
  });
  if (mods.length === 0) return { modulesSeeded: 0 };

  let seeded = 0;

  // Module 1 — intro with text, reveal card, and a check question.
  const m1 = mods.find((m) => m.position === 1);
  if (m1 && (await blocks.count({ where: { moduleId: m1.id } })) === 0) {
    await blocks.save([
      blocks.create({
        moduleId: m1.id,
        position: 0,
        blockType: 'text',
        required: false,
        narrationEs:
          'Bienvenido al curso NOM cero cero dos sobre prevención y combate de incendios. ' +
          'En esta lección aprenderás los fundamentos para proteger tu centro de trabajo.',
        payload: {
          body:
            'Bienvenido al curso NOM-002-STPS: Prevención y combate de incendios.\n' +
            'En este módulo conocerás los objetivos de la norma, la terminología clave y los criterios para aprobar (mínimo 90% en el examen).',
        },
      }),
      blocks.create({
        moduleId: m1.id,
        position: 1,
        blockType: 'reveal_card',
        required: true,
        narrationEs:
          'Toca la tarjeta para descubrir qué significa el triángulo del fuego.',
        payload: {
          front: '¿Qué es el "triángulo del fuego"?',
          back:
            'Los tres elementos que debe coexistir para que exista fuego: combustible, oxígeno y calor. ' +
            'Eliminar cualquiera de ellos extingue el fuego.',
        },
      }),
      blocks.create({
        moduleId: m1.id,
        position: 2,
        blockType: 'question',
        required: true,
        narrationEs: 'Responde la siguiente pregunta para continuar.',
        payload: {
          prompt:
            '¿Cuál de estos NO forma parte del triángulo del fuego?',
          multi: false,
          options: [
            { id: 'a', text: 'Combustible', correct: false },
            { id: 'b', text: 'Oxígeno', correct: false },
            { id: 'c', text: 'Nitrógeno', correct: true },
            { id: 'd', text: 'Calor', correct: false },
          ],
        },
      }),
    ]);
    seeded++;
  }

  // Module 1 add-ons — ordering + flashcard deck. These are seeded
  // independently (checked by position) so modules seeded before these block
  // types existed still receive them. Positions 3 and 4 slot after the
  // existing intro/reveal/question blocks.
  if (m1) {
    const hasOrdering =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'ordering' },
      })) > 0;
    if (!hasOrdering) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 3,
          blockType: 'ordering',
          required: true,
          narrationEs:
            'Ordena los pasos para usar un extintor con la técnica P A S O.',
          payload: {
            prompt:
              'Ordena los pasos correctos para usar un extintor (técnica PASO):',
            // Stored in CORRECT order; served shuffled to the student.
            items: [
              { id: 'p', text: 'Jala el seguro (Pin)' },
              { id: 'a', text: 'Apunta a la base del fuego' },
              { id: 's', text: 'Aprieta la palanca (Squeeze)' },
              { id: 'o', text: 'Mueve de lado a lado (barre la base)' },
            ],
          },
        }),
      );
      seeded++;
    }

    const hasDeck =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'flashcard_deck' },
      })) > 0;
    if (!hasDeck) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 4,
          blockType: 'flashcard_deck',
          required: true,
          narrationEs:
            'Repasa los conceptos clave con estas tarjetas antes de continuar.',
          payload: {
            title: 'Repaso: tipos de fuego y extintores',
            cards: [
              {
                id: 'c1',
                front: 'Fuego Clase A',
                back: 'Sólidos comunes: madera, papel, tela. Se apaga con agua o extintor ABC.',
              },
              {
                id: 'c2',
                front: 'Fuego Clase B',
                back: 'Líquidos inflamables: gasolina, aceite, solventes. Usa polvo químico seco o CO₂.',
              },
              {
                id: 'c3',
                front: 'Fuego Clase C',
                back: 'Equipo eléctrico energizado. Usa CO₂ o polvo químico; nunca agua.',
              },
              {
                id: 'c4',
                front: 'Extintor ABC',
                back: 'Polvo químico seco multipropósito: sirve para fuegos A, B y C. El más común en centros de trabajo.',
              },
            ],
          },
        }),
      );
      seeded++;
    }
  }

  // Module 2 — legal framework with callout + question.
  const m2 = mods.find((m) => m.position === 2);
  if (m2 && (await blocks.count({ where: { moduleId: m2.id } })) === 0) {
    await blocks.save([
      blocks.create({
        moduleId: m2.id,
        position: 0,
        blockType: 'text',
        required: false,
        narrationEs:
          'La norma NOM cero cero dos establece las condiciones de prevención y protección contra incendios en los centros de trabajo.',
        payload: {
          body:
            'La NOM-002-STPS establece los requerimientos para la prevención y protección contra incendios en los centros de trabajo, incluyendo brigadas, simulacros y equipo contra incendio.',
        },
      }),
      blocks.create({
        moduleId: m2.id,
        position: 1,
        blockType: 'callout',
        required: false,
        narrationEs:
          'Recuerda: las inspecciones de la STPS pueden solicitar tu certificado DC tres vigente en cualquier momento.',
        payload: {
          body:
            'Importante: Las inspecciones de la STPS pueden solicitar el certificado DC-3 vigente en cualquier momento. Mantén tu capacitación al día.',
        },
      }),
      blocks.create({
        moduleId: m2.id,
        position: 2,
        blockType: 'question',
        required: true,
        narrationEs: 'Responde para demostrar lo aprendido.',
        payload: {
          prompt:
            '¿Cada cuánto deben realizarse simulacros de incendio según la práctica recomendada?',
          multi: false,
          options: [
            { id: 'a', text: 'Al menos una vez al año', correct: true },
            { id: 'b', text: 'Solo cuando hay una emergencia', correct: false },
            { id: 'c', text: 'Nunca son obligatorios', correct: false },
          ],
        },
      }),
    ]);
    seeded++;
  }

  return { modulesSeeded: seeded };
}
