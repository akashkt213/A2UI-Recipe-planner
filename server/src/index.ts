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
  recipeDetailMessages,
  detailSurfaceId,
  resultsMessages,
  resultsDataMessages,
  resultsErrorMessages,
  RESULTS_SURFACE,
} from "./ui";
import { findRecipe, findSuggestion, rememberSuggestions } from "./recipes";
import { suggestRecipes } from "./llm";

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
        // 3.3 — Look up the recipe the button was about.
        const detail = findRecipe(context.recipeId);
        if (!detail) {
          // A recipe the model suggested: we know WHICH dish it is, but have
          // no details for it yet — Step 5 will ask the model for them.
          const suggestion = findSuggestion(context.recipeId);
          return replyWithError(
            c,
            suggestion
              ? `No details for "${suggestion.title}" yet (Step 5).`
              : `Unknown recipe: ${String(context.recipeId)}`,
          );
        }

        // 3.6 — A surface id can only be created once until it's deleted, so
        // clicking "Show recipe" twice used to fail with "already exists".
        // Fix: delete first, then create, in the SAME batch. Deleting a
        // surface that doesn't exist is a harmless no-op, so this is safe on
        // the first click too. Result: each recipe opens at most once, and
        // reopening refreshes it.
        return replyWithMessages(c, [
          { version: "1.0", deleteSurface: { surfaceId: detailSurfaceId(detail.id) } },
          ...recipeDetailMessages(detail), // 3.4 — the detail surface itself
        ]);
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
