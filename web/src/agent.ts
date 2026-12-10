// Talking to the agent: POST a request, read the SSE stream, and feed each
// A2UI message to the processor as soon as it arrives.
//
// Why not EventSource? It only does GET, and we need to POST a body.
// So we read `res.body` ourselves. An SSE stream is plain text:
//
//   data: {"version":"1.0","createSurface":{...}}\n
//   \n
//   event: error\n
//   data: {"message":"..."}\n
//   \n
//
// Frames are separated by a blank line ("\n\n"). Each line is "field: value".

import {processor} from './a2ui';

// 6.6 — Sent by the server after a "model layout" request:
//   {layout: "model", attempts: 2, errors: [...]}  → the model's layout is shown
//   {layout: "server", errors: [...]}              → it failed; server layout kept
export type LayoutEvent = {layout: 'model' | 'server'; attempts?: number; errors: string[]};

type LayoutListener = (event: LayoutEvent) => void;
const layoutListeners = new Set<LayoutListener>();
export function onLayout(listener: LayoutListener) {
  layoutListeners.add(listener);
  return () => layoutListeners.delete(listener);
}

export async function sendToAgent(body: unknown): Promise<void> {
  // Relative URL → goes through the Vite proxy to http://127.0.0.1:8000 (no CORS).
  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) throw new Error(`agent returned ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, {stream: true});

    // A network chunk can hold several frames, or half of one. Handle every
    // complete frame; keep the incomplete tail in `buffer` for next time.
    let end: number;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      handleFrame(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
    }
  }
}

function handleFrame(frame: string) {
  let event = 'message';
  const data: string[] = [];
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (data.length === 0) return;
  const payload = JSON.parse(data.join('\n'));

  if (event === 'error') {
    console.error('agent error:', payload.message);
    return;
  }

  // 6.5/6.6 — Who designed the results layout. Not A2UI: app info for the
  // side panel, delivered to whoever subscribed with onLayout().
  if (event === 'layout') {
    console.info('layout:', payload);
    layoutListeners.forEach(l => l(payload as LayoutEvent));
    return;
  }

  // Only default ("message") frames are A2UI. Never feed an unknown event
  // type to the processor — it isn't an A2UI message.
  if (event !== 'message') {
    console.warn(`ignoring unknown SSE event "${event}":`, payload);
    return;
  }

  console.log('A2UI message:', payload);
  // One message at a time, so the surface builds up as the stream arrives.
  processor.processMessages([payload]);
}
