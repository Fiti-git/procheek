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
          timed: true,
          timeSeconds: 20,
          confidence: true,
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

    const hasMatching =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'matching' },
      })) > 0;
    if (!hasMatching) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 5,
          blockType: 'matching',
          required: true,
          narrationEs:
            'Relaciona cada clase de fuego con el agente extintor correcto.',
          payload: {
            prompt: 'Relaciona cada clase de fuego con su extintor:',
            pairs: [
              { id: 'a', left: 'Fuego Clase A (sólidos)', right: 'Agua o ABC' },
              { id: 'b', left: 'Fuego Clase B (líquidos)', right: 'Polvo químico seco' },
              { id: 'c', left: 'Fuego Clase C (eléctrico)', right: 'CO₂' },
            ],
          },
        }),
      );
      seeded++;
    }

    const hasScenario =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'scenario' },
      })) > 0;
    if (!hasScenario) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 6,
          blockType: 'scenario',
          required: true,
          narrationEs:
            'Pon a prueba tu criterio: decide qué harías ante un conato de incendio.',
          payload: {
            prompt: 'Se inicia un conato de incendio en tu área',
            startStepId: 's1',
            steps: [
              {
                id: 's1',
                text: 'Ves fuego pequeño en un bote de basura. ¿Qué haces primero?',
                options: [
                  {
                    id: 'o1',
                    text: 'Dar la voz de alarma y evaluar si es seguro usar el extintor',
                    feedback: 'Correcto: avisar primero protege a todos.',
                    next: 's2',
                    outcome: 'good',
                  },
                  {
                    id: 'o2',
                    text: 'Echarle agua sin saber qué se quema',
                    feedback:
                      'Peligroso: si fuera fuego eléctrico o de líquidos, el agua lo empeora.',
                    next: null,
                    outcome: 'bad',
                  },
                ],
              },
              {
                id: 's2',
                text: 'El fuego es de papel y es pequeño. Tomas el extintor ABC. ¿Cómo lo usas?',
                options: [
                  {
                    id: 'o3',
                    text: 'Técnica PASO: jalar seguro, apuntar a la base, apretar y barrer',
                    feedback:
                      '¡Excelente! Aplicaste la técnica correcta y controlaste el conato.',
                    next: null,
                    outcome: 'good',
                  },
                  {
                    id: 'o4',
                    text: 'Apuntar a las llamas de arriba',
                    feedback:
                      'Incorrecto: hay que atacar la base del fuego, no las llamas.',
                    next: null,
                    outcome: 'bad',
                  },
                ],
              },
            ],
          },
        }),
      );
      seeded++;
    }

    const hasSorting =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'sorting' },
      })) > 0;
    if (!hasSorting) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 7,
          blockType: 'sorting',
          required: true,
          narrationEs:
            'Clasifica cada situación como segura o insegura en el centro de trabajo.',
          payload: {
            prompt: 'Clasifica cada situación: ¿segura o insegura?',
            buckets: [
              { id: 'segura', label: 'Práctica segura' },
              { id: 'insegura', label: 'Práctica insegura' },
            ],
            items: [
              { id: 'i1', text: 'Extintores señalizados y accesibles', bucketId: 'segura' },
              { id: 'i2', text: 'Salidas de emergencia bloqueadas', bucketId: 'insegura' },
              { id: 'i3', text: 'Simulacros de incendio periódicos', bucketId: 'segura' },
              { id: 'i4', text: 'Fumar cerca de líquidos inflamables', bucketId: 'insegura' },
            ],
          },
        }),
      );
      seeded++;
    }

    const hasFill =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'fill_blank' },
      })) > 0;
    if (!hasFill) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 8,
          blockType: 'fill_blank',
          required: true,
          narrationEs: 'Completa la frase clave sobre el triángulo del fuego.',
          payload: {
            prompt: 'Completa la frase:',
            segments: [
              { text: 'El triángulo del fuego está formado por combustible, ' },
              { blankId: 'b1' },
              { text: ' y ' },
              { blankId: 'b2' },
              { text: '.' },
            ],
            blanks: [
              {
                id: 'b1',
                answer: 'oxígeno',
                options: ['oxígeno', 'nitrógeno', 'agua'],
              },
              {
                id: 'b2',
                answer: 'calor',
                options: ['humo', 'calor', 'presión'],
              },
            ],
          },
        }),
      );
      seeded++;
    }

    const hasSlider =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'slider' },
      })) > 0;
    if (!hasSlider) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 9,
          blockType: 'slider',
          required: true,
          narrationEs:
            'Estima cada cuántos meses se recomienda revisar los extintores.',
          payload: {
            prompt:
              '¿Cada cuántos meses se recomienda revisar los extintores? (estima)',
            min: 1,
            max: 24,
            step: 1,
            unit: ' meses',
            answer: 12,
            tolerance: 1,
          },
        }),
      );
      seeded++;
    }

    const hasIntVideo =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'interactive_video' },
      })) > 0;
    if (!hasIntVideo) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 10,
          blockType: 'interactive_video',
          required: true,
          narrationEs:
            'Mira el video y responde las preguntas cuando se detenga.',
          payload: {
            // Real NOM-002 course video served from the frontend.
            videoUrl: '/videos/NOM-002.mp4',
            checkpoints: [
              {
                id: 'cp1',
                atSeconds: 8,
                prompt: '¿Qué debes hacer primero ante un conato de incendio?',
                options: [
                  { id: 'a', text: 'Dar la voz de alarma', correct: true },
                  { id: 'b', text: 'Tomar fotos', correct: false },
                ],
              },
              {
                id: 'cp2',
                atSeconds: 20,
                prompt: 'Si el fuego es incontrolable, ¿qué haces?',
                options: [
                  { id: 'a', text: 'Apagarlo tú solo', correct: false },
                  {
                    id: 'b',
                    text: 'Evacuar y llamar a bomberos',
                    correct: true,
                  },
                ],
              },
            ],
          },
        }),
      );
      seeded++;
    }

    const hasFindHazards =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'find_hazards' },
      })) > 0;
    if (!hasFindHazards) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 12,
          blockType: 'find_hazards',
          required: true,
          narrationEs: 'Toca cada peligro en la escena.',
          payload: {
            prompt: 'Toca cada peligro en la escena',
            imageUrl: '/images/industries/industry-fire.jpg',
            hazards: [
              { id: 'h1', x: 28, y: 55, w: 14, h: 14, label: 'Fuego' },
              { id: 'h2', x: 42, y: 22, w: 12, h: 18, label: 'Humo' },
            ],
          },
        }),
      );
      seeded++;
    }

    const hasLabel =
      (await blocks.count({
        where: { moduleId: m1.id, blockType: 'label_diagram' },
      })) > 0;
    if (!hasLabel) {
      await blocks.save(
        blocks.create({
          moduleId: m1.id,
          position: 11,
          blockType: 'label_diagram',
          required: true,
          narrationEs:
            'Identifica los elementos de seguridad en la imagen.',
          payload: {
            prompt: 'Arrastra cada etiqueta al punto correcto de la escena',
            imageUrl: '/images/industries/industry-fire.jpg',
            targets: [
              { id: 'fuego', x: 35, y: 55 },
              { id: 'humo', x: 45, y: 20 },
              { id: 'salida', x: 80, y: 70 },
            ],
            labels: [
              { id: 'fuego', text: 'Fuego / combustión' },
              { id: 'humo', text: 'Humo' },
              { id: 'salida', text: 'Ruta de evacuación' },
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
