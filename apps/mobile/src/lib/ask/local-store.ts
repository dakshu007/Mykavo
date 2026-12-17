/**
 * Ask Kavo conversations on the device (AsyncStorage). The rules live in
 * ./local-store-core.ts; this file only reads and writes. Every access is
 * wrapped: storage can be full or fail, and the chat must keep working
 * without it - at worst a conversation is not remembered.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

import { parseChecklistState, type ChecklistState } from "./checklist";
import {
  capMessages,
  cleanDraft,
  parseIndex,
  parseMessages,
  removeFrom,
  renameIn,
  setPinnedIn,
  storeKeys,
  upsertIndex,
} from "./local-store-core";
import type { LocalConversationMeta, LocalMessage } from "./types";

async function read(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function write(key: string, value: string): Promise<boolean> {
  try {
    await AsyncStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

async function remove(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await AsyncStorage.multiRemove(keys);
  } catch {
    // Nothing to do: a stale entry is harmless.
  }
}

/*
 * Writes to the index are serialised: a save at the end of an answer and a
 * pin from the list racing each other would otherwise each read the old
 * index and the later write would undo the earlier one.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export function loadIndex(storageKey: string): Promise<LocalConversationMeta[]> {
  return read(storeKeys.index(storageKey)).then(parseIndex);
}

export function loadMessages(storageKey: string, id: string): Promise<LocalMessage[]> {
  return read(storeKeys.conversation(storageKey, id)).then(parseMessages);
}

/** Save one conversation; returns the new index. */
export function saveConversation(
  storageKey: string,
  entry: LocalConversationMeta,
  messages: readonly LocalMessage[],
  replaces?: string | null,
): Promise<LocalConversationMeta[]> {
  return serial(async () => {
    const current = parseIndex(await read(storeKeys.index(storageKey)));
    const saved = await write(storeKeys.conversation(storageKey, entry.id), JSON.stringify(capMessages(messages)));
    if (!saved) return current;
    const { index, dropped } = upsertIndex(current, entry, replaces);
    await write(storeKeys.index(storageKey), JSON.stringify(index));
    await remove(dropped.map((id) => storeKeys.conversation(storageKey, id)));
    return index;
  });
}

export function pinConversation(storageKey: string, id: string, pinned: boolean): Promise<LocalConversationMeta[]> {
  return serial(async () => {
    const next = setPinnedIn(parseIndex(await read(storeKeys.index(storageKey))), id, pinned);
    await write(storeKeys.index(storageKey), JSON.stringify(next));
    return next;
  });
}

export function renameConversation(storageKey: string, id: string, title: string): Promise<LocalConversationMeta[]> {
  return serial(async () => {
    const next = renameIn(parseIndex(await read(storeKeys.index(storageKey))), id, title);
    await write(storeKeys.index(storageKey), JSON.stringify(next));
    return next;
  });
}

export function deleteConversation(storageKey: string, id: string): Promise<LocalConversationMeta[]> {
  return serial(async () => {
    const next = removeFrom(parseIndex(await read(storeKeys.index(storageKey))), id);
    await write(storeKeys.index(storageKey), JSON.stringify(next));
    await remove([storeKeys.conversation(storageKey, id)]);
    return next;
  });
}

export async function loadChecklist(storageKey: string): Promise<ChecklistState> {
  return parseChecklistState(await read(storeKeys.checks(storageKey)));
}

export function saveChecklist(storageKey: string, state: ChecklistState): void {
  void write(storeKeys.checks(storageKey), JSON.stringify(state));
}

export async function loadDraft(storageKey: string): Promise<string> {
  return cleanDraft((await read(storeKeys.draft(storageKey))) ?? "");
}

export function saveDraft(storageKey: string, text: string): void {
  const clean = cleanDraft(text);
  if (clean) void write(storeKeys.draft(storageKey), clean);
  else void remove([storeKeys.draft(storageKey)]);
}

/** The model the person last picked on this device (the plan still decides what is allowed). */
export async function loadModel(storageKey: string): Promise<string | null> {
  return read(storeKeys.model(storageKey));
}

export function saveModel(storageKey: string, model: string): void {
  void write(storeKeys.model(storageKey), model);
}
