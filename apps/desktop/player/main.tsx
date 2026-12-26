import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PlayerBridge, PublicScene } from '@dnd/contracts';
import { mountPublicScene } from '@dnd/map-view';
import '../styles.css';

declare global { interface Window { player: PlayerBridge } }

function Map({ scene, onError, frozen }: { scene: PublicScene; onError: (message: string) => void; frozen: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void mountPublicScene(container.current!, scene, tokenId => {
      if (frozenRef.current || scene.identity.context === 'frozen') return;
      void window.player.select({ identity: scene.identity, tokenId }).catch((error: unknown) => { if (!frozenRef.current) onError(String(error)); });
    }).then(destroy => { if (disposed) destroy(); else cleanup = destroy; }).catch((error: unknown) => onError(String(error)));
    return () => { disposed = true; cleanup?.(); };
  }, [scene, onError]);
  return <div ref={container} className="map" aria-label="Public map" />;
}

function App() {
  const [scene, setScene] = useState<PublicScene>();
  const [error, setError] = useState('');
  const [frozen, setFrozen] = useState(false);
  useEffect(() => {
    const unsubscribe = window.player.onFrozen(() => setFrozen(true));
    void window.player.snapshot().then(value => { setScene(value); if (value.identity.context === 'frozen') setFrozen(true); }).catch((reason: unknown) => setError(String(reason)));
    return unsubscribe;
  }, []);
  return <main className="player-workspace"><header><div><small>PLAYER DISPLAY · DEVELOPMENT FIXTURE</small><h1>{scene?.title ?? 'Connecting…'}</h1></div></header>
    {frozen && <p role="status">Frozen presentation</p>}
    {error && <p role="alert">{error}</p>}
    {scene && <><Map scene={scene} onError={setError} frozen={frozen} /><aside aria-label="Party health">{scene.tokens.filter(token => token.partyHp).map(token => <p key={token.id}>{token.name} <strong>{token.partyHp!.current} / {token.partyHp!.max}</strong></p>)}</aside></>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
