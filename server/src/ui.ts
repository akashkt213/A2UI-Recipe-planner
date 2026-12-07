import { basicCatalog } from "@a2ui/web_core/v1_0";
import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";
import type { RecipeDetail } from "./recipes";

const SURFACE = "recipe-card";
export type Recipe = { id: string; title: string; time: string; summary: string };

export function recipeCardMessages(recipe: Recipe): AgentToRendererMessage[] {
  return [
    {
      version: "1.0" as const,
      createSurface: { surfaceId: SURFACE, catalogId: basicCatalog.id },
    },

    // 2 ── The components. Note: no nesting! Each component has an `id`, and
    //      containers point at children by id. Exactly one must be `root`.
    //
    //      root (Card)
    //       └─ body (Column)
    //           ├─ title    (Text, bound to /recipe/title)
    //           ├─ meta     (Text, bound to /recipe/time)
    //           ├─ summary  (Text, bound to /recipe/summary)
    //           └─ open_btn (Button) ── open_label (Text)
    {
      version: "1.0" as const,
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          { id: "root", component: "Card", child: "body" },
          {
            id: "body",
            component: "Column",
            children: ["heading", "title", "meta", "summary", "open_btn"],
          },

          // A literal string. Text supports Markdown, so "###" makes a heading.
          { id: "heading", component: "Text", text: "### Today's pick" },

          // Bound values: {"@path": "/json/pointer"} reads from the data model.
          {
            id: "title",
            component: "Text",
            text: { "@path": "/recipe/title" },
          },
          {
            id: "meta",
            component: "Text",
            variant: "caption",
            text: { "@path": "/recipe/time" },
          },
          {
            id: "summary",
            component: "Text",
            text: { "@path": "/recipe/summary" },
          },

          // A Button has ONE child (its label) and an action.
          // When clicked, the renderer sends an `action` named "open_recipe" to
          // the agent. `context` values are resolved from the data model at
          // click time — so the agent receives the actual title, not the path.
          {
            id: "open_btn",
            component: "Button",
            variant: "primary",
            child: "open_label",
            action: {
              event: {
                name: "open_recipe",
                context: {
                  recipeId: { "@path": "/recipe/id" },
                  title: { "@path": "/recipe/title" },
                },
              },
            },
          },
          { id: "open_label", component: "Text", text: "Show recipe" },
        ],
      },
    },

    // 3 ── The data. Components above never contain the data themselves; they
    //      point into this JSON. Change the data → the UI updates, no new components.
    {
      version: "1.0" as const,
      updateDataModel: {
        surfaceId: SURFACE,
        path: "/",
        // The recipe comes from the caller (later: from the model).
        // `{ recipe }` is shorthand for `{ recipe: recipe }`, so the data
        // model becomes { recipe: { id, title, time, summary } } and the
        // "/recipe/..." paths above point into it.
        value: { recipe },
      },
    },
  ];
}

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
