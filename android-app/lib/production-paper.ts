import {
  formatKg, formatMoney, verifyProductionLabel,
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
  if (
    totals.issueGrams !== totals.finishedGrams + totals.wastageGrams ||
    totals.pairedOutputGrams !== totals.finishedGrams ||
    totals.balanceGrams !== 0
  ) {
    throw new Error("Production paper cannot be saved: total input weight must exactly equal all finished output products combined plus wastage.");
  }
  const mincedOutput = recipe.outputs.find(output => /minced/i.test(output.name));
  const bonelessOutput = recipe.outputs.find(output => /without bone|boneless/i.test(output.name));

  const recipeDetails = {
    issue: { code: recipe.issue.code, name: recipe.issue.name },
    outputs: recipe.outputs.map(output => ({ code: output.code, name: output.name }))
  };
  const labelDetails = entries.map(entry => {
    if (!entry.confirmed) throw new Error("Every label must be confirmed before saving.");
    const verified = verifyProductionLabel(entry, recipe);
    if (!verified.ok) throw new Error(verified.reason);
    const product = [recipe.issue, ...recipe.outputs].find(item => item.code === verified.code);
    if (!product) throw new Error("A label does not belong to the selected recipe.");
    return {
      barcode: entry.barcode,
      product_code: verified.code,
      product_name: product.name,
      weight_grams: verified.grams,
      unit_price_fils: "unit" in verified ? verified.unit : null,
      price_fils: "printed" in verified ? verified.printed : null,
      source: verified.code === recipe.issue.code ? "bone" : "normal",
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

export function buildProductionPaperHtml(
  recipe: ProductionRecipe,
  totals: ProductionTotals,
  details: ProductionPaperDetails
): string {
  const outputRows = recipe.outputs.map(output => ({
    code: output.code,
    name: output.name,
    weight: totals.outputGrams[output.code] || 0
  })).filter(output => output.weight > 0);
  if (totals.wastageGrams > 0) {
    outputRows.push({ code: "", name: "Wastage for Meat", weight: totals.wastageGrams });
  }
  const rows = outputRows.map(output =>
    "<tr><td>" + escapeHtml(output.code) + "</td><td>" + escapeHtml(output.name) +
    "</td><td>kg</td><td>" + formatKg(output.weight) + "</td></tr>"
  ).join("") +
    "<tr><td colspan='3'><b>Total Production Output (including wastage)</b></td><td><b>" +
    formatKg(totals.finishedGrams + totals.wastageGrams) + "</b></td></tr>";
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 16mm; }
  body { font-family: Arial, sans-serif; color: #222; font-size: 11px; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #315b43; padding-bottom: 12px; }
  h1 { font-size: 22px; margin: 0 0 4px; } .arabic { font-size: 25px; }
  h2 { font-size: 15px; text-align: center; margin: 20px 0 12px; }
  h3 { font-size: 12px; margin: 18px 0 6px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #777; padding: 7px 6px; text-align: left; }
  th { background: #edf1ed; } .meta td { border: 0; padding: 5px 3px; }
  .qty { text-align: right; font-variant-numeric: tabular-nums; }
  .signatures { margin-top: 38px; } .signatures td { border: 0; padding: 12px 2px; }
</style></head><body>
<header><div><h1>AlHelli</h1><div>Mirza AlHelli and Sons B.S.C. (C)</div></div><div class="arabic">الحلي</div></header>
<h2>Production in store form</h2>
<table class="meta">
<tr><td><b>Plant</b></td><td>${escapeHtml(details.plant || "Seef Arad / Meat")}</td><td><b>Date</b></td><td>${escapeHtml(details.productionDate)}</td></tr>
<tr><td><b>Section</b></td><td>MEAT</td><td><b>Staff</b></td><td>${escapeHtml(details.staffName)}</td></tr>
<tr><td><b>Reference</b></td><td colspan="3">${escapeHtml(details.reference)}</td></tr>
</table>
<h3>Recipe Issue (Sub Contract PO)</h3>
<table><thead><tr><th>Barcode</th><th>Item Name</th><th>UOM</th><th class="qty">QTY</th></tr></thead>
<tbody><tr><td>${escapeHtml(recipe.issue.code)}</td><td>${escapeHtml(recipe.issue.name)}</td><td>kg</td><td class="qty">${formatKg(totals.issueGrams)}</td></tr></tbody></table>
<h3>Recipe GRN (Bundling)</h3>
<table><thead><tr><th>Barcode</th><th>Item Name</th><th>UOM</th><th class="qty">QTY</th></tr></thead>
<tbody>${rows || "<tr><td colspan='4'>No finished output</td></tr>"}</tbody></table>
<table class="meta signatures"><tr><td>Sup. Name: ____________________</td><td>Sig: ______________</td><td>Doc Reference: ${escapeHtml(details.reference)}</td></tr>
<tr><td>Pur. Employee: ____________________</td><td>Sig: ______________</td><td></td></tr></table>
<p>Finished product value: ${formatMoney(totals.finishedValueFils)} BD</p>
</body></html>`;
}
