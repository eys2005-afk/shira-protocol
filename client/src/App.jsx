import React, { useEffect, useState } from 'react';
import Home from './pages/Home.jsx';
import Cases from './pages/Cases.jsx';
import CasePage from './pages/Case.jsx';
import NewSession from './pages/NewSession.jsx';
import Editor from './pages/Editor.jsx';
import Tasks from './pages/Tasks.jsx';
import Usage from './pages/Usage.jsx';

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

const NAV = [
  { href: '#/', label: 'תיקים', match: (h) => h === '#/' || h.startsWith('#/case') },
  { href: '#/sessions', label: 'דיונים', match: (h) => h.startsWith('#/sessions') || h.startsWith('#/session/') },
  { href: '#/tasks', label: 'משימות', match: (h) => h.startsWith('#/tasks') },
  { href: '#/usage', label: 'עלויות', match: (h) => h.startsWith('#/usage') },
];

export default function App() {
  const hash = useHashRoute();

  let page;
  const sessionMatch = hash.match(/^#\/session\/([a-z0-9-]+)/);
  const caseMatch = hash.match(/^#\/case\/([a-z0-9-]+)/);
  if (sessionMatch) page = <Editor id={sessionMatch[1]} />;
  else if (caseMatch) page = <CasePage id={caseMatch[1]} />;
  else if (hash.startsWith('#/new')) page = <NewSession />;
  else if (hash.startsWith('#/sessions')) page = <Home />;
  else if (hash.startsWith('#/tasks')) page = <Tasks />;
  else if (hash.startsWith('#/usage')) page = <Usage />;
  else page = <Cases />;

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          <span className="brand-icon">⚖️</span>
          <span>
            <strong>שירה</strong> — בית הדין הרבני
          </span>
        </a>
        <nav className="nav">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className={`nav-link ${item.match(hash) ? 'active' : ''}`}>
              {item.label}
            </a>
          ))}
        </nav>
        <a href="#/new" className="btn btn-primary">+ דיון חדש</a>
      </header>
      <main>{page}</main>
    </div>
  );
}
