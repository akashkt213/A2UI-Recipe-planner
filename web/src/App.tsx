import {useEffect, useState, type SubmitEvent} from 'react';
import {MarkdownContext} from '@a2ui/react';
import {renderMarkdown} from '@a2ui/markdown-it';
import type {ActionPayload} from '@a2ui/web_core/v1_0';
import {onAction} from './a2ui';
import {onLayout, sendToAgent, type LayoutEvent} from './agent';
import {Surfaces} from './Surfaces';

type LayoutMode = 'server' | 'model';

export default function App() {
  // 4.6 — The prompt box. Nothing is requested on load any more: the user
  // asks, and the agent answers with UI.
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);

  // 6.6 — Who designs the results layout: the server (fast, always valid) or
  // the model (slow, may fail → the server layout stays).
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('server');
  const [layoutRequest, setLayoutRequest] = useState('');
  const [layoutEvents, setLayoutEvents] = useState<LayoutEvent[]>([]);

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault(); // a <form> would otherwise reload the page
    const text = prompt.trim();
    if (!text || busy) return;
    setBusy(true);
    sendToAgent(
      layoutMode === 'model'
        ? {prompt: text, layout: 'model', layoutRequest: layoutRequest.trim() || undefined}
        : {prompt: text},
    )
      .catch(err => console.error('request failed:', err))
      .finally(() => setBusy(false)); // stream finished (or failed) → enable again
  }

  // Show actions on screen so you can see exactly what would go to the agent.
  const [actions, setActions] = useState<ActionPayload[]>([]);
  useEffect(() => {
    const offAction = onAction(a => {
      setActions(prev => [a, ...prev]);
      sendToAgent({message: {version: '1.0', action: a}}).catch(err => console.log('Error:', err));
    });
    const offLayout = onLayout(ev => setLayoutEvents(prev => [ev, ...prev]));
    return () => {
      offAction();
      offLayout();
    };
  }, []);

  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <main className="layout">
        <section>
          <h1>Recipe Planner</h1>
          <form className="prompt" onSubmit={submit}>
            <div className="prompt-row">
              <input
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                placeholder="e.g. quick vegetarian dinner with spinach"
                aria-label="What would you like to cook?"
              />
              <button type="submit" disabled={busy || !prompt.trim()}>
                {busy ? 'Working…' : 'Suggest'}
              </button>
            </div>

            <fieldset className="layout-options" disabled={busy}>
              <legend>Layout by</legend>
              <label>
                <input
                  type="radio"
                  name="layout"
                  checked={layoutMode === 'server'}
                  onChange={() => setLayoutMode('server')}
                />
                Server <span className="muted">(instant)</span>
              </label>
              <label>
                <input
                  type="radio"
                  name="layout"
                  checked={layoutMode === 'model'}
                  onChange={() => setLayoutMode('model')}
                />
                Model <span className="muted">(+1–3 min, may fail)</span>
              </label>
              {layoutMode === 'model' && (
                <input
                  className="layout-request"
                  value={layoutRequest}
                  onChange={e => setLayoutRequest(e.target.value)}
                  placeholder="describe it, e.g. compact: title and time in a Row"
                  aria-label="Describe the layout"
                />
              )}
            </fieldset>
          </form>
          <Surfaces />
        </section>

        <aside>
          <h2>Layout</h2>
          {layoutEvents.length === 0 && (
            <p className="muted">Choose “Model” and suggest, to see who designed the screen.</p>
          )}
          {layoutEvents.slice(0, 3).map((ev, i) => (
            <div key={i} className={`layout-event ${ev.layout}`}>
              {ev.layout === 'model' ? (
                <strong>✅ Designed by the model (attempt {ev.attempts})</strong>
              ) : (
                <strong>⚠️ Model layout rejected — server layout kept</strong>
              )}
              {ev.errors.length > 0 && (
                <details>
                  <summary>{ev.errors.length} validator error(s)</summary>
                  <ol>
                    {ev.errors.map((err, j) => (
                      <li key={j}>{err}</li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          ))}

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
