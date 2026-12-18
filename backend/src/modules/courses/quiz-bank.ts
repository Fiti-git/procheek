/**
 * PROCHECK quiz bank.
 *
 * Every course's final exam is 10 questions, pass mark 90% (9 of 10).
 *
 * BUG-044: `QUIZ_BY_CODE` was shipped empty, so `getQuizForCode` fell through
 * to `GENERIC_QUIZ` for every course. The NOM-017 (EPP) exam therefore asked
 * what "DC-3" stands for and who issues the NOMs, and shared question 1 with
 * NOM-002 — an exam that assesses none of the standard it certifies, while
 * gating a legally meaningful DC-3. Each NOM below now has its own bank built
 * on that standard's own subject matter.
 *
 * Scope note: these questions test the SUBJECT of each standard (what EPP
 * protects what, how a fire extinguisher is used, why a confined space is
 * tested before entry) rather than quoting article numbers, table rows or
 * numeric thresholds from the published NOM text. That is deliberate — a
 * wrong citation on an exam that gates a DC-3 is worse than no citation. If
 * the client wants article-level questions, the content has to come from them
 * or from the current DOF text of each standard.
 *
 * IMPORTANT: `correctIndex` is server-only. Never expose it over HTTP.
 */

export type QuizQuestion = {
  id: string;
  text: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
};

export const GENERIC_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    text: '¿Cuál es el porcentaje mínimo aprobatorio del examen para obtener la constancia DC-3?',
    options: ['70%', '80%', '90%', '100%'],
    correctIndex: 2,
  },
  {
    id: 'q2',
    text: '¿Qué autoridad mexicana emite la normativa oficial (NOM) en materia de seguridad y salud en el trabajo?',
    options: ['IMSS', 'STPS', 'PROFEPA', 'SEMARNAT'],
    correctIndex: 1,
  },
  {
    id: 'q3',
    text: '¿Qué significan las siglas DC-3?',
    options: [
      'Documento de Capacitación 3',
      'Constancia de Competencias o de Habilidades Laborales',
      'Declaración de Cumplimiento 3',
      'Diploma de Certificación 3',
    ],
    correctIndex: 1,
  },
  {
    id: 'q4',
    text: 'Ante un accidente laboral, ¿cuál es la primera acción correcta del personal capacitado?',
    options: [
      'Retirar al accidentado del lugar sin evaluar',
      'Evaluar la escena y garantizar la seguridad antes de intervenir',
      'Grabar el incidente para la investigación',
      'Continuar con las actividades normales',
    ],
    correctIndex: 1,
  },
  {
    id: 'q5',
    text: 'El equipo de protección personal (EPP) debe utilizarse:',
    options: [
      'Solo cuando lo solicite la autoridad',
      'Únicamente durante inspecciones',
      'Siempre que exista el riesgo para el que fue diseñado',
      'Solo si el trabajador lo considera necesario',
    ],
    correctIndex: 2,
  },
  {
    id: 'q6',
    text: '¿Cuál es el objetivo principal de una Comisión de Seguridad e Higiene?',
    options: [
      'Sancionar a los trabajadores que incumplan reglas',
      'Investigar accidentes y proponer medidas preventivas',
      'Sustituir a la STPS en las inspecciones',
      'Elaborar el reglamento interno de trabajo',
    ],
    correctIndex: 1,
  },
  {
    id: 'q7',
    text: 'La constancia DC-3 debe expedirse:',
    options: [
      'Al inicio de la relación laboral',
      'Al concluir un evento de capacitación reconocido',
      'Cada vez que hay una inspección',
      'Solo cuando el trabajador la solicite',
    ],
    correctIndex: 1,
  },
  {
    id: 'q8',
    text: 'Un riesgo laboral se define como:',
    options: [
      'Cualquier accidente ocurrido en horas de trabajo',
      'La probabilidad de que un peligro cause daño a la salud o seguridad',
      'Únicamente lesiones físicas graves',
      'Un descuido del trabajador',
    ],
    correctIndex: 1,
  },
  {
    id: 'q9',
    text: '¿Cuál es la vigencia recomendada de la constancia DC-3 para efectos de recertificación?',
    options: ['6 meses', '1 año', '2 años', 'Indefinida'],
    correctIndex: 2,
  },
  {
    id: 'q10',
    text: '¿Quién es el responsable último de proveer condiciones seguras de trabajo?',
    options: [
      'El trabajador',
      'El sindicato',
      'El patrón / empleador',
      'La Secretaría del Trabajo',
    ],
    correctIndex: 2,
  },
];

/** NOM-017-STPS — Equipo de protección personal (EPP). */
const NOM_017_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    text: 'El equipo de protección personal (EPP) se considera una medida de control:',
    options: [
      'De primera elección, antes que cualquier otra',
      'De último recurso, cuando el riesgo no pudo eliminarse ni controlarse en la fuente',
      'Exclusiva para visitantes y contratistas',
      'Opcional, a criterio de cada trabajador',
    ],
    correctIndex: 1,
  },
  {
    id: 'q2',
    text: '¿Con base en qué debe seleccionarse el EPP de cada puesto de trabajo?',
    options: [
      'En el precio del equipo disponible',
      'En el análisis de los riesgos a los que está expuesto el trabajador en ese puesto',
      'En la talla promedio del personal',
      'En lo que use la empresa vecina',
    ],
    correctIndex: 1,
  },
  {
    id: 'q3',
    text: '¿Quién debe cubrir el costo del equipo de protección personal?',
    options: [
      'El trabajador, descontado de su salario',
      'El patrón, que debe proporcionarlo sin costo para el trabajador',
      'Se divide por partes iguales',
      'El sindicato',
    ],
    correctIndex: 1,
  },
  {
    id: 'q4',
    text: 'Para protección respiratoria contra polvos y partículas se utiliza:',
    options: [
      'Un respirador con filtro para partículas',
      'Lentes de seguridad con protección lateral',
      'Guantes de carnaza',
      'Tapones auditivos',
    ],
    correctIndex: 0,
  },
  {
    id: 'q5',
    text: 'Contra ruido excesivo, el EPP adecuado es:',
    options: [
      'Careta facial',
      'Tapones auditivos u orejeras',
      'Mandil de PVC',
      'Botas dieléctricas',
    ],
    correctIndex: 1,
  },
  {
    id: 'q6',
    text: 'Para manipular productos químicos corrosivos, los guantes adecuados son:',
    options: [
      'Guantes de algodón',
      'Guantes de carnaza para soldadura',
      'Guantes resistentes al químico específico que se maneja (p. ej. nitrilo o neopreno)',
      'Cualquier guante, mientras cubra la mano',
    ],
    correctIndex: 2,
  },
  {
    id: 'q7',
    text: 'Si un trabajador detecta que su EPP está dañado o desgastado, debe:',
    options: [
      'Repararlo él mismo con cinta adhesiva',
      'Seguir usándolo hasta el fin del turno',
      'Reportarlo y solicitar su reemplazo antes de continuar la actividad',
      'Prestarlo a otro compañero',
    ],
    correctIndex: 2,
  },
  {
    id: 'q8',
    text: 'Antes de entregar el EPP, el patrón debe:',
    options: [
      'Capacitar y adiestrar al trabajador sobre su uso, mantenimiento, limitaciones y cuidado',
      'Únicamente pedir la firma de recibido',
      'Esperar a la primera inspección de la STPS',
      'Solicitar un examen médico anual',
    ],
    correctIndex: 0,
  },
  {
    id: 'q9',
    text: 'Para trabajos de soldadura, la protección ocular y facial adecuada es:',
    options: [
      'Lentes de seguridad transparentes',
      'Careta de soldar con cristal filtrante del grado adecuado al proceso',
      'Goggles de ventilación directa',
      'No se requiere protección ocular',
    ],
    correctIndex: 1,
  },
  {
    id: 'q10',
    text: 'En las áreas donde el uso de EPP es obligatorio, el centro de trabajo debe:',
    options: [
      'Informarlo solo en la inducción del primer día',
      'Colocar señalización visible que indique el EPP requerido en esa área',
      'Confiar en que el personal lo recuerde',
      'Dejar la decisión al supervisor en turno',
    ],
    correctIndex: 1,
  },
];

/** NOM-002-STPS — Prevención y protección contra incendios. */
const NOM_002_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    text: 'Los tres elementos que deben coincidir para que exista fuego son:',
    options: [
      'Calor, humo y presión',
      'Combustible, oxígeno y una fuente de calor (ignición)',
      'Electricidad, agua y metal',
      'Chispa, ruido y vibración',
    ],
    correctIndex: 1,
  },
  {
    id: 'q2',
    text: 'Un fuego de clase C se refiere a:',
    options: [
      'Sólidos comunes como madera, papel o tela',
      'Líquidos y gases inflamables',
      'Equipo eléctrico energizado',
      'Metales combustibles',
    ],
    correctIndex: 2,
  },
  {
    id: 'q3',
    text: '¿Por qué NO debe usarse agua para apagar un fuego en equipo eléctrico energizado?',
    options: [
      'Porque enfría demasiado el equipo',
      'Porque el agua conduce la electricidad y puede electrocutar a quien la aplica',
      'Porque daña la pintura del tablero',
      'Sí debe usarse, es el agente recomendado',
    ],
    correctIndex: 1,
  },
  {
    id: 'q4',
    text: 'La secuencia correcta para usar un extintor portátil es:',
    options: [
      'Jalar el seguro, apuntar a la base del fuego, apretar la palanca y barrer de lado a lado',
      'Apuntar a las llamas más altas y vaciar el extintor de golpe',
      'Golpear el extintor contra el piso para activarlo',
      'Apretar la palanca primero y después quitar el seguro',
    ],
    correctIndex: 0,
  },
  {
    id: 'q5',
    text: 'Al combatir un conato de incendio con extintor, la persona debe colocarse:',
    options: [
      'Lo más cerca posible de las llamas',
      'A favor del viento o de la corriente de aire y con una ruta de salida a su espalda',
      'En contra del viento, para que el humo la cubra',
      'Dentro del área cerrada, con la puerta cerrada',
    ],
    correctIndex: 1,
  },
  {
    id: 'q6',
    text: 'Las rutas de evacuación y las salidas de emergencia deben:',
    options: [
      'Mantenerse libres de obstáculos, señalizadas e iluminadas en todo momento',
      'Permanecer cerradas con candado fuera del horario de oficina',
      'Usarse como área de almacén temporal si hay poco espacio',
      'Señalizarse solo cuando se anuncie una inspección',
    ],
    correctIndex: 0,
  },
  {
    id: 'q7',
    text: 'El propósito principal de un simulacro de evacuación es:',
    options: [
      'Cumplir un requisito administrativo',
      'Que el personal practique y conozca la ruta, el punto de reunión y el procedimiento antes de una emergencia real',
      'Medir la velocidad de los trabajadores',
      'Probar el funcionamiento de los extintores',
    ],
    correctIndex: 1,
  },
  {
    id: 'q8',
    text: 'El punto de reunión en una evacuación es:',
    options: [
      'Cualquier lugar fuera del edificio',
      'Un sitio seguro, previamente definido y señalizado, donde se concentra y se cuenta al personal',
      'El estacionamiento más cercano a la salida',
      'La oficina del jefe de área',
    ],
    correctIndex: 1,
  },
  {
    id: 'q9',
    text: 'Los extintores del centro de trabajo deben:',
    options: [
      'Guardarse bajo llave para evitar su uso indebido',
      'Estar accesibles, señalizados, sin obstrucciones y con revisión periódica vigente',
      'Reponerse únicamente después de un incendio',
      'Colocarse a nivel de piso en un rincón',
    ],
    correctIndex: 1,
  },
  {
    id: 'q10',
    text: 'Al detectar un conato de incendio, la primera acción correcta es:',
    options: [
      'Intentar apagarlo solo, sin avisar a nadie',
      'Dar la alarma y avisar, y solo combatirlo si se tiene capacitación, el extintor adecuado y una salida segura',
      'Buscar la causa del fuego antes de actuar',
      'Abrir puertas y ventanas para que salga el humo',
    ],
    correctIndex: 1,
  },
];

/** NOM-009-STPS — Condiciones de seguridad para trabajos en altura. */
const NOM_009_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    text: 'Los tres componentes de un sistema personal de detención de caídas son:',
    options: [
      'Casco, botas y guantes',
      'Arnés de cuerpo completo, línea de vida o conector, y un punto de anclaje',
      'Escalera, andamio y barandal',
      'Cinturón de herramientas, cuerda y mosquetón',
    ],
    correctIndex: 1,
  },
  {
    id: 'q2',
    text: 'Para detención de caídas debe usarse arnés de cuerpo completo y no cinturón de seguridad porque:',
    options: [
      'El arnés es más económico',
      'El arnés distribuye la fuerza de la caída en el cuerpo, mientras que el cinturón la concentra en la cintura y puede causar lesión grave',
      'El cinturón solo sirve en interiores',
      'No hay diferencia real entre ambos',
    ],
    correctIndex: 1,
  },
  {
    id: 'q3',
    text: 'Un punto de anclaje para detención de caídas debe:',
    options: [
      'Ser cualquier tubo o estructura que esté a la mano',
      'Tener la resistencia suficiente para soportar la fuerza de la caída y estar ubicado de preferencia arriba del trabajador',
      'Colocarse siempre debajo del nivel de los pies',
      'Elegirse por su cercanía a la escalera',
    ],
    correctIndex: 1,
  },
  {
    id: 'q4',
    text: 'La "distancia de caída libre" importa porque:',
    options: [
      'Determina el costo del equipo',
      'Si no hay espacio libre suficiente, el trabajador puede golpear el nivel inferior antes de que el sistema detenga la caída',
      'Define cuántas personas pueden subir',
      'Solo aplica en trabajos nocturnos',
    ],
    correctIndex: 1,
  },
  {
    id: 'q5',
    text: 'Antes de cada uso, el arnés y la línea de vida deben:',
    options: [
      'Inspeccionarse en busca de cortes, desgaste, costuras rotas, corrosión o herrajes dañados',
      'Lavarse con solvente',
      'Revisarse únicamente una vez al año',
      'Usarse sin revisión si el almacén los entregó',
    ],
    correctIndex: 0,
  },
  {
    id: 'q6',
    text: 'Un equipo de protección contra caídas que ya detuvo una caída debe:',
    options: [
      'Seguir usándose si a simple vista está bien',
      'Retirarse de servicio y no volver a usarse para detención de caídas hasta su valoración o baja definitiva',
      'Repararse con costura en el taller',
      'Asignarse a un trabajador más ligero',
    ],
    correctIndex: 1,
  },
  {
    id: 'q7',
    text: 'En un andamio, la protección colectiva adecuada en los lados expuestos es:',
    options: [
      'Una cuerda amarrada entre postes',
      'Barandal con pasamanos, travesaño intermedio y rodapié, y plataforma completa',
      'Cinta plástica de señalización',
      'Ninguna, basta con el arnés',
    ],
    correctIndex: 1,
  },
  {
    id: 'q8',
    text: 'Al usar una escalera de mano para acceder a un nivel superior, esta debe:',
    options: [
      'Apoyarse en superficie firme, estar asegurada y sobresalir del punto de apoyo superior',
      'Apoyarse sobre cajas para alcanzar más altura',
      'Usarse recargada en una puerta',
      'Moverse con el trabajador arriba, para ahorrar tiempo',
    ],
    correctIndex: 0,
  },
  {
    id: 'q9',
    text: 'El orden correcto de prioridad para controlar el riesgo de caída de altura es:',
    options: [
      'Primero el EPP, luego todo lo demás',
      'Eliminar la necesidad de trabajar en altura, luego protección colectiva (barandales, redes) y por último protección personal contra caídas',
      'Primero la señalización, luego los barandales',
      'Primero la capacitación, y con eso es suficiente',
    ],
    correctIndex: 1,
  },
  {
    id: 'q10',
    text: 'En trabajos en altura, el riesgo de caída de objetos sobre terceros se controla:',
    options: [
      'Avisando de viva voz a quien pase',
      'Delimitando y señalizando el área inferior, asegurando herramientas y materiales, y usando casco en la zona',
      'Trabajando más rápido para reducir la exposición',
      'No es un riesgo que deba controlarse',
    ],
    correctIndex: 1,
  },
];

/** NOM-001-STPS — Condiciones de seguridad en edificios e instalaciones. */
const NOM_001_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    text: 'Antes de intervenir un circuito o equipo eléctrico, la condición segura es:',
    options: [
      'Trabajarlo energizado usando guantes de tela',
      'Desenergizar, bloquear y etiquetar la fuente de energía, y verificar ausencia de tensión antes de tocar',
      'Avisar por radio y comenzar de inmediato',
      'Bajar solo el interruptor principal del edificio',
    ],
    correctIndex: 1,
  },
  {
    id: 'q2',
    text: 'El propósito del bloqueo y etiquetado (candadeo) es:',
    options: [
      'Identificar al dueño de la herramienta',
      'Impedir que el equipo se reenergice o se accione mientras alguien trabaja en él',
      'Registrar las horas de mantenimiento',
      'Marcar los equipos que están fuera de garantía',
    ],
    correctIndex: 1,
  },
  {
    id: 'q3',
    text: 'La función de la puesta a tierra en una instalación eléctrica es:',
    options: [
      'Aumentar la potencia disponible',
      'Dar un camino seguro a la corriente de falla para proteger a las personas del contacto indirecto',
      'Reducir el consumo de energía',
      'Mejorar la iluminación',
    ],
    correctIndex: 1,
  },
  {
    id: 'q4',
    text: 'Los pisos, pasillos y rampas del centro de trabajo deben:',
    options: [
      'Mantenerse libres de obstáculos, sin desniveles peligrosos y con superficie antiderrapante donde se requiera',
      'Encerarse para que luzcan limpios',
      'Usarse como almacén cuando falte espacio',
      'Revisarse solo si alguien se accidenta',
    ],
    correctIndex: 0,
  },
  {
    id: 'q5',
    text: 'Las aberturas en pisos y los fosos en áreas de trabajo deben:',
    options: [
      'Dejarse abiertos para ventilar',
      'Protegerse con cubiertas resistentes o barandales y señalizarse',
      'Marcarse solo con pintura en el piso',
      'Cubrirse con lona',
    ],
    correctIndex: 1,
  },
  {
    id: 'q6',
    text: 'Un tablero o centro de carga eléctrico debe:',
    options: [
      'Mantenerse cerrado, identificado y con espacio libre de acceso al frente',
      'Usarse como apoyo para colgar herramienta',
      'Dejarse abierto para enfriarse',
      'Bloquearse con material almacenado si el pasillo es angosto',
    ],
    correctIndex: 0,
  },
  {
    id: 'q7',
    text: 'Una extensión eléctrica con el aislamiento dañado o sin clavija de tierra debe:',
    options: [
      'Repararse con cinta de aislar y seguir en uso',
      'Retirarse de servicio y sustituirse',
      'Usarse solo para cargas pequeñas',
      'Dejarse en uso hasta que falle del todo',
    ],
    correctIndex: 1,
  },
  {
    id: 'q8',
    text: 'La iluminación de las áreas de trabajo debe:',
    options: [
      'Ser suficiente para la tarea que se realiza, sin deslumbramiento ni sombras que oculten riesgos',
      'Ser la misma en todas las áreas sin importar la tarea',
      'Mantenerse baja para ahorrar energía',
      'Depender únicamente de la luz natural',
    ],
    correctIndex: 0,
  },
  {
    id: 'q9',
    text: 'La señalización de seguridad en edificios e instalaciones sirve para:',
    options: [
      'Decorar las áreas comunes',
      'Advertir riesgos, prohibir acciones, obligar al uso de EPP e indicar salidas y equipo de emergencia',
      'Sustituir la capacitación del personal',
      'Cumplir únicamente con el requisito de la inspección',
    ],
    correctIndex: 1,
  },
  {
    id: 'q10',
    text: 'Las escaleras fijas del centro de trabajo deben contar con:',
    options: [
      'Pasamanos, huellas antiderrapantes y peraltes uniformes',
      'Alfombra en cada escalón',
      'Un solo pasamanos, solo si tiene más de tres pisos',
      'Iluminación únicamente en el descanso',
    ],
    correctIndex: 0,
  },
];

/** NOM-033-STPS — Seguridad para el trabajo en espacios confinados. */
const NOM_033_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    text: 'Un espacio confinado se caracteriza por:',
    options: [
      'Ser cualquier cuarto sin ventanas',
      'Tener entrada y salida limitadas, no estar diseñado para ocupación continua y poder acumular una atmósfera peligrosa',
      'Estar siempre bajo el nivel del piso',
      'Tener menos de 10 metros cuadrados',
    ],
    correctIndex: 1,
  },
  {
    id: 'q2',
    text: 'Antes de autorizar el ingreso a un espacio confinado, es indispensable:',
    options: [
      'Medir la atmósfera interior (oxígeno, gases inflamables y gases tóxicos) desde el exterior',
      'Entrar a revisar con una linterna',
      'Confiar en la inspección visual del supervisor',
      'Ventilar cinco minutos y entrar',
    ],
    correctIndex: 0,
  },
  {
    id: 'q3',
    text: 'La principal causa de muerte en espacios confinados es:',
    options: [
      'Caídas al mismo nivel',
      'La atmósfera peligrosa: deficiencia de oxígeno, gases tóxicos o atmósfera inflamable',
      'El ruido excesivo',
      'Las lesiones en las manos',
    ],
    correctIndex: 1,
  },
  {
    id: 'q4',
    text: 'Una atmósfera con deficiencia de oxígeno es peligrosa porque:',
    options: [
      'Provoca mal olor',
      'Causa pérdida de conciencia rápida, a veces sin que la persona alcance a notarlo o pedir ayuda',
      'Solo produce dolor de cabeza leve',
      'Daña la ropa de trabajo',
    ],
    correctIndex: 1,
  },
  {
    id: 'q5',
    text: 'La función del vigía (ayudante externo) durante una entrada a espacio confinado es:',
    options: [
      'Entrar a ayudar en cuanto el trabajador se sienta mal',
      'Permanecer afuera, mantener comunicación continua con quien está dentro y activar el rescate sin ingresar',
      'Supervisar otras actividades mientras tanto',
      'Llenar el permiso de trabajo al terminar',
    ],
    correctIndex: 1,
  },
  {
    id: 'q6',
    text: 'Muchas de las muertes en espacios confinados corresponden a rescatistas improvisados porque:',
    options: [
      'Llegan demasiado tarde',
      'Entran sin protección respiratoria a la misma atmósfera que incapacitó a la primera víctima',
      'No conocen la planta',
      'No cuentan con herramienta suficiente',
    ],
    correctIndex: 1,
  },
  {
    id: 'q7',
    text: 'El permiso de entrada a un espacio confinado debe:',
    options: [
      'Firmarse al terminar los trabajos',
      'Emitirse antes del ingreso, con los resultados de la medición de la atmósfera, las medidas de control y las autorizaciones correspondientes',
      'Ser un formato genérico anual para toda la planta',
      'Sustituirse por una orden verbal si hay prisa',
    ],
    correctIndex: 1,
  },
  {
    id: 'q8',
    text: 'Antes de ingresar, las tuberías y equipos que descargan al espacio confinado deben:',
    options: [
      'Aislarse, bloquearse y etiquetarse para impedir el ingreso de energía, líquidos o gases',
      'Solo cerrarse con la válvula de paso',
      'Dejarse como están si el proceso está detenido',
      'Marcarse con una etiqueta informativa',
    ],
    correctIndex: 0,
  },
  {
    id: 'q9',
    text: 'La ventilación forzada en un espacio confinado sirve para:',
    options: [
      'Reducir la temperatura por comodidad',
      'Mantener la atmósfera dentro de condiciones seguras durante toda la permanencia, no solo antes de entrar',
      'Eliminar el polvo del piso',
      'Secar la pintura',
    ],
    correctIndex: 1,
  },
  {
    id: 'q10',
    text: 'Si durante los trabajos se activa la alarma del detector de gases, la acción correcta es:',
    options: [
      'Terminar la tarea pendiente y luego salir',
      'Evacuar el espacio confinado de inmediato y no reingresar hasta restablecer condiciones seguras y volver a medir',
      'Apagar el detector y continuar',
      'Abrir más la tapa de acceso y seguir trabajando',
    ],
    correctIndex: 1,
  },
];

/** NOM-161-SEMARNAT — Residuos de manejo especial. */
const NOM_161_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    text: 'Los residuos de manejo especial son:',
    options: [
      'Los mismos que los residuos sólidos urbanos domésticos',
      'Residuos generados en procesos productivos que no son peligrosos ni urbanos, y que requieren un plan de manejo',
      'Únicamente los residuos peligrosos',
      'Cualquier residuo que se genere en una oficina',
    ],
    correctIndex: 1,
  },
  {
    id: 'q2',
    text: 'La autoridad federal en materia de residuos de manejo especial es:',
    options: ['STPS', 'SEMARNAT', 'IMSS', 'CONAGUA'],
    correctIndex: 1,
  },
  {
    id: 'q3',
    text: 'Un plan de manejo de residuos tiene como propósito principal:',
    options: [
      'Documentar cuánto cuesta la recolección',
      'Minimizar la generación y maximizar la valorización y el manejo ambientalmente adecuado de los residuos',
      'Justificar el envío de todo a relleno sanitario',
      'Cumplir un trámite sin efecto operativo',
    ],
    correctIndex: 1,
  },
  {
    id: 'q4',
    text: 'La jerarquía correcta en el manejo de residuos es:',
    options: [
      'Disposición final, reciclaje, reducción',
      'Reducir en la fuente, reutilizar, reciclar o valorizar, y como última opción disposición final',
      'Incinerar primero y después reciclar',
      'Reciclar todo, sin reducir la generación',
    ],
    correctIndex: 1,
  },
  {
    id: 'q5',
    text: 'La valorización de un residuo consiste en:',
    options: [
      'Calcular su precio de venta',
      'Recuperar su valor material o energético para reincorporarlo a un proceso, en lugar de desecharlo',
      'Clasificarlo como peligroso',
      'Compactarlo antes de enviarlo al relleno',
    ],
    correctIndex: 1,
  },
  {
    id: 'q6',
    text: 'La separación de residuos desde la fuente es importante porque:',
    options: [
      'Mejora la apariencia del almacén',
      'Evita que los materiales valorizables se contaminen y se pierdan al mezclarse con otros residuos',
      'Reduce el número de contenedores necesarios',
      'Solo sirve para el reporte anual',
    ],
    correctIndex: 1,
  },
  {
    id: 'q7',
    text: 'El almacenamiento temporal de residuos de manejo especial debe ser:',
    options: [
      'En un área identificada, bajo techo cuando aplique, con piso impermeable y residuos separados por tipo',
      'En cualquier patio disponible',
      'Mezclado, para ahorrar espacio',
      'A la intemperie, sin señalización',
    ],
    correctIndex: 0,
  },
  {
    id: 'q8',
    text: 'Si un residuo de manejo especial se mezcla con un residuo peligroso, la mezcla resultante:',
    options: [
      'Sigue siendo de manejo especial',
      'Debe manejarse como residuo peligroso',
      'Puede enviarse a relleno sanitario común',
      'Pierde toda clasificación',
    ],
    correctIndex: 1,
  },
  {
    id: 'q9',
    text: 'Un generador de residuos de manejo especial debe:',
    options: [
      'Llevar un registro o bitácora de la generación y del destino de sus residuos',
      'Guardar únicamente la factura del transportista',
      'Reportar solo si hay una denuncia',
      'No tiene obligación de registro',
    ],
    correctIndex: 0,
  },
  {
    id: 'q10',
    text: 'El transporte y la disposición final de los residuos deben realizarse:',
    options: [
      'Con cualquier transportista disponible',
      'A través de prestadores de servicios e instalaciones autorizados, conservando la documentación que lo acredite',
      'Por el personal propio, sin registro',
      'Según convenga al costo del mes',
    ],
    correctIndex: 1,
  },
];

/**
 * Per-NOM exam banks, keyed by the NOM number.
 *
 * Course codes in production are not spelled consistently ("NOM-017",
 * "NOM-017-STPS", "NOM-017-STPS-2008" all occur), so `getQuizForCode`
 * normalises the code to its `NOM-NNN` prefix before looking it up — the same
 * prefix-matching convention the frontend uses in `imageForCourse`. A course
 * whose standard has no bank yet still falls back to `GENERIC_QUIZ`.
 */
export const QUIZ_BY_CODE: Record<string, QuizQuestion[]> = {
  'NOM-001': NOM_001_QUIZ,
  'NOM-002': NOM_002_QUIZ,
  'NOM-009': NOM_009_QUIZ,
  'NOM-017': NOM_017_QUIZ,
  'NOM-033': NOM_033_QUIZ,
  'NOM-161': NOM_161_QUIZ,
};

/**
 * Reduce a course code to the `NOM-NNN` key used by QUIZ_BY_CODE.
 * Returns null when the code carries no NOM number at all.
 */
export function normalizeNomCode(
  code: string | null | undefined,
): string | null {
  if (!code) return null;
  const m = /NOM[-\s]?(\d{1,3})/i.exec(code);
  if (!m) return null;
  return `NOM-${m[1].padStart(3, '0')}`;
}

export function getQuizForCode(code: string | null | undefined): QuizQuestion[] {
  // Exact match first, so an explicitly-keyed code always wins.
  if (code && QUIZ_BY_CODE[code]) return QUIZ_BY_CODE[code];
  const key = normalizeNomCode(code);
  if (key && QUIZ_BY_CODE[key]) return QUIZ_BY_CODE[key];
  return GENERIC_QUIZ;
}

/**
 * Public-safe shape (strips `correctIndex`).
 */
export function toPublicQuiz(qs: QuizQuestion[]): {
  questions: Array<{ id: string; text: string; options: string[] }>;
} {
  return {
    questions: qs.map((q) => ({ id: q.id, text: q.text, options: q.options })),
  };
}
