import test from "node:test";
import assert from "node:assert/strict";
import {groupIssues,numberLabels,reviewTab} from "../lib/review-display.ts";

test("batch warnings group repeated causes and retain full details and label references",()=>{
  const reason="The barcode total could not be matched to one valid configured weight increment.";
  const total="Total outputs exceed the input. Check for missing input or duplicate labels.";
  const groups=groupIssues([... [3,7,8,10].map(n=>"Label "+n+": "+reason),total]);
  assert.deepEqual(groups,[
    {reason,title:"Weight doesn’t match the barcode",labels:[3,7,8,10]},
    {reason:total,title:"Output exceeds input",labels:[]}
  ]);
  assert.deepEqual(groupIssues([]),[]);
});

test("review numbers match the full paper across filters and confirmations",()=>{
  const entries=[{confirmed:true},{confirmed:false},{reviewReason:"check"},{weight:"1.000"}];
  assert.equal(reviewTab(entries),"review");
  assert.deepEqual(numberLabels(entries).review.map(x=>x.number),[3,4]);
  entries[2].confirmed=true;
  assert.equal(numberLabels(entries).review[0].number,4);
  entries[3].confirmed=true;
  assert.equal(reviewTab(entries),"unconfirmed");
  assert.equal(numberLabels(entries).unconfirmed[0].number,2);
  entries[1].confirmed=true;
  assert.equal(reviewTab(entries),"confirmed");
});
