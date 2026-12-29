import type { RecipeProduct } from "./production-core";

type Snapshot = {mode?:string; issue?:RecipeProduct|null; outputs?:RecipeProduct[]};
type SavedLabel = {
  recipe?:Snapshot; barcode:string; product_code?:string; product_name:string;
  weight_grams:number; source:string; sheet_column?:number|null; sheet_row?:number|null;
};
export type SavedPaper = {
  id:string; production_date:string; plant:string; staff_name:string; paper_reference:string;
  issue_weight_grams:number; minced_weight_grams:number; boneless_weight_grams:number;
  wastage_weight_grams:number; finished_value_fils:number; label_count:number;
  label_details:SavedLabel[]|null; created_at:string;
};

// Use the archived quantities even if prices, product names or recipes changed.
export function savedForm(paper:SavedPaper) {
  const labels=paper.label_details ?? [];
  const snapshot=labels.find(label=>label.recipe)?.recipe;
  const input=labels.find(label=>label.source==="bone" || (snapshot?.issue && label.product_code===snapshot.issue.code));
  const grn=snapshot?.mode==="grn-only";
  const issue=grn ? null : snapshot?.issue ?? {
    code:input?.product_code || "",name:input?.product_name || "Input product"
  };
  const outputs=new Map<string,RecipeProduct>();
  for(const o of snapshot?.outputs ?? []) outputs.set(String(o.code),{name:o.name,code:String(o.code)});
  const weights=new Map<string,number>();
  for(const label of labels) {
    if(label.source==="bone" || (issue?.code && String(label.product_code)===String(issue.code))) continue;
    const code=String(label.product_code || (/^96\d{11}$/.test(label.barcode) ? label.barcode.slice(2,6) : ""));
    const key=code || label.product_name;
    if(!outputs.has(key)) outputs.set(key,{code,name:label.product_name});
    weights.set(key,(weights.get(key) ?? 0)+Number(label.weight_grams));
  }
  // Early papers stored only the two aggregate fields.
  if(!labels.length) {
    for(const [code,name,grams] of [
      ["6780","Pakistani Beef Minced",paper.minced_weight_grams],
      ["6781","Pakistani Beef Without Bone",paper.boneless_weight_grams]
    ] as const) if(grams) {
      outputs.set(code,{code,name});
      weights.set(code,grams);
    }
  }
  const products=[...outputs].filter(([key])=>weights.has(key)).map(([key,o])=>({
    ...o,grams:weights.get(key)!
  }));
  const details={productionDate:paper.production_date,plant:paper.plant || "",
    staffName:paper.staff_name || "",reference:paper.paper_reference || ""};
  const totals={issueGrams:paper.issue_weight_grams,wastageGrams:paper.wastage_weight_grams,
    batches:issue && (input || paper.wastage_weight_grams) ? 1 : 0,
    outputGrams:Object.fromEntries(weights)};
  return {details,products,finishedGrams:products.reduce((sum,p)=>sum+p.grams,0),
    printable:{recipe:{issue,outputs:products},totals}};
}
