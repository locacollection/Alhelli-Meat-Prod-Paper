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

import {recoveredPosition,insertSheetEntry} from "../lib/sheet-summary.ts";
test("tap inserts fifth label across recipes and shifts later sheet numbers only",()=>{
 const positions=[1,2,3,4,5,6].map(i=>({column:i===6?2:1,row:i===6?1:i}));
 const hit={column:1,row:5};
 const order=recoveredPosition(positions,hit);
 assert.equal(order,5);
 const rows=positions.map((p,i)=>({...row(i+1,true),sheetColumn:p.column,sheetRow:p.row,id:i+1}));
 const other=row(1,true,"other");
 const shifted=insertSheetEntry([...rows,other],"s",hit,order,{...row(order),sheetColumn:1,sheetRow:5,id:7});
 assert.deepEqual(shifted.map(e=>e.id),[1,2,3,4,7,5,6,undefined]);
 assert.deepEqual(shifted.map(e=>e.sheetOrder),[1,2,3,4,5,6,7,1]);
 assert.deepEqual(shifted.slice(4,7).map(e=>e.sheetRow),[5,6,1]);
 assert.equal(shifted[7],other);
});

import {restoreSheetOrder} from "../lib/sheet-summary.ts";
test("existing draft repairs old 1,2,3,4,6,5 marker order without changing identities",()=>{
 const page={sheetId:"s",photoNumber:1,detections:[1,2,3,4,6,5].map(row=>({column:1,row}))};
 const entries=page.detections.map(({row:r},i)=>({...row(i+1),sheetRow:r,id:i+1}));
 const result=restoreSheetOrder([page],entries,["Sheet 1 · #5 · excluded"]);
 assert.deepEqual(result.reports[0].detections.map(d=>d.row),[1,2,3,4,5,6]);
 assert.deepEqual(result.entries.map(e=>e.id),[1,2,3,4,6,5]);
 assert.deepEqual(result.entries.map(e=>e.sheetOrder),[1,2,3,4,5,6]);
 assert.deepEqual(result.excluded,["Sheet 1 · #6 · excluded"]);
});
