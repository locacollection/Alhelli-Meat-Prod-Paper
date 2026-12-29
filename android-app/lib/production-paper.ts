import { masthead } from "./paper-logo";
import {
  formatKg, verifyProductionLabel,
  type LabelEntry, type ProductionRecipe, type ProductionTotals
} from "./production-core";

export type ProductionPaperDetails = {
  productionDate: string;
  plant: string;
  staffName: string;
  reference: string;
};

export function buildProductionPaperPayload(
  entries: LabelEntry[],
  recipe: ProductionRecipe,
  totals: ProductionTotals,
  details: ProductionPaperDetails,
  ownerId: string
) {
  if (!ownerId) throw new Error("Sign in before saving a production paper.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(details.productionDate)) {
    throw new Error("Enter the production date as YYYY-MM-DD.");
  }
  const [year, month, day] = details.productionDate.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error("The production date is not valid.");
  }
  if (entries.length === 0) throw new Error("Add labels before saving the paper.");
  if (totals.pending > 0 || totals.errors.length > 0) {
    throw new Error("Resolve all label reviews and input/output pairing errors before saving.");
  }
  if (totals.finishedGrams <= 0) {
    throw new Error("The paper needs at least one confirmed finished-product label.");
  }
  if (recipe.issue && totals.issueGrams !== totals.finishedGrams + totals.wastageGrams) {
    throw new Error("Input weight must equal total output weight plus wastage.");
  }
  const mincedOutput = recipe.outputs.find(output => /minced/i.test(output.name));
  const bonelessOutput = recipe.outputs.find(output => /without bone|boneless/i.test(output.name));

  const recipeDetails = {
    mode: recipe.issue ? "issue-grn" : "grn-only",
    issue: recipe.issue ? { code: recipe.issue.code, name: recipe.issue.name } : null,
    outputs: recipe.outputs.map(output => ({ code: output.code, name: output.name }))
  };
  const labelDetails = entries.map(entry => {
    if (!entry.confirmed) throw new Error("Every label must be confirmed before saving.");
    const verified = verifyProductionLabel(entry, recipe);
    if (!verified.ok) throw new Error(verified.reason);
    const product = recipe.issue?.code === verified.code ? recipe.issue : recipe.outputs.find(item => item.code === verified.code);
    if (!product) throw new Error("A label does not belong to the selected recipe.");
    return {
      barcode: entry.barcode,
      ...(entry.manualPlu ? {entry_method:"manual_plu"} : {}),
      product_code: verified.code,
      product_name: product.name,
      weight_grams: verified.grams,
      unit_price_fils: "unit" in verified ? verified.unit : null,
      price_fils: "printed" in verified ? verified.printed : null,
      source: verified.code === recipe.issue?.code ? "bone" : "normal",
      sheet_id: String(entry.sheetId || "").slice(0, 100),
      sheet_column: entry.sheetColumn ?? null,
      sheet_row: entry.sheetRow ?? null,
      sheet_order: entry.sheetOrder ?? null,
      recipe: recipeDetails
    };
  });

  return {
    owner_id: ownerId,
    production_date: details.productionDate,
    plant: details.plant.trim() || "Seef Arad / Meat",
    staff_name: details.staffName.trim(),
    paper_reference: details.reference.trim(),
    issue_weight_grams: totals.issueGrams,
    minced_weight_grams: mincedOutput ? totals.outputGrams[mincedOutput.code] || 0 : 0,
    boneless_weight_grams: bonelessOutput ? totals.outputGrams[bonelessOutput.code] || 0 : 0,
    wastage_weight_grams: totals.wastageGrams,
    finished_value_fils: totals.finishedValueFils,
    label_count: labelDetails.length,
    label_details: labelDetails
  };
}

function escapeHtml(value: unknown): string {
  const entities: Record<string, string> = {
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  };
  return String(value ?? "").replace(/[&<>"']/g, character => entities[character] ?? character);
}

type PrintablePaper = {
  recipe: Pick<ProductionRecipe,"issue"|"outputs">;
  totals: Pick<ProductionTotals,"issueGrams"|"outputGrams"|"wastageGrams"|"batches">;
};
type Line = [string, string, number];


export function paperLines({recipe,totals}:PrintablePaper) {
  const issue = recipe.issue;
  const lines: Line[] = [];
  for (const product of recipe.outputs) {
    const grams = totals.outputGrams[product.code || product.name];
    if (grams) lines.push([product.code, product.name, grams]);
  }
  const family = issue?.name.replace(/\s+(with\s+bone|w\s*\/\s*bone)$/i, "");
  if (issue && totals.batches) lines.push(["", "Wastage for Meat (" + family + ")", totals.wastageGrams]);
  const inputs:Line[] = issue ? [[issue.code, issue.name, totals.issueGrams]] : [];
  return {inputs,outputs:lines};
}

// Shared A4 coordinates in CSS pixels. Both renderers consume the same
// page breaks, text sizes, rules and image, including empty writing rows.
export const pageSize={width:794,height:1122};
type Rect={x:number;y:number;w:number;h:number};
type Cell=Rect & {text:string;size:number;bold:boolean;underline:boolean;left:boolean};
export type FormPage={logo:Rect;cells:Cell[];rules:Rect[]};

export function formPages(paper:PrintablePaper,details:ProductionPaperDetails):FormPage[] {
  const [plant,...section]=details.plant.split("/").map(p=>p.trim());
  const {inputs,outputs}=paperLines(paper);
  const grn=!inputs.length;
  const capacity=grn?24:9;
  const pages:FormPage[]=[];
  for(let offset=0;offset<Math.max(1,outputs.length);offset+=capacity){
    const cells:Cell[]=[], rules:Rect[]=[];
    const page={cells,rules,logo:{x:97,y:54,w:600,h:66}};
    function cell(x:number,y:number,w:number,h:number,text:string,size:number,bold=false,underline=false,left=false){
      if(!text) return;
      // Allow for wide capitals and digits when fitting long saved values.
      const units=Array.from(text).reduce((n,c)=>n+(/[MW@]/.test(c)?1:/[il .,'()]/.test(c) ? 0.32 : /[A-Z]/.test(c) ? 0.76 : 0.6),0);
      cells.push({x,y,w,h,text,size:Math.min(size,(w-12)/units),bold,underline,left});
    }
    function table(xs:number[],top:number,rowHeight:number,count:number,header=false){
      const x=xs[0], w=xs[xs.length-1]-x;
      for(const edge of xs){
        rules.push({x:edge,y:top,w:1,h:count*rowHeight+1});
        if(header) rules.push({x:edge,y:top,w:2,h:rowHeight});
      }
      for(let i=0;i<=count;i++) rules.push({x,y:top+i*rowHeight,w:w+1,h:header && i<2?2:1});
    }
    function grid(title:string,top:number,rows:Line[],count:number,height:number){
      const xs=[57,219,596,661,737];
      table(xs,top,height,count+1,true);
      [title,"Item Name","UOM","QTY"].forEach((name,i)=>cell(xs[i],top,xs[i+1]-xs[i],height,name,16,true));
      rows.forEach(([code,name,grams],row)=>{
        [code,name,"kg",formatKg(grams)].forEach((value,i)=>
          cell(xs[i],top+(row+1)*height,xs[i+1]-xs[i],height,value,15));
      });
    }
    cell(57,124,680,30,"Production in store form",17,true,true);
    const meta=[57,117,282,365,607,737];
    table(meta,158,30,2);
    const fields=[
      ["Plant",(plant || "SEEF ARAD").toUpperCase(),"Staff Name",details.staffName,"Date"],
      ["Section",(section.join(" / ") || "MEAT").toUpperCase(),"Sig","",details.productionDate.split("-").reverse().join("/")]
    ];
    fields.forEach((row,r)=>row.forEach((value,i)=>
      cell(meta[i],158+r*30,meta[i+1]-meta[i],30,value,i===1&&r===1?17:13,i<3||(!r&&i===4),false,i===0||i===2)));
    if(!grn){
      cell(57,218,680,36,"Recipe Issue (Sub Contract PO)",17,true,true);
      grid("Barcode",254,inputs,12,26);
    }
    cell(57,grn?218:592,680,grn?60:36,"Recipe GRN (Bundling)",grn?32:17,true,true);
    grid(grn?"Item Code":"BARCODE",grn?278:628,outputs.slice(offset,offset+capacity),capacity,grn?23:24);
    const foot=[57,144,363,395,575,756], top=grn?891:905;
    table(foot,top,32,2);
    [["Sup. Name","","Sig","","Doc Reference"],["Pur. Employ","ALI ATEYA","Sig","",details.reference]]
      .forEach((row,r)=>row.forEach((value,i)=>cell(foot[i],top+r*32,foot[i+1]-foot[i],32,value,
        r&&i===1?18:i===4?15:12,!(r&&i===4),false,i===0)));
    pages.push(page);
  }
  return pages;
}

function placement({x,y,w,h}:Rect){
  return 'left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px';
}

function pageHtml(page:FormPage){
  const rules=page.rules.map(r=>`<i style="${placement(r)};border-top:${r.h}px solid black"></i>`).join("");
  const cells=page.cells.map(c=>`<div dir="auto" style="${placement(c)};line-height:${c.h}px;font-size:${c.size}px;font-weight:${c.bold?700:400};text-align:${c.left?"left":"center"};text-decoration:${c.underline?"underline":"none"}">${escapeHtml(c.text)}</div>`).join("");
  return `<section><img alt="AlHelli الحلي" src="${masthead}" style="${placement(page.logo)}">${rules}${cells}</section>`;
}

export function buildBatchHtml(papers: PrintablePaper[], details: ProductionPaperDetails) {
  if (!papers.length) throw new Error("No production papers to print.");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page{size:A4 portrait;margin:0}*{box-sizing:border-box}
    body{margin:0;font-family:Arial,sans-serif;color:black}
    section{position:relative;width:${pageSize.width}px;height:1000px}
    section+section{break-before:page;page-break-before:always}
    img,div,i{position:absolute}div{padding:0 5px;white-space:pre;overflow:hidden}
  </style></head><body>${papers.flatMap(p=>formPages(p,details)).map(pageHtml).join("")}</body></html>`;
}

export function buildProductionPaperHtml(recipe: ProductionRecipe, totals: ProductionTotals, details: ProductionPaperDetails) {
  return buildBatchHtml([{recipe,totals}],details);
}
