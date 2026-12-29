import fs from "node:fs";

const APP = "http://localhost:4173/";
const sources = new Map<string, string>();

/** The app is the one inline script of index.html; two would share an address and could not be told apart. */
function inlineScript(html: string): string {
  const [script, ...more] = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), m => m[1]);
  if (script === undefined || more.length) throw new Error("Coverage needs exactly one inline script in index.html");
  return script;
}

/** The source of a script of the app's own that V8 has counted, read from dist/; undefined for all others. */
export function appSource(url: string): string | undefined {
  if (!url.startsWith(APP)) return undefined;
  const { pathname } = new URL(url), file = pathname === "/" ? "index.html" : pathname.slice(1);
  if (file !== "index.html" && file !== "pdf.js") return undefined;
  if (!sources.has(file)) {
    const text = fs.readFileSync(`dist/${file}`, "utf8");
    sources.set(file, file === "index.html" ? inlineScript(text) : text);
  }
  return sources.get(file);
}
