import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { routeFor } from '@tapup/shared/join-link';
import { arrived } from './build';
import { EnterCode } from './pad/EnterCode';
import { Pad } from './pad/Pad';
import { markStrokeOverFill } from './paint-order';
import { appPath, joinPath } from './site';
import { showFps, wantsFps } from './tv/fps';
import { Tv } from './tv/Tv';
import { trackVisibleArea } from './viewport';
import './styles.css';

const route = routeFor(appPath(location.pathname));
// A near-miss join link (/J/CODE, /join/CODE, /CODE) becomes the real one, so a reload or a share keeps working.
if (route.page === 'join') history.replaceState(null, '', `${joinPath(route.code)}${location.search}${location.hash}`);

function App() {
  if (route.page === 'tv') return <Tv />;
  if (route.page === 'code') return <EnterCode problem={route.invalid ? 'That code does not look right.' : undefined} />;
  return <Pad code={route.code} />;
}

trackVisibleArea();
markStrokeOverFill();
if (route.page === 'tv' && wantsFps(location.search)) showFps();
arrived();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
