import {test} from "node:test";
import assert from "node:assert/strict";
import {adjacent,inLane,lanes,scaleTop} from "../lib/shift.ts";
import {orderFields} from "../lib/meat-order.ts";
test("Shift covers all quantities exactly once and keeps both cuts",()=>{
 const groups=lanes.slice(0,3).map(l=>orderFields.filter(f=>inLane(l,f)));
 assert.deepEqual(groups.map(g=>g.length),[6,12,8]);
 assert.deepEqual(groups.flat().map(f=>f.key).sort(),orderFields.map(f=>f.key).sort());
 assert.ok(orderFields.every(f=>inLane("All",f)));
});
test("no trend across missing dates, invalid or repeated days",()=>{
 assert.equal(adjacent("2026-12-31","2027-01-01"),true);
 assert.equal(adjacent("2024-02-28","2024-03-01"),false);
 assert.equal(adjacent("2026-12-30","2026-12-30"),false);
 assert.equal(adjacent("Monday","Tuesday"),false);
});
test("chart scale accommodates decimal kg, missing results and zeros",()=>{
 for(const peak of [0.001,0.034,3.5,10,135000])assert.ok(scaleTop([null,0,peak])>=peak);
 assert.equal(scaleTop([0,null]),1);
});
