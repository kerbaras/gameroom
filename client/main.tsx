import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RoomCode } from '../shared/protocol';
import { EnterCode } from './pad/EnterCode';
import { Pad } from './pad/Pad';
import { Tv } from './tv/Tv';
import { trackVisibleArea } from './viewport';
import './styles.css';

function App() {
  const [, first, second] = location.pathname.split('/');
  if (first !== 'j') return <Tv />;
  const code = RoomCode.safeParse(second ?? '');
  return code.success ? <Pad code={code.data} /> : <EnterCode invalid={Boolean(second)} />;
}

trackVisibleArea();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
