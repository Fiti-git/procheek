"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface NarrationState {
  speaking: boolean;
  paused: boolean;
  progress: number; // 0..1 across the current text
  supported: boolean;
  done: boolean;
}

/**
 * Web Speech API narration in Mexican Spanish with word-level progress.
 * Progress advances on each `boundary` event (word), so a progress bar can
 * follow the voice. Falls back gracefully if the browser has no TTS.
 */
export function useNarration() {
  const [state, setState] = useState<NarrationState>({
    speaking: false,
    paused: false,
    progress: 0,
    supported: false,
    done: false,
  });
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const textLenRef = useRef(0);

  useEffect(() => {
    const supported =
      typeof window !== "undefined" && "speechSynthesis" in window;
    setState((s) => ({ ...s, supported }));
    return () => {
      if (supported) window.speechSynthesis.cancel();
    };
  }, []);

  const pickVoice = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window))
      return null;
    const voices = window.speechSynthesis.getVoices();
    return (
      voices.find((v) => v.lang === "es-MX") ||
      voices.find((v) => v.lang?.startsWith("es")) ||
      null
    );
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window))
        return;
      window.speechSynthesis.cancel();
      const clean = (text || "").trim();
      if (!clean) {
        setState((s) => ({ ...s, done: true, progress: 1 }));
        return;
      }
      textLenRef.current = clean.length;
      const u = new SpeechSynthesisUtterance(clean);
      const voice = pickVoice();
      if (voice) u.voice = voice;
      u.lang = voice?.lang || "es-MX";
      u.rate = 0.95;
      u.pitch = 1;

      u.onstart = () =>
        setState((s) => ({
          ...s,
          speaking: true,
          paused: false,
          done: false,
          progress: 0,
        }));
      u.onboundary = (e) => {
        const idx = e.charIndex ?? 0;
        const p = Math.min(1, idx / Math.max(1, textLenRef.current));
        setState((s) => ({ ...s, progress: p }));
      };
      u.onend = () =>
        setState((s) => ({
          ...s,
          speaking: false,
          paused: false,
          progress: 1,
          done: true,
        }));
      u.onerror = () =>
        setState((s) => ({ ...s, speaking: false, paused: false, done: true }));

      utterRef.current = u;
      window.speechSynthesis.speak(u);
    },
    [pickVoice],
  );

  const pause = useCallback(() => {
    if (typeof window === "undefined") return;
    window.speechSynthesis.pause();
    setState((s) => ({ ...s, paused: true }));
  }, []);

  const resume = useCallback(() => {
    if (typeof window === "undefined") return;
    window.speechSynthesis.resume();
    setState((s) => ({ ...s, paused: false }));
  }, []);

  const stop = useCallback(() => {
    if (typeof window === "undefined") return;
    window.speechSynthesis.cancel();
    setState((s) => ({ ...s, speaking: false, paused: false }));
  }, []);

  return { ...state, speak, pause, resume, stop };
}
