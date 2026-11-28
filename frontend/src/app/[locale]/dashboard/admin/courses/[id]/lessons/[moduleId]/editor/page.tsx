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
} from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { cn } from "@/lib/cn";
import { BlockRenderer } from "@/components/lesson/Blocks";
import type { BlockType, StudentBlock } from "@/lib/block-types";

interface EditorBlock {
  localId: string;
  blockType: BlockType;
  narrationEs: string;
  required: boolean;
  payload: any;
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
];

const uid = () => Math.random().toString(36).slice(2, 9);

export default function LessonEditor({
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
              className="inline-flex items-center gap-2 rounded-lg border border-ink-200 px-3 py-2 text-sm hover:border-brand-400 hover:bg-brand-50"
            >
              <p.icon className="h-4 w-4 text-brand-500" /> {p.label}
            </button>
          ))}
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
