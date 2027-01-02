import type { Env } from './index';
import { RoomObject as Room } from './room';

export { default } from './index';

/** The page of the build before: `nextBuild` in `e2e/deploy.spec.ts` names each script of the next one after its own. */
const before = (assets: Fetcher) =>
  ({
    fetch: async (...args: Parameters<Fetcher['fetch']>) => {
      const page = await assets.fetch(...args);
      return new Response((await page.text()).replaceAll('-next.js', '.js'), page);
    },
  }) as Fetcher;

/**
 * For `e2e/deploy.spec.ts`: this server, but its rooms are still on the version before, with that version's files, as a
 * room with a game in play is left by a deploy.
 */
export class RoomObject extends Room {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, {
      ...env,
      ASSETS: before(env.ASSETS),
      CF_VERSION_METADATA: { id: 'before', tag: '', timestamp: new Date(0).toISOString() },
    });
  }
}
