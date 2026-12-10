import { basicCatalog } from "@a2ui/web_core/v1_0";
import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";
import type { RecipeDetail } from "./recipes";

export type Recipe = { id: string; title: string; time: string; summary: string };

// One surface PER RECIPE, so several details could be open at once and each
// has a predictable id the server can delete later (see 3.6).
export function detailSurfaceId(recipeId: string): string {
  return `recipe-detail-${recipeId}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// STEP 5.3 — The detail surface, rebuilt: skeleton now, data from the model
// later (same split as the results in 4.4), with List templates and
// two-way-bound checkboxes instead of Markdown strings.
// ─────────────────────────────────────────────────────────────────────────────

// The SKELETON, sent the moment "Show recipe" is clicked. Needs only what the
// server already knows about the dish (from the suggestion): id and title.
export function recipeDetailSkeleton(recipe: { id: string; title: string }): AgentToRendererMessage[] {
  const surfaceId = detailSurfaceId(recipe.id);

  return [
    { version: "1.0", createSurface: { surfaceId, catalogId: basicCatalog.id } },

    // Data first (the Step 4 lesson): every component has data when it renders.
    {
      version: "1.0",
      updateDataModel: {
        surfaceId,
        path: "/",
        value: {
          title: `### ${recipe.title}`,
          status: "Writing the recipe…",
          servings: "",
          ingredients: [],
          steps: [],
        },
      },
    },

    // root (Card) → body (Column)
    //   ├─ title, servings, status   (Text)
    //   ├─ ingredients_head          (Text)
    //   ├─ ingredients (List) ── repeats `ingredient` per item in /ingredients
    //   │     ingredient (CheckBox)  label ← "text", value ⇄ "have"   ← TWO-WAY
    //   ├─ steps_head                (Text)
    //   ├─ steps (List) ── repeats `step` per item in /steps
    //   │     step (Text)            ← "text"
    //   └─ close_btn (Button) ── close_label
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
              "status",
              "ingredients_head",
              "ingredients",
              "steps_head",
              "steps",
              "close_btn",
            ],
          },
          { id: "title", component: "Text", text: { "@path": "/title" } },
          { id: "servings", component: "Text", variant: "caption", text: { "@path": "/servings" } },
          { id: "status", component: "Text", variant: "caption", text: { "@path": "/status" } },

          { id: "ingredients_head", component: "Text", text: "#### Ingredients" },
          {
            id: "ingredients",
            component: "List",
            children: { path: "/ingredients", componentId: "ingredient" },
          },
          // TWO-WAY BINDING: `value` is bound to this item's "have". Ticking
          // the box WRITES true/false into the data model, in the browser —
          // no action, no request to the server. "I have this ingredient" is
          // the user's own state; the agent doesn't need to hear about it.
          {
            id: "ingredient",
            component: "CheckBox",
            label: { "@path": "text" },
            value: { "@path": "have" },
          },

          { id: "steps_head", component: "Text", text: "#### Steps" },
          {
            id: "steps",
            component: "List",
            children: { path: "/steps", componentId: "step" },
          },
          { id: "step", component: "Text", text: { "@path": "text" } },

          // Close → the server answers with deleteSurface (3.5).
          {
            id: "close_btn",
            component: "Button",
            variant: "borderless",
            child: "close_label",
            action: { event: { name: "close_recipe", context: { surfaceId } } },
          },
          { id: "close_label", component: "Text", text: "Close" },
        ],
      },
    },
  ];
}

// The SECOND batch, after the model answers: DATA ONLY. Arrays of OBJECTS,
// because each template reads fields of its item ("text", "have").
export function recipeDetailDataMessages(detail: RecipeDetail): AgentToRendererMessage[] {
  const surfaceId = detailSurfaceId(detail.id);
  const set = (path: string, value: unknown): AgentToRendererMessage => ({
    version: "1.0",
    updateDataModel: { surfaceId, path, value },
  });

  return [
    set("/servings", `Serves ${detail.servings}`),
    set(
      "/ingredients",
      detail.ingredients.map((text) => ({ text, have: false })), // all unticked
    ),
    set(
      "/steps",
      detail.steps.map((step, i) => ({ text: `**${i + 1}.** ${step}` })), // numbered in bold
    ),
    set("/status", ""),
  ];
}

// If the model fails: show the error in the detail's status line.
export function recipeDetailErrorMessages(recipeId: string, message: string): AgentToRendererMessage[] {
  return [
    {
      version: "1.0",
      updateDataModel: { surfaceId: detailSurfaceId(recipeId), path: "/status", value: `⚠️ ${message}` },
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

// STEP 6.5 — Any status text on the results surface (data only).
export function resultsStatusMessages(text: string): AgentToRendererMessage[] {
  return [{ version: "1.0", updateDataModel: { surfaceId: RESULTS_SURFACE, path: "/status", value: text } }];
}
