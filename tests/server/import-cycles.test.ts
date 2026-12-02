// Code review R09: the server and shared modules have no runtime import cycle. Type-only imports
// don't count (they are erased); relative imports only (the app has no runtime packages).
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../src");

function runtimeGraph(): Map<string, string[]> {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|mjs|js)$/.test(f) && !f.endsWith(".d.ts")) files.push(p);
    }
  };
  walk(ROOT);
  const g = new Map<string, string[]>();
  for (const f of files) {
    const deps: string[] = [];
    for (const m of readFileSync(f, "utf8").matchAll(/^\s*(?:import|export)\s+(?!type\b)([^;]*?)\s+from\s+["'](\.[^"']+)["']/gm)) {
      const names = m[1]!.trim();
      // `import { type A, type B } from` is type-only too
      if (/^\{[^}]*\}$/.test(names) && names.slice(1, -1).split(",").every((x) => x.trim() === "" || /^type\s/.test(x.trim()))) continue;
      deps.push(resolve(dirname(f), m[2]!));
    }
    g.set(f, deps);
  }
  return g;
}

/** Strongly connected groups of more than one module (Tarjan). */
function cycles(g: Map<string, string[]>): string[][] {
  let n = 0;
  const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], on = new Set<string>(), out: string[][] = [];
  const visit = (v: string) => {
    index.set(v, n); low.set(v, n); n++; stack.push(v); on.add(v);
    for (const w of g.get(v) ?? []) {
      if (!g.has(w)) continue;
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) === index.get(v)) {
      const c: string[] = [];
      let w: string;
      do { w = stack.pop()!; on.delete(w); c.push(relative(ROOT, w)); } while (w !== v);
      if (c.length > 1) out.push(c.sort());
    }
  };
  for (const v of g.keys()) if (!index.has(v)) visit(v);
  return out;
}

test("src/ has no runtime import cycle", () => {
  const g = runtimeGraph();
  expect(g.size).toBeGreaterThan(50);
  expect(cycles(g)).toEqual([]);
});

test("the check finds a cycle when there is one", () => {
  const g = new Map([["a", ["b"]], ["b", ["c"]], ["c", ["a"]], ["d", ["a"]]]);
  expect(cycles(g)).toHaveLength(1);
});
