import { basicCatalog } from "@a2ui/web_core/v1_0";
import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";
import type { RecipeDetail } from "./recipes";

export type Recipe = { id: string; title: string; time: string; summary: string };

// ─────────────────────────────────────────────────────────────────────────────
// STEP 3.4 — The detail surface, sent in reply to an "open_recipe" action.
// ─────────────────────────────────────────────────────────────────────────────

// One surface PER RECIPE, so several details could be open at once and each
// has a predictable id the server can delete later (see 3.6).
export function detailSurfaceId(recipeId: string): string {
  return `recipe-detail-${recipeId}`;
}

export function recipeDetailMessages(detail: RecipeDetail): AgentToRendererMessage[] {
  const surfaceId = detailSurfaceId(detail.id);

  return [
    // 1 ── A second surface, next to the card. Same catalog, new id.
    {
      version: "1.0",
      createSurface: { surfaceId, catalogId: basicCatalog.id },
    },

    // 2 ── The components.
    //
    //      root (Card)
    //       └─ body (Column)
    //           ├─ title             (Text, bound to /detail/title)
    //           ├─ servings          (Text, bound to /detail/servings)
    //           ├─ ingredients_head  (Text, literal)
    //           ├─ ingredients       (Text, bound to /detail/ingredientsMd)
    //           ├─ steps_head        (Text, literal)
    //           ├─ steps             (Text, bound to /detail/stepsMd)
    //           └─ close_btn (Button) ── close_label (Text)
    //
    // Component ids only need to be unique WITHIN a surface, so "root",
    // "body" and "title" can repeat the card's ids without clashing.
    {
      version: "1.0",
      updateComponents: {
        surfaceId,
        components: [
          { id: "root", component: "Card", child: "body" },
          {
            id: "body",
            component: "Column",
            children: [
              "title",
              "servings",
              "ingredients_head",
              "ingredients",
              "steps_head",
              "steps",
              "close_btn",
            ],
          },
          { id: "title", component: "Text", text: { "@path": "/detail/title" } },
          {
            id: "servings",
            component: "Text",
            variant: "caption",
            text: { "@path": "/detail/servings" },
          },
          { id: "ingredients_head", component: "Text", text: "#### Ingredients" },
          // The lists are Markdown strings for now (built below). In Step 4
          // a List *template* will repeat a component once per array item.
          { id: "ingredients", component: "Text", text: { "@path": "/detail/ingredientsMd" } },
          { id: "steps_head", component: "Text", text: "#### Steps" },
          { id: "steps", component: "Text", text: { "@path": "/detail/stepsMd" } },

          // Close → the server answers with deleteSurface (3.5). The context
          // carries a LITERAL value (no @path): the surface id is known now,
          // so it doesn't need to come from the data model.
          {
            id: "close_btn",
            component: "Button",
            variant: "borderless",
            child: "close_label",
            action: {
              event: { name: "close_recipe", context: { surfaceId } },
            },
          },
          { id: "close_label", component: "Text", text: "Close" },
        ],
      },
    },

    // 3 ── The data. The server turns the arrays into Markdown:
    //      "- a\n- b" → bullet list,  "1. a\n2. b" → numbered list.
    {
      version: "1.0",
      updateDataModel: {
        surfaceId,
        path: "/",
        value: {
          detail: {
            title: `### ${detail.title}`,
            servings: `Serves ${detail.servings}`,
            ingredientsMd: detail.ingredients.map((item) => `- ${item}`).join("\n"),
            stepsMd: detail.steps.map((step, i) => `${i + 1}. ${step}`).join("\n"),
          },
        },
      },
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// STEP 4.4 — The results surface: a skeleton now, the recipes later.
// ─────────────────────────────────────────────────────────────────────────────

export const RESULTS_SURFACE = "results";

// The SKELETON, sent the moment a prompt arrives (before the model is asked).
// Everything except the recipes: the user sees "Thinking…" right away.
export function resultsMessages(query: string): AgentToRendererMessage[] {
  const surfaceId = RESULTS_SURFACE;

  return [
    { version: "1.0", createSurface: { surfaceId, catalogId: basicCatalog.id } },

    // DATA FIRST, then components. In Step 3 a button could appear before
    // its data existed (and send recipeId: undefined). Sending the data model
    // first means every component has its data the moment it renders.
    {
      version: "1.0",
      updateDataModel: {
        surfaceId,
        path: "/",
        value: { query: `### Ideas for: ${query}`, status: "Thinking…", recipes: [] },
      },
    },

    // root (Column)
    //  ├─ heading (Text, bound to /query)
    //  ├─ status  (Text, bound to /status)
    //  └─ list    (List) ── repeats `recipe_card` once per item in /recipes
    //       recipe_card (Card) → recipe_body (Column)
    //          ├─ recipe_title    (Text  @path "title")   ← relative paths:
    //          ├─ recipe_meta     (Text  @path "time")      "this item's …"
    //          ├─ recipe_summary  (Text  @path "summary")
    //          └─ recipe_btn      (Button → open_recipe) ── recipe_btn_label
    {
      version: "1.0",
      updateComponents: {
        surfaceId,
        components: [
          { id: "root", component: "Column", children: ["heading", "status", "list"] },
          { id: "heading", component: "Text", text: { "@path": "/query" } },
          { id: "status", component: "Text", variant: "caption", text: { "@path": "/status" } },

          // A TEMPLATE instead of a list of ids. `path` is a plain string
          // (not {"@path": …}): "repeat recipe_card for each item in /recipes".
          // With [] it renders nothing; when /recipes fills in, cards appear.
          {
            id: "list",
            component: "List",
            children: { path: "/recipes", componentId: "recipe_card" },
          },

          // ── The template: defined ONCE, rendered once per recipe ─────────
          { id: "recipe_card", component: "Card", child: "recipe_body" },
          {
            id: "recipe_body",
            component: "Column",
            children: ["recipe_title", "recipe_meta", "recipe_summary", "recipe_btn"],
          },
          // No leading "/" → relative to the CURRENT ITEM, so each card reads
          // its own recipe's title/time/summary.
          { id: "recipe_title", component: "Text", text: { "@path": "title" } },
          { id: "recipe_meta", component: "Text", variant: "caption", text: { "@path": "time" } },
          { id: "recipe_summary", component: "Text", text: { "@path": "summary" } },
          {
            id: "recipe_btn",
            component: "Button",
            variant: "primary",
            child: "recipe_btn_label",
            // Each card's button sends ITS recipe's id.
            action: { event: { name: "open_recipe", context: { recipeId: { "@path": "id" } } } },
          },
          { id: "recipe_btn_label", component: "Text", text: "Show recipe" },
        ],
      },
    },
  ];
}

// The SECOND batch, sent after the model answers: DATA ONLY, no components.
// The template above already knows how to draw each recipe.
export function resultsDataMessages(recipes: Recipe[]): AgentToRendererMessage[] {
  return [
    { version: "1.0", updateDataModel: { surfaceId: RESULTS_SURFACE, path: "/recipes", value: recipes } },
    { version: "1.0", updateDataModel: { surfaceId: RESULTS_SURFACE, path: "/status", value: "" } },
  ];
}

// If the model fails: replace "Thinking…" with the error (data only again).
export function resultsErrorMessages(message: string): AgentToRendererMessage[] {
  return [
    {
      version: "1.0",
      updateDataModel: { surfaceId: RESULTS_SURFACE, path: "/status", value: `⚠️ ${message}` },
    },
  ];
}
