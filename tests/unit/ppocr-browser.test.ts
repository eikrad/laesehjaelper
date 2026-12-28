import { expect, it } from "vitest";
import { canRun } from "../../src/ppocr/browser";

it("Knows browsers that cannot run the optional text recognition", () => {
  expect(canRun()).toBe(true);
  expect(canRun({ ...WebAssembly, validate: () => false, Memory: WebAssembly.Memory })).toBe(false);
  expect(canRun({ validate: () => true, Memory: class { constructor() { throw new TypeError("shared memory"); } } as unknown as typeof WebAssembly.Memory })).toBe(false);
});
