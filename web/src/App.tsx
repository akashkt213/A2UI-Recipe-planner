import {useEffect, useState} from 'react';
import {MarkdownContext} from '@a2ui/react';
import {renderMarkdown} from '@a2ui/markdown-it';
import type {ActionPayload} from '@a2ui/web_core/v1_0';
import {processor, onAction} from './a2ui';
import {sampleMessages} from './messages';
import {Surfaces} from './Surfaces';

// STEP 1: feed the hand-written messages straight into the processor.
// (Module level, so React StrictMode's double-render doesn't feed them twice.)
processor.processMessages(sampleMessages);

export default function App() {
  // Show actions on screen so you can see exactly what would go to the agent.
  const [actions, setActions] = useState<ActionPayload[]>([]);
  useEffect(() => {
    const off = onAction(a => setActions(prev => [a, ...prev]));
    return () => {
      off();
    };
  }, []);

  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <main className="layout">
        <section>
          <h1>Recipe Planner</h1>
          <Surfaces />
        </section>

        <aside>
          <h2>Actions sent to the agent</h2>
          {actions.length === 0 && <p className="muted">Click the button on the card.</p>}
          {actions.map((a, i) => (
            <pre key={i}>{JSON.stringify({version: '1.0', action: a}, null, 2)}</pre>
          ))}
        </aside>
      </main>
    </MarkdownContext.Provider>
  );
}
