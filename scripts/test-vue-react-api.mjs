import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const dist = (pkg, ext) =>
  new URL(`../packages/${pkg}/dist/index.${ext}`, import.meta.url);
const declarations = (pkg) => fileURLToPath(dist(pkg, 'd.ts'));
const fixture = fileURLToPath(
  new URL('../tests/vue-react-api.ts', import.meta.url),
);
const options = {
  module: ts.ModuleKind.NodeNext,
  target: ts.ScriptTarget.ESNext,
  paths: { 'mobx-view-model': [declarations('core')] },
  noEmit: true,
  strict: true,
  types: [],
};
const host = ts.createCompilerHost(options);
const program = ts.createProgram(
  [fixture, declarations('react'), declarations('vue')],
  options,
  host,
);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, host));
}
const checker = program.getTypeChecker();

const printer = ts.createPrinter({ removeComments: true });
const print = (node) => node &&
  printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile());
const generics = (declaration) =>
  (declaration.typeParameters ?? []).map((param) => ({
    constraint: print(param.constraint),
    default: print(param.default),
  }));

// Compare public declarations, leaving each renderer its own node and ref types.
function contract(pkg) {
  const entry = program.getSourceFile(declarations(pkg));
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(entry));
  const types = {};
  const values = [];
  const calls = {};
  const options = {};
  for (const symbol of exports) {
    const name = symbol.name;
    const target = symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
    if (target.flags & ts.SymbolFlags.Value) {
      values.push(name);
      if (name.startsWith('use') || name.startsWith('with')) {
        const type = checker.getTypeOfSymbolAtLocation(target, entry);
        calls[name] = type.getCallSignatures().map((signature) => ({
          generics: generics(signature.getDeclaration()),
          result: print(signature.getDeclaration().type),
          parameters: signature.getParameters().map((p) => ({
            name: p.name,
            optional: !!p.valueDeclaration?.questionToken,
            rest: !!p.valueDeclaration?.dotDotDotToken,
            // useCreateViewModel describes the payload and config in a rest tuple.
            tuple: p.valueDeclaration?.dotDotDotToken && print(p.valueDeclaration.type),
          })),
        }));
      }
    }
    if (target.flags & ts.SymbolFlags.Type) {
      types[name] = generics(target.declarations[0]);
      if (name.endsWith('Config')) {
        const type = checker.getDeclaredTypeOfSymbol(target);
        options[name] = type.getProperties()
          .map((prop) => prop.name + (prop.flags & ts.SymbolFlags.Optional ? '?' : ''))
          .sort();
      }
    }
  }
  return { values: values.sort(), types, calls, options };
}

const react = contract('react');
assert.deepEqual(contract('vue'), react, 'Vue declarations must match the React public API');
for (const pkg of ['react', 'vue']) {
  const esm = await import(dist(pkg, 'js'));
  const cjs = require(fileURLToPath(dist(pkg, 'cjs')));
  assert.deepEqual(Object.keys(esm).sort(), react.values, `${pkg} ESM exports`);
  assert.deepEqual(Object.keys(cjs).sort(), react.values, `${pkg} CommonJS exports`);
}
console.log(`React and Vue match: ${react.values.length} exports, ${Object.keys(react.types).length} types, hook and HOC contracts, and shared model types.`);
