// Renders every surface the processor currently holds.
// Surfaces come and go as the agent sends createSurface / deleteSurface.

import {useEffect, useState} from 'react';
import {A2uiSurface} from '@a2ui/react';
import {processor} from './a2ui';

export function Surfaces() {
  const read = () => Array.from(processor.getSurfaces().values());
  const [surfaces, setSurfaces] = useState(read);

  useEffect(() => {
    const sync = () => setSurfaces(read());
    const created = processor.onSurfaceCreated(sync);
    const deleted = processor.onSurfaceDeleted(sync);
    sync();
    return () => {
      created.unsubscribe();
      deleted.unsubscribe();
    };
  }, []);

  if (surfaces.length === 0) return <p className="muted">No surfaces yet.</p>;
  return (
    <>
      {surfaces.map(s => (
        <A2uiSurface key={s.id} surface={s} />
      ))}
    </>
  );
}
