/** The TV scene's sprites, cut from the owner-supplied art bundle (see CREDITS). */
import caught from './art/caught.png';
import frozen from './art/frozen.png';
import idle from './art/idle.png';
import runA from './art/run-a.png';
import runB from './art/run-b.png';
import scenery from './art/scenery.webp';
import amber from './art/signal-amber.png';
import green from './art/signal-green.png';
import red from './art/signal-red.png';

export const RUNNER = { idle, frozen, caught, 'run-a': runA, 'run-b': runB };
export const SIGNAL = { red, amber, green };
export const SCENERY = scenery;
