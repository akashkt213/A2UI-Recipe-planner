// STEP 1 — Hand-written A2UI v1.0 messages.
//
// This is exactly what an agent would send over the wire. In Step 2 these move
// to the Python server; for now they live here so you can edit them and watch
// the screen change.
//
// Three messages, three jobs:
//   1. createSurface     → "make a new UI region called `recipe-card`"
//   2. updateComponents  → "here is what's in it" (a FLAT list, linked by id)
//   3. updateDataModel   → "here is the data those components are bound to"

import {basicCatalog} from '@a2ui/web_core/v1_0';

const SURFACE = 'recipe-card';

export const sampleMessages = [
  // 1 ── Create the surface and pick the catalog (= the set of allowed components).
  {
    version: '1.0' as const,
    createSurface: {surfaceId: SURFACE, catalogId: basicCatalog.id},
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
    version: '1.0' as const,
    updateComponents: {
      surfaceId: SURFACE,
      components: [
        {id: 'root', component: 'Card', child: 'body'},
        {id: 'body', component: 'Column', children: ['heading', 'title', 'meta', 'summary', 'open_btn']},

        // A literal string. Text supports Markdown, so "###" makes a heading.
        {id: 'heading', component: 'Text', text: "### Today's pick"},

        // Bound values: {"@path": "/json/pointer"} reads from the data model.
        {id: 'title', component: 'Text', text: {'@path': '/recipe/title'}},
        {id: 'meta', component: 'Text', variant: 'caption', text: {'@path': '/recipe/time'}},
        {id: 'summary', component: 'Text', text: {'@path': '/recipe/summary'}},

        // A Button has ONE child (its label) and an action.
        // When clicked, the renderer sends an `action` named "open_recipe" to
        // the agent. `context` values are resolved from the data model at
        // click time — so the agent receives the actual title, not the path.
        {
          id: 'open_btn',
          component: 'Button',
          variant: 'primary',
          child: 'open_label',
          action: {
            event: {
              name: 'open_recipe',
              context: {recipeId: {'@path': '/recipe/id'}, title: {'@path': '/recipe/title'}},
            },
          },
        },
        {id: 'open_label', component: 'Text', text: 'Show recipe'},
      ],
    },
  },

  // 3 ── The data. Components above never contain the data themselves; they
  //      point into this JSON. Change the data → the UI updates, no new components.
  {
    version: '1.0' as const,
    updateDataModel: {
      surfaceId: SURFACE,
      path: '/',
      value: {
        recipe: {
          id: 'chicken-curry',
          title: 'Chicken Curry',
          time: '20 min · non-vegetarian',
          summary: 'A hearty, spiced curry using chicken.',
        },
      },
    },
  },
];
