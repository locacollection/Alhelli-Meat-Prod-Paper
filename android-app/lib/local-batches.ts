import * as fs from "expo-file-system/legacy";
import type {LabelEntry} from "./production-core";
import type {SavedPaper} from "./saved-paper";

type Snapshot={id:string;date:string;entries:LabelEntry[];reports:{uri:string;sheetId:string}[]};
export type DraftInfo={id:string;date:string;count:number;updated:number};
let pending=Promise.resolve();
function serial<T>(job:()=>Promise<T>){
  const result=pending.then(job);
  pending=result.then(()=>{},()=>{});
  return result;
}
function root(owner:string){
  if(!owner || !fs.documentDirectory) throw Error("Local storage unavailable");
  return fs.documentDirectory+"production-v1/"+encodeURIComponent(owner)+"/";
}
const remove=(uri:string)=>fs.deleteAsync(uri,{idempotent:true});
async function folder(uri:string){
  if(!(await fs.getInfoAsync(uri)).exists) await fs.makeDirectoryAsync(uri,{intermediates:true});
}
async function read<T>(uri:string):Promise<T>{
  return JSON.parse(await fs.readAsStringAsync(uri));
}
async function atomic(uri:string,data:unknown){
  await fs.writeAsStringAsync(uri+".tmp",JSON.stringify(data));
  await fs.moveAsync({from:uri+".tmp",to:uri});
}
export async function photoKey(uri:string){
  try {
    const info=await fs.getInfoAsync(uri,{md5:true});
    if(info.exists && info.md5) return info.size+"-"+info.md5;
  }catch { /* Some gallery providers expose only a URI. */ }
  return uri;
}
const copied=new Map<string,string>();
async function keep(dir:string,uri:string,key:string){
  if(!uri || uri.startsWith(dir)) return uri;
  const cacheKey=dir+"|"+uri;
  const existing=copied.get(cacheKey);
  if(existing) return existing;
  const to=dir+key+"-"+Date.now()+".jpg";
  await fs.copyAsync({from:uri,to});
  copied.set(cacheKey,to);
  return to;
}
// Write a new generation before pruning. A crash during copy or JSON write
// leaves the previous completed generation readable.
const revisions=async(dir:string)=>(await fs.readDirectoryAsync(dir)).filter(n=>/^\d+\.json$/.test(n)).sort().reverse();
export function saveDraft<T extends Snapshot>(owner:string,draft:T){
  return serial(async()=>{
    const dir=root(owner)+draft.id+"/";
    await folder(dir);
    const old=await revisions(dir);
    const updated=Math.max(Date.now(),Number(old[0]?.split(".")[0]||0)+1);
    const entries=[],reports=[];
    for(const e of draft.entries) entries.push({...e,photoUri:e.photoUri?await keep(dir,e.photoUri,"label-"+e.id):""});
    for(const p of draft.reports) reports.push({...p,uri:await keep(dir,p.uri,"sheet-"+encodeURIComponent(p.sheetId))});
    const info:DraftInfo={id:draft.id,date:draft.date,count:entries.length,updated};
    await atomic(dir+updated+".json",{info,draft:{...draft,entries,reports}});
    for(const stale of old.slice(1)) await remove(dir+stale);
    return info;
  });
}
async function latest<T>(owner:string,id:string){
  const dir=root(owner)+id+"/";
  for(const file of await revisions(dir)){
    try {
      const item=await read<{info:DraftInfo;draft:T}>(dir+file);
      if(item.info.id===id && item.draft) return item;
    }catch { /* Try the previous generation. */ }
  }
}
export const readDraft=<T>(owner:string,id:string)=>serial(async()=>(await latest<T>(owner,id))?.draft);
export const listDrafts=(owner:string)=>serial(async()=>{
  const dir=root(owner);
  await folder(dir);
  const result:DraftInfo[]=[];
  for(const id of await fs.readDirectoryAsync(dir)){
    if(!/^draft-\d+$/.test(id)) continue;
    const data=await latest(owner,id);
    if(data) result.push(data.info);
  }
  return result.sort((a,b)=>b.updated-a.updated);
});
export const deleteDraft=(owner:string,id:string)=>serial(async()=>{
  if(!/^draft-\d+$/.test(id)) throw Error("Invalid draft");
  const dir=root(owner)+id+"/";
  await remove(dir);
  for(const key of copied.keys()) if(key.startsWith(dir+"|")) copied.delete(key);
});

export const backupPaper=(owner:string,paper:SavedPaper)=>serial(async()=>{
  const dir=root(owner)+"trash/";
  await folder(dir);
  await atomic(dir+encodeURIComponent(paper.id)+".json",{time:Date.now(),paper});
});
export const forgetPaper=(owner:string,id:string)=>serial(()=>remove(root(owner)+"trash/"+encodeURIComponent(id)+".json"));
export const deletedPapers=(owner:string)=>serial(async()=>{
  const dir=root(owner)+"trash/";
  await folder(dir);
  const result:SavedPaper[]=[];
  for(const name of await fs.readDirectoryAsync(dir)){
    if(!name.endsWith(".json")) continue;
    const item=await read<{time:number;paper:SavedPaper}>(dir+name);
    if(Date.now()-item.time>30*86400000) await remove(dir+name);
    else result.push(item.paper);
  }
  return result;
});
