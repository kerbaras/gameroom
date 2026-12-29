import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RoomCode } from '../shared/protocol';
import { EnterCode } from './pad/EnterCode';
import { Pad } from './pad/Pad';
import { routeSegments } from './site';
import { Tv } from './tv/Tv';
import './styles.css';

function App() {
  const [first, second] = routeSegments(location.pathname);
  if (first !== 'j') return <Tv />;
  const code = RoomCode.safeParse(second ?? '');
  return code.success ? <Pad code={code.data} /> : <EnterCode invalid={Boolean(second)} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
