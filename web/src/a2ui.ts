// The A2UI client runtime: one MessageProcessor for the whole app.
//
// The processor is the "browser half" of A2UI:
//   - it receives agent messages (createSurface, updateComponents, ...)
//   - it keeps each surface's components + data model
//   - when the user clicks something with an action, it calls `onAction`
//     with a ready-made payload to send back to the agent.

import {
  MessageProcessor,
  basicCatalog,
  injectBasicCatalogStyles,
  type ActionPayload,
} from '@a2ui/web_core/v1_0';
import type {ReactCatalogComponent} from '@a2ui/react';

// Default look for the basic catalog (themable via --a2ui-* CSS variables).
injectBasicCatalogStyles();

// Anyone can subscribe to actions. Step 1: the UI logs them.
// Step 3: we'll POST them to the server instead.
type Listener = (action: ActionPayload) => void;
const listeners = new Set<Listener>();
export function onAction(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const processor = new MessageProcessor<ReactCatalogComponent>(
  [basicCatalog], // the components this client knows how to draw
  action => listeners.forEach(l => l(action)),
);
