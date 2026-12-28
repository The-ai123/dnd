import { useEffect, useRef, useState } from 'react';
import { libraryCategories, type LibraryAction, type LibraryView, type LibraryPreview } from '../../../packages/contracts/src/library';
const choiceKey = (id: string, field: string) => JSON.stringify([id, field]);
export function Library() {
  const [view, setView] = useState<LibraryView>();
  const [category, setCategory] = useState<string>(libraryCategories[0]);
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<LibraryPreview | null>(null);
  const [decisions, setDecisions] = useState<Record<string, 'local' | 'incoming'>>({});
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const commandId = useRef(crypto.randomUUID());
  const retry = useRef<LibraryAction | undefined>(undefined);
  async function run(action: LibraryAction) {
    setBusy(true); setError(''); retry.current = action;
    try { const next = await window.storyteller.library(action); setView(next); setPreview(next.preview); retry.current = undefined;
      if (next.preview) { setDecisions({}); commandId.current = crypto.randomUUID(); } }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  useEffect(() => { void run({ operation: 'list' }); }, []);
  useEffect(() => { const guard = (e: BeforeUnloadEvent) => { if (busy && retry.current?.operation === 'apply') { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard); }, [busy]);
  const entries = view?.entries.filter(d => d.category === category && d.name.toLowerCase().includes(query.toLowerCase())) ?? [];
  return <section aria-busy={busy}><h1>Library</h1><p>Global definitions and independent campaign copies. Updates require review and leave generated creatures, encounters and history unchanged.</p>
    <nav aria-label="Library categories">{libraryCategories.map(c => <button key={c} disabled={busy} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}</nav>
    <label>Search definitions<input value={query} onChange={e => setQuery(e.target.value)} /></label>
    {error && <div role="alert">Not saved · {error}<button disabled={busy} onClick={() => retry.current && void run(retry.current)}>Retry</button><button disabled={busy} onClick={() => void run({ operation: 'list' })}>Reload</button></div>}
    {!view ? <p role="status">Loading library…</p> : !entries.length ? <p>{query ? 'No matching definitions. Clear the search to see this category.' : 'No definitions in this category yet.'}</p> : <table><thead><tr><th>Name</th><th>Source version</th><th>Campaign copy</th><th>Actions</th></tr></thead><tbody>{entries.map(d => <tr key={d.id}><td>{d.name}</td><td>{d.builtin ? 'Built-in' : 'Custom'} · {d.revision}</td><td>{d.updateAvailable ? 'Update Available' : d.copied ? 'Copied' : 'Not copied'}{!d.sourceAvailable && ' · Global source unavailable'}</td><td>{!d.copied && <button disabled={busy || !d.sourceAvailable} onClick={() => void run({ operation: 'preview', kind: 'copy', source: { id: d.id, revision: d.revision } })}>Copy to Campaign</button>}{d.updateAvailable && <button disabled={busy} onClick={() => void run({ operation: 'preview', kind: 'update', source: { id: d.id, revision: d.revision } })}>Preview Update</button>}{d.copied && <button disabled={busy} onClick={() => void run({ operation: 'preview', kind: 'publish', source: { id: d.id, revision: d.campaignRevision! } })}>Publish Back</button>}</td></tr>)}</tbody></table>}
    {preview && <section aria-label="Library change preview"><h2>{preview.kind === 'publish' ? 'Publish new global version' : preview.kind === 'copy' ? 'Copy to Campaign' : 'Apply Update'} · {preview.name}</h2>
      <p>Destination: {preview.kind === 'publish' ? 'Global Library' : 'Current campaign'}. {preview.dependencies.length} pinned definitions; {preview.assets.length} original assets.</p>
      {preview.blockers.map((b,i) => <p role="alert" key={i}>{b}</p>)}
      <details><summary>Included dependencies and assets</summary>{preview.dependencies.map(d => <p key={JSON.stringify(d)}>{d.id} · {d.revision}</p>)}{preview.assets.map(a => <p key={a}>{a}</p>)}</details>
      {preview.changes.map(c => <div key={choiceKey(c.id,c.field)}><strong>{c.id} {c.field}</strong>{c.localOnly && <p>Local edit retained</p>}<details><summary>Compare fields</summary><p>Previous source</p><pre>{JSON.stringify(c.before, null, 2)}</pre><p>Campaign value</p><pre>{JSON.stringify(c.local, null, 2)}</pre><p>Incoming value</p><pre>{JSON.stringify(c.incoming, null, 2)}</pre></details>{c.conflict && <label>Resolve local conflict<select disabled={busy} value={decisions[choiceKey(c.id,c.field)] ?? ''} onChange={e => setDecisions({ ...decisions, [choiceKey(c.id,c.field)]: e.target.value as 'local' | 'incoming' })}><option value="" disabled>Choose for this field</option><option value="local">Keep Local</option><option value="incoming">Use Incoming</option></select></label>}</div>)}
      <button disabled={busy || !!preview.blockers.length || preview.changes.some(c => c.conflict && !decisions[choiceKey(c.id,c.field)])} onClick={() => void run({ operation: 'apply', token: preview.token, commandId: commandId.current, decisions })}>{preview.kind === 'publish' ? 'Publish New Version' : preview.kind === 'copy' ? 'Copy to Campaign' : 'Apply Update'}</button>
      <button disabled={busy} onClick={() => { setPreview(null); setError(''); retry.current = undefined; }}>Keep Current</button>
    </section>}
    <p role="status">{busy ? 'Saving…' : error ? 'Not saved' : 'Saved'} · Offline</p>
  </section>;
}
