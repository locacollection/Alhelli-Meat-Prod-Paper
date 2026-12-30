import { calculateProduction, decodeBarcode, type LabelEntry, type ProductionRecipe } from "./production-core";

// Preserve saved papers. A suggested cut may extend a family, but cannot
// claim a PLU already assigned to a saved recipe or GRN.
export function mixedRecipes(recipes: ProductionRecipe[], grn: ProductionRecipe | null) {
  const result = recipes.filter(r=>!r.id.startsWith("profile-derived:"));
  if (grn) result.push(grn);
  const assigned = new Set(result.flatMap(r=>r.outputs.map(o=>o.code)));
  for (const r of recipes) {
    if (!r.id.startsWith("profile-derived:") || !r.issue) continue;
    const outputs = r.outputs.filter(o=>!assigned.has(o.code));
    if (!outputs.length) continue;
    const family = result.filter(other=>other.issue?.code===r.issue?.code);
    if (family.length===1) {
      const base=family[0];
      result[result.indexOf(base)]={...base, outputs:[...base.outputs,...outputs],
        priceVersions:{...r.priceVersions,...base.priceVersions}};
    } else result.push({...r,outputs});
    outputs.forEach(o=>assigned.add(o.code));
  }
  return result;
}

export function scanProducts(recipe: ProductionRecipe) {
  return recipe.issue && (recipe.priceVersions[recipe.issue.code]?.length || recipe.training?.[recipe.issue.code]?.length)
    ? [recipe.issue,...recipe.outputs] : recipe.outputs;
}

export function indexRecipes(recipes: ProductionRecipe[], choices:Record<string,string>={}) {
  const owners = new Map<string, ProductionRecipe>();
  const conflicts = new Set<string>();
  for (const recipe of recipes) {
    for (const { code } of scanProducts(recipe)) {
      if (owners.has(code)) conflicts.add(code);
      owners.set(code, recipe);
    }
  }
  for (const code of conflicts) {
    const picked=recipes.find(r=>r.id===choices[code] && scanProducts(r).some(p=>p.code===code));
    if (picked) { owners.set(code,picked); conflicts.delete(code); }
    else owners.delete(code);
  }
  return { owners, conflicts: [...conflicts] };
}

export function routeLabel(raw: string, owners: Map<string, ProductionRecipe>):
  { error: string } | { code: string; barcode: string; recipe: ProductionRecipe } {
  const barcode = raw.replace(/[\s-]/g, "");
  const recipe = owners.get(barcode.slice(2, 6));
  if (!recipe) return { error: "PLU outside the selected recipes." };
  const decoded = decodeBarcode(barcode, recipe);
  return "error" in decoded ? decoded : { ...decoded, recipe };
}

export function groupPapers(recipes: ProductionRecipe[], labels: LabelEntry[]) {
  const byRecipe = new Map<string, LabelEntry[]>();
  for (const label of labels) {
    const id = label.recipeId ?? "";
    if (!byRecipe.has(id)) byRecipe.set(id, []);
    byRecipe.get(id)!.push(label);
  }
  return recipes.map(recipe => {
    const entries = byRecipe.get(recipe.id) ?? [];
    const totals = calculateProduction(entries, recipe);
    const ready = totals.pending === 0 && !totals.errors.length && totals.finishedGrams > 0;
    const counts: Record<string, number> = {};
    for (const entry of entries) {
      if (!entry.confirmed) continue;
      const code = entry.manualPlu ?? entry.barcode.slice(2, 6);
      counts[code] = (counts[code] ?? 0) + 1;
    }
    return { recipe, entries, totals, counts, ready };
  });
}
