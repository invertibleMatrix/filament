// What the person says, written down by the phone as they say it.
import { ExpoSpeechRecognitionModule as phone, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

const WHY: Readonly<Record<string, string>> = {
  "not-allowed": "Filament may not listen: allow the microphone and speech recognition in this phone's settings",
  "service-not-allowed": "This phone writes down no speech now",
  "language-not-supported": "This phone writes down no speech in its language",
  network: "Speech is written down over the network here, and there is none",
  "audio-capture": "The microphone did not open",
  client: "Speech stopped on this phone. Try once more",
  busy: "This phone is writing down other speech. Try again in a moment",
};
/** An Android phone may come without any. */
const NO_SERVICE = "This phone has no service that writes down speech. Try your keyboard's microphone";

/** `onWords`: all that was said since it began. `onWhy`: why it ended, where the person did not end it. */
export function useSpeech({ onWords, onWhy }: { onWords: (words: string) => void; onWhy: (why: string) => void }) {
  const [hears, setHears] = useState(false);
  const mine = useRef(false);
  /** What was settled of it: what comes next is after that. */
  const settled = useRef("");
  const there = useRef(true);
  useSpeechRecognitionEvent("result", ({ isFinal, results }) => {
    if (!mine.current) return;
    const words = [settled.current, results[0]?.transcript.trim()].filter(Boolean).join(" ");
    if (isFinal) settled.current = words;
    onWords(words);
  });
  useSpeechRecognitionEvent("error", ({ error }) => {
    if (mine.current && WHY[error]) onWhy(WHY[error]);
  });
  useSpeechRecognitionEvent("end", () => {
    mine.current = false;
    setHears(false);
  });
  useEffect(() => {
    there.current = true;
    return () => {
      there.current = false;
      if (mine.current) phone.abort();
    };
  }, []);
  return {
    hears,
    async start() {
      if (Platform.OS === "android" && !phone.isRecognitionAvailable()) return onWhy(NO_SERVICE);
      const { granted } = await phone.requestPermissionsAsync();
      if (!there.current) return;
      if (!granted) return onWhy(WHY["not-allowed"]!);
      settled.current = "";
      mine.current = true;
      setHears(true);
      phone.start({ lang: Intl.DateTimeFormat().resolvedOptions().locale, interimResults: true, continuous: true, addsPunctuation: true });
    },
    /** What was said last is written down still. */
    stop: () => phone.stop(),
    /** Nothing more is. */
    drop() {
      if (!mine.current) return;
      mine.current = false;
      setHears(false);
      phone.abort();
    },
  };
}
