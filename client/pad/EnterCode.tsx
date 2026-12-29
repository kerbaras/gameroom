import { useState } from 'react';
import { CODE_LENGTH, RoomCode } from '../../shared/protocol';
import { joinPath } from '../site';

export function EnterCode({ invalid = false, message }: { invalid?: boolean; message?: string }) {
  const [value, setValue] = useState('');
  const code = RoomCode.safeParse(value);

  return (
    <main className="pad">
      <h1 className="brand brand--pad">
        Game<span>Room</span>
      </h1>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.success) location.assign(joinPath(code.data));
        }}
      >
        <label htmlFor="code">Room code</label>
        <p className="hint">{message ?? (invalid ? 'That code does not look right.' : 'The 4 letters shown on the TV.')}</p>
        <input
          id="code"
          className="field field--code"
          value={value}
          onChange={(e) => setValue(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH))}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          placeholder="ABCD"
          autoFocus
        />
        <button className="big" disabled={!code.success}>
          Join room
        </button>
      </form>
    </main>
  );
}
