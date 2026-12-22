# mobx-view-model-vite-plugin

## 2.0.13

### Patch Changes

- Updated dependencies [7e4d8d0]
  - mobx-view-model-devtools@0.6.5

## 2.0.12

### Patch Changes

- Updated dependencies [b2d19a6]
  - mobx-view-model-devtools@0.6.4

## 2.0.11

### Patch Changes

- Updated dependencies [5e67fa3]
  - mobx-view-model-devtools@0.6.3

## 2.0.10

### Patch Changes

- Updated dependencies [f239699]
  - mobx-view-model-devtools@0.6.2

## 2.0.9

### Patch Changes

- Updated dependencies [191bb08]
  - mobx-view-model-devtools@0.6.1

## 2.0.8

### Patch Changes

- Updated dependencies [6dfec61]
- Updated dependencies [f1ba950]
  - mobx-view-model-devtools@0.6.0

## 2.0.7

### Patch Changes

- Updated dependencies [dbc4b5d]
  - mobx-view-model-devtools@0.5.0

## 2.0.6

### Patch Changes

- 31b754f: Fix hot updates that could crash ViewModels or leave old code running. Reload the page when an update cannot safely preserve state. Also fix component names and ViewModel detection in files with comments, template strings, or inherited classes.

## 2.0.5

### Patch Changes

- Updated dependencies [4cc49ac]
  - mobx-view-model-devtools@0.4.1

## 2.0.4

### Patch Changes

- Updated dependencies [fff3a20]
  - mobx-view-model-devtools@0.4.0

## 2.0.3

### Patch Changes

- Updated dependencies [50829c1]
  - mobx-view-model-devtools@0.3.1

## 2.0.2

### Patch Changes

- Updated dependencies [323e8f6]
  - mobx-view-model-devtools@0.3.0

## 2.0.1

### Patch Changes

- Updated dependencies [678ef31]
- Updated dependencies [678ef31]
  - mobx-view-model-devtools@0.2.0

## 2.0.0

### Patch Changes

- Updated dependencies [3266f80]
- Updated dependencies [3266f80]
- Updated dependencies [3266f80]
- Updated dependencies [3266f80]
  - mobx-view-model@11.0.0
  - mobx-view-model-react@11.0.0
  - mobx-view-model-devtools@0.1.5

## 1.4.4

### Patch Changes

- 17ff760: fix problem with installation devtools via vite-plugin
- Updated dependencies [17ff760]
  - mobx-view-model-devtools@0.1.4

## 1.4.3

### Patch Changes

- 3bd28fa: [internal] update pnpm to latest for internal builds
- Updated dependencies [3bd28fa]
- Updated dependencies [3bd28fa]
  - mobx-view-model-devtools@0.1.3

## 1.4.2

### Patch Changes

- 8641eb3: migration npm publish to trusted gh actions
- Updated dependencies [8641eb3]
  - mobx-view-model-react@10.2.2
  - mobx-view-model@10.2.2
  - mobx-view-model-devtools@0.1.2

## 1.4.1

### Patch Changes

- Updated dependencies [[`98e294b`](https://github.com/js2me/mobx-view-model/commit/98e294ba692c8bdc473b59a402290e887e727967)]:
  - mobx-view-model-devtools@0.1.1

## 1.4.0

### Minor Changes

- [#77](https://github.com/js2me/mobx-view-model/pull/77) [`66330ce`](https://github.com/js2me/mobx-view-model/commit/66330ce165d0ac3d01a2687ca1794602892de9b2) Thanks [@js2me](https://github.com/js2me)! - Migrate packages into mobx-view-model monorepo

### Patch Changes

- Updated dependencies [[`66330ce`](https://github.com/js2me/mobx-view-model/commit/66330ce165d0ac3d01a2687ca1794602892de9b2)]:
  - mobx-view-model-devtools@0.1.0

## 1.3.4

### Patch Changes

- [`fea827f`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/fea827f74a42da6478e32ae5b06035fb31b769e8) Thanks [@js2me](https://github.com/js2me)! - update devtools

## 1.3.3

### Patch Changes

- [`7823a0a`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/7823a0a7fb2dbc3ef2c384a3400446c10e96997c) Thanks [@js2me](https://github.com/js2me)! - Bump mobx-view-model-devtools to ^0.0.61

## 1.3.2

### Patch Changes

- [`24da47f`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/24da47fd7db12da90265ae7c5b0f92afcb80c817) Thanks [@js2me](https://github.com/js2me)! - fixed devtools connection for pnpm

## 1.3.1

### Patch Changes

- [`f5f6119`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/f5f6119fd7e361b1c884060b6b9459ba407094e5) Thanks [@js2me](https://github.com/js2me)! - Fix devtools resolution by using Vite's own resolver instead of fragile CJS path string replacement.

## 1.3.0

### Minor Changes

- [`ac7505b`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/ac7505b347d3d34eb1af4c16951e4ac2c2c5ed10) Thanks [@js2me](https://github.com/js2me)! - Add `observerSources` option (default: `['mobx-react-lite', 'mobx-react']`) to detect `observer()` calls from configurable package sources.

  Auto-detect ViewModel classes that extend `ViewModelBase` through intermediate classes across files — even without a direct `mobx-view-model` import.

  Add `debug` option to log detections, HMR injections, and HMR updates.

### Patch Changes

- [`aa018d0`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/aa018d0e7d6d0cabfa0cbc7d8749ea9b32b9a7bb) Thanks [@js2me](https://github.com/js2me)! - Fix devtools import resolving to CJS instead of ESM entry point, which caused `does not provide an export named 'ViewModelDevtools'` error in the browser.

## 1.2.1

### Patch Changes

- [`96c7b0e`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/96c7b0e796bc8fa00f99fffbdd9b0a14efe3543a) Thanks [@js2me](https://github.com/js2me)! - chore update devtools to 60 version

## 1.2.0

### Minor Changes

- [`5a3a4c8`](https://github.com/js2me/mobx-view-model-vite-plugin/commit/5a3a4c8201d886b2aec4830fcab06a7ceeafdea7) Thanks [@js2me](https://github.com/js2me)! - Initial release with smart HMR, auto displayName, and devtools integration.
