import {useEffect, useState, type SubmitEvent} from 'react';
import {MarkdownContext} from '@a2ui/react';
import {renderMarkdown} from '@a2ui/markdown-it';
import type {ActionPayload} from '@a2ui/web_core/v1_0';
import {onAction} from './a2ui';
import {sendToAgent} from './agent';
import {Surfaces} from './Surfaces';

export default function App() {
  // 4.6 — The prompt box. Nothing is requested on load any more: the user
  // asks, and the agent answers with UI.
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault(); // a <form> would otherwise reload the page
    const text = prompt.trim();
    if (!text || busy) return;
    setBusy(true);
    sendToAgent({prompt: text})
      .catch(err => console.error('request failed:', err))
      .finally(() => setBusy(false)); // stream finished (or failed) → enable again
  }

  // Show actions on screen so you can see exactly what would go to the agent.
  const [actions, setActions] = useState<ActionPayload[]>([]);
  useEffect(() => {
    const off = onAction(a => {
      setActions(prev => [a, ...prev])
      sendToAgent({message:{version:'1.0',action:a}}).catch((err)=>console.log("Error:",err))
    });
    return () => {
      off();
    };
  }, []);

  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <main className="layout">
        <section>
          <h1>Recipe Planner</h1>
          <form className="prompt" onSubmit={submit}>
            <input
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="e.g. quick vegetarian dinner with spinach"
              aria-label="What would you like to cook?"
            />
            <button type="submit" disabled={busy || !prompt.trim()}>
              {busy ? 'Thinking…' : 'Suggest'}
            </button>
          </form>
          <Surfaces />
        </section>

        <aside>
          <h2>Actions sent to the agent</h2>
          {actions.length === 0 && <p className="muted">Click a button on a card.</p>}
          {actions.map((a, i) => (
            <pre key={i}>{JSON.stringify({version: '1.0', action: a}, null, 2)}</pre>
          ))}
        </aside>
      </main>
    </MarkdownContext.Provider>
  );
}
