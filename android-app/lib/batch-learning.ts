import {analyzeLearning,checkLearningSample,type LearningSample} from "./barcode-learning-core";
import type {ProductionRecipe,ProductionPriceVersion} from "./production-core";
import {isProductionProfile,recipePriceVersions,type RecipeProfile} from "./recipe-profiles";

export type TrainingSample=LearningSample & {profile_id:string;unit:number};
export function trainingProfiles(catalog:RecipeProfile[],code:string){
  return catalog.filter(p=>String(p.item_code)===code && p.archived_at===null &&
    ["collecting","proposed","ambiguous"].includes(p.review_status) &&
    isProductionProfile({...p,review_status:"validated",pattern_mode:!p.pattern_mode||p.pattern_mode==="unknown"
      ?"price5_verified":p.pattern_mode}));
}

export function withTraining(recipe:ProductionRecipe,catalog:RecipeProfile[]):ProductionRecipe{
  if(!catalog.length)return recipe;
  const training:Record<string,ProductionPriceVersion[]>={};
  const priceVersions={...recipe.priceVersions};
  for(const {code} of [...(recipe.issue?[recipe.issue]:[]),...recipe.outputs]){
    const profiles=recipe.issue?catalog:catalog.filter(p=>p.grn_only);
    priceVersions[code]=recipePriceVersions(profiles,code);
    training[code]=trainingProfiles(profiles,code).map(p=>({
      id:p.id,barcodePrefix:p.barcode_prefix||"96"+code,unitPriceFils:p.unit_price_fils,
      weightStepGrams:p.weight_step_grams,roundingFils:p.rounding_fils,patternMode:p.pattern_mode||"unknown"
    }));
  }
  return {...recipe,training,priceVersions};
}

export function validSample(p:RecipeProfile,s:TrainingSample){
  return p.id===s.profile_id && p.archived_at===null && p.unit_price_fils===s.unit &&
    String(p.item_code)===s.barcode.slice(2,6) && checkLearningSample(s,{...p,
      barcode_prefix:p.barcode_prefix??undefined,pattern_mode:p.pattern_mode??undefined}).ok;
}

export function profileProgress(p:RecipeProfile,history:LearningSample[]){
  const samples=Array.from(new Map(history.map(s=>[s.barcode,s])).values());
  const analysis=analyzeLearning(samples,{...p,barcode_prefix:p.barcode_prefix??undefined,pattern_mode:p.pattern_mode??undefined});
  const update={sample_count:samples.length,updated_at:new Date().toISOString()};
  if(p.review_status==="validated"||analysis.status!=="validated")return update;
  return {...update,review_status:"validated",pattern_mode:analysis.mode,barcode_prefix:analysis.barcode_prefix};
}
