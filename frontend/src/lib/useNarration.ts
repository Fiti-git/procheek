"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface NarrationState {
  speaking: boolean;
  paused: boolean;
  progress: number; // 0..1 across the current text
  supported: boolean;
  done: boolean;
  natural: boolean; // true when playing an ElevenLabs MP3, false for browser TTS
}

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

function authHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = window.localStorage.getItem("procheck_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Lesson narration in Mexican Spanish.
 *
 * Prefers a natural ElevenLabs MP3 (served by the backend when an API key is
 * configured in admin settings) and falls back to the browser's Web Speech
 * API when natural voice is unavailable or fails. The public API (speak /
 * pause / resume / stop + progress/done flags) is identical for both paths so
 * the player UI doesn't care which backend is active.
 */
export function useNarration() {
  const [state, setState] = useState<NarrationState>({
    speaking: false,
    paused: false,
    progress: 0,
    supported: false,
    done: false,
    natural: false,
  });

  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const textLenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  // Tracks the latest speak() call so a slow TTS fetch that resolves after the
  // user moved on doesn't start playing over a newer request.
  const genRef = useRef(0);

  const ttsAvailableRef = useRef<boolean | null>(null);

  const cleanupAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    const supported =
      typeof window !== "undefined" && "speechSynthesis" in window;
    setState((s) => ({ ...s, supported }));
    // Probe whether natural voice is configured (non-blocking).
    apiTtsStatus().then((ok) => {
      ttsAvailableRef.current = ok;
      if (ok) setState((s) => ({ ...s, supported: true }));
    });
    return () => {
      if (supported) window.speechSynthesis.cancel();
      cleanupAudio();
    };
  }, [cleanupAudio]);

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

  // ---- Browser Web Speech fallback ----
  const speakBrowser = useCallback(
    (text: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setState((s) => ({ ...s, done: true, progress: 1 }));
        return;
      }
      window.speechSynthesis.cancel();
      const clean = text.trim();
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
          natural: false,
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

  // ---- Natural MP3 (ElevenLabs via backend) ----
  const speakNatural = useCallback(
    async (text: string, gen: number): Promise<boolean> => {
      try {
        const res = await fetch(`${API_URL}/tts/narrate`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ text }),
        });
        // 204 = no provider configured → fall back.
        if (res.status === 204 || !res.ok) return false;
        if (gen !== genRef.current) return true; // superseded; swallow quietly

        const blob = await res.blob();
        if (gen !== genRef.current) return true;

        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        audio.onplay = () =>
          setState((s) => ({
            ...s,
            speaking: true,
            paused: false,
            done: false,
            natural: true,
          }));
        audio.ontimeupdate = () => {
          const d = audio.duration || 0;
          if (d > 0)
            setState((s) => ({
              ...s,
              progress: Math.min(1, audio.currentTime / d),
            }));
        };
        audio.onended = () =>
          setState((s) => ({
            ...s,
            speaking: false,
            paused: false,
            progress: 1,
            done: true,
          }));
        audio.onerror = () =>
          setState((s) => ({ ...s, speaking: false, done: true }));

        await audio.play();
        return true;
      } catch {
        return false;
      }
    },
    [],
  );

  const speak = useCallback(
    (text: string) => {
      const clean = (text || "").trim();
      const gen = ++genRef.current;

      // Stop anything currently playing.
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      cleanupAudio();

      if (!clean) {
        setState((s) => ({ ...s, done: true, progress: 1 }));
        return;
      }

      setState((s) => ({
        ...s,
        speaking: true,
        paused: false,
        done: false,
        progress: 0,
      }));

      // Try natural voice first; fall back to browser speech.
      if (ttsAvailableRef.current !== false) {
        speakNatural(clean, gen).then((ok) => {
          if (!ok && gen === genRef.current) speakBrowser(clean);
        });
      } else {
        speakBrowser(clean);
      }
    },
    [cleanupAudio, speakNatural, speakBrowser],
  );

  const pause = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    } else if (typeof window !== "undefined") {
      window.speechSynthesis.pause();
    }
    setState((s) => ({ ...s, paused: true }));
  }, []);

  const resume = useCallback(() => {
    if (audioRef.current) {
      void audioRef.current.play();
    } else if (typeof window !== "undefined") {
      window.speechSynthesis.resume();
    }
    setState((s) => ({ ...s, paused: false }));
  }, []);

  const stop = useCallback(() => {
    genRef.current++;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    cleanupAudio();
    setState((s) => ({ ...s, speaking: false, paused: false }));
  }, [cleanupAudio]);

  return { ...state, speak, pause, resume, stop };
}

async function apiTtsStatus(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/tts/status`, {
      headers: { ...authHeaders() },
    });
    if (!res.ok) return false;
    const j = (await res.json()) as { available?: boolean };
    return !!j.available;
  } catch {
    return false;
  }
}
