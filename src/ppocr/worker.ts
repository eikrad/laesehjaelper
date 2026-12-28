/// <reference lib="webworker" />
// The worker of the optional text recognition: loads the two PP-OCR models and reads pictures.
// Kept thin on purpose, as it runs only in a browser; src/ppocr/client.ts starts, watches and ends it.
//
// "onnxruntime-web/wasm" is the plain CPU build. The default entry has a build for the graphics card,
// with which Safari 26 used gigabytes and closed the tab (https://github.com/microsoft/onnxruntime/issues/26827).
import * as ort from "onnxruntime-web/wasm";
import type { FromWorker, ToWorker } from "./client";
import { type Models, readLines } from "./engine";

declare const self: DedicatedWorkerGlobalScope;
const answer = (message: FromWorker) => self.postMessage(message);

async function load(files: { runtime: ArrayBuffer; detection: ArrayBuffer; recognition: ArrayBuffer }): Promise<Models> {
  ort.env.wasm.wasmBinary = files.runtime;
  ort.env.wasm.numThreads = 1;   // More need a page that is isolated from other origins, which GitHub Pages cannot offer.
  ort.env.logLevel = "error";
  const open = async (model: ArrayBuffer) => {
    const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"], logSeverityLevel: 3 });
    return async (input: Float32Array, w: number, h: number) => {
      const out = (await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, h, w]) }))[session.outputNames[0]];
      return { data: out.data as Float32Array, dims: out.dims };
    };
  };
  const find = await open(files.detection), read = await open(files.recognition);
  return {
    detect: async (input, w, h) => (await find(input, w, h)).data,
    recognise: async (input, w) => { const { data, dims } = await read(input, w, 48); return { data, steps: dims[1], classes: dims[2] }; },
  };
}

let models: Models;
self.onmessage = async (e: MessageEvent<ToWorker>) => {
  try {
    if ("files" in e.data) { models = await load(e.data.files); answer({ ready: true }); }
    else answer({ lines: await readLines(e.data.picture, models, (done, all) => answer({ done, all })) });
  } catch (error) { answer({ error: String(error) }); }
};
