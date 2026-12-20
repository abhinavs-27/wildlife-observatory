import test from "node:test";
import assert from "node:assert/strict";
import { reviewSummary } from "./review.ts";

test("fragmented tracks and repeated frames are not a head count", () => {
  const result = reviewSummary([
    { frame_id: 1, id: 4 }, { frame_id: 2, id: 5 }, { frame_id: 2, id: 6 }
  ], [{ is_uncertain: 1 }, { is_uncertain: 0 }, { is_uncertain: 1 }]);
  assert.equal(result.peak, 2);
  assert.equal(result.frame, 2);
  assert.equal(result.needsReview, true);
});

test("empty evidence has no peak frame", () => {
  assert.deepEqual(reviewSummary([], []), { peak: 0, frame: null, needsReview: false });
});

import { visitCount, animalCount } from "./review.ts";

test("one visit can contain three estimated animals", () => {
  assert.equal(visitCount(1), "1 visit");
  assert.equal(animalCount(3, true), "3 animals (estimate)");
  assert.equal(animalCount(1, false), "1 animal");
  assert.equal(visitCount(2), "2 visits");
});

import { focusStyle, visitName } from "./review.ts";

test("review labels keep counts, estimates and unknowns distinct", () => {
  assert.equal(visitName([{species:"fox", count:3, corrected:true, uncertain:true}]), "3 × Fox (estimate)");
  assert.equal(visitName([{species:"unknown", count:1, uncertain:true}]), "Unidentified animal");
  assert.equal(visitName([{species:"fox", count:1, uncertain:true}]), "Possible fox");
});

test("close-up stays inside the frame at both edges", () => {
  assert.deepEqual(focusStyle([0,0,.02,.01]), { transform:"scale(5)", transformOrigin:"0% 0%" });
  assert.deepEqual(focusStyle([.98,.98,.02,.02]), { transform:"scale(5)", transformOrigin:"100% 100%" });
  assert.equal(focusStyle([.2,.2,.6,.6]).transform,"scale(1)");
});
