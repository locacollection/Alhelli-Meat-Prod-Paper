import AsyncStorage from "@react-native-async-storage/async-storage";
import {supabase} from "./supabase";
import {profileProgress,validSample,type TrainingSample} from "./batch-learning";
import {readAllLearningPages} from "./learning-history";
import type {LearningSample} from "./barcode-learning-core";
import type {RecipeProfile} from "./recipe-profiles";

// Keep network waits outside the storage lock so fast confirmations are durable.
let writes=Promise.resolve();
function pending(owner:string,add?:TrainingSample,remove?:TrainingSample[]){
  const key="batch-training-v1:"+owner;
  const job=writes.then(async()=>{
    const saved:TrainingSample[]=JSON.parse(await AsyncStorage.getItem(key)??"[]");
    const rows=saved.filter(s=>!remove?.some(r=>r.profile_id===s.profile_id&&r.barcode===s.barcode));
    if(add&&!rows.some(r=>r.profile_id===add.profile_id&&r.barcode===add.barcode))rows.push(add);
    if(add||remove)await AsyncStorage.setItem(key,JSON.stringify(rows));
    return rows;
  });
  writes=job.then(()=>{},()=>{});
  return job;
}

async function upload(owner:string,profileId:string,rows:TrainingSample[]){
  const db=supabase;
  if(!db)throw Error("Offline");
  const result=await db.from("barcode_learning_profiles").select("*").eq("owner_id",owner).eq("id",profileId).maybeSingle();
  if(result.error)throw result.error;
  const p=result.data as RecipeProfile|null;
  if(!p||p.archived_at!==null)return null;
  const valid=rows.filter(s=>validSample(p,s));
  if(!valid.length)return null;
  const examples=()=>db.from("barcode_learning_examples").select("barcode,weight_grams,total_price_fils")
    .eq("owner_id",owner).eq("profile_id",profileId);
  const existing=await examples().in("barcode",valid.map(s=>s.barcode));
  if(existing.error)throw existing.error;
  const fresh=valid.filter(s=>!existing.data.some(e=>e.barcode===s.barcode));
  if(fresh.length){
    const {error}=await db.from("barcode_learning_examples").insert(fresh.map(({unit,...sample})=>
      ({...sample,owner_id:owner,verified_from_label:true})));
    if(error)throw error;
  }
  const history=await readAllLearningPages<LearningSample>((from,to)=>
    examples().order("created_at").order("id").range(from,to));
  const update=profileProgress(p,history);
  const updated=await db.from("barcode_learning_profiles").update(update)
    .eq("owner_id",owner).eq("id",profileId).is("archived_at",null)
    .eq("review_status",p.review_status).eq("unit_price_fils",p.unit_price_fils).select("*").single();
  if(updated.error)throw updated.error;
  return updated.data as RecipeProfile & {sample_count:number};
}

let network=Promise.resolve();
export async function syncSamples(owner:string,report:(profile:RecipeProfile & {sample_count:number})=>void,sample?:TrainingSample){
  if(!owner||!(await pending(owner,sample)).length)return;
  const job=network.then(async()=>{
    const rows=await pending(owner);
    let failed=false;
    for(const id of new Set(rows.map(s=>s.profile_id))){
      const group=rows.filter(s=>s.profile_id===id);
      try{
        const profile=await upload(owner,id,group);
        await pending(owner,undefined,group);
        if(profile)report(profile);
      }catch{failed=true;}
    }
    if(failed)throw Error("Learning sync pending");
  });
  network=job.catch(()=>{});
  return job;
}
