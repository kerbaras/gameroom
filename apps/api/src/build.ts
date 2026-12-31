/** The build a page of the site belongs to: the script its HTML starts, which every build names by its content. */
export function buildOf(html: string): string | undefined {
  for (const [tag] of html.matchAll(/<script\b[^>]*>/g)) {
    if (/\btype="module"/.test(tag)) return /\bsrc="([^"]+)"/.exec(tag)?.[1];
  }
  return undefined;
}
