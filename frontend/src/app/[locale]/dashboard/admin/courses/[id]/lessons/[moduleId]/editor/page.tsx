"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  Eye,
  ArrowLeft,
  Type,
  CreditCard,
  HelpCircle,
  Info,
  Layers,
  ListOrdered,
  MousePointerClick,
  Link2,
  GitBranch,
  Sparkles,
  Loader2,
  X,
  BookOpen,
  ChevronDown,
  ClipboardList,
} from "lucide-react";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { cn } from "@/lib/cn";
import { RoleGate } from "@/components/RoleGate";
import { BlockRenderer } from "@/components/lesson/Blocks";
import type { BlockType, StudentBlock } from "@/lib/block-types";

interface EditorBlock {
  localId: string;
  blockType: BlockType;
  narrationEs: string;
  required: boolean;
  payload: any;
}

// Plain-Spanish help for each block type, shown in the editor so a
// non-technical admin knows what each one does and how to fill it.
const BLOCK_HELP: Partial<Record<BlockType, string>> = {
  text: "Un párrafo de explicación. Úsalo para introducir un tema.",
  callout: "Un aviso o dato clave resaltado. Para advertencias importantes.",
  reveal_card:
    "Una tarjeta que el alumno toca para ver la respuesta. Escribe la pregunta en el frente y la respuesta en el reverso.",
  question:
    "Pregunta de opción múltiple. Marca la casilla de la opción correcta. El alumno no avanza hasta responder bien. Opcional: activa temporizador y nivel de confianza.",
  ordering:
    "El alumno acomoda pasos en orden. Escríbelos en el ORDEN CORRECTO; el alumno los verá mezclados.",
  flashcard_deck:
    "Un mazo de tarjetas de repaso (concepto → explicación) para estudiar antes del examen.",
  hotspot:
    "Una imagen con zonas tocables. Pega la URL de la imagen y define zonas con su información.",
  matching:
    "El alumno une parejas (izquierda ↔ derecha). La columna derecha se muestra mezclada.",
  scenario:
    "Una situación con decisiones y consecuencias. Cada opción lleva a otro paso o a un final (bueno/malo).",
  find_hazards:
    "El alumno toca cada peligro en una imagen. Pega la URL de la imagen y marca las zonas de peligro.",
  sorting:
    "El alumno arrastra elementos a su categoría correcta (ej. seguro/inseguro).",
  fill_blank:
    "El alumno completa una frase. Escribe el texto y marca dónde van los espacios en blanco con su respuesta.",
  label_diagram:
    "El alumno arrastra etiquetas a puntos de una imagen. Define los puntos (x, y en %) y sus etiquetas.",
  slider:
    "El alumno estima un valor en una barra. Define el mínimo, máximo y la respuesta correcta con su tolerancia.",
  interactive_video:
    "Un video que se pausa para hacer preguntas. Pega la URL del video y agrega puntos de control con su pregunta.",
};

// ---------------------------------------------------------------------------
// Bulk question import
//
// Lets the admin paste many multiple-choice questions at once instead of
// adding them one block at a time. Format (one question per blank-line group):
//
//   ¿Cuál es el porcentaje mínimo para aprobar?
//   - 70%
//   * 90%
//   - 100%
//
// Rules:
//   • First non-option line in a group is the question prompt. An optional
//     leading "P:" / "Q:" / "1)" / "1." numbering is stripped.
//   • Option lines start with "*", "-", "•" or a letter like "a)".
//     A "*" (or "[x]") marks the correct option; "-" marks a wrong one.
//   • At least one "*" per question. Several "*" → multi-answer question.
//   • Blank line separates questions.
// ---------------------------------------------------------------------------
export interface ParsedQuestion {
  prompt: string;
  multi: boolean;
  options: { id: string; text: string; correct: boolean; explanation: string }[];
}

const OPTION_ID = "abcdefghijklmnopqrstuvwxyz";

function parseBulkQuestions(raw: string): {
  questions: ParsedQuestion[];
  errors: string[];
} {
  const errors: string[] = [];
  const questions: ParsedQuestion[] = [];
  // Split into groups separated by one or more blank lines.
  const groups = raw
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((g) => g.trim())
    .filter(Boolean);

  groups.forEach((group, gi) => {
    const lines = group
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;

    let prompt = "";
    const options: ParsedQuestion["options"] = [];

    for (const line of lines) {
      // Correct option: starts with * or [x]/[*]
      const correctMatch = line.match(/^(?:\*|\[\s*[x*]\s*\])\s*(.+)$/i);
      // Wrong option: starts with -, •, or a) / a. / (a)
      const wrongMatch = line.match(/^(?:-|•|[a-z][.)]|\([a-z]\))\s*(.+)$/i);

      if (correctMatch) {
        options.push({
          id: OPTION_ID[options.length] || `o${options.length}`,
          text: correctMatch[1].trim(),
          correct: true,
          explanation: "",
        });
      } else if (wrongMatch && (prompt || options.length)) {
        // Only treat as an option once we already have a prompt (so a
        // leading "- " on the prompt line itself isn't eaten).
        options.push({
          id: OPTION_ID[options.length] || `o${options.length}`,
          text: wrongMatch[1].trim(),
          correct: false,
          explanation: "",
        });
      } else if (!prompt) {
        // First non-option line = prompt. Strip "P:" / "Q:" / "1)" / "1." etc.
        prompt = line.replace(/^(?:p|q|pregunta)\s*[:.\-]\s*/i, "").replace(/^\d+[.)]\s*/, "").trim();
      } else {
        // Extra prose line after prompt but before options — append to prompt.
        prompt += " " + line;
      }
    }

    const n = gi + 1;
    if (!prompt) {
      errors.push(`Pregunta ${n}: falta el enunciado.`);
      return;
    }
    if (options.length < 2) {
      errors.push(`Pregunta ${n} ("${prompt.slice(0, 40)}…"): necesita al menos 2 opciones.`);
      return;
    }
    if (!options.some((o) => o.correct)) {
      errors.push(
        `Pregunta ${n} ("${prompt.slice(0, 40)}…"): marca la opción correcta con "*".`,
      );
      return;
    }
    const multi = options.filter((o) => o.correct).length > 1;
    questions.push({ prompt, multi, options });
  });

  return { questions, errors };
}

const BLOCK_PRESETS: {
  type: BlockType;
  label: string;
  icon: typeof Type;
  make: () => any;
}[] = [
  { type: "text", label: "Texto", icon: Type, make: () => ({ body: "" }) },
  {
    type: "callout",
    label: "Nota importante",
    icon: Info,
    make: () => ({ body: "" }),
  },
  {
    type: "reveal_card",
    label: "Tarjeta (click para revelar)",
    icon: CreditCard,
    make: () => ({ front: "", back: "" }),
  },
  {
    type: "question",
    label: "Pregunta",
    icon: HelpCircle,
    make: () => ({
      prompt: "",
      multi: false,
      options: [
        { id: "a", text: "", correct: true, explanation: "" },
        { id: "b", text: "", correct: false, explanation: "" },
      ],
    }),
  },
  {
    type: "ordering",
    label: "Ordenar pasos",
    icon: ListOrdered,
    make: () => ({
      prompt: "",
      // Items are authored in the CORRECT order.
      items: [
        { id: uid(), text: "" },
        { id: uid(), text: "" },
        { id: uid(), text: "" },
      ],
    }),
  },
  {
    type: "flashcard_deck",
    label: "Tarjetas de repaso",
    icon: Layers,
    make: () => ({
      title: "",
      cards: [
        { id: uid(), front: "", back: "" },
        { id: uid(), front: "", back: "" },
      ],
    }),
  },
  {
    type: "hotspot",
    label: "Imagen interactiva",
    icon: MousePointerClick,
    make: () => ({
      imageUrl: "",
      regions: [
        { x: 30, y: 30, w: 20, h: 20, label: "", info: "" },
      ],
    }),
  },
  {
    type: "matching",
    label: "Relacionar parejas",
    icon: Link2,
    make: () => ({
      prompt: "",
      pairs: [
        { id: uid(), left: "", right: "" },
        { id: uid(), left: "", right: "" },
      ],
    }),
  },
  {
    type: "scenario",
    label: "Escenario con decisiones",
    icon: GitBranch,
    make: () => {
      const s1 = uid();
      return {
        prompt: "",
        startStepId: s1,
        steps: [
          {
            id: s1,
            text: "",
            options: [
              { id: uid(), text: "", feedback: "", next: null, outcome: "good" },
              { id: uid(), text: "", feedback: "", next: null, outcome: "bad" },
            ],
          },
        ],
      };
    },
  },
];

const uid = () => Math.random().toString(36).slice(2, 9);

function LessonEditorInner({
  params,
}: {
  params: Promise<{ id: string; moduleId: string; locale: string }>;
}) {
  const { id: courseId, moduleId } = use(params);
  const router = useRouter();

  const [blocks, setBlocks] = useState<EditorBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ blocks: any[] }>(
        `/modules/${moduleId}/blocks`,
      ).catch(() => ({ blocks: [] }));
      const loaded: EditorBlock[] = (res.blocks || []).map((b: any) => ({
        localId: uid(),
        blockType: b.blockType,
        narrationEs: b.narrationEs || "",
        required: b.required ?? true,
        payload: b.payload || {},
      }));
      setBlocks(loaded);
    } finally {
      setLoading(false);
    }
  }, [moduleId]);

  useEffect(() => {
    load();
  }, [load]);

  const addGeneratedBlocks = (
    generated: {
      blockType: BlockType;
      narrationEs: string | null;
      required: boolean;
      payload: any;
    }[],
    replace: boolean,
  ) => {
    const mapped: EditorBlock[] = generated.map((g) => ({
      localId: uid(),
      blockType: g.blockType,
      narrationEs: g.narrationEs || "",
      required: g.required,
      payload: g.payload || {},
    }));
    setBlocks((b) => (replace ? mapped : [...b, ...mapped]));
    setAiOpen(false);
    setMsg(`IA generó ${mapped.length} bloque(s) — revisa y guarda.`);
    setTimeout(() => setMsg(null), 4000);
  };

  const addBulkQuestions = (questions: ParsedQuestion[]) => {
    const mapped: EditorBlock[] = questions.map((q) => ({
      localId: uid(),
      blockType: "question",
      narrationEs: "",
      required: true,
      payload: { prompt: q.prompt, multi: q.multi, options: q.options },
    }));
    setBlocks((b) => [...b, ...mapped]);
    setBulkOpen(false);
    setMsg(`Se agregaron ${mapped.length} pregunta(s) — revisa y guarda.`);
    setTimeout(() => setMsg(null), 4000);
  };

  const addBlock = (type: BlockType) => {
    const preset = BLOCK_PRESETS.find((p) => p.type === type)!;
    setBlocks((b) => [
      ...b,
      {
        localId: uid(),
        blockType: type,
        narrationEs: "",
        required: type !== "text" && type !== "callout" ? true : false,
        payload: preset.make(),
      },
    ]);
  };

  const update = (localId: string, patch: Partial<EditorBlock>) =>
    setBlocks((b) =>
      b.map((x) => (x.localId === localId ? { ...x, ...patch } : x)),
    );

  const updatePayload = (localId: string, patch: any) =>
    setBlocks((b) =>
      b.map((x) =>
        x.localId === localId ? { ...x, payload: { ...x.payload, ...patch } } : x,
      ),
    );

  const remove = (localId: string) =>
    setBlocks((b) => b.filter((x) => x.localId !== localId));

  const move = (localId: string, dir: -1 | 1) =>
    setBlocks((b) => {
      const i = b.findIndex((x) => x.localId === localId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= b.length) return b;
      const copy = [...b];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const payload = {
        blocks: blocks.map((b, i) => ({
          position: i,
          blockType: b.blockType,
          narrationEs: b.narrationEs || null,
          required: b.required,
          payload: b.payload,
        })),
      };
      await apiPost(`/admin/modules/${moduleId}/blocks`, payload);
      setMsg("Guardado ✓");
      setTimeout(() => setMsg(null), 2500);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return <div className="p-8 text-ink-400">Cargando editor…</div>;

  if (preview) {
    const previewBlocks: StudentBlock[] = blocks.map((b, i) => ({
      id: b.localId,
      position: i,
      blockType: b.blockType,
      narrationEs: b.narrationEs,
      required: b.required,
      completed: false,
      payload: b.payload,
    }));
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Vista previa del alumno</h2>
          <button
            onClick={() => setPreview(false)}
            className="rounded-lg border border-ink-200 px-4 py-2 text-sm"
          >
            Volver a editar
          </button>
        </div>
        <div className="space-y-6">
          {previewBlocks.map((b) => (
            <BlockRenderer key={b.id} block={b} onComplete={() => {}} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <button
        onClick={() => router.push(`/dashboard/admin/courses`)}
        className="mb-4 inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-700"
      >
        <ArrowLeft className="h-4 w-4" /> Cursos
      </button>

      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-ink-900">
          Editor de lección interactiva
        </h1>
        <div className="flex gap-2">
          <button
            onClick={() => setAiOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-100"
          >
            <Sparkles className="h-4 w-4" /> Generar con IA
          </button>
          <button
            onClick={() => setBulkOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-ink-200 px-4 py-2 text-sm hover:bg-ink-50"
          >
            <ClipboardList className="h-4 w-4" /> Importar preguntas
          </button>
          <button
            onClick={() => setPreview(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-ink-200 px-4 py-2 text-sm hover:bg-ink-50"
          >
            <Eye className="h-4 w-4" /> Vista previa
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>

      {msg && (
        <div className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {msg}
        </div>
      )}

      <EditorGuide />

      <CourseAiRules courseId={courseId} />

      <div className="space-y-4">
        {blocks.map((b, i) => (
          <BlockEditor
            key={b.localId}
            block={b}
            index={i}
            total={blocks.length}
            onUpdate={(patch) => update(b.localId, patch)}
            onUpdatePayload={(patch) => updatePayload(b.localId, patch)}
            onRemove={() => remove(b.localId)}
            onMove={(dir) => move(b.localId, dir)}
          />
        ))}
      </div>

      {/* Add block palette */}
      <div className="mt-6 rounded-xl border-2 border-dashed border-ink-200 p-4">
        <div className="mb-3 text-sm font-medium text-ink-500">
          Agregar bloque
        </div>
        <div className="flex flex-wrap gap-2">
          {BLOCK_PRESETS.map((p) => (
            <button
              key={p.type}
              onClick={() => addBlock(p.type)}
              title={BLOCK_HELP[p.type] || ""}
              className="inline-flex items-center gap-2 rounded-lg border border-ink-200 px-3 py-2 text-sm hover:border-brand-400 hover:bg-brand-50"
            >
              <p.icon className="h-4 w-4 text-brand-500" /> {p.label}
            </button>
          ))}
        </div>
      </div>

      {aiOpen && (
        <AiGenerateModal
          hasExisting={blocks.length > 0}
          onClose={() => setAiOpen(false)}
          onGenerated={addGeneratedBlocks}
        />
      )}

      {bulkOpen && (
        <BulkImportModal
          onClose={() => setBulkOpen(false)}
          onImport={addBulkQuestions}
        />
      )}
    </div>
  );
}

const BULK_EXAMPLE = `¿Cuál es el porcentaje mínimo para obtener la constancia DC-3?
- 70%
- 80%
* 90%
- 100%

¿Cada cuánto debe renovarse la capacitación NOM-009 de trabajos en altura?
* Cada año
- Cada 3 años
- Solo una vez
- Nunca`;

function BulkImportModal({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (questions: ParsedQuestion[]) => void;
}) {
  const [text, setText] = useState("");
  const { questions, errors } = parseBulkQuestions(text);
  const canImport = questions.length > 0 && errors.length === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/40 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-ink-100 p-4">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-semibold text-ink-900">
              Importar preguntas en bloque
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 hover:bg-ink-50"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5 text-ink-500" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <p className="mb-2 text-sm text-ink-600">
            Pega varias preguntas de opción múltiple a la vez. Una pregunta por
            grupo (separado por una línea en blanco). Marca la opción correcta
            con <code className="rounded bg-ink-100 px-1">*</code> y las
            incorrectas con <code className="rounded bg-ink-100 px-1">-</code>.
            Marca varias con <code className="rounded bg-ink-100 px-1">*</code>{" "}
            para una pregunta de respuesta múltiple.
          </p>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={BULK_EXAMPLE}
            rows={12}
            className="w-full rounded-lg border border-ink-200 p-3 font-mono text-sm focus:border-brand-400 focus:outline-none"
          />

          <div className="mt-2 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setText(BULK_EXAMPLE)}
              className="text-brand-600 hover:underline"
            >
              Usar ejemplo
            </button>
            {text.trim() && (
              <span
                className={cn(
                  "font-medium",
                  canImport ? "text-emerald-600" : "text-ink-400",
                )}
              >
                {questions.length} pregunta(s) detectada(s)
              </span>
            )}
          </div>

          {errors.length > 0 && (
            <div className="mt-3 space-y-1 rounded-lg bg-danger-bg p-3 text-xs text-danger">
              {errors.map((e, i) => (
                <div key={i}>⚠ {e}</div>
              ))}
            </div>
          )}

          {questions.length > 0 && (
            <div className="mt-3 space-y-2">
              <div className="text-xs font-medium text-ink-500">
                Vista previa
              </div>
              {questions.map((q, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-ink-100 bg-ink-50/50 p-3"
                >
                  <div className="text-sm font-medium text-ink-800">
                    {i + 1}. {q.prompt}
                    {q.multi && (
                      <span className="ml-2 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">
                        RESPUESTA MÚLTIPLE
                      </span>
                    )}
                  </div>
                  <ul className="mt-1 space-y-0.5 text-sm">
                    {q.options.map((o) => (
                      <li
                        key={o.id}
                        className={cn(
                          "flex items-center gap-2",
                          o.correct
                            ? "font-medium text-emerald-700"
                            : "text-ink-600",
                        )}
                      >
                        <span>{o.correct ? "✓" : "○"}</span>
                        {o.text}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-ink-100 p-4">
          <button
            onClick={onClose}
            className="rounded-lg border border-ink-200 px-4 py-2 text-sm hover:bg-ink-50"
          >
            Cancelar
          </button>
          <button
            onClick={() => onImport(questions)}
            disabled={!canImport}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Agregar {questions.length || ""}{" "}
            pregunta(s)
          </button>
        </div>
      </div>
    </div>
  );
}

function CourseAiRules({ courseId }: { courseId: string }) {
  const [open, setOpen] = useState(false);
  const [rules, setRules] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (open && !loaded) {
      apiGet<{ aiRules: string }>(`/admin/courses/${courseId}/ai-rules`)
        .then((r) => setRules(r.aiRules || ""))
        .catch(() => {})
        .finally(() => setLoaded(true));
    }
  }, [open, loaded, courseId]);

  const save = async () => {
    setSaving(true);
    try {
      await apiPut(`/admin/courses/${courseId}/ai-rules`, { aiRules: rules });
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 2500);
    } catch {
      /* ignore */
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-4 rounded-xl border border-brand-100 bg-brand-50/40 p-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 text-sm font-medium text-brand-700"
      >
        <Sparkles className="h-4 w-4" />
        Reglas de IA solo para este curso
        <span className="ml-auto text-xs text-ink-400">
          {open ? "ocultar" : "mostrar"}
        </span>
      </button>
      {open && (
        <div className="mt-3">
          <p className="mb-2 text-xs text-ink-500">
            Instrucciones que el Coach IA seguirá únicamente en este curso,
            además de las reglas globales. Ej.: «Enfócate en terminología de
            incendios y la NOM-002».
          </p>
          <textarea
            value={rules}
            onChange={(e) => setRules(e.target.value)}
            rows={3}
            placeholder="Reglas específicas de este curso…"
            className="w-full rounded-lg border border-ink-200 p-2 text-sm"
          />
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {saving ? "Guardando…" : "Guardar reglas del curso"}
            </button>
            {savedMsg && (
              <span className="text-xs text-emerald-600">Guardado ✓</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AiGenerateModal({
  hasExisting,
  onClose,
  onGenerated,
}: {
  hasExisting: boolean;
  onClose: () => void;
  onGenerated: (
    blocks: {
      blockType: BlockType;
      narrationEs: string | null;
      required: boolean;
      payload: any;
    }[],
    replace: boolean,
  ) => void;
}) {
  const [topic, setTopic] = useState("");
  const [source, setSource] = useState("");
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<{ blocks: any[] }>(
        "/admin/ai-authoring/generate",
        { source, topic: topic || undefined },
      );
      if (!res.blocks?.length) {
        setError("La IA no devolvió bloques. Intenta con más detalle.");
        return;
      }
      onGenerated(res.blocks, replace);
    } catch (e) {
      setError((e as Error).message || "No se pudo generar la lección.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-ink-100 p-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-brand-600" />
            <h3 className="font-semibold text-ink-900">
              Generar lección con IA
            </h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-5">
          <p className="text-sm text-ink-500">
            Pega el material (texto de la norma, manual, apuntes) y la IA creará
            una lección interactiva. Podrás revisar y editar todo antes de
            guardar.
          </p>
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Tema (opcional, ej. Uso de extintores)"
            className="w-full rounded-lg border border-ink-200 p-2 text-sm"
          />
          <textarea
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Pega aquí el material de referencia…"
            rows={10}
            className="w-full rounded-lg border border-ink-200 p-3 text-sm focus:border-brand-400 focus:outline-none"
          />
          <div className="text-right text-xs text-ink-400">
            {source.length} caracteres
          </div>
          {hasExisting && (
            <label className="flex items-center gap-2 text-sm text-ink-600">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
              />
              Reemplazar los bloques existentes (si no, se agregan al final)
            </label>
          )}
          {error && (
            <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-ink-100 p-4">
          <button
            onClick={onClose}
            className="rounded-lg border border-ink-200 px-4 py-2 text-sm hover:bg-ink-50"
          >
            Cancelar
          </button>
          <button
            onClick={generate}
            disabled={busy || source.trim().length < 40}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-40"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Generando…
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" /> Generar
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function BlockEditor({
  block,
  index,
  total,
  onUpdate,
  onUpdatePayload,
  onRemove,
  onMove,
}: {
  block: EditorBlock;
  index: number;
  total: number;
  onUpdate: (patch: Partial<EditorBlock>) => void;
  onUpdatePayload: (patch: any) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  return (
    <div className="rounded-xl border border-ink-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="rounded bg-ink-100 px-2 py-1 text-xs font-semibold uppercase text-ink-500">
          {block.blockType}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onMove(-1)}
            disabled={index === 0}
            className="rounded p-1.5 hover:bg-ink-50 disabled:opacity-30"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            onClick={() => onMove(1)}
            disabled={index === total - 1}
            className="rounded p-1.5 hover:bg-ink-50 disabled:opacity-30"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <button
            onClick={onRemove}
            className="rounded p-1.5 text-red-500 hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {BLOCK_HELP[block.blockType] && (
        <p className="mb-3 flex items-start gap-1.5 rounded-lg bg-brand-50/60 px-3 py-2 text-xs text-ink-600">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" />
          {BLOCK_HELP[block.blockType]}
        </p>
      )}

      {(block.blockType === "text" || block.blockType === "callout") && (
        <textarea
          value={block.payload.body || ""}
          onChange={(e) => onUpdatePayload({ body: e.target.value })}
          placeholder="Escribe el contenido…"
          rows={4}
          className="w-full rounded-lg border border-ink-200 p-3 text-sm focus:border-brand-400 focus:outline-none"
        />
      )}

      {block.blockType === "reveal_card" && (
        <div className="space-y-2">
          <input
            value={block.payload.front || ""}
            onChange={(e) => onUpdatePayload({ front: e.target.value })}
            placeholder="Frente (pregunta/concepto)"
            className="w-full rounded-lg border border-ink-200 p-2 text-sm"
          />
          <input
            value={block.payload.back || ""}
            onChange={(e) => onUpdatePayload({ back: e.target.value })}
            placeholder="Reverso (respuesta/detalle)"
            className="w-full rounded-lg border border-ink-200 p-2 text-sm"
          />
        </div>
      )}

      {block.blockType === "question" && (
        <QuestionEditor
          payload={block.payload}
          onUpdatePayload={onUpdatePayload}
        />
      )}

      {block.blockType === "ordering" && (
        <OrderingEditor
          payload={block.payload}
          onUpdatePayload={onUpdatePayload}
        />
      )}

      {block.blockType === "flashcard_deck" && (
        <FlashcardEditor
          payload={block.payload}
          onUpdatePayload={onUpdatePayload}
        />
      )}

      {block.blockType === "hotspot" && (
        <HotspotEditor
          payload={block.payload}
          onUpdatePayload={onUpdatePayload}
        />
      )}

      {block.blockType === "matching" && (
        <MatchingEditor
          payload={block.payload}
          onUpdatePayload={onUpdatePayload}
        />
      )}

      {block.blockType === "scenario" && (
        <ScenarioEditor
          payload={block.payload}
          onUpdatePayload={onUpdatePayload}
        />
      )}

      <div className="mt-3 flex items-center gap-4 border-t border-ink-100 pt-3">
        <label className="flex items-center gap-2 text-xs text-ink-500">
          <input
            type="checkbox"
            checked={block.required}
            onChange={(e) => onUpdate({ required: e.target.checked })}
          />
          Obligatorio para avanzar
        </label>
        <input
          value={block.narrationEs}
          onChange={(e) => onUpdate({ narrationEs: e.target.value })}
          placeholder="Texto de narración (opcional)"
          className="flex-1 rounded border border-ink-100 px-2 py-1 text-xs"
        />
      </div>
    </div>
  );
}

function QuestionEditor({
  payload,
  onUpdatePayload,
}: {
  payload: any;
  onUpdatePayload: (patch: any) => void;
}) {
  const options = payload.options || [];
  const setOption = (idx: number, patch: any) => {
    const next = options.map((o: any, i: number) =>
      i === idx ? { ...o, ...patch } : o,
    );
    onUpdatePayload({ options: next });
  };
  const addOption = () =>
    onUpdatePayload({
      options: [
        ...options,
        { id: uid(), text: "", correct: false, explanation: "" },
      ],
    });
  const removeOption = (idx: number) =>
    onUpdatePayload({ options: options.filter((_: any, i: number) => i !== idx) });

  return (
    <div className="space-y-3">
      <input
        value={payload.prompt || ""}
        onChange={(e) => onUpdatePayload({ prompt: e.target.value })}
        placeholder="Escribe la pregunta…"
        className="w-full rounded-lg border border-ink-200 p-2 text-sm"
      />
      <div className="space-y-2">
        {options.map((o: any, i: number) => (
          <div key={o.id || i} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!!o.correct}
              onChange={(e) => setOption(i, { correct: e.target.checked })}
              title="Correcta"
            />
            <input
              value={o.text || ""}
              onChange={(e) => setOption(i, { text: e.target.value })}
              placeholder={`Opción ${i + 1}`}
              className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
            />
            <button
              onClick={() => removeOption(i)}
              className="text-red-400 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={addOption}
        className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
      >
        <Plus className="h-3 w-3" /> Agregar opción
      </button>
      <label className="flex items-center gap-2 text-xs text-ink-500">
        <input
          type="checkbox"
          checked={!!payload.multi}
          onChange={(e) => onUpdatePayload({ multi: e.target.checked })}
        />
        Permitir múltiples respuestas correctas
      </label>
    </div>
  );
}

function OrderingEditor({
  payload,
  onUpdatePayload,
}: {
  payload: any;
  onUpdatePayload: (patch: any) => void;
}) {
  const items = payload.items || [];
  const setItem = (idx: number, text: string) => {
    const next = items.map((it: any, i: number) =>
      i === idx ? { ...it, text } : it,
    );
    onUpdatePayload({ items: next });
  };
  const addItem = () =>
    onUpdatePayload({ items: [...items, { id: uid(), text: "" }] });
  const removeItem = (idx: number) =>
    onUpdatePayload({ items: items.filter((_: any, i: number) => i !== idx) });
  const moveItem = (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[idx], next[j]] = [next[j], next[idx]];
    onUpdatePayload({ items: next });
  };

  return (
    <div className="space-y-3">
      <input
        value={payload.prompt || ""}
        onChange={(e) => onUpdatePayload({ prompt: e.target.value })}
        placeholder="Instrucción (ej. Ordena los pasos para usar un extintor)"
        className="w-full rounded-lg border border-ink-200 p-2 text-sm"
      />
      <p className="text-xs text-ink-400">
        Escribe los pasos en el <strong>orden correcto</strong>. El alumno los
        verá mezclados.
      </p>
      <div className="space-y-2">
        {items.map((it: any, i: number) => (
          <div key={it.id || i} className="flex items-center gap-2">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded bg-brand-50 font-mono text-xs font-bold text-brand-700">
              {i + 1}
            </span>
            <input
              value={it.text || ""}
              onChange={(e) => setItem(i, e.target.value)}
              placeholder={`Paso ${i + 1}`}
              className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
            />
            <button
              onClick={() => moveItem(i, -1)}
              disabled={i === 0}
              className="rounded p-1 text-ink-400 hover:bg-ink-50 disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <button
              onClick={() => moveItem(i, 1)}
              disabled={i === items.length - 1}
              className="rounded p-1 text-ink-400 hover:bg-ink-50 disabled:opacity-30"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
            <button
              onClick={() => removeItem(i)}
              className="text-red-400 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={addItem}
        className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
      >
        <Plus className="h-3 w-3" /> Agregar paso
      </button>
    </div>
  );
}

function MatchingEditor({
  payload,
  onUpdatePayload,
}: {
  payload: any;
  onUpdatePayload: (patch: any) => void;
}) {
  const pairs = payload.pairs || [];
  const setPair = (idx: number, patch: any) => {
    const next = pairs.map((p: any, i: number) =>
      i === idx ? { ...p, ...patch } : p,
    );
    onUpdatePayload({ pairs: next });
  };
  const addPair = () =>
    onUpdatePayload({ pairs: [...pairs, { id: uid(), left: "", right: "" }] });
  const removePair = (idx: number) =>
    onUpdatePayload({ pairs: pairs.filter((_: any, i: number) => i !== idx) });

  return (
    <div className="space-y-3">
      <input
        value={payload.prompt || ""}
        onChange={(e) => onUpdatePayload({ prompt: e.target.value })}
        placeholder="Instrucción (ej. Relaciona cada tipo de fuego con su extintor)"
        className="w-full rounded-lg border border-ink-200 p-2 text-sm"
      />
      <p className="text-xs text-ink-400">
        El alumno verá la columna derecha mezclada.
      </p>
      <div className="space-y-2">
        {pairs.map((p: any, i: number) => (
          <div key={p.id || i} className="flex items-center gap-2">
            <input
              value={p.left || ""}
              onChange={(e) => setPair(i, { left: e.target.value })}
              placeholder="Izquierda"
              className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
            />
            <Link2 className="h-4 w-4 shrink-0 text-ink-300" />
            <input
              value={p.right || ""}
              onChange={(e) => setPair(i, { right: e.target.value })}
              placeholder="Derecha (pareja correcta)"
              className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
            />
            <button
              onClick={() => removePair(i)}
              className="text-red-400 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={addPair}
        className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
      >
        <Plus className="h-3 w-3" /> Agregar pareja
      </button>
    </div>
  );
}

function ScenarioEditor({
  payload,
  onUpdatePayload,
}: {
  payload: any;
  onUpdatePayload: (patch: any) => void;
}) {
  const steps = payload.steps || [];
  const stepLabel = (id: string) => {
    const idx = steps.findIndex((s: any) => s.id === id);
    return idx >= 0 ? `Paso ${idx + 1}` : "—";
  };

  const setStep = (idx: number, patch: any) => {
    const next = steps.map((s: any, i: number) =>
      i === idx ? { ...s, ...patch } : s,
    );
    onUpdatePayload({ steps: next });
  };
  const addStep = () => {
    const id = uid();
    onUpdatePayload({
      steps: [
        ...steps,
        {
          id,
          text: "",
          options: [
            { id: uid(), text: "", feedback: "", next: null, outcome: "good" },
          ],
        },
      ],
    });
  };
  const removeStep = (idx: number) => {
    const removedId = steps[idx]?.id;
    const next = steps
      .filter((_: any, i: number) => i !== idx)
      .map((s: any) => ({
        ...s,
        options: s.options.map((o: any) =>
          o.next === removedId ? { ...o, next: null } : o,
        ),
      }));
    const patch: any = { steps: next };
    if (payload.startStepId === removedId)
      patch.startStepId = next[0]?.id ?? "";
    onUpdatePayload(patch);
  };

  const setOption = (si: number, oi: number, patch: any) => {
    const step = steps[si];
    const options = step.options.map((o: any, i: number) =>
      i === oi ? { ...o, ...patch } : o,
    );
    setStep(si, { options });
  };
  const addOption = (si: number) => {
    const step = steps[si];
    setStep(si, {
      options: [
        ...step.options,
        { id: uid(), text: "", feedback: "", next: null, outcome: "good" },
      ],
    });
  };
  const removeOption = (si: number, oi: number) => {
    const step = steps[si];
    setStep(si, {
      options: step.options.filter((_: any, i: number) => i !== oi),
    });
  };

  return (
    <div className="space-y-4">
      <input
        value={payload.prompt || ""}
        onChange={(e) => onUpdatePayload({ prompt: e.target.value })}
        placeholder="Título del escenario (ej. Se inicia un incendio)"
        className="w-full rounded-lg border border-ink-200 p-2 text-sm"
      />

      {steps.map((step: any, si: number) => (
        <div
          key={step.id}
          className="rounded-lg border border-ink-200 bg-ink-50/40 p-3"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-ink-600">
              <GitBranch className="h-3.5 w-3.5" /> Paso {si + 1}
              {payload.startStepId === step.id && (
                <span className="rounded bg-brand-100 px-1.5 py-0.5 text-[10px] text-brand-700">
                  inicio
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              {payload.startStepId !== step.id && (
                <button
                  onClick={() => onUpdatePayload({ startStepId: step.id })}
                  className="text-xs text-brand-600 hover:underline"
                >
                  Marcar inicio
                </button>
              )}
              {steps.length > 1 && (
                <button
                  onClick={() => removeStep(si)}
                  className="text-red-400 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <textarea
            value={step.text || ""}
            onChange={(e) => setStep(si, { text: e.target.value })}
            placeholder="Describe la situación…"
            rows={2}
            className="mb-2 w-full rounded border border-ink-200 p-2 text-sm"
          />

          <div className="space-y-2">
            {step.options.map((o: any, oi: number) => (
              <div
                key={o.id}
                className="rounded-md border border-ink-100 bg-white p-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    value={o.text || ""}
                    onChange={(e) => setOption(si, oi, { text: e.target.value })}
                    placeholder={`Opción ${oi + 1}`}
                    className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
                  />
                  <button
                    onClick={() => removeOption(si, oi)}
                    className="text-red-400 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <input
                  value={o.feedback || ""}
                  onChange={(e) =>
                    setOption(si, oi, { feedback: e.target.value })
                  }
                  placeholder="Retroalimentación al elegir"
                  className="mt-1 w-full rounded border border-ink-200 px-2 py-1 text-sm"
                />
                <div className="mt-1 flex items-center gap-2 text-xs">
                  <select
                    value={o.outcome || "good"}
                    onChange={(e) =>
                      setOption(si, oi, { outcome: e.target.value })
                    }
                    className="rounded border border-ink-200 px-1 py-1"
                  >
                    <option value="good">Buena</option>
                    <option value="bad">Mala</option>
                  </select>
                  <span className="text-ink-400">→ ir a:</span>
                  <select
                    value={o.next || ""}
                    onChange={(e) =>
                      setOption(si, oi, { next: e.target.value || null })
                    }
                    className="rounded border border-ink-200 px-1 py-1"
                  >
                    <option value="">Fin del escenario</option>
                    {steps
                      .filter((s: any) => s.id !== step.id)
                      .map((s: any) => (
                        <option key={s.id} value={s.id}>
                          {stepLabel(s.id)}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
          <button
            onClick={() => addOption(si)}
            className="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
          >
            <Plus className="h-3 w-3" /> Agregar opción
          </button>
        </div>
      ))}

      <button
        onClick={addStep}
        className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline"
      >
        <Plus className="h-4 w-4" /> Agregar paso
      </button>
    </div>
  );
}

function HotspotEditor({
  payload,
  onUpdatePayload,
}: {
  payload: any;
  onUpdatePayload: (patch: any) => void;
}) {
  const regions = payload.regions || [];
  const setRegion = (idx: number, patch: any) => {
    const next = regions.map((r: any, i: number) =>
      i === idx ? { ...r, ...patch } : r,
    );
    onUpdatePayload({ regions: next });
  };
  const addRegion = () =>
    onUpdatePayload({
      regions: [
        ...regions,
        { x: 40, y: 40, w: 20, h: 20, label: "", info: "" },
      ],
    });
  const removeRegion = (idx: number) =>
    onUpdatePayload({
      regions: regions.filter((_: any, i: number) => i !== idx),
    });
  const num = (v: string) => Math.max(0, Math.min(100, Number(v) || 0));

  return (
    <div className="space-y-3">
      <input
        value={payload.imageUrl || ""}
        onChange={(e) => onUpdatePayload({ imageUrl: e.target.value })}
        placeholder="URL de la imagen (ej. diagrama de un extintor)"
        className="w-full rounded-lg border border-ink-200 p-2 text-sm"
      />

      {/* Live preview with region overlays */}
      {payload.imageUrl ? (
        <div className="relative overflow-hidden rounded-lg border border-ink-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={payload.imageUrl} alt="" className="block w-full" />
          {regions.map((r: any, i: number) => (
            <div
              key={i}
              style={{
                left: `${r.x}%`,
                top: `${r.y}%`,
                width: `${r.w}%`,
                height: `${r.h}%`,
              }}
              className="absolute grid place-items-center rounded-md border-2 border-brand-500 bg-brand-500/20 text-xs font-bold text-brand-700"
            >
              {i + 1}
            </div>
          ))}
        </div>
      ) : (
        <div className="grid aspect-video place-items-center rounded-lg border-2 border-dashed border-ink-200 text-sm text-ink-300">
          Pega una URL de imagen para previsualizar
        </div>
      )}

      <p className="text-xs text-ink-400">
        Define zonas con coordenadas en porcentaje (0–100). El alumno debe tocar
        todas para completar.
      </p>

      <div className="space-y-2">
        {regions.map((r: any, i: number) => (
          <div
            key={i}
            className="rounded-lg border border-ink-100 p-2 space-y-2"
          >
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded bg-brand-50 font-mono text-xs font-bold text-brand-700">
                {i + 1}
              </span>
              <input
                value={r.label || ""}
                onChange={(e) => setRegion(i, { label: e.target.value })}
                placeholder="Nombre de la zona"
                className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
              />
              <button
                onClick={() => removeRegion(i)}
                className="text-red-400 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <input
              value={r.info || ""}
              onChange={(e) => setRegion(i, { info: e.target.value })}
              placeholder="Información que se muestra al tocar"
              className="w-full rounded border border-ink-200 px-2 py-1 text-sm"
            />
            <div className="flex gap-2">
              {(["x", "y", "w", "h"] as const).map((k) => (
                <label
                  key={k}
                  className="flex flex-1 items-center gap-1 text-xs text-ink-400"
                >
                  {k.toUpperCase()}
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={r[k] ?? 0}
                    onChange={(e) => setRegion(i, { [k]: num(e.target.value) })}
                    className="w-full rounded border border-ink-200 px-1 py-0.5 text-sm"
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        onClick={addRegion}
        className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
      >
        <Plus className="h-3 w-3" /> Agregar zona
      </button>
    </div>
  );
}

function FlashcardEditor({
  payload,
  onUpdatePayload,
}: {
  payload: any;
  onUpdatePayload: (patch: any) => void;
}) {
  const cards = payload.cards || [];
  const setCard = (idx: number, patch: any) => {
    const next = cards.map((c: any, i: number) =>
      i === idx ? { ...c, ...patch } : c,
    );
    onUpdatePayload({ cards: next });
  };
  const addCard = () =>
    onUpdatePayload({ cards: [...cards, { id: uid(), front: "", back: "" }] });
  const removeCard = (idx: number) =>
    onUpdatePayload({ cards: cards.filter((_: any, i: number) => i !== idx) });

  return (
    <div className="space-y-3">
      <input
        value={payload.title || ""}
        onChange={(e) => onUpdatePayload({ title: e.target.value })}
        placeholder="Título del mazo (ej. Repaso: tipos de fuego)"
        className="w-full rounded-lg border border-ink-200 p-2 text-sm"
      />
      <div className="space-y-2">
        {cards.map((c: any, i: number) => (
          <div
            key={c.id || i}
            className="flex items-center gap-2 rounded-lg border border-ink-100 p-2"
          >
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded bg-ink-100 font-mono text-xs text-ink-500">
              {i + 1}
            </span>
            <input
              value={c.front || ""}
              onChange={(e) => setCard(i, { front: e.target.value })}
              placeholder="Concepto (frente)"
              className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
            />
            <input
              value={c.back || ""}
              onChange={(e) => setCard(i, { back: e.target.value })}
              placeholder="Explicación (reverso)"
              className="flex-1 rounded border border-ink-200 px-2 py-1 text-sm"
            />
            <button
              onClick={() => removeCard(i)}
              className="text-red-400 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={addCard}
        className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
      >
        <Plus className="h-3 w-3" /> Agregar tarjeta
      </button>
    </div>
  );
}

function EditorGuide() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-ink-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium text-ink-800"
      >
        <BookOpen className="h-4 w-4 text-brand-600" />
        ¿Cómo creo una buena lección? (guía rápida)
        <ChevronDown
          className={cn(
            "ml-auto h-4 w-4 text-ink-400 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div className="space-y-4 border-t border-ink-100 px-4 py-4 text-sm text-ink-700">
          <div>
            <p className="mb-1 font-semibold text-ink-900">Pasos para crear la lección</p>
            <ol className="list-inside list-decimal space-y-1 text-ink-600">
              <li>
                Opcional: usa <strong>«Generar con IA»</strong> — pega el texto de
                la norma o un manual y la IA arma la lección. Luego revísala.
              </li>
              <li>
                Agrega bloques con el panel de abajo. Combina explicaciones con
                actividades para que el alumno participe, no solo lea.
              </li>
              <li>
                Marca como <strong>«Obligatorio para avanzar»</strong> los bloques
                que el alumno debe completar.
              </li>
              <li>
                Usa <strong>«Vista previa»</strong> para ver la lección como el
                alumno, y <strong>«Guardar»</strong> cuando esté lista.
              </li>
            </ol>
          </div>

          <div>
            <p className="mb-1 font-semibold text-ink-900">Tipos de actividad disponibles</p>
            <ul className="space-y-1 text-ink-600">
              <li>
                <strong>Texto / Nota:</strong> explica un tema o resalta un aviso.
              </li>
              <li>
                <strong>Tarjeta, Pregunta, Relacionar, Ordenar:</strong> práctica
                de conceptos; el alumno debe acertar para avanzar.
              </li>
              <li>
                <strong>Tarjetas de repaso, Completar frase, Clasificar:</strong>
                refuerzan la memoria y la terminología.
              </li>
              <li>
                <strong>Imagen interactiva, Buscar peligros, Etiquetar:</strong>
                actividades sobre una imagen (pega la URL de la imagen).
              </li>
              <li>
                <strong>Escenario:</strong> una situación real con decisiones y
                consecuencias.
              </li>
              <li>
                <strong>Barra de estimación, Video interactivo:</strong> estimar un
                valor o un video que se pausa para preguntar.
              </li>
            </ul>
          </div>

          <div>
            <p className="mb-1 font-semibold text-ink-900">Consejos</p>
            <ul className="list-inside list-disc space-y-1 text-ink-600">
              <li>En las preguntas, marca la casilla de la opción correcta.</li>
              <li>En «Ordenar», escribe los pasos en el orden correcto.</li>
              <li>El «Texto de narración» es lo que leerá la voz al alumno.</li>
              <li>
                Las «Reglas de IA de este curso» (arriba) ajustan cómo responde el
                Coach IA solo en este curso.
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LessonEditor(props: {
  params: Promise<{ id: string; moduleId: string; locale: string }>;
}) {
  return (
    <RoleGate allow={["principal_admin"]}>
      <LessonEditorInner {...props} />
    </RoleGate>
  );
}
