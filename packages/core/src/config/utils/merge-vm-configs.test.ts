import { expect, test } from 'vitest';
import { viewModelsConfig } from '../global-config.js';
import { mergeVMConfigs } from './merge-vm-configs.js';

test('each merged config owns its transition flags, including partial overrides', () => {
  const defaults = { ...viewModelsConfig.startViewTransitions };
  const config = mergeVMConfigs(
    { startViewTransitions: true },
    { startViewTransitions: { mount: false } },
  );
  expect(config.startViewTransitions).toEqual({
    mount: false,
    unmount: true,
    payloadChange: true,
  });
  config.startViewTransitions.mount = true;
  expect(mergeVMConfigs().startViewTransitions).toEqual(defaults);
  expect(viewModelsConfig.startViewTransitions).toEqual(defaults);
});
