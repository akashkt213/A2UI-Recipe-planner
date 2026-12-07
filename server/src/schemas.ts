import z from "zod";

const RecipeSuggestion = z.object({
  title:   z.string().max(60).describe("dish name only, 2-6 words"),
  minutes: z.number().int().describe("total cooking time in minutes"),
  summary: z.string().max(120).describe("one short sentence"),
});
export const Suggestions = z.object({ recipes: z.array(RecipeSuggestion).min(1).max(3) });