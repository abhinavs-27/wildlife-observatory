import test from "node:test";
import assert from "node:assert/strict";
import { followAt, groupBox, moments } from "./follow.ts";

const box:[number,number,number,number]=[.5,.55,.08,.12];
const shots=[{media:1,seconds:11,box},{media:1,seconds:10,box},{media:2,seconds:12,box}];
test("only use valid detections from the playing clip in time order",()=>{
  assert.deepEqual(moments([...shots,{media:1,seconds:20},{media:1,seconds:NaN,box}],1).map(x=>x.seconds),[10,11]);
});
test("zoom returns to the full scene away from sampled detections",()=>{
  const path=moments(shots,1);
  assert.equal(followAt(path,0).scale,1);
  assert.equal(followAt([],10).scale,1);
  assert.equal(followAt(path,10.5).scale,5);
  assert.equal(followAt(path,17).scale,1);
  assert.ok(followAt(path,9).scale>1 && followAt(path,9).scale<5);
});
test("edge crops stay on screen and multiple animals remain in view",()=>{
  const left:[number,number,number,number]=[0,0,.05,.05];
  const right:[number,number,number,number]=[.95,.95,.05,.05];
  assert.deepEqual(groupBox([left,right]),[0,0,1,1]);
  assert.equal(followAt([{seconds:0,box:left}],0).x,0);
  assert.equal(followAt([{seconds:0,box:right}],0).x,-4);
  assert.equal(groupBox([[0,0,0,0]]),undefined);
});
import { coverBox } from "./follow.ts";
test("a cover fits every supported animal without enlarging weak guesses",()=>{
  assert.deepEqual(coverBox({box:[.1,.2,.1,.2], boxes:[[.1,.2,.1,.2],[.7,.4,.2,.2]]})?.map(v=>+v.toFixed(2)),[.1,.2,.8,.4]);
  assert.equal(coverBox({box:[.1,.2,.1,.2]}),undefined);
});
