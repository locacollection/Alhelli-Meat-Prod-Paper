import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
const hooks=registerHooks({resolve(s,c,next){return next(s.startsWith("./")&&!s.endsWith(".ts")?s+".ts":s,c)}});
const {withTraining,validSample,profileProgress}=await import("../lib/batch-learning.ts");
const {editRecipe,verifyProductionLabel,inferManualValues,verifiedReading}=await import("../lib/production-core.ts");
const {learningPriceVerifier}=await import("../lib/barcode-learning-core.ts");
hooks.deregister();
const p={id:"new",item_code:"6780",product_name:"Mince",weight_step_grams:5,unit_price_fils:4500,rounding_fils:5,
 barcode_prefix:"966780",pattern_mode:"price5_verified",review_status:"collecting",archived_at:null};
const old={...p,unit_price_fils:5000,review_status:"validated",id:"old"};
const recipe={id:"r",issue:{code:"6777"},outputs:[{code:"6780"}],priceVersions:{}};
const samples=[1000,1500,2000,2500,3000].map(grams=>{
 const fils=grams*4.5;
 const raw="966780"+learningPriceVerifier(fils)+String(fils).padStart(5,"0");
 const sum=[...raw].reduce((a,v,i)=>a+Number(v)*(i%2?3:1),0);
 return {profile_id:p.id,unit:4500,barcode:raw+(10-sum%10)%10,weight_grams:grams,total_price_fils:fils};
});
test("only four distinct valid samples promote the new rate, preserving the prior rate",()=>{
 const first=samples.slice(0,3);
 const three=profileProgress(p,[...first,first[0]]);
 assert.equal(three.sample_count,3);
 assert.equal(three.review_status,undefined);
 const update=profileProgress(p,samples.slice(0,4));
 assert.equal(update.review_status,"validated");
 const active={...p,...update};
 assert.equal(profileProgress(active,samples).sample_count,5);
 assert.equal(validSample(old,samples[0]),false);
 assert.equal(validSample({...p,archived_at:"today"},samples[0]),false);
 assert.equal(validSample(p,{...samples[0],weight_grams:995}),false);
 const ready=withTraining(recipe,[old,active]);
 assert.equal(ready.priceVersions["6780"].length,2);
 assert.equal(verifiedReading(samples[0].barcode,ready,"WEIGHT 1.000 UNIT PRICE 4.500"),true);
});
test("pending price is manually editable but never automatically verified",()=>{
 const r=withTraining(recipe,[old,p]);
 const text="WEIGHT 1.000 UNIT PRICE 4.500 TOTAL PRICE 4.500";
 const {barcode}=samples[0];
 assert.equal(verifiedReading(barcode,r,text),false);
 const edit=inferManualValues(barcode,editRecipe(r,"6780"),"1.000","4.500",text,true);
 assert.equal(edit.profileId,"new");
 const row={...edit,barcode,fromPhoto:true,manualEvidence:true,matchedProfileId:edit.profileId,ocrText:text,recipeId:"r"};
 assert.equal(verifyProductionLabel(row,r,"photo").ok,true);
 assert.equal(verifyProductionLabel({...row,confirmed:true},r).ok,true);
 assert.equal(verifyProductionLabel({...row,confirmed:true,autoConfirmed:true},r).ok,false);
 assert.equal(verifyProductionLabel(row,withTraining(recipe,[old,{...p,archived_at:"today"}]),"photo").ok,false);
});

test("offline queue, repeated confirmation and retry after interrupted profile update",async()=>{
 const data=new Map(),examples=[];
 let profile={...p},offline=true,interrupt=true;
 globalThis.sampleStorage={getItem:async k=>data.get(k),setItem:async(k,v)=>data.set(k,v)};
 globalThis.sampleDB={from(table){
   const query={select(){return this},eq(){return this},is(){return this},order(){return this},
    maybeSingle(){return {data:profile,error:offline?"offline":null}},
    in(key,values){return {data:examples.filter(e=>values.includes(e[key]))}},
    insert(items){assert.equal(table,"barcode_learning_examples");examples.push(...items);return {}},
    range(from,to){return {data:examples.slice(from,to+1)}},
    update(changes){this.changes=changes;return this},
    single(){if(interrupt){interrupt=false;return {error:"interrupted"}}
      profile={...profile,...this.changes};return {data:profile}}};
   return query;
 }};
 const stub=registerHooks({resolve(s,c,next){
   const code=s==="./supabase"?"export const supabase=globalThis.sampleDB":s.startsWith("@react-native-async-storage")?"export default globalThis.sampleStorage":null;
   if(code)return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(code)};
   return next(s.startsWith("./")&&!s.endsWith(".ts")?s+".ts":s,c);
 }});
 const {syncSamples}=await import("../lib/sample-sync.ts");
 stub.deregister();
 const sync=s=>syncSamples("owner",()=>{},s);
 await assert.rejects(sync(samples[0]));
 offline=false;
 await assert.rejects(sync());
 assert.equal(examples.length,1);
 await Promise.all([samples[0],...samples.slice(0,4)].map(sync));
 assert.equal(examples.length,4);
 assert.equal(profile.sample_count,4);
 assert.equal(profile.review_status,"validated");
 assert.ok(examples.every(x=>x.owner_id==="owner"&&x.verified_from_label&&x.profile_id==="new"));
 assert.equal([...data.values()][0],"[]");
 delete globalThis.sampleDB;delete globalThis.sampleStorage;
});
