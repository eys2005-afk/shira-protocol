import React, { useEffect, useState } from 'react';
import Home from './pages/Home.jsx';
import NewSession from './pages/NewSession.jsx';
import Editor from './pages/Editor.jsx';

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHashRoute();

  let page;
  const sessionMatch = hash.match(/^#\/session\/([a-z0-9-]+)/);
  if (sessionMatch) page = <Editor id={sessionMatch[1]} />;
  else if (hash.startsWith('#/new')) page = <NewSession />;
  else page = <Home />;

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          <span className="brand-icon">🎙️</span>
          <span>
            <strong>שירה</strong> — פרוטוקולים לבית הדין הרבני
          </span>
        </a>
        <a href="#/new" className="btn btn-primary">
          + דיון חדש
        </a>
      </header>
      <main>{page}</main>
    </div>
  );
}
