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
  const state = { online: true, wanted: true, room: true, onPut: async () => {} };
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
    fetch: async (url: string) => { fetched.push(url); if (!state.online) throw new TypeError("offline"); const s = served.get(url); return new Response(s ?? "not found", { status: s === undefined ? 404 : 200 }); },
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
  it("After an update fetches only what has changed, and drops what is no longer used once all is there", async () => {
    const s = setup(); await s.load();
    const next = { ...content, script: "a newer worker" }, m = manifest(next), old = BASE + manifest().script.url;
    s.state.online = false;
    await expect(s.load(s.files(m))).rejects.toThrow("offline");
    expect(s.stored()).toContain(old);
    s.state.online = true; s.served.set(BASE + m.script.url, next.script); s.fetched.length = 0;
    expect(await s.load(s.files(m))).toEqual(next);
    expect(s.fetched).toEqual([BASE + m.script.url]);
    expect(s.stored()).not.toContain(old); expect(s.stored()).toHaveLength(4);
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
