/// <reference types="node" />
// The files of the optional text recognition (PP-OCR, #307): the worker, the runtime and two models.
// Used by build.ts and by the measuring script, so both have the same files.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { TrialManifest } from "./src/ppocr/files.ts";

const MODELS = "assets/ppocr";
/** What the files must be; a new version of a package or model is a decision, not an accident. */
const PINNED = {
  runtime: { file: "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", sha256: "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d" },
  detection: { file: `${MODELS}/PP-OCRv6_tiny_det.onnx`, sha256: "193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8" },
  recognition: { file: `${MODELS}/latin_PP-OCRv5_mobile_rec.onnx`, sha256: "7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498" },
};
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** Write the files into `out`/ppocr, named by their checksums, and say what the app has to fetch. */
export async function buildTrial(out: string): Promise<TrialManifest> {
  const worker = await build({
    entryPoints: ["src/ppocr/worker.ts"], bundle: true, minify: true, format: "esm", target: "es2022", write: false, legalComments: "none",
  });
  const files: Record<string, { bytes: Uint8Array; end: string }> = { script: { bytes: worker.outputFiles[0].contents, end: "js" } };
  for (const [part, { file, sha256: expected }] of Object.entries(PINNED)) {
    const bytes = fs.readFileSync(file);
    if (sha256(bytes) !== expected) throw new Error(`${file} is not the pinned file: ${sha256(bytes)}`);
    files[part] = { bytes, end: file.split(".").pop()! };
  }
  fs.mkdirSync(`${out}/ppocr`, { recursive: true });
  return Object.fromEntries(Object.entries(files).map(([part, { bytes, end }]) => {
    const sum = sha256(bytes), url = `ppocr/${part}-${sum.slice(0, 12)}.${end}`;
    fs.writeFileSync(`${out}/${url}`, bytes);
    return [part, { url, sha256: sum, size: bytes.length }];
  })) as unknown as TrialManifest;
}
