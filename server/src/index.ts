import { Hono, type Context } from "hono";
import { serve } from "@hono/node-server";
import { streamSSE, type SSEStreamingApi } from "hono/streaming";
import { validatePayload } from "@a2ui/agent";
import {
  basicCatalog,
  RendererToAgentMessageSchema,
  type AgentToRendererMessage,
} from "@a2ui/web_core/v1_0";
import {
  recipeDetailSkeleton,
  recipeDetailDataMessages,
  recipeDetailErrorMessages,
  detailSurfaceId,
  resultsMessages,
  resultsDataMessages,
  resultsErrorMessages,
  RESULTS_SURFACE,
  type Recipe,
} from "./ui";
import {
  cacheRecipe,
  findRecipe,
  findSuggestion,
  rememberSuggestions,
  type RecipeDetail,
} from "./recipes";
import { recipeDetails, suggestRecipes } from "./llm";

// 5.4 — Details being written right now, by recipe id. If "Show recipe" is
// clicked again while the model is still writing, the second request waits
// for the SAME model call instead of starting another 15–40 s one.
const inFlight = new Map<string, Promise<RecipeDetail>>();

function getRecipeDetails(recipe: Recipe): Promise<RecipeDetail> {
  const cached = findRecipe(recipe.id);
  if (cached) return Promise.resolve(cached); // written before → instant

  let pending = inFlight.get(recipe.id);
  if (!pending) {
    pending = recipeDetails(recipe)
      .then((detail) => {
        cacheRecipe(detail);
        return detail;
      })
      .finally(() => inFlight.delete(recipe.id));
    inFlight.set(recipe.id, pending);
  }
  return pending;
}

// ── Helpers: every reply goes through these ────────────────────────────────

// 4.5 — Validate a batch, then write it to an OPEN stream, one SSE frame per
// message. Takes the stream (not the request), so one response can send
// several batches with slow work in between. Returns false if the batch was
// invalid (an error frame was sent instead).
async function sendValidated(
  stream: SSEStreamingApi,
  messages: AgentToRendererMessage[],
): Promise<boolean> {
  // 2.4 — Check the whole batch the way a renderer would, BEFORE sending
  // anything. Unknown component, missing root, dangling child id → throws.
  try {
    validatePayload([basicCatalog], messages);
  } catch (err) {
    console.error("invalid A2UI:", err);
    await stream.writeSSE({ event: "error", data: JSON.stringify({ message: String(err) }) });
    return false;
  }
  for (const message of messages) {
    await stream.writeSSE({ data: JSON.stringify(message) });
  }
  return true;
}

// A whole response that is just one validated batch.
function replyWithMessages(c: Context, messages: AgentToRendererMessage[]) {
  return streamSSE(c, async (stream) => {
    await sendValidated(stream, messages);
  });
}

// A stream with a single `event: error` frame (the client logs it).
function replyWithError(c: Context, message: string) {
  console.warn(message);
  return streamSSE(c, async (stream) => {
    await stream.writeSSE({ event: "error", data: JSON.stringify({ message }) });
  });
}

// ── The endpoint ───────────────────────────────────────────────────────────

const app = new Hono();

app.get("/api/health", (c) => c.json({ ok: true }));

app.post("/api/agent", async (c) => {
  // The body is one of two shapes (a missing or broken body becomes {}):
  //   { prompt: "quick dinner" }                       ← text from the user
  //   { message: { version: "1.0", action: {...} } }   ← a click in the UI
  const body = await c.req.json().catch(() => ({}));
  console.log("request:", body);

  // ── 3.2 — A message from the renderer (e.g. a button click) ──────────────
  if (body && typeof body === "object" && "message" in body) {
    // Never trust the browser's JSON: check it against the official v1.0
    // schema. safeParse doesn't throw; it returns {success, data | error}.
    const parsed = RendererToAgentMessageSchema.safeParse(body.message);
    if (!parsed.success) {
      console.warn("invalid renderer message:", parsed.error.issues);
      return c.json({ error: "invalid A2UI message", issues: parsed.error.issues }, 400);
    }
    const msg = parsed.data;

    // The schema covers every renderer → agent message type (action, error,
    // function calls…). We only handle actions here.
    if (!("action" in msg)) {
      console.log("other renderer message (ignored):", msg);
      return streamSSE(c, async () => {});
    }

    const { name, surfaceId, sourceComponentId, context } = msg.action;
    // `context` holds real values (the renderer resolved the @path bindings).
    console.log(`action "${name}" from ${surfaceId}/${sourceComponentId}:`, context);

    // ── 3.5 — Route by action name ─────────────────────────────────────────
    switch (name) {
      case "open_recipe": {
        // Which dish is it? The suggestion from Step 4 knows its title and
        // summary — that's what the model needs to write the recipe.
        const recipe = findSuggestion(context.recipeId);
        if (!recipe) return replyWithError(c, `Unknown recipe: ${String(context.recipeId)}`);

        // 5.4 — Same shape as the prompt route: skeleton now, model, then data.
        return streamSSE(c, async (stream) => {
          // 1. Skeleton, immediately ("Writing the recipe…"). deleteSurface
          //    first (3.6), so reopening a recipe replaces its panel.
          const ok = await sendValidated(stream, [
            { version: "1.0", deleteSurface: { surfaceId: detailSurfaceId(recipe.id) } },
            ...recipeDetailSkeleton(recipe),
          ]);
          if (!ok) return;

          // 2. The details: from the cache (instant), or the model (15–40 s).
          try {
            const t0 = Date.now();
            const detail = await getRecipeDetails(recipe);
            console.log(`details for "${recipe.title}" in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

            // 3. DATA ONLY — the List templates draw the ingredients and steps.
            await sendValidated(stream, recipeDetailDataMessages(detail));
          } catch (err) {
            console.error("model failed:", err);
            const message = err instanceof Error ? err.message : String(err);
            await sendValidated(stream, recipeDetailErrorMessages(recipe.id, message));
          }
        });
      }

      case "close_recipe": {
        // The Close button put its own surface id in the context. Only allow
        // closing detail surfaces — the browser must not be able to make the
        // server delete just anything.
        const target = context.surfaceId;
        if (typeof target !== "string" || !target.startsWith("recipe-detail-")) {
          return replyWithError(c, `Cannot close surface: ${String(target)}`);
        }
        // One message removes the surface, its components and its data.
        return replyWithMessages(c, [{ version: "1.0", deleteSurface: { surfaceId: target } }]);
      }

      default:
        return replyWithError(c, `Unknown action: ${name}`);
    }
  }

  // ── 4.5 — A prompt → skeleton now, model, then data ──────────────────────
  const query =
    body && typeof body === "object" && "prompt" in body && typeof body.prompt === "string"
      ? body.prompt.trim()
      : "";
  if (!query) return replyWithError(c, "Type what you'd like to cook.");

  return streamSSE(c, async (stream) => {
    // 1. The skeleton, immediately: the user sees "Thinking…" while the
    //    model works. deleteSurface first, so a new prompt replaces the old
    //    results (same trick as 3.6).
    const ok = await sendValidated(stream, [
      { version: "1.0", deleteSurface: { surfaceId: RESULTS_SURFACE } },
      ...resultsMessages(query),
    ]);
    if (!ok) return;

    // 2. The slow part (~10–15 s on CPU). The stream stays open meanwhile.
    try {
      const t0 = Date.now();
      const recipes = await suggestRecipes(query);
      console.log(`model: ${recipes.length} recipes in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      rememberSuggestions(recipes);

      // 3. DATA ONLY — the List template draws one card per recipe.
      await sendValidated(stream, resultsDataMessages(recipes));
    } catch (err) {
      // Don't leave "Thinking…" up forever: show the error in the status line.
      console.error("model failed:", err);
      const message = err instanceof Error ? err.message : String(err);
      await sendValidated(stream, resultsErrorMessages(message));
    }
  });
});

serve({ fetch: app.fetch, port: 8000 }, (info) =>
  console.log(`listening on http://localhost:${info.port}`),
);
