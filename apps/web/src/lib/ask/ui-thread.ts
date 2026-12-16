/**
 * Small helpers for the Ask Kavo thread: retrying or editing the last
 * question, and naming the site an answer is about.
 */

import { extractDomains } from "@/lib/ask/ui-sites";

interface Turn {
  role: "user" | "assistant";
  text: string;
}

/** Index of the last question, or -1. */
export function lastUserIndex(messages: readonly Turn[]): number {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return i;
  return -1;
}

/** The thread without its last question and everything after it. */
export function dropLastTurn<T extends Turn>(messages: readonly T[]): T[] {
  const i = lastUserIndex(messages);
  return i < 0 ? [...messages] : messages.slice(0, i);
}

/** The question an answer replies to: the nearest question before it. */
export function questionFor(messages: readonly Turn[], answerIndex: number): string | null {
  for (let i = Math.min(answerIndex, messages.length) - 1; i >= 0; i--) if (messages[i].role === "user") return messages[i].text;
  return null;
}

/** The site an answer is about: from its question, else the latest one named before it. */
export function siteFor(messages: readonly Turn[], answerIndex: number): string | null {
  for (let i = Math.min(answerIndex, messages.length) - 1; i >= 0; i--) {
    if (messages[i].role !== "user") continue;
    const [site] = extractDomains(messages[i].text);
    if (site) return site;
  }
  return null;
}
