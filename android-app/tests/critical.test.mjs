import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {mkdtemp,readFile,writeFile,copyFile,rename,mkdir,readdir,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {auditBatch} from "../lib/batch-audit.ts";

const path=await mkdtemp(join(tmpdir(),"alhelli-"));
const fs={
  documentDirectory:path+"/",
  getInfoAsync:async p=>({exists:!!(await stat(p).catch(()=>null))}),
  makeDirectoryAsync:p=>mkdir(p,{recursive:true}),
  writeAsStringAsync:writeFile,readAsStringAsync:p=>readFile(p,"utf8"),
  copyAsync:({from,to})=>copyFile(from,to),moveAsync:({from,to})=>rename(from,to),
  deleteAsync:p=>rm(p,{recursive:true,force:true}),readDirectoryAsync:readdir
};
globalThis.localFixture=fs;
const stub="export const {documentDirectory,getInfoAsync,makeDirectoryAsync,writeAsStringAsync,readAsStringAsync,copyAsync,moveAsync,deleteAsync,readDirectoryAsync}=globalThis.localFixture";
const loader=registerHooks({resolve(s,c,next){
  return s==="expo-file-system/legacy"?{shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(stub)}:next(s,c);
}});
const {saveDraft,readDraft,listDrafts,deleteDraft,backupPaper,deletedPapers,forgetPaper}=await import("../lib/local-batches.ts");
loader.deregister();
delete globalThis.localFixture;
test.after(()=>rm(path,{recursive:true,force:true}));
const date="2026-12-29";
test("separate drafts, durable photos, interrupted copy, corrupted latest revision and serialized edits",async()=>{
  const photoUri=join(path,"photo.jpg");
  await writeFile(photoUri,"photo");
  const draft={id:"draft-1",date,entries:[{id:"1",photoUri}],reports:[{uri:photoUri,sheetId:"sheet"}]};
  await saveDraft("a",draft);
  await Promise.all([saveDraft("a",{...draft,edit:1}),saveDraft("a",{...draft,edit:2})]);
  await saveDraft("a",{...draft,id:"draft-2"});
  assert.equal((await listDrafts("a")).length,2);
  assert.equal((await listDrafts("b")).length,0);
  await rm(photoUri);
  const restored=await readDraft("a",draft.id);
  assert.equal(restored.edit,2);
  assert.equal(await readFile(restored.entries[0].photoUri,"utf8"),"photo");
  assert.equal(await readFile(restored.reports[0].uri,"utf8"),"photo");
  await assert.rejects(saveDraft("a",{...draft,entries:[{id:"bad",photoUri:photoUri+".missing"}]}));
  assert.equal((await readDraft("a",draft.id)).edit,2);
  const folder=join(path,"production-v1/a/draft-1");
  const files=(await readdir(folder)).filter(n=>n.endsWith(".json")).sort();
  assert.equal(files.length,2);
  await writeFile(join(folder,files[1]),"{");
  assert.equal((await readDraft("a",draft.id)).edit,1);
  await deleteDraft("a","draft-1");
  assert.equal((await listDrafts("a")).length,1);
});
test("paper recovery is account-specific, forgets restores and expires old copies",async()=>{
  const paper={id:"p",label_details:[{barcode:"9667801033104"}]};
  await backupPaper("a",paper);
  assert.deepEqual(await deletedPapers("b"),[]);
  assert.deepEqual(await deletedPapers("a"),[paper]);
  await forgetPaper("a","p");
  assert.deepEqual(await deletedPapers("a"),[]);
  await writeFile(join(path,"production-v1/a/trash/p.json"),JSON.stringify({paper,time:0}));
  assert.deepEqual(await deletedPapers("a"),[]);
});
const e={barcode:"9667801033104",weight:"0.735",sheetId:"a",sheetColumn:1,sheetRow:1,fromPhoto:true,confirmed:true};
const page={sheetId:"a",photoNumber:1,detections:[]};
const group={recipe:{name:"Beef",issue:{}},entries:[e,{...e,sheetRow:2}],totals:{
  issueGrams:1470,finishedGrams:1470,wastageGrams:0,batches:0,standaloneGrams:1470,errors:[],pending:0
}};
test("duplicate positions block, repeated EAN at separate positions is valid, repeat sheets warn",()=>{
  assert.deepEqual(auditBatch([group],[page],date,date,[]),{errors:[],warnings:[]});
  assert.match(auditBatch([{...group,entries:[e,e]}],[page],date,date,[]).errors.join(),/same sticker/);
  const other=group.entries.map(row=>({...row,sheetId:"b"}));
  const audit=auditBatch([{...group,entries:[...group.entries,...other]}],[page,{...page,sheetId:"b",photoNumber:2}],date,date,[]);
  assert.match(audit.warnings.join(),/same barcode list/);
  assert.equal(audit.errors.length,0);
});
test("audit checks dates, scanner failure, historical duplicates, weight and paired loss separately",()=>{
  for(const invalid of ["2026-02-30","2026-12-30","bad"])
    assert.equal(auditBatch([],[],invalid,date,[]).errors.length,1);
  const history=[{production_date:date,label_details:group.entries},
    {production_date:"2026-12-20",label_details:Array(10).fill({product_code:"6780",weight_grams:4000})}];
  const result=auditBatch([{...group,totals:{...group.totals,batches:1,issueGrams:1570,wastageGrams:100,standaloneGrams:1370}}],
    [{...page,stickerCheckFailed:true}],date,date,history);
  for(const re of [/50.0%/,/typical 4.000/,/already|same labels/,/unavailable/])assert.match(result.warnings.join(),re);
  assert.equal(result.errors.length,0);
  assert.match(auditBatch([{...group,totals:{...group.totals,issueGrams:4000}}],[],date,date,[]).errors.join(),/balance/);
});

import {adjustSuggestionRow} from "../lib/batch-audit.ts";
test("removing an orange suggestion between a pair and undoing restores physical row numbering",()=>{
  const shifted=[1,3,4,6].map(n=>adjustSuggestionRow(n,2,false));
  assert.deepEqual(shifted,[1,2,3,5]);
  assert.deepEqual(shifted.map(n=>adjustSuggestionRow(n,2,true)),[1,3,4,6]);
});
