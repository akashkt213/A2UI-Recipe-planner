import { Ollama, type Message } from "ollama";
import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import { Suggestions, RecipeDetails } from "./schemas";
import type { Recipe } from "./ui";
import type { RecipeDetail } from "./recipes";
import { layoutProcessor, LAYOUT_SYSTEM } from "./layout";

// The model's context window, in tokens (prompt + history + answer).
// Ollama's default here was 4096 — too small: the layout prompt alone is
// ~3.3k tokens, and a retry adds the rejected answer + error + new output,
// so Ollama started cutting the START of the conversation (the system
// prompt!). EVERY call must use the same value, or Ollama reloads the model.
const NUM_CTX = 8192;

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
    options: { num_ctx: NUM_CTX, temperature: 0, num_predict: 400 },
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

// ─────────────────────────────────────────────────────────────────────────────
// STEP 5.2 — The details (ingredients + steps) of ONE suggested dish.
// ─────────────────────────────────────────────────────────────────────────────

const DETAILS_FORMAT = z.toJSONSchema(RecipeDetails);

const DETAILS_SYSTEM = [
  "You write short, practical home-cooking recipes as JSON.",
  "ingredients: 4 to 10 items, each one ingredient with its quantity.",
  "steps: 3 to 6 short instructions in cooking order. No numbering, no Markdown.",
  "Keep it simple enough for a home kitchen.",
].join("\n");

export async function recipeDetails(recipe: Recipe): Promise<RecipeDetail> {
  const res = await ollama.chat({
    model: "qwen3:4b-instruct",
    stream: false,
    format: DETAILS_FORMAT,
    // Details are longer than suggestions, so a higher cap than 400.
    options: { num_ctx: NUM_CTX, temperature: 0, num_predict: 700 },
    messages: [
      { role: "system", content: DETAILS_SYSTEM },
      // Give the model the dish we suggested earlier, so it writes THAT
      // recipe and not a different one with a similar name.
      { role: "user", content: `${recipe.title}: ${recipe.summary}` },
    ],
  });

  let json: unknown;
  try {
    json = JSON.parse(res.message.content);
  } catch {
    throw new Error("The model returned incomplete JSON. Try again.");
  }

  const parsed = RecipeDetails.safeParse(json);
  if (!parsed.success) {
    throw new Error(`The model's answer didn't match the schema: ${parsed.error.message}`);
  }

  // Keep the id and title from the suggestion (the server's source of truth);
  // take only the new parts from the model.
  return {
    id: recipe.id,
    title: recipe.title,
    servings: parsed.data.servings,
    ingredients: parsed.data.ingredients,
    steps: parsed.data.steps.map((s) => s.replace(/^\s*\d+[.)]\s*/, "")), // strip "1. " if it numbered anyway
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// STEP 6.2 — The model writes a LAYOUT (A2UI Express), with retries.
// ─────────────────────────────────────────────────────────────────────────────

export type LayoutResult = {
  messages: AgentToRendererMessage[]; // validated A2UI, ready to send
  attempts: number; // how many tries it took
  errors: string[]; // validator errors from the failed tries
};

export class LayoutError extends Error {
  constructor(public readonly errors: string[]) {
    super(`No valid layout after ${errors.length} attempts. Last error: ${errors.at(-1)}`);
  }
}

const MAX_LAYOUT_ATTEMPTS = 2; // each attempt is ~35–65 s on CPU

export async function designLayout(request: string): Promise<LayoutResult> {
  // A conversation: if a block is rejected, the model sees its own answer
  // plus the validator's error, and tries again.
  const messages: Message[] = [
    { role: "system", content: LAYOUT_SYSTEM }, // fixed → prompt cache hit
    { role: "user", content: `Layout: ${request}` }, // the only part that varies
  ];
  const errors: string[] = [];

  for (let attempt = 1; attempt <= MAX_LAYOUT_ATTEMPTS; attempt++) {
    const res = await ollama.chat({
      model: "qwen3:4b-instruct",
      stream: false,
      // No `format` here: Express is a text notation, not JSON, so Ollama
      // can't constrain it. The SDK's validator is the safety net instead.
      // Temperature 0 repeated the SAME mistake on retry in testing, so
      // retries get a little randomness.
      options: { num_ctx: NUM_CTX, temperature: attempt === 1 ? 0 : 0.4, num_predict: 500 },
      keep_alive: "30m", // keep the model (and the cached prompt) loaded
      messages,
    });
    const reply = res.message.content;

    try {
      // parseResponse finds the <a2ui> block, compiles Express → A2UI JSON,
      // and checks it against the catalog. Throws on any problem.
      const parts = layoutProcessor.parseResponse(reply);
      const a2ui = parts.flatMap((p) => (p.type === "a2ui" ? p.a2ui : []));
      if (a2ui.length === 0) throw new Error("No <a2ui> block found in the reply.");
      return { messages: a2ui, attempts: attempt, errors };
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 400);
      errors.push(message);
      console.warn(`layout attempt ${attempt} rejected: ${message}`);
      // Feed the error back: SDK errors are specific ("Property 'align' is
      // not a valid property of component 'Text'…"), which is what makes a
      // retry worthwhile.
      messages.push(
        { role: "assistant", content: reply },
        {
          role: "user",
          content: `That block was rejected by the validator:\n${message}\nReply with a corrected <a2ui> block only.`,
        },
      );
    }
  }
  throw new LayoutError(errors);
}

// ─────────────────────────────────────────────────────────────────────────────
// STEP 6.4 — Warm-up: read the long layout prompt ONCE, when the server starts.
// ─────────────────────────────────────────────────────────────────────────────
//
// The first read of LAYOUT_SYSTEM takes ~3 min on CPU; after that Ollama
// reuses it (~0.2–4 s), even with other prompts (suggestions, details) in
// between — measured. So we pay the 3 minutes at startup instead of making
// the first user wait. num_predict: 1 → read the prompt, write one token.
export async function warmUpLayoutModel(): Promise<number> {
  const t0 = Date.now();
  await ollama.chat({
    model: "qwen3:4b-instruct",
    stream: false,
    keep_alive: "30m",
    options: { num_ctx: NUM_CTX, num_predict: 1 },
    messages: [
      { role: "system", content: LAYOUT_SYSTEM }, // must match designLayout exactly
      { role: "user", content: "Layout: warm-up" },
    ],
  });
  return (Date.now() - t0) / 1000;
}
