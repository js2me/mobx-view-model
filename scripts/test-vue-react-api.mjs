import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const dist = (pkg, ext) =>
  new URL(`../packages/${pkg}/dist/index.${ext}`, import.meta.url);
const declarations = (pkg) => fileURLToPath(dist(pkg, 'd.ts'));
const program = ts.createProgram(['react', 'vue'].map(declarations), {
  module: ts.ModuleKind.NodeNext,
  strict: true,
  types: [],
});
const checker = program.getTypeChecker();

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
          generics: signature.typeParameters?.map((p) => !!p.getDefault()),
          parameters: signature.getParameters().map((p) => ({
            name: p.name,
            optional: !!p.valueDeclaration?.questionToken,
            rest: !!p.valueDeclaration?.dotDotDotToken,
          })),
        }));
      }
    }
    if (target.flags & ts.SymbolFlags.Type) {
      const params = target.declarations[0].typeParameters ?? [];
      types[name] = params.map((param) => !!param.default);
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
console.log(`React and Vue match: ${react.values.length} exports, ${Object.keys(react.types).length} types, hook and HOC signatures, and configuration keys.`);
