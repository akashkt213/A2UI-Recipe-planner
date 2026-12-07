import { basicCatalog } from "@a2ui/web_core/v1_0";
import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";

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
