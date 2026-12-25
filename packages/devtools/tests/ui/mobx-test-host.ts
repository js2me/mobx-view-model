import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInThisContext } from 'node:vm';

const require = createRequire(import.meta.url);
export function loadMobx(name: string, build = 'development') {
  const source = readFileSync(
    require.resolve(`${name}/dist/mobx.cjs.${build}.js`),
    'utf8',
  );
  const exports = {};
  runInThisContext(`(function(exports) {${source}\n})`)(exports);
  return exports as typeof import('mobx');
}
export function createIsolatedHost(name = 'mobx') {
  const host = loadMobx(name);
  host.configure({ isolateGlobalState: true, enforceActions: 'never' });
  return host;
}
