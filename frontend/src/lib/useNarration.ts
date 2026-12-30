"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface NarrationState {
  speaking: boolean;
  paused: boolean;
  progress: number; // 0..1 across the current text
  supported: boolean;
  done: boolean;
  natural: boolean; // true when playing an ElevenLabs MP3, false for browser TTS
  /** Set when narration could not be played at all. Never blocks the lesson. */
  failed: boolean;
  /**
   * Narration was requested but no audio has started yet (fetching the MP3, or
   * waiting for the speech engine). The UI must NOT present this as playing.
   */
  preparing: boolean;
  /**
   * True once narration has actually been heard through to the end. Distinct
   * from `done`, which only means "narration is no longer pending" and is also
   * set on failure. Never gates lesson progress.
   */
  completed: boolean;
  /** Real audio was heard at some point during the current narration. */
  started: boolean;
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
    failed: false,
    preparing: false,
    completed: false,
    started: false,
  });

  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const textLenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  // Watchdog for the browser-speech fallback: Chrome can stop an utterance
  // without firing `onend`, which used to strand narration mid-way forever
  // (BUG-036). The timer settles the state no matter what the engine does.
  const watchdogRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Tracks the latest speak() call so a slow TTS fetch that resolves after the
  // user moved on doesn't start playing over a newer request.
  const genRef = useRef(0);
  // Whether real audio has been heard for the CURRENT speak() call. Used to
  // tell "narration finished" apart from "narration never produced a sound"
  // (BUG-055) — the engine can accept an utterance and stay silent.
  const startedRef = useRef(false);
  const prepareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ttsAvailableRef = useRef<boolean | null>(null);
  // speakNatural is defined before speakBrowser but needs to hand over to it
  // when the MP3 cannot be decoded; a ref avoids the declaration-order knot.
  const speakBrowserRef = useRef<((text: string) => void) | null>(null);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearInterval(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (prepareTimerRef.current) {
      clearTimeout(prepareTimerRef.current);
      prepareTimerRef.current = null;
    }
  }, []);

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
      clearWatchdog();
    };
  }, [cleanupAudio, clearWatchdog]);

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
      clearWatchdog();
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        // No speech engine at all: settle as finished-and-failed so the UI can
        // say so. The lesson does not depend on this.
        setState((s) => ({
          ...s,
          speaking: false,
          preparing: false,
          done: true,
          // Progress stays where it is: claiming 1 here is what made the
          // narration read as "finished" when nothing ever played (BUG-055).
          progress: 0,
          completed: false,
          failed: true,
        }));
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

      const settle = (failed = false) => {
        clearWatchdog();
        setState((s) => {
          const didFail = failed || s.failed;
          return {
            ...s,
            speaking: false,
            preparing: false,
            paused: false,
            // Only a narration that actually played reaches 100%. On failure
            // the indicator must not pretend the audio was heard (BUG-055).
            progress: didFail ? s.progress : 1,
            done: true,
            completed: !didFail && s.started,
            failed: didFail,
          };
        });
      };

      u.onstart = () => {
        startedRef.current = true;
        setState((s) => ({
          ...s,
          speaking: true,
          preparing: false,
          paused: false,
          done: false,
          progress: 0,
          completed: false,
          natural: false,
          started: true,
        }));
      };
      u.onboundary = (e) => {
        const idx = e.charIndex ?? 0;
        const p = Math.min(1, idx / Math.max(1, textLenRef.current));
        setState((s) => ({ ...s, progress: p }));
      };
      u.onend = () => settle(false);
      // `interrupted`/`canceled` come from our own stop() — not a failure.
      u.onerror = (e) =>
        settle(
          !["interrupted", "canceled"].includes(
            (e as SpeechSynthesisErrorEvent).error,
          ),
        );

      utterRef.current = u;
      window.speechSynthesis.speak(u);

      // Chrome keeps long utterances alive but silently drops some; and on
      // several engines `onend` never arrives. Poll the engine: once it is no
      // longer speaking (and we are not paused), the narration is over.
      let ticks = 0;
      watchdogRef.current = setInterval(() => {
        ticks += 1;
        if (typeof window === "undefined" || !("speechSynthesis" in window)) {
          settle(true);
          return;
        }
        const synth = window.speechSynthesis;
        // Give the engine a moment to start before trusting `speaking`.
        if (ticks > 3 && !synth.speaking && !synth.pending && !synth.paused) {
          // If `onstart` never fired, the engine accepted the utterance and
          // produced nothing: silent failure, not a finished narration.
          settle(!startedRef.current);
          return;
        }
        // Hard ceiling: ~4 minutes. Never leave the learner waiting forever.
        if (ticks > 480) settle(!startedRef.current);
      }, 500);
    },
    [pickVoice, clearWatchdog],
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
        // A 5xx means the provider itself is down (the 502 in BUG-036): stop
        // asking for the rest of the session so every later lesson goes
        // straight to the fallback voice instead of waiting on a dead service.
        if (res.status === 204 || !res.ok) {
          if (res.status >= 500 || res.status === 204) {
            ttsAvailableRef.current = false;
          }
          return false;
        }
        if (gen !== genRef.current) return true; // superseded; swallow quietly

        const blob = await res.blob();
        if (gen !== genRef.current) return true;

        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        audio.onplay = () => {
          startedRef.current = true;
          setState((s) => ({
            ...s,
            speaking: true,
            preparing: false,
            paused: false,
            done: false,
            completed: false,
            failed: false,
            natural: true,
            started: true,
          }));
        };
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
            preparing: false,
            paused: false,
            progress: 1,
            done: true,
            completed: true,
          }));
        // A blob that will not decode must not strand the bar: hand over to
        // the browser voice instead (BUG-036).
        audio.onerror = () => {
          if (gen !== genRef.current) return;
          ttsAvailableRef.current = false;
          cleanupAudio();
          speakBrowserRef.current?.(text);
        };

        await audio.play();
        return true;
      } catch {
        return false;
      }
    },
    [cleanupAudio],
  );

  // Keep the ref pointing at the current callback for speakNatural's fallback.
  speakBrowserRef.current = speakBrowser;

  const speak = useCallback(
    (text: string) => {
      const clean = (text || "").trim();
      const gen = ++genRef.current;
      startedRef.current = false;
      clearWatchdog();

      // Stop anything currently playing.
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      cleanupAudio();

      if (!clean) {
        setState((s) => ({
          ...s,
          speaking: false,
          preparing: false,
          done: true,
          progress: 1,
          completed: true,
        }));
        return;
      }

      // ROOT CAUSE OF BUG-055: this used to set `speaking: true` here, before
      // any audio existed. The player's button branches on `speaking`, so the
      // click flipped it to "Pausar" and the narration read as playing even
      // when /tts/narrate failed and no sound ever came out. We now enter a
      // "preparing" state and only claim to be speaking once a real `onplay`
      // / `onstart` event fires.
      setState((s) => ({
        ...s,
        speaking: false,
        preparing: true,
        paused: false,
        done: false,
        progress: 0,
        completed: false,
        started: false,
        failed: false,
      }));

      // Safety net for the "Preparando audio…" state: if no audio has
      // actually started within a few seconds (a hung request, or an engine
      // that accepts the utterance and never fires `onplay`/`onstart`), settle
      // as failed rather than leaving the learner looking at a spinner. The
      // lesson is never blocked either way.
      if (prepareTimerRef.current) clearTimeout(prepareTimerRef.current);
      prepareTimerRef.current = setTimeout(() => {
        if (gen !== genRef.current || startedRef.current) return;
        setState((s) =>
          s.preparing
            ? { ...s, preparing: false, done: true, failed: true }
            : s,
        );
      }, 12000);

      // Try natural voice first; fall back to browser speech.
      if (ttsAvailableRef.current !== false) {
        speakNatural(clean, gen).then((ok) => {
          if (!ok && gen === genRef.current) speakBrowser(clean);
        });
      } else {
        speakBrowser(clean);
      }
    },
    [cleanupAudio, clearWatchdog, speakNatural, speakBrowser],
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
    clearWatchdog();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    cleanupAudio();
    setState((s) => ({
      ...s,
      speaking: false,
      preparing: false,
      paused: false,
    }));
  }, [cleanupAudio, clearWatchdog]);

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
