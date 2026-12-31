import { GameRuntime } from '@tapup/engine/runtime';

export * from './index';
export { default } from './index';

const save = GameRuntime.prototype.save;

/** For `e2e/deploy.spec.ts`: this server, but its games keep their state in another shape, so the real one cannot show what it saved. */
GameRuntime.prototype.save = function () {
  const saved = save.call(this);
  return saved && { ...saved, state: { before: saved.state } };
};
