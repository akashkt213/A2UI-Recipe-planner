import { Ollama } from "ollama";
import { z } from "zod";
import { Suggestions } from "./schemas";
import type { Recipe } from "./ui";

// One client, created once and reused for every request.
const ollama = new Ollama({ host: "http://127.0.0.1:11434" });

// The JSON Schema Ollama will force the output into. Built once, from the
// same zod schema we later use to CHECK the output.
const SUGGESTIONS_FORMAT = z.toJSONSchema(Suggestions);

// Without these rules the model stuffed a whole recipe into `title` and took
// ~2 minutes. With them: compact output in ~10–13 s.
const SYSTEM = [
  "You suggest home-cooking recipes as JSON.",
  "Return exactly 3 recipes.",
  "title: the dish name only, 2-6 words. No times, servings, ingredients or Markdown.",
  "summary: one short sentence.",
].join("\n");

// "Spinach & Tofu Skewers!" → "spinach-tofu-skewers", "Jalapeño" → "jalapeno"
// The model was inconsistent with ids, so the server derives them instead.
function slugify(title: string): string {
  return title
    .normalize("NFKD") // split "ñ" into "n" + a combining "~" mark…
    .replace(/[̀-ͯ]/g, "") // …and drop the marks
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function suggestRecipes(query: string): Promise<Recipe[]> {
  const res = await ollama.chat({
    model: "qwen3:4b-instruct",
    stream: false,
    format: SUGGESTIONS_FORMAT,
    // temperature 0 → repeatable answers; num_predict caps the output length
    // so a runaway model can't keep the user waiting for minutes.
    options: { temperature: 0, num_predict: 400 },
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: query },
    ],
  });

  // Output cut off by num_predict isn't valid JSON → JSON.parse throws.
  let json: unknown;
  try {
    json = JSON.parse(res.message.content);
  } catch {
    throw new Error("The model returned incomplete JSON. Try again.");
  }

  // The format option gets the shape right; zod also checks the limits
  // (max lengths, 1–3 recipes) and gives us typed data.
  const parsed = Suggestions.safeParse(json);
  if (!parsed.success) {
    throw new Error(`The model's answer didn't match the schema: ${parsed.error.message}`);
  }

  // Model output → our Recipe type (what the UI's data model expects).
  return parsed.data.recipes.map((s) => ({
    id: slugify(s.title),
    title: s.title,
    time: s.minutes > 0 ? `${s.minutes} min` : "time varies",
    summary: s.summary,
  }));
}
