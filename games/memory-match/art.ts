/**
 * TV sprites. Drop a PNG named after a key below (or `back.png` for the card back) into `./art`
 * and the TV draws it; a card without a file falls back to its emoji.
 */
const NAMES: Record<string, string> = {
  '🐶': 'dog',
  '🐼': 'panda',
  '🐸': 'frog',
  '🐷': 'pig',
  '🐵': 'monkey',
  '🐧': 'penguin',
  '🦉': 'owl',
  '🐘': 'elephant',
  '🦒': 'giraffe',
  '🐮': 'cow',
  '🐰': 'rabbit',
  '🐥': 'chick',
};

const FILES = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });

export const sprite = (face: string): string | undefined => FILES[`./art/${NAMES[face] ?? face}.png`];
