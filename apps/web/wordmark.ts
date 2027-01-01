import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Plugin } from 'vite';
import { Logo } from './src/Logo';

/** Draws the wordmark into the page's own HTML, where the loading screen shows it before any script or style has arrived. */
export const wordmark = (): Plugin => ({
  name: 'wordmark',
  transformIndexHtml: (html) => html.replace('<!--wordmark-->', renderToStaticMarkup(createElement(Logo))),
});
