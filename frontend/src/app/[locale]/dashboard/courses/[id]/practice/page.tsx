"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Brain,
  Loader2,
  CheckCircle2,
  XCircle,
  RefreshCw,
  BookOpen,
  Trophy,
  Sparkles,
} from "lucide-react";
import { apiPost } from "@/lib/api";
import { cn } from "@/lib/cn";

interface Question {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
  topic: string;
}

interface Exam {
  examId: string;
  courseId: string;
  courseTitle: string;
  questions: Question[];
}

interface GradeResult {
  score: number;
  total: number;
  passed: boolean;
  results: {
    questionId: string;
    correct: boolean;
    correctOptionId: string;
    explanation: string;
    topic: string;
  }[];
  reviewTopics: string[];
}

export default function PracticePage({
  params,
}: {
  params: Promise<{ id: string; locale: string }>;
}) {
  const { id: courseId } = use(params);
  const router = useRouter();

  const [exam, setExam] = useState<Exam | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<GradeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [explain, setExplain] = useState<Record<string, string>>({});
  const [explaining, setExplaining] = useState<string | null>(null);

  const reviewTopic = async (topic: string) => {
    if (explain[topic]) return;
    setExplaining(topic);
    try {
      const r = await apiPost<{ explanation: string }>(
        `/practice/courses/${courseId}/explain`,
        { topic },
      );
      setExplain((e) => ({ ...e, [topic]: r.explanation }));
    } catch {
      setExplain((e) => ({
        ...e,
        [topic]: "No se pudo generar el repaso. Revisa la lección.",
      }));
    } finally {
      setExplaining(null);
    }
  };

  const start = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    setAnswers({});
    try {
      const e = await apiPost<Exam>(`/practice/courses/${courseId}/generate`);
      setExam(e);
    } catch (err) {
      setError((err as Error).message || "No se pudo generar el examen.");
    } finally {
      setLoading(false);
    }
  };

  const submit = async () => {
    if (!exam) return;
    setGrading(true);
    try {
      const r = await apiPost<GradeResult>(`/practice/grade`, {
        examId: exam.examId,
        answers,
      });
      setResult(r);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError((err as Error).message || "No se pudo calificar.");
    } finally {
      setGrading(false);
    }
  };

  const allAnswered =
    exam && exam.questions.every((q) => answers[q.id] !== undefined);

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <button
        onClick={() => router.push(`/dashboard/courses/${courseId}`)}
        className="mb-6 inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-700"
      >
        <ArrowLeft className="h-4 w-4" /> Volver al curso
      </button>

      {/* Intro / generate */}
      {!exam && (
        <div className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50 to-white p-8 text-center">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-brand-600 text-white">
            <Brain className="h-8 w-8" />
          </div>
          <h1 className="font-display text-2xl font-semibold text-ink-900">
            Examen de práctica con IA
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-600">
            Pon a prueba lo que aprendiste antes del examen real. La IA crea
            preguntas de este curso, califica tus respuestas y te dice
            exactamente qué repasar.
          </p>
          {error && (
            <div className="mt-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">
              {error}
            </div>
          )}
          <button
            onClick={start}
            disabled={loading}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" /> Generando examen…
              </>
            ) : (
              <>
                <Brain className="h-5 w-5" /> Comenzar práctica
              </>
            )}
          </button>
        </div>
      )}

      {/* Result summary */}
      {result && (
        <div
          className={cn(
            "mb-6 rounded-2xl border p-6 text-center",
            result.passed
              ? "border-emerald-200 bg-emerald-50"
              : "border-amber-200 bg-amber-50",
          )}
        >
          <div
            className={cn(
              "mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full text-white",
              result.passed ? "bg-emerald-600" : "bg-amber-500",
            )}
          >
            <Trophy className="h-7 w-7" />
          </div>
          <h2 className="text-2xl font-bold text-ink-900">
            {result.score}/{result.total} correctas
          </h2>
          <p className="mt-1 text-sm text-ink-700">
            {result.passed
              ? "¡Excelente! Estás listo para el examen real (90%+)."
              : "Vas por buen camino. Repasa los temas marcados y vuelve a intentar."}
          </p>
          {result.reviewTopics.length > 0 && (
            <div className="mx-auto mt-4 max-w-md rounded-xl bg-white/70 p-4 text-left">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink-900">
                <BookOpen className="h-4 w-4 text-brand-600" /> Qué repasar
              </div>
              <div className="space-y-2">
                {result.reviewTopics.map((t) => (
                  <div key={t}>
                    <button
                      type="button"
                      onClick={() => reviewTopic(t)}
                      disabled={explaining === t}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-ink-100 bg-white px-3 py-2 text-left text-sm text-ink-800 transition-colors hover:border-brand-300 hover:bg-brand-50 disabled:opacity-60"
                    >
                      <span className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 shrink-0 text-brand-500" />
                        {t}
                      </span>
                      {explaining === t ? (
                        <Loader2 className="h-4 w-4 animate-spin text-ink-400" />
                      ) : (
                        <span className="shrink-0 text-xs font-medium text-brand-600">
                          {explain[t] ? "✓" : "Explícame"}
                        </span>
                      )}
                    </button>
                    {explain[t] && (
                      <div className="mt-1 rounded-lg bg-brand-50 p-3 text-sm text-ink-700">
                        {explain[t]}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          <button
            onClick={start}
            className="mt-5 inline-flex items-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm font-medium text-ink-700 hover:bg-ink-50"
          >
            <RefreshCw className="h-4 w-4" /> Generar otro examen
          </button>
        </div>
      )}

      {/* Questions */}
      {exam && (
        <div className="space-y-5">
          {exam.questions.map((q, i) => {
            const res = result?.results.find((r) => r.questionId === q.id);
            return (
              <div
                key={q.id}
                className="rounded-xl border border-ink-100 bg-white p-5"
              >
                <div className="mb-3 flex items-start gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">
                    {i + 1}
                  </span>
                  <p className="font-medium text-ink-900">{q.prompt}</p>
                </div>
                <div className="space-y-2">
                  {q.options.map((o) => {
                    const chosen = answers[q.id] === o.id;
                    const isCorrect = res && o.id === res.correctOptionId;
                    const isWrongChoice =
                      res && chosen && !res.correct && o.id === answers[q.id];
                    return (
                      <button
                        key={o.id}
                        type="button"
                        disabled={!!result}
                        onClick={() =>
                          setAnswers((a) => ({ ...a, [q.id]: o.id }))
                        }
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg border-2 px-4 py-2.5 text-left text-sm transition-all",
                          !result && chosen
                            ? "border-brand-400 bg-brand-50"
                            : !result
                            ? "border-ink-100 hover:border-ink-200"
                            : isCorrect
                            ? "border-emerald-400 bg-emerald-50"
                            : isWrongChoice
                            ? "border-red-300 bg-red-50"
                            : "border-ink-100 opacity-70",
                        )}
                      >
                        {result && isCorrect && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        )}
                        {result && isWrongChoice && (
                          <XCircle className="h-4 w-4 shrink-0 text-red-500" />
                        )}
                        <span>{o.text}</span>
                      </button>
                    );
                  })}
                </div>
                {res && (
                  <div className="mt-3 rounded-lg bg-ink-50 p-3 text-sm text-ink-700">
                    <span className="font-medium">
                      {res.correct ? "✓ Correcto. " : "Explicación: "}
                    </span>
                    {res.explanation}
                  </div>
                )}
              </div>
            );
          })}

          {!result && (
            <button
              onClick={submit}
              disabled={!allAnswered || grading}
              className="w-full rounded-xl bg-brand-600 py-3 font-medium text-white hover:bg-brand-700 disabled:opacity-40"
            >
              {grading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Calificando…
                </span>
              ) : allAnswered ? (
                "Calificar mis respuestas"
              ) : (
                "Responde todas las preguntas para continuar"
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
