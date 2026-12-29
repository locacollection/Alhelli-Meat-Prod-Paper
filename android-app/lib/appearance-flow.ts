export type Stage = "scan" | "review" | "details" | "summary";
const classic = ["details","scan","review","summary"] as const;
const pulse = ["scan","review","details","summary"] as const;
const labels = {scan:"Labels",review:"Check",details:"Batch",summary:"Finish"};
export function workflow(modern:boolean){
  return (modern ? pulse : classic).map((key,index)=>({
    key,number:"0"+(index+1),label:modern && key==="scan" ? "Scan" : labels[key]
  }));
}
export function recipeMatches(recipe:{name:string;issue?:{code:string}|null;outputs:readonly {code:string}[]},query:string){
  const term=query.trim().toLowerCase();
  return !term || recipe.name.toLowerCase().includes(term) || !!recipe.issue?.code.includes(term)
    || recipe.outputs.some(product=>product.code.includes(term));
}
export function readMode(value:string|null){
  return value==="classic"||value==="pulse"?value:"shift";
}
