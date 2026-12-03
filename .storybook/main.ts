import { createMainConfig } from '@redhat-cloud-services/hcc-storybook-hub/config';
import remarkGfm from 'remark-gfm';

// Hub 0.3+ defaults to the Vite framework, registers @storybook/addon-vitest,
// and applies the Chrome/RBACHook/Unleash/Kessel mock aliases via viteFinal —
// no local framework/alias overrides needed anymore.
const config = createMainConfig({
  stories: ['../src/docs/*.mdx', '../src/**/*.mdx', '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  staticDirs: ['../static'],
  remarkPlugins: [remarkGfm],
  a11y: false,
});

// rbac-ui uses a portal container for modals in Storybook (the hub's previewBody
// only provides #chrome-app-render-root)
config.previewBody = () => '<div id="chrome-app-render-root"></div><div id="storybook-modals"></div>';

// @patternfly/quickstarts ships an ESM bundle containing untranspiled CJS
// `require('dompurify')` calls (markdown sanitizer). Vite leaves them as-is,
// which crashes Chromatic's story-extraction with "require is not defined".
// transformMixedEsModules lets Rollup's commonjs plugin rewrite them.
// Compose with the hub's viteFinal (which applies the Chrome/RBACHook/Unleash/Kessel
// mock aliases) — overwriting it breaks the vitest storybook project.
const hubViteFinal = config.viteFinal;
config.viteFinal = async (config) => {
  const result = hubViteFinal ? await hubViteFinal(config) : config;
  result.build ??= {};
  result.build.commonjsOptions ??= {};
  result.build.commonjsOptions.transformMixedEsModules = true;
  return result;
};

export default config;
