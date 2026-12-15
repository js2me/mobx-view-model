import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  root: fileURLToPath(new URL('./fixture', import.meta.url)),
  plugins: [
    solid({ include: /solid-app\.tsx$/ }),
    {
      // Vite's TS transform leaves standard decorators in the browser source.
      name: 'compatibility-decorators',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/fixture/compatibility.ts')) return;
        return ts.transpileModule(code, {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
          },
        }).outputText;
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 4178,
    strictPort: true,
  },
});
