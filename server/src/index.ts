import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { streamSSE } from "hono/streaming";
import { validatePayload } from "@a2ui/agent";
import { basicCatalog } from "@a2ui/web_core/v1_0";
import { recipeCardMessages, type Recipe } from "./ui";

// STEP 2: a fixed recipe. In Step 4 the model will produce this.
const sampleRecipe: Recipe = {
  id: "chicken-curry",
  title: "Chicken Curry",
  time: "20 min · non-vegetarian",
  summary: "A hearty, spiced curry using chicken.",
};

const app = new Hono();

app.get("/api/health", (c) => c.json({ ok: true }));

app.post("/api/agent", async (c) => {
  // { prompt: string } for now. A missing or broken body becomes {} instead of a crash.
  const body = await c.req.json().catch(() => ({}));
  console.log("request:", body);

  return streamSSE(c, async (stream) => {
    const messages = recipeCardMessages(sampleRecipe);

    // 2.4 — Check the whole batch the way a renderer would, BEFORE sending
    // anything. Unknown component, missing root, dangling child id → throws.
    try {
      validatePayload([basicCatalog], messages);
    } catch (err) {
      console.error("invalid A2UI:", err);
      await stream.writeSSE({
        event: "error",
        data: JSON.stringify({ message: String(err) }),
      });
      return;
    }

    // 2.5 — One SSE frame per A2UI message. The pause makes the streaming
    // visible: the surface is created, then filled, then gets its data.
    for (const message of messages) {
      await stream.writeSSE({ data: JSON.stringify(message) });
      await stream.sleep(500);
    }
  });
});

serve({ fetch: app.fetch, port: 8000 }, (info) =>
  console.log(`listening on http://localhost:${info.port}`),
);
