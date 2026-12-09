import { useSyncExternalStore } from "react";
import { readBundledAudio, readStoredAudio, storeAudio } from "./audio-cache";

let transport;
let generation = 0;
let audio;
let audioUrl;
let controller;
let finishPlayback;
const cache = new Map();
const pending = new Map();
let scope;
let configuration = 0;
let preparationController = new AbortController();
let serverQueue = Promise.resolve();
let retryAt = 0;
const BUSY_MESSAGE = "The speech service is busy. Wait a moment and try Listen again.";
const filipinoLocale = /^(fil|tl|tgl)([-_]|$)/i;
const listeners = new Set();
let state = { status: "idle", error: "" };

function publish(status, error = "") {
  state = { status, error };
  listeners.forEach(listener => listener());
}
export function useSpeechState() {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => listeners.delete(listener); },
    () => state,
    () => state,
  );
}
export function configureSpeech(value, userScope = null) {
  stopSpeech();
  preparationController.abort();
  preparationController = new AbortController();
  serverQueue = Promise.resolve();
  retryAt = 0;
  configuration++;
  cache.clear();
  pending.clear();
  scope = userScope;
  transport = value;
  listeners.forEach(listener => listener());
}
export function stopSpeech() {
  generation++;
  controller?.abort();
  window.speechSynthesis?.cancel();
  audio?.pause();
  finishPlayback?.();
  finishPlayback = null;
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audio = audioUrl = null;
  publish("idle");
}

export function speechChunks(text, reading = false) {
  // Keep the opening audio short so playback can start while the rest loads.
  const chunks = [];
  const limit = reading ? 240 : 80;
  let chunk = "";
  for (const word of String(text).trim().split(/\s+/)) {
    if (word.length > 80) throw new Error("Add spaces between words before listening.");
    if (chunk && chunk.length + word.length + 1 > limit) {
      const boundary = reading ? Array.from(chunk.matchAll(/[.!?…,:;]["'’”)]* /gu)).at(-1) : null;
      if (boundary) {
        const end = boundary.index + boundary[0].length;
        chunks.push(chunk.slice(0, end).trimEnd());
        chunk = chunk.slice(end);
      }
      if (chunk && chunk.length + word.length + 1 > limit) {
        chunks.push(chunk);
        chunk = "";
      }
    }
    chunk += (chunk ? " " : "") + word;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

function speechKey(piece, language, reading) {
  if (language === "fil") return JSON.stringify([language, piece, reading, "filipino-neural-v2"]);
  return JSON.stringify(reading ? [language, piece, "generated-reading-v1"] : [language, piece]);
}

function rememberAudio(key, blob) {
  cache.set(key, blob);
  while (cache.size > 96 || [...cache.values()].reduce((total, value) => total + value.size, 0) > 8_000_000)
    cache.delete(cache.keys().next().value);
}

function requestVoice(piece, language, reading, signal, request) {
  // Finish one in-flight generation at a time. Discard superseded clicks
  // before they reach the server, and allow cached clips during a cooldown.
  const generate = transport;
  const task = serverQueue.then(async () => {
    if (signal.aborted || request.playbackSignal?.aborted)
      throw new DOMException("Stopped", "AbortError");
    if (Date.now() < retryAt) throw new Error(BUSY_MESSAGE);
    if (!generate) throw new Error("Speech is unavailable.");
    try {
      return await generate(piece, language, signal, reading);
    } catch (error) {
      if (error.status === 429 && !signal.aborted) {
        const seconds = Number(error.retryAfter) || 3;
        retryAt = Date.now() + Math.max(1, Math.min(seconds, 30)) * 1000;
        throw new Error(BUSY_MESSAGE);
      }
      throw error;
    }
  });
  serverQueue = task.catch(() => {});
  return task;
}

async function loadAudio(piece, language, key, reading, request) {
  const selectedScope = scope;
  const selectedConfiguration = configuration;
  const signal = preparationController.signal;
  let blob;
  if (!reading) {
    blob = await readStoredAudio(selectedScope, key);
    if (!blob && language === "en") blob = await readBundledAudio(piece, language, signal);
  }
  if (!blob) {
    blob = await requestVoice(piece, language, reading, signal, request);
  }
  if (selectedConfiguration !== configuration) throw new DOMException("Stopped", "AbortError");
  if (!blob.size) throw new Error("The speech service returned empty audio.");
  if (blob.size <= 2_000_000) {
    rememberAudio(key, blob);
    if (!reading) void storeAudio(selectedScope, key, blob);
  }
  return blob;
}

function voiceBlob(piece, language, reading, playbackSignal) {
  const key = speechKey(piece, language, reading);
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  const existing = pending.get(key);
  if (existing) {
    existing.playbackSignal = playbackSignal;
    return existing.task;
  }
  const request = { playbackSignal };
  const task = loadAudio(piece, language, key, reading, request).finally(() => {
    if (pending.get(key) === request) pending.delete(key);
  });
  request.task = task;
  pending.set(key, request);
  return task;
}

function firstPieces(text, lang, reading) {
  const parts = Array.isArray(text) ? text : [{ text, lang }];
  return parts.filter(part => part.text).map(part => {
    const language = filipinoLocale.test(part.lang) ? "fil" : "en";
    return { piece: speechChunks(part.text, reading || language === "fil")[0], language };
  });
}

export async function prepareSpeech(text, lang = "en", reading = false) {
  // Only the opening clip is fetched ahead of time. Playback prepares subsequent clips.
  for (const item of firstPieces(text, lang, reading))
    await voiceBlob(item.piece, item.language, reading);
}

function waitForAudio(promise, signal) {
  if (signal.aborted) return Promise.reject(new DOMException("Stopped", "AbortError"));
  return new Promise((resolve, reject) => {
    const stopped = () => reject(new DOMException("Stopped", "AbortError"));
    signal.addEventListener("abort", stopped, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stopped));
  });
}

async function playBlob(blob, slow, reading) {
  const url = URL.createObjectURL(blob);
  const playback = new Audio(url);
  let finish;
  audioUrl = url;
  audio = playback;
  playback.playbackRate = slow ? (reading ? 0.76 : 0.85) : 1;
  playback.preservesPitch = true;
  publish("playing");
  try {
    await new Promise((resolve, reject) => {
      finish = resolve;
      finishPlayback = finish;
      playback.onended = resolve;
      playback.onerror = () => reject(new Error("This device could not play the audio."));
      playback.play().catch(reject);
    });
  } finally {
    if (finishPlayback === finish) finishPlayback = null;
    if (audioUrl === url) {
      URL.revokeObjectURL(url);
      audioUrl = null;
    }
  }
}

function matchingVoice(language, localOnly = false) {
  const synth = window.speechSynthesis;
  const locale = language === "fil" ? filipinoLocale : /^en(-|_|$)/i;
  const preferred = language === "fil" ? /^(fil|tl|tgl)[-_]PH$/i : /^en[-_]US$/i;
  return synth?.getVoices()
    .filter(voice => locale.test(voice.lang) && (!localOnly || voice.localService))
    .sort((a, b) => Number(preferred.test(b.lang)) - Number(preferred.test(a.lang)))[0];
}

async function playNative(piece, voice, slow) {
  publish("playing");
  let finish;
  try {
    await new Promise((resolve, reject) => {
      finish = resolve;
      finishPlayback = resolve;
      const utterance = new SpeechSynthesisUtterance(piece);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = slow ? 0.75 : 0.95;
      utterance.onend = resolve;
      utterance.onerror = () => reject(new Error("This device could not play the audio."));
      window.speechSynthesis.speak(utterance);
    });
  } finally {
    if (finishPlayback === finish) finishPlayback = null;
  }
}

export async function speak(text, lang = "en", slow = false, reading = false) {
  stopSpeech();
  if (document.documentElement.dataset.muted === "true" || !text) return;
  const current = generation;
  controller = new AbortController();
  const signal = controller.signal;
  try {
    const parts = Array.isArray(text) ? text : [{ text, lang }];
    const pieces = parts.flatMap(part => {
      const language = filipinoLocale.test(part.lang) ? "fil" : "en";
      return speechChunks(part.text, reading || language === "fil").map(piece => ({piece, language}));
    });
    const prepareServer = item => waitForAudio(voiceBlob(item.piece, item.language, reading, signal), signal)
      .then(blob => ({ blob }), error => ({ error }));
    const prepare = index => {
      const item = pieces[index];
      const voice = !reading && (item.language === "en" || navigator.onLine === false) &&
        !cache.has(speechKey(item.piece, item.language, reading)) && matchingVoice(item.language, true);
      return voice ? Promise.resolve({ voice }) : prepareServer(item);
    };
    let prepared = pieces.length ? prepare(0) : null;
    for (let index = 0; index < pieces.length; index++) {
      publish("loading");
      const item = pieces[index];
      const value = await prepared;
      if (current !== generation) return;
      let voice = value?.voice;
      if (value?.error) {
        if (reading && value.error instanceof TypeError)
          throw new Error("The reading voice is unavailable. Check your internet connection and try Listen again.");
        if (reading || (item.language === "fil" && navigator.onLine !== false)) throw value.error;
        voice = matchingVoice(item.language, item.language === "fil");
        if (!voice) throw value.error;
      }
      // Only prepare the next clip once the current one can play.
      prepared = index + 1 < pieces.length ? prepare(index + 1) : null;
      if (voice) await playNative(item.piece, voice, slow);
      else await playBlob(value.blob, slow, reading);
      if (current !== generation) return;
    }
  } catch (error) {
    if (current === generation && error.name !== "AbortError") publish("error", error.message);
  } finally {
    if (current === generation && state.status !== "error") publish("idle");
  }
}
