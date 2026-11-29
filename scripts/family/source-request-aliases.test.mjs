import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { requestClientAlias } from './source-request-aliases.mjs';

function requests(body) {
  const name='/fixture.ts', source=ts.createSourceFile(name, body, ts.ScriptTarget.Latest, true);
  const options={noLib:true,noResolve:true,target:ts.ScriptTarget.Latest,module:ts.ModuleKind.ESNext};
  const host=ts.createCompilerHost(options);
  host.getSourceFile=file=>file===name?source:undefined;
  const program=ts.createProgram([name],options,host), trusted=new Set();
  for(const node of source.statements) {
    if(ts.isImportDeclaration(node)&&node.moduleSpecifier.text==='./reviewed-client') {
      const clause=node.importClause;
      if(clause?.name)trusted.add(clause);
      if(clause?.namedBindings&&ts.isNamedImports(clause.namedBindings))
        for(const specifier of clause.namedBindings.elements)
          if((specifier.propertyName?.text??specifier.name.text)==='apiClient')trusted.add(specifier);
    }
  }
  const isClient=requestClientAlias(ts,program.getTypeChecker(),trusted), found=[];
  function visit(node) {
    if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&isClient(node.expression.expression))
      found.push(node.arguments[0]?.text);
    ts.forEachChild(node,visit);
  }
  visit(source);return found;
}
test('recognizes the Collections default-import const alias and transitive aliases',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; const ax=apiClient; const next=ax; ax.get('/list'); next.patch('/place');"),['/list','/place']);
});
test('tracks renamed named imports and type wrappers',()=>{
  assert.deepEqual(requests("import {apiClient as wire} from './reviewed-client'; const ax=(wire as unknown)!; const next=ax satisfies unknown; next.post('/save');"),['/save']);
});
test('parameter shadowing does not inherit import or alias identity',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; const ax=apiClient; function a(apiClient:any){apiClient.get('/foreign');} function b(ax:any){ax.get('/shadow');} ax.get('/real');"),['/real']);
});
test('nested lexical consts resolve their own bindings, including declarations below the use',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; const ax=apiClient; {const apiClient=other; const local=apiClient; local.get('/other');} {inner.get('/nested'); const inner=ax;} ax.get('/root');"),['/nested','/root']);
});
test('mutable aliases are not inferred, even before a reassignment',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; let ax=apiClient; ax.get('/before'); ax=other; ax.get('/after'); var old=apiClient; old.get('/var');"),[]);
});
test('a lexical let shadows an outer alias and a nested const cannot escape that uncertainty',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; const ax=apiClient; {let ax=other; const nested=ax; nested.get('/foreign');} ax.get('/real');"),['/real']);
});
test('an unrelated client import and an unbound familiar name are refused',()=>{
  assert.deepEqual(requests("import apiClient from './other-client'; const ax=apiClient; ax.get('/other'); wire.get('/unbound');"),[]);
});
test('property, destructuring and conditional aliases stay opaque',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; const a=holder.apiClient; const {ax}=holder; const b=ok?apiClient:other; a.get('/property'); ax.get('/destructure'); b.get('/conditional');"),[]);
});
test('alias cycles terminate without granting request-client identity',()=>{
  assert.deepEqual(requests("const ax=next; const next=ax; ax.get('/cycle');"),[]);
});
test('an uncalled alias helper is not evaluated by the analyzer',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; function choose(){throw new Error('must not execute');} const ax=choose(); ax.get('/computed');"),[]);
});
test('aliases retain declaration-time identity when a later lexical scope shadows their source',()=>{
  assert.deepEqual(requests("import apiClient from './reviewed-client'; const ax=apiClient; function run(apiClient:any){const local=ax; local.get('/real'); apiClient.get('/foreign');}"),['/real']);
});
