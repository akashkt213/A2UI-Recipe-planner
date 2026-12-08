import z from "zod";

const RecipeSuggestion = z.object({
  title:   z.string().max(60).describe("dish name only, 2-6 words"),
  minutes: z.number().int().describe("total cooking time in minutes"),
  summary: z.string().max(120).describe("one short sentence"),
});
export const Suggestions = z.object({ recipes: z.array(RecipeSuggestion).min(1).max(3) });

// STEP 5.1 — The details of ONE dish. Limits keep a small model brief:
// every extra word is time on a CPU, and a runaway answer would be cut off
// by num_predict and become invalid JSON.
export const RecipeDetails = z.object({
  servings: z.number().int().min(1).max(12).describe("number of people it serves"),
  ingredients: z
    .array(z.string().max(60).describe('one ingredient with quantity, e.g. "2 onions, sliced"'))
    .min(2)
    .max(12),
  steps: z
    .array(z.string().max(160).describe("one short instruction, no numbering"))
    .min(2)
    .max(8),
});