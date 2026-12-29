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

function grid(title: string, rows: Line[], count: number) {
  return `<table class="grid"><colgroup><col style="width:23%"><col><col style="width:10%"><col style="width:13%"></colgroup>
    <tr><th>${title}</th><th>Item Name</th><th>UOM</th><th>QTY</th></tr>
    ${Array.from({ length: Math.max(count, rows.length) }, (_, i) => {
      const row = rows[i];
      return row ? `<tr><td>${escapeHtml(row[0])}</td><td dir="auto">${escapeHtml(row[1])}</td><td>kg</td><td>${formatKg(row[2])}</td></tr>`
        : "<tr><td></td><td></td><td></td><td></td></tr>";
    }).join("")}</table>`;
}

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

function form({recipe, totals}: PrintablePaper, details: ProductionPaperDetails) {
  const [plant, ...section] = details.plant.split("/").map(part => part.trim());
  const issue = recipe.issue;
  const {inputs,outputs:lines}=paperLines({recipe,totals});
  const pages: string[] = [];
  const capacity = issue ? 9 : 24;
  for (let i = 0; i < Math.max(1,lines.length); i += capacity) {
    pages.push(`<section>
    <header><div><strong>AlHelli</strong>Mirza AlHelli and Sons B.S.C. (C)</div>
    <svg width="86" height="68" viewBox="0 0 90 70" fill="none" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round">
      <path d="M10 10V60H40V43 M80 60V10H50V27"/></svg>
    <div dir="rtl" lang="ar"><strong>الحلي</strong>شركة ميرزا الحلي وأولاده ش.م.ب. (م)</div></header>
    <h2>Production in store form</h2>
    <table><tr><th width="10%">Plant</th><td width="23%">${escapeHtml(plant || "SEEF ARAD")}</td><th width="15%">Staff Name</th><td dir="auto">${escapeHtml(details.staffName)}</td><th width="19%">Date</th></tr>
    <tr><th>Section</th><td>${escapeHtml(section.join(" / ") || "MEAT")}</td><th>Sig</th><td></td><td>${escapeHtml(details.productionDate.split("-").reverse().join("/"))}</td></tr></table>
    ${issue ? `<h2>Recipe Issue (Sub Contract PO)</h2>
    ${grid("Barcode", inputs, 12)}` : ""}
    <h2 class="${issue ? "" : "bundling"}">Recipe GRN (Bundling)${i ? " · continued" : ""}</h2>
    ${grid(issue ? "BARCODE" : "Item Code", lines.slice(i,i+capacity),capacity)}
    <table class="footer"><tr><th width="15%">Sup. Name</th><td></td><th width="6%">Sig</th><td></td><th width="24%">Doc Reference</th></tr>
    <tr><th>Pur. Employ</th><td>${issue ? "" : "<b>ALI ATEYA</b>"}</td><th>Sig</th><td></td><td>${escapeHtml(details.reference)}</td></tr></table>
    </section>`);
  }
  return pages.join("");
}

export function buildBatchHtml(papers: PrintablePaper[], details: ProductionPaperDetails) {
  if (!papers.length) throw new Error("No production papers to print.");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page{size:A4 portrait;margin:0}*{box-sizing:border-box}
  body{margin:0;font:14px Arial,sans-serif;color:#191212;text-align:center}
  section{padding:14mm 14mm 0}section+section{break-before:page;page-break-before:always}
  header{display:flex;justify-content:center;align-items:center;gap:18px;color:#72262a;font-size:12px;font-weight:bold}
  strong{display:block;font-size:42px;letter-spacing:3px} [lang=ar] strong{letter-spacing:normal;font-size:44px;line-height:1.2}
  h2{font-size:16px;text-decoration:underline;margin:8px 0}
  table{width:100%;border-collapse:collapse;table-layout:fixed}
  td,th{border:1px solid #765e5e;height:30px;padding:2px;overflow-wrap:anywhere}
  .grid td{height:27px}.grid th{border:2px solid #30191a;font-size:16px}
  .bundling{font-size:28px;margin:16px 0}.bundling + table td{height:26px}
  .footer{margin-top:28px}tr{break-inside:avoid}
  </style></head><body>${papers.map(paper => form(paper,details)).join("")}</body></html>`;
}

export function buildProductionPaperHtml(recipe: ProductionRecipe, totals: ProductionTotals, details: ProductionPaperDetails) {
  return buildBatchHtml([{recipe,totals}],details);
}
