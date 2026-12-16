import { describe, expect, it } from "vitest";
import { conversationToMarkdown, exportFileName } from "./ui-export";

const day = new Date(2026, 11, 16, 10).getTime();

describe("conversationToMarkdown", () => {
  it("writes questions as quotes and answers with their checks", () => {
    const md = conversationToMarkdown({
      title: "Audit  acme.com",
      updatedAt: day,
      messages: [
        { role: "user", text: "Audit acme.com\nplease" },
        { role: "assistant", text: "## Findings\n\n- Missing canonical", checks: ["Auditing acme.com", "Reading robots.txt"] },
      ],
    });
    expect(md).toBe(
      [
        "# Audit acme.com",
        "",
        "Exported from Ask Kavo (MyKavo) on 2026-12-16.",
        "",
        "## You",
        "",
        "> Audit acme.com",
        "> please",
        "",
        "## Kavo",
        "",
        "_Checked: Auditing acme.com; Reading robots.txt_",
        "",
        "## Findings",
        "",
        "- Missing canonical",
        "",
      ].join("\n"),
    );
  });
});

describe("exportFileName", () => {
  it("makes a safe dated slug", () => {
    expect(exportFileName("Audit https://Acme.com/ now!", day)).toBe("audit-https-acme-com-now-2026-12-16.md");
    expect(exportFileName("???", day)).toBe("ask-kavo-2026-12-16.md");
  });
});
