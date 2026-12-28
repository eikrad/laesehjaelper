// The files of the optional text recognition: fetched from the app's own address the first time they
// are needed, checked against their SHA-256, and kept for use offline.
//
// They have a cache of their own, apart from the app's (src/sw.ts), so 25 MB for a trial can never
// hold up an update of the app. Their addresses contain their checksum: a file never changes under
// its address, and after an update only new files are fetched. The version before stays too, for a
// tab still open with it. Without the cache everything still works, but only online.
import type { TrialFiles } from "./client";

export interface TrialFile { url: string; sha256: string; size: number }
/** Made by build-ppocr.ts. */
export type TrialManifest = Record<keyof TrialFiles, TrialFile>;

export interface FilePorts {
  manifest: TrialManifest;
  /** The app's address, and the name of the cache. */
  base: string; name: string;
  caches: Pick<CacheStorage, "open" | "delete"> | undefined;
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** Whether the device has room to spare: a book matters more than a second download. */
  room(): Promise<boolean>;
  /** Whether the trial is still switched on, in any tab. */
  wanted(): boolean;
}

export function createTrialFiles(ports: FilePorts) {
  const { manifest, base, name } = ports;
  /** What the cache does is a convenience: refused or full, it must not stop the reading. */
  const quietly = async <T>(work: () => Promise<T>): Promise<T | undefined> => { try { return await work(); } catch { return undefined; } };
  const intact = async (bytes: ArrayBuffer, file: TrialFile) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("") === file.sha256;
  const forget = async () => { await quietly(async () => ports.caches?.delete(name)); };

  async function load(signal: AbortSignal, loaded: (share: number) => void): Promise<TrialFiles> {
    const cache = ports.wanted() ? await quietly(async () => ports.caches?.open(name)) : undefined, files = Object.entries(manifest) as [keyof TrialFiles, TrialFile][];
    const total = files.reduce((sum, [, f]) => sum + f.size, 0);
    let there = 0;
    const arrived = (bytes: number) => { there += bytes; loaded(Math.min(1, there / total)); };
    const bytes = await Promise.all(files.map(async ([part, file]) => {
      const url = new URL(file.url, base).href;
      const stored = await quietly(async () => (await cache?.match(url))?.arrayBuffer());
      if (stored && await intact(stored, file)) { arrived(file.size); return [part, stored]; }
      const fresh = await download(url, file.size, signal, arrived);
      if (!await intact(fresh, file)) throw new Error(`The file for ${part} is damaged`);
      if (cache && ports.wanted() && await quietly(ports.room)) {
        await quietly(() => cache.put(url, new Response(fresh.slice(0))));
        // Switched off meanwhile, here or in another tab: a late file must not bring the cache back.
        if (!ports.wanted()) await forget();
      }
      return [part, fresh];
    }));
    if (cache) await quietly(async () => {
      const current = files.map(([, f]) => new URL(f.url, base).href), stored = (await cache.keys()).map(k => k.url);   // The oldest first.
      if (!current.every(url => stored.includes(url))) return;
      for (const url of current) {
        const kind = url.slice(0, url.lastIndexOf("-") + 1), others = stored.filter(u => u !== url && u.startsWith(kind));
        for (const old of others.slice(0, -1)) await cache.delete(old);
      }
    });
    return Object.fromEntries(bytes) as TrialFiles;
  }

  async function download(url: string, size: number, signal: AbortSignal, arrived: (bytes: number) => void): Promise<ArrayBuffer> {
    const answer = await ports.fetch(url, { signal, redirect: "error", credentials: "omit", cache: "no-store" });
    if (!answer.ok || !answer.body) throw new Error(`${url}: ${answer.status}`);
    const bytes = new Uint8Array(size), reader = answer.body.getReader();
    let at = 0;
    for (let r = await reader.read(); !r.done; r = await reader.read()) { bytes.set(r.value, at); at += r.value.length; arrived(r.value.length); }   // Throws if there is more.
    return bytes.buffer;
  }
  return { load, forget };
}
