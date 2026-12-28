import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { homeTools, tabKey, type WorkspaceView, type WorkspaceAction, type WorkspaceTab, type StorytellerBridge, type PrivateSnapshot } from '@dnd/contracts';
import '../styles.css';
import { Library } from './library';
import type { LibraryBridge } from '../../../packages/contracts/src/library';
import './workspace.css';
declare global { interface Window { storyteller: StorytellerBridge & LibraryBridge } }
function App() {
  const [view, setView] = useState<WorkspaceView>();
  const [snapshot, setSnapshot] = useState<PrivateSnapshot>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState<'world' | 'campaign' | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [imagePath, setImagePath] = useState('');
  const [folder, setFolder] = useState('');
  const pending = useRef<WorkspaceAction | null>(null);
  const campaignIdentity = useRef({ campaignId: crypto.randomUUID(), commandId: crypto.randomUUID(), worldInstanceId: crypto.randomUUID() });
  async function run(action: WorkspaceAction) {
    setBusy(true); setError(''); pending.current = action;
    try { setView(await window.storyteller.workspace(action)); pending.current = null; if (action.operation === 'create-world' || action.operation === 'create-campaign') setCreating(null); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { void run({ operation: 'load' }); void window.storyteller.snapshot().then(setSnapshot).catch(e => setError(String(e))); }, []);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => { if (busy || (creating && (name || description || folder || imagePath))) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard);
  }, [busy, creating, name, description, folder, imagePath]);
  const active = view?.active;
  const world = view?.worlds.find(w => w.worldInstanceId === active?.worldInstanceId);
  const campaign = view?.campaigns.find(c => c.id === active?.campaignId);
  function open(tab: WorkspaceTab) { if (active?.campaignId) void run({ operation: 'open-tab', ...active, campaignId: active.campaignId, tab }); }
  function close(key: string) { if (active?.campaignId) void run({ operation: 'close-tab', ...active, campaignId: active.campaignId, key }); }
  function startCreate(type: 'world' | 'campaign') { setCreating(type); setName(''); setDescription(''); setFolder(''); setImagePath(''); campaignIdentity.current = { campaignId: crypto.randomUUID(), commandId: crypto.randomUUID(), worldInstanceId: crypto.randomUUID() }; }
  async function pick(operation: 'open-folder' | 'locate', worldInstanceId?: string) {
    try { const chosen = await window.storyteller.chooseFolder(); if (chosen) await run(operation === 'locate' && worldInstanceId ? { operation, worldInstanceId, folder: chosen } : { operation: 'open-folder', folder: chosen }); } catch(e) { setError(String(e)); }
  }
  const filteredWorlds = view?.worlds.filter(w => [w.name, ...w.campaigns.map(c => c.name)].some(n => n.toLowerCase().includes(query.toLowerCase()))) ?? [];
  const current = view?.layout.tabs.find(t => tabKey(t) === view.layout.focus);
  const record = view?.records.find(r => r.key === view.layout.focus);
  return <main className="workspace shell" aria-busy={busy}>
    <header className="topbar"><strong>Storyteller</strong><button disabled={busy || !!creating} onClick={() => { setCreating(null); void run({ operation: 'choose' }); }}>{world ? world.name : 'World chooser'}</button>
      {world && <select aria-label="Campaign" disabled={busy || !!creating} value={active?.campaignId ?? ''} onChange={e => { if (e.target.value) void run({ operation: 'open-campaign', worldInstanceId: world.worldInstanceId, campaignId: e.target.value }); }}><option value="">Choose campaign</option>{view?.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      {world && <button disabled={busy || !!creating} onClick={() => startCreate('campaign')}>New Campaign</button>}
      {campaign && <button disabled={busy || !!creating} onClick={() => open({ type: 'tool', tool: 'World Manager' })}>World Manager</button>}
      <button onClick={() => void window.storyteller.openPlayer().catch(e => setError(String(e)))}>Open player display</button>
    </header>
    {error && <div role="alert">Not saved · {error} <button disabled={busy} onClick={() => pending.current && void run(pending.current)}>Retry</button><button onClick={() => void navigator.clipboard.writeText([name, description, folder].join('\n'))}>Copy unsaved text</button></div>}
    {creating ? <section><h1>New {creating === 'world' ? 'World' : 'Campaign'}</h1><form onSubmit={e => { e.preventDefault(); if (creating === 'world') void run({ operation: 'create-world', worldInstanceId: campaignIdentity.current.worldInstanceId, name, description, folder, ...(imagePath ? { imagePath } : {}) }).then(() => { if (!pending.current) setCreating(null); }); else if (world) void run({ operation: 'create-campaign', ...campaignIdentity.current, worldInstanceId: world.worldInstanceId, name, description, ...(imagePath ? { imagePath } : {}) }).then(() => { if (!pending.current) setCreating(null); }); }}>
      <label>Name *<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label><label>Description<textarea value={description} onChange={e => setDescription(e.target.value)} /></label>
      <label>Optional image<input readOnly value={imagePath} /></label><button type="button" onClick={() => void window.storyteller.chooseImage().then(p => { if (p) setImagePath(p); }).catch(e => setError(String(e)))}>Choose Image</button>
      {creating === 'world' ? <><label>Local storage folder *<input required value={folder} readOnly /></label><button type="button" onClick={() => void window.storyteller.chooseFolder().then(f => { if (f) setFolder(f); }).catch(e => setError(String(e)))}>Choose Folder</button></> : <p>World: {world?.name}. SRD 5.2.1 defaults. Add your party and areas afterward.</p>}
      <div className="actions"><button disabled={busy || !name.trim()} type="submit">Create {creating === 'world' ? 'World' : 'Campaign'}</button><button type="button" disabled={busy} onClick={() => { setCreating(null); setError(''); pending.current = null; }}>Abandon creation</button></div>
    </form></section> : !view ? <p role="status">Loading workspace…</p> : !active ? <section><h1>Choose a world</h1><div className="actions"><button onClick={() => startCreate('world')}>New World</button><button onClick={() => startCreate('world')}>New Campaign in a new world</button><button onClick={() => void pick('open-folder')}>Open Folder</button><button disabled title="World archive import is provided by C03">Import</button></div>
      <label>Search recent worlds<input value={query} onChange={e => setQuery(e.target.value)} /></label>
      {!view.worlds.length && <p>No recent worlds. Create a world or open its folder.</p>}
      {!!query && !filteredWorlds.length && <p>No matching worlds or campaigns. <button onClick={() => setQuery('')}>Clear Filters</button></p>}
      <table><thead><tr><th>World / Campaigns</th><th>Last opened</th><th>Path / status</th><th>Actions</th></tr></thead><tbody>{filteredWorlds.map(w => <tr key={w.worldInstanceId}><td><strong>{w.name}</strong>{w.campaigns.map(c => <div key={c.id}><button disabled={busy || !w.available} onClick={() => void run({ operation: 'open-campaign', worldInstanceId: w.worldInstanceId, campaignId: c.id })}>{c.name}</button></div>)}</td><td>{w.lastOpened ? new Date(w.lastOpened).toLocaleString() : 'Never'}</td><td>{w.folder}<br />{w.available ? 'Available' : 'Unavailable'}</td><td>{w.available ? <button disabled={busy} onClick={() => void run({ operation: 'open-world', worldInstanceId: w.worldInstanceId })}>Open</button> : <button onClick={() => void pick('locate', w.worldInstanceId)}>Locate</button>}<button disabled={busy} onClick={() => void run({ operation: 'remove-recent', worldInstanceId: w.worldInstanceId })}>Remove from Recents</button></td></tr>)}</tbody></table>
    </section> : !campaign ? <section><h1>{world?.name}</h1><h2>Campaigns</h2>{view.campaigns.map(c => <p key={c.id}><button disabled={busy} onClick={() => void run({ operation: 'open-campaign', worldInstanceId: active.worldInstanceId, campaignId: c.id })}>{c.name}</button></p>)}{!view.campaigns.length && <p>No campaigns yet. Create Campaign to open an empty Home.</p>}<button onClick={() => startCreate('campaign')}>Create Campaign</button></section> : <>
      <nav className="tabs" aria-label="Workspace tabs">{view.layout.tabs.map(tab => <div key={tabKey(tab)}><button disabled={busy} aria-current={view.layout.focus === tabKey(tab) ? 'page' : undefined} onClick={() => open(tab)}>{tab.type === 'home' ? 'Home' : tab.type === 'tool' ? tab.tool : view.records.find(r => r.key === tabKey(tab))?.name ?? 'Record'}</button>{tab.type !== 'home' && <button disabled={busy} aria-label={`Close ${tabKey(tab)}`} onClick={() => close(tabKey(tab))}>×</button>}</div>)}</nav>
      <div className="workspace-content">{current?.type === 'home' ? <section><h1>{campaign.name}</h1><div className="tool-grid">{homeTools.map(tool => <button key={tool} disabled={busy} onClick={() => open({ type: 'tool', tool })}>{tool}</button>)}</div>
        <h2>Resume</h2>{view.home.sessions.filter(s => s.status === 'in-progress').map(s => <p key={s.id}><button onClick={() => open({ type: 'record', reference: { kind: 'session', recordId: s.id } })}>{s.title}</button> · {s.startedAt} · In Progress · reservations retained</p>)}{!view.home.sessions.some(s => s.status === 'in-progress') && <p>No session in progress. New Session requires the backup workflow.</p>}
        <h2>Party</h2>{view.home.party.map(p => <p key={p.id}><button onClick={() => open({ type: 'record', reference: { kind: 'entity', recordId: p.id } })}>{p.name}</button> · HP {p.hp}/{p.maxHp}</p>)}{!view.home.party.length && <><p>No characters yet.</p><button onClick={() => open({ type: 'tool', tool: 'Party & Characters' })}>Add Character</button></>}
        <h2>Prepared areas</h2>{view.home.areas.map(a => <p key={a.id}><button onClick={() => open({ type: 'record', reference: { kind: 'area-template', recordId: a.id } })}>{a.name}</button> · {a.kind}</p>)}{!view.home.areas.length && <button onClick={() => open({ type: 'tool', tool: 'Areas' })}>Create Area</button>}
        <h2>Recent activity</h2>{view.home.activity.map((a,i) => <p key={i}>{a.name} · {a.change} · revision {a.revision}{a.timestamp ? ` · ${a.timestamp}` : ''}</p>)}
      </section> : current?.type === 'tool' && current.tool === 'Library' ? <Library key={`${active.worldInstanceId}:${active.campaignId}`} /> : <section><h1>{current?.type === 'tool' ? current.tool : record?.name}</h1>{record && !record.available ? <><p>This record is unavailable. Its saved tab has been retained.</p><button onClick={() => open({ type: 'tool', tool: 'World & Locations' })}>Locate record</button><button onClick={() => close(record.key)}>Remove shortcut</button></> : record?.ownerSessionId ? <><p>Read only · reserved by session {record.ownerSessionId}</p><button onClick={() => open({ type: 'record', reference: { kind: 'session', recordId: record.ownerSessionId! } })}>Open Session</button></> : <p>This workspace is ready for its dedicated editor. Opening or closing it leaves game time and the player presentation unchanged.</p>}</section>}</div>
    </>}
    {!active && snapshot && <details className="diagnostics" open><summary>System checks</summary><p>{snapshot.diagnostics.backupVerified ? 'Backup verified' : 'Pending'}</p><p>Catalog schema {snapshot.diagnostics.catalogSchemaVersion} ready</p><p>{snapshot.diagnostics.imageTilesVerified ? 'Tile generation verified' : 'Pending'}</p></details>}
    <footer role="status">{busy ? 'Saving…' : error ? 'Not saved' : creating && (name || description || folder || imagePath) ? 'Editing · Not saved' : !view ? 'Loading…' : 'Saved'} · Offline · Navigation does not advance game time</footer>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
