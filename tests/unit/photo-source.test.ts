import { describe, expect, it } from "vitest";
import { offersCamera } from "../../src/photo-source";

describe("offersCamera", () => {
  it("Is true where file inputs support `capture` (Android Chrome, iOS Safari)", () => {
    expect(offersCamera({ capture: "" })).toBe(true);
  });
  it("Is false where `capture` is ignored, as on laptops: a camera choice would only open the file dialog", () => {
    expect(offersCamera({})).toBe(false);
  });
  it("Is false without a DOM", () => {
    expect(offersCamera(undefined)).toBe(false);
  });
});
