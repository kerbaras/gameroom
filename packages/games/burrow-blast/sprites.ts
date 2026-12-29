/** A PNG dropped into ./assets as `<slot>.png` replaces the drawn art for that slot; assets/README.md lists the slots. */
const files = import.meta.glob<string>('./assets/*.png', { eager: true, query: '?url', import: 'default' });

export const sprite = (slot: string): string | undefined => files[`./assets/${slot}.png`];

/** Critter and explosion slots are numbered from 1; the count is however many files are present in a row. */
export function spriteRun(slot: string): string[] {
  const run: string[] = [];
  for (let url = sprite(`${slot}-1`); url; url = sprite(`${slot}-${run.length + 1}`)) run.push(url);
  return run;
}
