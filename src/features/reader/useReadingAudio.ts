import { useEffect, useRef, useState } from "react";
import { speechAvailable } from "./readingPreferences";

export interface SpokenText { paragraphId: string; text: string; offset?: number }

export function useReadingAudio(documentId: string) {
  const [status, setStatus] = useState<"idle" | "playing" | "paused">("idle");
  const [boundary, setBoundary] = useState<{ paragraphId: string; start: number; end: number }>();
  const [error, setError] = useState("");
  const run = useRef(0);
  const utterance = useRef<SpeechSynthesisUtterance>();
  const stop = () => {
    run.current++;
    if (utterance.current) window.speechSynthesis.cancel();
    utterance.current = undefined;
    setStatus("idle"); setBoundary(undefined);
  };
  useEffect(() => () => {
    run.current++;
    if (utterance.current) window.speechSynthesis.cancel();
  }, [documentId]);

  function play(items: SpokenText[]) {
    if (!speechAvailable() || !items.length) return;
    stop(); setError("");
    const id = run.current;
    const speak = (index: number) => {
      if (run.current !== id) return;
      const item = items[index];
      setBoundary(undefined);
      if (!item) { utterance.current = undefined; setStatus("idle"); return; }
      const speech = new SpeechSynthesisUtterance(item.text);
      speech.lang = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(item.text) ? "ja-JP" : "en-US";
      const voices = window.speechSynthesis.getVoices().filter((voice) => voice.lang.startsWith(speech.lang.slice(0, 2)));
      speech.voice = voices.find((voice) => voice.localService) ?? voices[0] ?? null;
      speech.onboundary = (event) => {
        if (run.current !== id || !Number.isFinite(event.charIndex)) return;
        const offset = item.offset ?? 0;
        const sentenceEnd = /[。！？.!?]/g;
        let start = 0;
        let end = item.text.length;
        for (const match of item.text.matchAll(sentenceEnd)) {
          if (match.index! >= event.charIndex) { end = match.index! + 1; break; }
          start = match.index! + 1;
        }
        setBoundary({ paragraphId: item.paragraphId, start: start + offset, end: end + offset });
      };
      speech.onend = () => speak(index + 1);
      speech.onerror = () => {
        if (run.current !== id) return;
        stop(); setError("The speech engine could not read this text. Check that a voice is available on this device.");
      };
      utterance.current = speech;
      window.speechSynthesis.speak(speech);
    };
    setStatus("playing"); speak(0);
  }

  const pauseOrResume = () => {
    if (status === "playing") { window.speechSynthesis.pause(); setStatus("paused"); }
    else if (status === "paused") { window.speechSynthesis.resume(); setStatus("playing"); }
  };
  return { status, boundary, error, play, stop, pauseOrResume };
}
