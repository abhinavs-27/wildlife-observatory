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
