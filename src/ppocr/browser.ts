// Whether this browser can run the optional text recognition at all, asked before 14 MB are fetched.

/** The smallest module that uses SIMD instructions (as in wasm-feature-detect). Safari has them since 16.4. */
const SIMD = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11);

/** The runtime needs SIMD, and memory of the shared kind, although it uses one thread only. */
export function canRun(wasm: Pick<typeof WebAssembly, "validate" | "Memory"> | undefined = globalThis.WebAssembly): boolean {
  try { return !!wasm?.validate(SIMD) && !!new wasm.Memory({ initial: 1, maximum: 1, shared: true }); }
  catch { return false; }
}
