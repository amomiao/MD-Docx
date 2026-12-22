import { useEffect, useState } from 'react';
import { MainStudioApp } from './pages/MainStudioApp';
import { QuickNoteApp } from './pages/QuickNoteApp';

export function App() {
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (hash.startsWith('#/quick-note')) {
    return <QuickNoteApp />;
  }

  return <MainStudioApp />;
}

export default App;
