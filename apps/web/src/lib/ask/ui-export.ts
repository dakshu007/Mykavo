/**
 * Ask Kavo exports: a conversation as a Markdown file, made in the browser
 * from what is saved on this device.
 */

import { textWithImageNames } from "@/lib/ask/images";
import type { LocalMessage } from "@/lib/ask/local-store";

export interface ExportableConversation {
  title: string;
  updatedAt: number;
  messages: LocalMessage[];
}

function isoDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The whole conversation as Markdown: questions as quotes, answers as written. */
export function conversationToMarkdown(conversation: ExportableConversation): string {
  const parts: string[] = [`# ${conversation.title.replace(/\s+/g, " ").trim() || "Ask Kavo conversation"}`, ""];
  parts.push(`Exported from Ask Kavo (MyKavo) on ${isoDate(conversation.updatedAt)}.`, "");
  for (const m of conversation.messages) {
    if (m.role === "user") {
      parts.push("## You", "", ...textWithImageNames(m.text.trim(), m.images).split("\n").map((line) => `> ${line}`), "");
    } else {
      parts.push("## Kavo", "");
      if (m.checks.length > 0) parts.push(`_Checked: ${m.checks.join("; ")}_`, "");
      parts.push(m.text.trim(), "");
    }
  }
  return `${parts.join("\n").trimEnd()}\n`;
}

/** A safe file name from a title, e.g. "audit-example-com-2026-12-16.md". */
export function exportFileName(title: string, updatedAt: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${slug || "ask-kavo"}-${isoDate(updatedAt)}.md`;
}

/** Save text as a file through the browser. Returns false if the browser refused. */
export function downloadTextFile(fileName: string, text: string, type = "text/markdown;charset=utf-8"): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
