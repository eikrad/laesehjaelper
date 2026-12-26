import { describe, expect, it } from "vitest";
import { createReturnCheck } from "../../src/return-check";

/** An adult in the workshop; each question is answered when the test says so. */
function tab() {
  const at = { workshop: true, busy: false }, asked: { wanted(): boolean; answer(): Promise<void> }[] = [];
  const check = createReturnCheck({
    watching: () => at.workshop, occupied: () => at.busy,
    ask: wanted => new Promise(resolve => { asked.push({ wanted, answer: async () => { resolve(); await new Promise(r => { setTimeout(r); }); } }); }),
  });
  return { at, asked, check };
}

describe("coming back to the tab", () => {
  it("asks at once in the workshop, and not at all while only reading", () => {
    const { at, asked, check } = tab();
    at.workshop = false; check.back(); check.free();
    at.workshop = true; check.free();
    expect(asked.length, "it was not in the workshop that the adult came back").toBe(0);
    check.back();
    expect(asked.length).toBe(1);
  });
  it("waits until nothing the adult is in the middle of can be lost", () => {
    const { at, asked, check } = tab();
    at.busy = true; check.back(); check.back(); check.free();
    expect(asked.length).toBe(0);
    at.busy = false; check.free(); check.free();
    expect(asked.length, "once for having come back").toBe(1);
  });
  it("asks again later if the adult has begun something before the answer", async () => {
    const { at, asked, check } = tab();
    check.back(); at.busy = true;
    expect(asked[0].wanted()).toBe(false);
    await asked[0].answer();
    expect(asked.length).toBe(1);
    at.busy = false; check.free();
    expect([asked.length, asked[1].wanted()]).toEqual([2, true]);
    await asked[1].answer(); check.free();
    expect(asked.length).toBe(2);
  });
  it("interrupts nobody who has gone back to reading before the answer", async () => {
    const { at, asked, check } = tab();
    check.back(); at.workshop = false;
    expect(asked[0].wanted()).toBe(false);
    await asked[0].answer(); at.workshop = true; check.free();
    expect(asked.length).toBe(1);
  });
  it("one question at a time: who comes back during it is asked for once more after it", async () => {
    const { asked, check } = tab();
    check.back(); check.back(); check.back();
    expect(asked.length).toBe(1);
    await asked[0].answer();
    expect(asked.length).toBe(2);
    await asked[1].answer();
    expect(asked.length).toBe(2);
  });
  it("forgets the question when the adult has left the workshop", async () => {
    const { at, asked, check } = tab();
    at.busy = true; check.back(); at.workshop = at.busy = false; check.free();
    at.workshop = true; check.free();
    expect(asked.length).toBe(0);
  });
});
