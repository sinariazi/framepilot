import { describe, expect, it } from "vitest";
import { editorialSupport } from "./editorial-support.ts";
import { editorialCamera } from "./editorial-pose.ts";
describe("editorial support", () => {
  it("keeps feet planted throughout engagement", () => {
    for (const sign of [-1, 1])
      for (let u = 0; u <= 1; u += 0.05) {
        const p = editorialSupport(sign, u);
        for (const [i, foot] of p.feet.entries()) {
          expect(foot[0]).toBeCloseTo(i === 0 ? -35 : 35);
          expect(foot[1]).toBeCloseTo(0);
        }
      }
  });
  it("preserves aspect and actor clearance during interaction framing", () => {
    for (const h of [562.5, 16000 / 9])
      for (const sign of [-1, 1]) {
        const c = editorialCamera("wide", 500, h, h > 1000, {
          sign,
          engagement: 1,
        });
        expect(c.width / c.height).toBeCloseTo(1000 / h);
        expect(c.y - c.height / 2).toBeLessThan(40);
        expect(c.y + c.height / 2).toBeGreaterThan(450);
      }
  });
});
