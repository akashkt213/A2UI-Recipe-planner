import type { Recipe } from "./ui";

// Two in-memory stores (they reset when the server restarts):
//   suggestions — what each suggested recipe id IS (title, summary) — Step 4
//   details     — the ingredients + steps the model wrote for it  — Step 5

export type RecipeDetail = {
  id: string;
  title: string;
  servings: number;
  ingredients: string[];
  steps: string[];
};

// ── Suggestions (4.5) ──────────────────────────────────────────────────────
// The card's button only sends an id back, so the server remembers what each
// id was. Step 5 uses this to ask the model for that dish's details.
const suggestions = new Map<string, Recipe>();

export function rememberSuggestions(recipes: Recipe[]): void {
  for (const r of recipes) suggestions.set(r.id, r);
}

// `id` is `unknown` on purpose: it comes from the action's `context`, which
// the browser sent. Anything that isn't a known string id → undefined.
export function findSuggestion(id: unknown): Recipe | undefined {
  return typeof id === "string" ? suggestions.get(id) : undefined;
}

// ── Details cache (5.4) ────────────────────────────────────────────────────
// Writing a recipe takes 15–40 s on CPU, so each one is written once and
// reused: reopening a recipe is instant. (Replaces the hand-written
// Chicken Curry from Step 3.)
const details = new Map<string, RecipeDetail>();

export function findRecipe(id: unknown): RecipeDetail | undefined {
  return typeof id === "string" ? details.get(id) : undefined;
}

export function cacheRecipe(detail: RecipeDetail): void {
  details.set(detail.id, detail);
}
