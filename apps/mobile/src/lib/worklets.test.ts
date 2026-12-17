import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import * as geometry from "./tab-geometry";

/**
 * Worklets run on the UI thread in a separate JS runtime that sees ONLY what
 * the worklets Babel plugin copied into the worklet's closure. A name the
 * plugin did not capture is a ReferenceError there, and an error on the UI
 * thread is not a red screen or an error boundary: it closes the app.
 *
 * That is exactly how 1.3.0 and 1.3.1 crashed on the first tap on the tab
 * bar: `indexAtPoint(..., height = BAR_HEIGHT)` - the plugin unpacks its
 * captured constants at the top of the function BODY, which runs after the
 * parameter defaults, so BAR_HEIGHT did not exist when the default was
 * evaluated ("Property 'BAR_HEIGHT' doesn't exist", seen in logcat on an
 * emulator; the unit tests passed because on the JS thread the module scope
 * is right there).
 *
 * So this test runs the real plugin over every source file that has
 * worklets, and checks each worklet's code as the UI runtime will get it:
 *   - every name it reads is declared inside it, unpacked from its closure,
 *     or a global the worklet runtime has;
 *   - the tab geometry worklets give the same answers when run in isolation
 *     with only their closure, as they do on the JS thread.
 */

const require = createRequire(import.meta.url);
const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "src");

interface BabelCore {
  transformSync(
    code: string,
    options: Record<string, unknown>,
  ): { code?: string | null } | null;
}
interface BabelParser {
  parse(code: string, options?: Record<string, unknown>): object;
}
interface IdentifierPath {
  node: { name: string };
  scope: { getBinding(name: string): unknown };
}
interface StringPropertyPath {
  node: { key: { name?: string }; value: { type: string; value?: unknown } };
}
type Traverse = (ast: object, visitors: Record<string, (path: never) => void>) => void;

const babel = require("@babel/core") as BabelCore;
const parser = require("@babel/parser") as BabelParser;
const traverse = (require("@babel/traverse") as { default: Traverse }).default;

/** Globals the worklet runtime provides. Anything else must come from the closure. */
const WORKLET_GLOBALS = new Set([
  "Math",
  "Number",
  "Object",
  "Array",
  "JSON",
  "String",
  "Boolean",
  "Date",
  "Error",
  "undefined",
  "NaN",
  "Infinity",
  "isFinite",
  "isNaN",
  "parseInt",
  "parseFloat",
  "console",
  "global",
  "globalThis",
  "_WORKLET",
]);

/** Every worklet's code string, as the plugin emits it for the UI runtime. */
function workletsOf(file: string): string[] {
  const out = babel.transformSync(readFileSync(file, "utf8"), {
    filename: file,
    babelrc: false,
    configFile: false,
    presets: [[require.resolve("@babel/preset-typescript"), { isTSX: true, allExtensions: true }]],
    plugins: [require.resolve("react-native-worklets/plugin")],
  });
  const ast = parser.parse(out?.code ?? "", { sourceType: "module", plugins: ["jsx"] });
  const codes: string[] = [];
  traverse(ast, {
    ObjectProperty(path: StringPropertyPath) {
      const { key, value } = path.node;
      if (key.name === "code" && value.type === "StringLiteral" && typeof value.value === "string" && value.value.startsWith("function ")) {
        codes.push(value.value);
      }
    },
  });
  return codes;
}

/** Names a worklet reads that it neither declares nor unpacks from its closure. */
function unresolved(code: string): string[] {
  const free = new Set<string>();
  traverse(parser.parse(code), {
    ReferencedIdentifier(path: IdentifierPath) {
      const name = path.node.name;
      if (!path.scope.getBinding(name) && !WORKLET_GLOBALS.has(name)) free.add(name);
    },
  });
  return [...free];
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [full] : [];
  });
}

const WORKLET_FILES = sourceFiles(SRC).filter((file) => {
  const text = readFileSync(file, "utf8");
  return text.includes('"worklet"') || text.includes("react-native-reanimated") || text.includes("react-native-gesture-handler");
});

describe("worklets see everything they use on the UI thread", () => {
  it("finds the files with worklets", () => {
    const names = WORKLET_FILES.map((f) => relative(SRC, f));
    expect(names).toContain(join("lib", "tab-geometry.ts"));
    expect(names).toContain(join("components", "tab-bar.tsx"));
  });

  for (const file of WORKLET_FILES) {
    it(`${relative(SRC, file)}: no worklet reads a name it was not given`, () => {
      const problems = workletsOf(file)
        .map((code) => ({ name: code.slice("function ".length, code.indexOf("(")), missing: unresolved(code) }))
        .filter((w) => w.missing.length > 0);
      expect(problems).toEqual([]);
    });
  }

  it("catches the 1.3.1 crash: a default parameter naming a module constant", () => {
    const code = 'function f_test1(x,h=LIMIT){const{LIMIT}=this.__closure;return x<h;}';
    expect(unresolved(code)).toEqual(["LIMIT"]);
  });
});

describe("tab geometry worklets run with only their closure", () => {
  const codes = workletsOf(join(SRC, "lib", "tab-geometry.ts"));
  const exported = geometry as unknown as Record<string, unknown>;

  /** Build the worklet as the UI runtime would: its code, `this.__closure` and nothing else. */
  function isolated(name: string): (...args: number[]) => unknown {
    const code = codes.find((c) => c.startsWith(`function ${name}_`));
    if (!code) throw new Error(`no worklet for ${name}`);
    const closureNames = /const\{([^}]*)\}=this\.__closure/.exec(code)?.[1]?.split(",").filter(Boolean) ?? [];
    const closure = Object.fromEntries(closureNames.map((n) => [n, exported[n]]));
    // Strict mode and no outer scope: an uncaptured name throws, as on the device.
    const fn = new Function(`"use strict"; return (${code});`)() as (this: { __closure: object }, ...args: number[]) => unknown;
    return (...args: number[]) => fn.call({ __closure: closure }, ...args);
  }

  const itemWidth = geometry.barLayout(360, 4).itemWidth;

  it("indexAtPoint, as the tap and the sweep call it", () => {
    const run = isolated("indexAtPoint");
    for (const x of [-30, 0, 20, 90, 150, 220, 290, 330]) {
      for (const y of [-80, -20, 10, 32, 60, 100, 140]) {
        expect(run(x, y, 4, itemWidth)).toBe(geometry.indexAtPoint(x, y, 4, itemWidth));
      }
    }
  });

  it("the other geometry worklets", () => {
    expect(isolated("itemOffset")(2, itemWidth)).toBe(geometry.itemOffset(2, itemWidth));
    expect(isolated("capsuleOffsetForFinger")(140, 4, itemWidth)).toBe(geometry.capsuleOffsetForFinger(140, 4, itemWidth));
    expect(isolated("indexAtX")(140, 4, itemWidth)).toBe(geometry.indexAtX(140, 4, itemWidth));
    expect(isolated("barLayout")(360, 4)).toEqual(geometry.barLayout(360, 4));
  });
});
