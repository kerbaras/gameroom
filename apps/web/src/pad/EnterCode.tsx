import { Logo } from '../Logo';
import { useState } from 'react';
import { codeFromLink } from '../../../../packages/shared/join-link';
import { CODE_ALPHABET, CODE_LENGTH, RoomCode } from '../../../../packages/shared/protocol';
import { joinPath } from '../site';

const HELP = `The ${CODE_LENGTH} letters shown on the TV.`;

/** The letters a code can hold out of what was typed or pasted, with the reason for anything left out. */
interface Entry {
  value: string;
  note?: string;
}

/** Text that is an address rather than a code being typed: `host.tld/…`, `host:port/…`, `/j`, `x/join`, two slashes. */
const LINK = /[.:].*\/|\/.*\/|^\s*\/|\/j(oin)?\s*$/i;

function readEntry(entry: string): Entry {
  const code = codeFromLink(entry);
  if (code) return { value: code, note: 'Code taken from your link.' };
  if (LINK.test(entry)) return { value: '', note: 'That link has no room code in it.' };
  const typed = entry.toUpperCase().replace(/\s/g, '');
  const value = Array.from(typed)
    .filter((ch) => CODE_ALPHABET.includes(ch))
    .join('')
    .slice(0, CODE_LENGTH);
  if (/[IO]/.test(typed)) return { value, note: 'Codes never use the letters I or O.' };
  if (/[^A-Z]/.test(typed)) return { value, note: 'Codes are letters only.' };
  return { value };
}

export function EnterCode({ initial = '', problem }: { initial?: string; problem?: string }) {
  const [entry, setEntry] = useState<Entry>(() => ({ ...readEntry(initial), note: problem }));
  const code = RoomCode.safeParse(entry.value);
  const missing = CODE_LENGTH - entry.value.length;

  return (
    <main className="pad">
      <h1 className="brand brand--pad">
        <Logo />
      </h1>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.success) location.assign(joinPath(code.data));
        }}
      >
        <label htmlFor="code">Room code</label>
        <p className={entry.note ? 'hint hint--note' : 'hint'} id="code-hint" role="status">
          {entry.note ?? HELP}
        </p>
        <input
          id="code"
          className="field field--code"
          value={entry.value}
          onChange={(e) => setEntry(readEntry(e.target.value))}
          onFocus={(e) => e.target.select()}
          aria-describedby="code-hint"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          placeholder="ABCD"
          autoFocus
        />
        <button className="big" disabled={!code.success}>
          {missing > 0 && missing < CODE_LENGTH ? `${missing} more letter${missing === 1 ? '' : 's'}` : 'Join room'}
        </button>
      </form>
    </main>
  );
}
