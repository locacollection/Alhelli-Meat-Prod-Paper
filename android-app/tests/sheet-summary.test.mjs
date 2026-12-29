import test from "node:test";
import assert from "node:assert/strict";
import {sheetRows,sheetSummary,counters} from "../lib/sheet-summary.ts";
const marks=(...states)=>states.map(state=>({state,reason:state}));
const row=(sheetOrder,confirmed=false,sheetId="s")=>({sheetId,sheetOrder,confirmed,barcode:""});
test("reference sheet has four status cards and three actionable labels",()=>{
  const summary=sheetSummary(marks(...Array(20).fill("verified"),"review","possible","excluded","review"),"s");
  assert.deepEqual(counters.map(key=>summary.counts[key]),[20,2,1,1]);
  assert.equal(summary.action,"Review 3 labels");
});
test("reading, excluded, dismissed and empty positions never create a review task",()=>{
  const seen=marks("reading","excluded","possible");
  seen[2].dismissed=true;
  const summary=sheetSummary(seen,"s");
  assert.deepEqual(summary.counts,{verified:0,review:0,excluded:1,possible:0});
  assert.equal(summary.action,"Done");
  assert.equal(sheetSummary([],"s").pending,0);
});
test("restored reports reconcile edits, confirmations and removed rows without renumbering",()=>{
  const previous=marks("verified","possible","review","excluded","review");
  const next=sheetSummary(previous,"s",[row(1),row(2,true),row(3,true),row(5,false,"another")]);
  assert.equal(next.action,"Review 1 label");
  assert.deepEqual(next.counts,{verified:2,review:1,excluded:1,possible:0});
  assert.ok(next.detections[4].dismissed);
  assert.equal(previous[0].state,"verified");
});
test("sheet review includes multiple recipes in original scan order and skips unrelated rows",()=>{
  const mixed=[{...row(4),recipeId:"a"},row(1,false,"other"),{...row(2),recipeId:"b"},row(undefined)];
  assert.deepEqual(sheetRows(mixed,"s").map(r=>r.recipeId),["b","a"]);
  assert.equal(mixed[0].sheetOrder,4);
});
