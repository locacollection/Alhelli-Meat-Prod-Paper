import { calculateProduction, decodeBarcode, type LabelEntry, type ProductionRecipe } from "./production-core";

export function indexRecipes(recipes: ProductionRecipe[]) {
  const owners = new Map<string, ProductionRecipe>();
  const conflicts = new Set<string>();
  for (const recipe of recipes) {
    for (const { code } of recipe.issue ? [recipe.issue, ...recipe.outputs] : recipe.outputs) {
      if (owners.has(code)) conflicts.add(code);
      owners.set(code, recipe);
    }
  }
  for (const code of conflicts) owners.delete(code);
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
  const multipleInputs = recipes.filter(recipe => recipe.issue).length > 1;
  return recipes.map(recipe => {
    const entries = byRecipe.get(recipe.id) ?? [];
    const totals = calculateProduction(entries, recipe);
    const ready = totals.pending === 0 && !totals.errors.length && totals.finishedGrams > 0;
    const counts: Record<string, number> = {};
    for (const entry of entries) {
      if (!entry.confirmed) continue;
      const code = entry.barcode.slice(2, 6);
      counts[code] = (counts[code] ?? 0) + 1;
    }
    return { recipe, entries, totals, counts, ready: ready && (!recipe.issue || !multipleInputs || totals.batches > 0) };
  });
}
