import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTrialFiles, type TrialManifest } from "../../src/ppocr/files";

const NAME = "ppocr:/laesehjaelper/", BASE = "https://reader.test/laesehjaelper/";
const content = { script: "the worker", runtime: "the runtime", detection: "finds lines", recognition: "reads lines" };
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const manifest = (c: Record<keyof typeof content, string> = content) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { url: `ppocr/${k}-${hash(v).slice(0, 8)}`, sha256: hash(v), size: v.length }])) as unknown as TrialManifest;
const text = (b: ArrayBuffer) => new TextDecoder().decode(b);

/** Cache Storage and the network are the boundaries. */
function setup() {
  const stores = new Map<string, Map<string, Response>>(), fetched: string[] = [], served = new Map(Object.values(manifest()).map((f, i) => [BASE + f.url, Object.values(content)[i]]));
  const state = { online: true, wanted: true, room: true, hold: { url: "", until: Promise.resolve() }, onPut: async () => {} };
  const key = (r: RequestInfo | URL) => typeof r === "object" && "url" in r ? r.url : String(r);
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return {
      match: async (r: RequestInfo | URL) => stores.get(name)?.get(key(r))?.clone(),
      put: async (r: RequestInfo | URL, res: Response) => { await state.onPut(); if (!stores.has(name)) stores.set(name, new Map()); stores.get(name)!.set(key(r), res); },
      delete: async (r: RequestInfo | URL) => !!stores.get(name)?.delete(key(r)),
      keys: async () => [...(stores.get(name)?.keys() ?? [])].map(url => new Request(url)),
    } as unknown as Cache;
  };
  const files = (m = manifest(), caches: Pick<CacheStorage, "open" | "delete"> | undefined = { open, delete: async name => stores.delete(name) }) => createTrialFiles({
    manifest: m, base: BASE, name: NAME, caches,
    fetch: async (url: string) => { fetched.push(url); if (url === state.hold.url) await state.hold.until; if (!state.online) throw new TypeError("offline"); const s = served.get(url); return new Response(s ?? "not found", { status: s === undefined ? 404 : 200 }); },
    room: async () => state.room, wanted: () => state.wanted,
  });
  const load = async (f = files(), signal = new AbortController().signal) => { const r = await f.load(signal, () => {}); return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, text(v)])); };
  return { files, load, stores, served, fetched, state, stored: () => [...(stores.get(NAME)?.keys() ?? [])] };
}

describe("The files of the optional text recognition", () => {
  it("Are fetched once from the app's own address and are there offline afterwards", async () => {
    const s = setup(), shares: number[] = [];
    const first = await s.files().load(new AbortController().signal, x => { shares.push(x); });
    expect(text(first.recognition)).toBe("reads lines");
    expect(s.fetched.every(u => u.startsWith(`${BASE}ppocr/`))).toBe(true); expect(s.fetched).toHaveLength(4);
    expect(shares.at(-1)).toBe(1); expect(shares).toEqual([...shares].sort((a, b) => a - b));
    s.state.online = false;
    expect(await s.load()).toEqual(content); expect(s.fetched).toHaveLength(4);
  });
  it("Are refused when they differ from what was built", async () => {
    const s = setup(), url = BASE + manifest().detection.url;
    s.served.set(url, "finds limes");
    await expect(s.load()).rejects.toThrow("detection");
    expect(s.stored()).not.toContain(url);
    s.served.delete(url);
    await expect(s.load()).rejects.toThrow("404");
  });
  it("Are fetched anew if the stored copy is damaged", async () => {
    const s = setup(), url = BASE + manifest().runtime.url;
    await s.load(); s.stores.get(NAME)!.set(url, new Response("the runt"));
    expect((await s.load()).runtime).toBe("the runtime");
    expect(s.fetched.filter(u => u === url)).toHaveLength(2);
    expect(await s.stores.get(NAME)!.get(url)!.clone().text()).toBe("the runtime");
  });
  /** A build with another worker script. */
  const build = (s: ReturnType<typeof setup>, script: string) => { const c = { ...content, script }, m = manifest(c); s.served.set(BASE + m.script.url, script); return { content: c, url: BASE + m.script.url, files: s.files(m) }; };
  it("After an update fetches only what has changed, and keeps one version before it for tabs still open", async () => {
    const s = setup(), first = build(s, content.script), second = build(s, "a newer worker"), third = build(s, "the newest worker");
    await s.load(first.files); s.fetched.length = 0;
    expect(await s.load(second.files)).toEqual(second.content);
    expect(s.fetched).toEqual([second.url]); expect(s.stored()).toHaveLength(5);
    await s.load(third.files);
    expect(s.stored()).not.toContain(first.url); expect(s.stored()).toHaveLength(5);
    s.state.online = false;
    expect(await s.load(second.files)).toEqual(second.content); expect(await s.load(third.files)).toEqual(third.content);
  });
  it("Of two versions loading at the same time are there offline for both, whichever is ready last", async () => {
    for (const last of ["old", "new"]) {
      const s = setup(), old = build(s, content.script), next = build(s, "a newer worker"), slow = last === "old" ? old : next, quick = last === "old" ? next : old;
      let go: () => void = () => {};
      s.state.hold = { url: slow.url, until: new Promise(r => { go = r; }) };
      const waiting = s.load(slow.files); await s.load(quick.files); go(); await waiting;
      s.state.online = false;
      expect(await s.load(old.files)).toEqual(old.content); expect(await s.load(next.files)).toEqual(next.content);
    }
  });
  it("Of earlier versions stay until all the current ones are stored", async () => {
    const s = setup(), builds = ["one", "two", "three"].map(v => build(s, v));
    await s.load(builds[0].files); await s.load(builds[1].files);
    s.state.room = false; await s.load(builds[2].files);
    expect(s.stored()).toContain(builds[0].url);
  });
  it("Are refused as soon as more arrives than was built", async () => {
    const s = setup(); s.served.set(BASE + manifest().detection.url, content.detection.repeat(1000));
    const shares: number[] = [];
    await expect(s.files().load(new AbortController().signal, x => { shares.push(x); })).rejects.toThrow();
    expect(Math.max(...shares)).toBeLessThan(1);
  });
  it("Work without being stored: no room, a full device, or no storage at all", async () => {
    const s = setup(); s.state.room = false;
    expect(await s.load()).toEqual(content); expect(s.stored()).toEqual([]);
    s.state.room = true; s.state.onPut = async () => { throw new DOMException("full", "QuotaExceededError"); };
    expect(await s.load()).toEqual(content);
    const refused = { open: async () => { throw new Error("denied"); }, delete: async () => { throw new Error("denied"); } };
    expect(await s.load(s.files(manifest(), refused))).toEqual(content);
    await s.files(manifest(), refused).forget();
  });
  it("Are deleted when the trial is switched off, also what is still being written then", async () => {
    const s = setup(), f = s.files();
    s.state.onPut = async () => { s.state.wanted = false; await f.forget(); };
    await s.load(f);
    expect(s.stores.has(NAME)).toBe(false);
    await s.load(f);   // Nothing is stored while it is off.
    expect(s.stores.has(NAME)).toBe(false);
  });
});
