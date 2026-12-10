// Watch the model design a layout, in the terminal (Step 6.2).
//
//   npx tsx scripts/try-layout.ts "compact: title and time in a Row, summary below"
//
// The FIRST run after the model loads reads the ~3.3k-token prompt: ~3 min
// on CPU. Runs after that reuse Ollama's cached prompt and start in seconds.

import { designLayout, LayoutError } from "../src/llm";

const request = process.argv[2] ?? "simple cards, one per recipe";
console.log(`Asking the model for: "${request}" …`);

const t0 = Date.now();
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;

try {
  const result = await designLayout(request);
  console.log(`\n✅ VALID on attempt ${result.attempts} after ${secs()}`);
  for (const e of result.errors) console.log(`   (rejected before: ${e.slice(0, 120)}…)`);
  console.log(JSON.stringify(result.messages, null, 2));
} catch (err) {
  if (err instanceof LayoutError) {
    console.log(`\n❌ No valid layout after ${secs()} — the app would keep the server's layout.`);
    err.errors.forEach((e, i) => console.log(`   attempt ${i + 1}: ${e.slice(0, 200)}`));
  } else {
    throw err;
  }
}
