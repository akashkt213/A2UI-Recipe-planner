// STEP 6.1 — Setting up the A2UI agent SDK so the MODEL can write layouts.
//
// Until now the server wrote every component and the model only supplied
// data. Here the model writes the components itself, in "A2UI Express" (a
// compact notation the SDK compiles into normal A2UI JSON messages).
//
// Measured on this machine (CPU only, qwen3:4b-instruct):
//   - full basic catalog + Express → ~5.8k-token prompt; pruned → ~3.3k
//   - first read of the prompt: ~165–210 s; afterwards ~2–4 s, because
//     Ollama reuses a prompt that starts the same way. So SYSTEM below must
//     stay byte-for-byte identical between requests: anything that varies
//     goes in the USER message.

import {
  A2uiGenerator,
  CatalogConfig,
  ComponentPruningTransformer,
  ExpressFormatFactory,
  FunctionPruningTransformer,
  validatePayload,
} from "@a2ui/agent";
import { basicCatalog, type AgentToRendererMessage } from "@a2ui/web_core/v1_0";

export const LAYOUT_SURFACE = "results";

// Only the components a results screen needs. Fewer components → shorter
// prompt → faster on CPU, and fewer ways for a small model to go wrong.
const ALLOWED_COMPONENTS = ["Column", "Row", "Card", "Text", "List", "Button", "Divider"];

const catalog = new CatalogConfig(basicCatalog, [
  new ComponentPruningTransformer(ALLOWED_COMPONENTS),
  new FunctionPruningTransformer([]), // no catalog functions at all
]);

// Small models copy examples far better than they follow rules. The SDK's
// default examples are JSON (not Express) and showed nothing about templates
// with relative paths, so we give ONE valid Express example instead — from a
// different domain (books), so the model adapts it rather than copying it.
const EXAMPLE = `<a2ui>
surface("books")
heading = Text("### Books for you")
bookTitle = Text($name)
bookAuthor = Text($author, variant="caption")
openLabel = Text("Open")
openBtn = Button(child=openLabel, variant="primary", action=Event("open_book", {bookId: $id}))
bookBody = Column([bookTitle, bookAuthor, openBtn])
bookCard = Card(child=bookBody)
bookList = List(_template($/books, bookCard))
root = Column([heading, bookList])
</a2ui>`;

const generator = new A2uiGenerator(
  [catalog],
  { "Books list (template over $/books)": EXAMPLE },
  new ExpressFormatFactory(),
);

// The renderer's capabilities: which protocol version and catalogs it
// supports. Our React client uses exactly the basic catalog, v1.0.
// The processor writes the prompt snippet and parses/validates replies.
export const layoutProcessor = generator.createProcessor({
  "1.0": { supportedCatalogIds: [basicCatalog.id] },
});

// The fixed system prompt: our task description + the SDK's snippet (grammar
// rules, component signatures, the example). Keep it identical between
// requests so Ollama's prompt cache works.
export const LAYOUT_SYSTEM = `You design the screen of a recipe app.

The data model of surface "${LAYOUT_SURFACE}" already contains:
  $/recipes  (array)  each item has: id, title, time, summary
Write ONE A2UI Express block that draws surface "${LAYOUT_SURFACE}", following the example's style:
- start with surface("${LAYOUT_SURFACE}")
- one variable per component, then build bigger components from smaller ones
- inside the template use RELATIVE paths: $title, $time, $summary, $id
- never use + ; never write recipe text yourself, always bind to the data
- each recipe has a Button labelled "Show recipe" with action Event("open_recipe", {recipeId: $id})
- reply with only the <a2ui> block

${layoutProcessor.promptSnippet}`;

// ─────────────────────────────────────────────────────────────────────────────
// STEP 6.3 — Don't trust the model's output, even after it validated.
// ─────────────────────────────────────────────────────────────────────────────
//
// "Valid" only means a renderer would accept it. The server still decides:
//   - WHICH surface it goes to   → always LAYOUT_SURFACE, whatever the model said
//   - WHAT data it shows         → the server's real data; any data the model
//                                  wrote (it could invent recipes) is dropped
//   - WHAT the buttons can do    → only actions the server actually routes

const ALLOWED_ACTIONS = new Set(["open_recipe"]);

type Component = Record<string, unknown> & { id: string; component: string };

// Every action inside a component must be an event the server knows.
function checkActions(components: Component[]): void {
  for (const c of components) {
    const action = c.action as { event?: { name?: unknown }; functionCall?: unknown } | undefined;
    if (!action) continue;
    if (action.functionCall) throw new Error(`Component '${c.id}' calls a function; not allowed.`);
    const name = action.event?.name;
    if (typeof name !== "string" || !ALLOWED_ACTIONS.has(name)) {
      throw new Error(`Component '${c.id}' uses action '${String(name)}'; only ${[...ALLOWED_ACTIONS].join(", ")} allowed.`);
    }
  }
}

// Take ONLY the components from the model's messages and rebuild the batch
// ourselves: our surface id, our data (sent first, as always), its components.
export function adoptModelLayout(
  modelMessages: AgentToRendererMessage[],
  data: Record<string, unknown>,
): AgentToRendererMessage[] {
  const components: Component[] = [];
  for (const m of modelMessages) {
    if ("createSurface" in m) components.push(...((m.createSurface.components ?? []) as Component[]));
    if ("updateComponents" in m) components.push(...(m.updateComponents.components as Component[]));
    // createSurface.dataModel / updateDataModel / deleteSurface: ignored on purpose
  }
  if (!components.some((c) => c.id === "root")) throw new Error("The model's layout has no root.");
  checkActions(components);

  const surfaceId = LAYOUT_SURFACE;
  const messages: AgentToRendererMessage[] = [
    { version: "1.0", deleteSurface: { surfaceId } }, // replace the server layout
    { version: "1.0", createSurface: { surfaceId, catalogId: basicCatalog.id } },
    { version: "1.0", updateDataModel: { surfaceId, path: "/", value: data } },
    { version: "1.0", updateComponents: { surfaceId, components } },
  ];
  // Fail HERE (before anything is sent) if the rebuilt batch isn't valid.
  validatePayload([basicCatalog], messages);
  return messages;
}
