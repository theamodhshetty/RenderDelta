// Experimental, intentionally narrow source analysis. This is not a general
// JavaScript side-effect proof or a second implementation of webpack.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const supportedSource=/\.(?:tsx?|jsx?|mjs)$/;
const packages=new Set(['react','remotion','react/jsx-runtime']);
const expect=(ok,message)=>{if(!ok)throw Error(message);};
const typeOnly=n=>n?.type==='TSTypeAliasDeclaration'||n?.type==='TSInterfaceDeclaration'||n?.type==='TSDeclareFunction';
const unwrap=n=>['TSAsExpression','TSSatisfiesExpression','TSNonNullExpression','ParenthesizedExpression'].includes(n?.type)?unwrap(n.expression):n;
function literal(input){
  const n=unwrap(input);
  if(!n)return false;
  if(['StringLiteral','NumericLiteral','BooleanLiteral','NullLiteral'].includes(n.type))return true;
  if(n.type==='TemplateLiteral')return n.expressions.length===0;
  if(n.type==='UnaryExpression')return ['+','-','!','~'].includes(n.operator)&&literal(n.argument);
  if(n.type==='ArrayExpression')return n.elements.every(literal);
  if(n.type==='ObjectExpression')return n.properties.every(p=>p.type==='ObjectProperty'&&!p.computed&&literal(p.value));
  return false;
}
function inert(input){
  const n=unwrap(input);
  return literal(n)||['ArrowFunctionExpression','FunctionExpression','FunctionDeclaration'].includes(n?.type);
}
function sourceOf(n){return n.source?.value;}
function scan(node){
  if(!node||typeof node!=='object')return;
  if(Array.isArray(node)){node.forEach(scan);return;}
  expect(node.type!=='ImportExpression'&&node.type!=='Import','dynamic import cannot be safely scoped');
  expect(node.type!=='MetaProperty','import.meta or other meta-property cannot be safely scoped');
  expect(node.type!=='Identifier'||!['require','eval','Function','fetch','XMLHttpRequest','WebSocket','globalThis','window','document','process','Date','performance','crypto','localStorage','sessionStorage'].includes(node.name),'unverified runtime/global input: '+node.name);
  if(node.type==='MemberExpression'||node.type==='OptionalMemberExpression'){
    expect(!(node.object.type==='Identifier'&&node.object.name==='Math'&&(node.computed||node.property.name==='random')),'unverified random input');
  }
  if(node.type==='StringLiteral'||node.type==='TemplateElement')expect(!/https?:\/\//i.test(node.value?.raw??node.value),'remote URL cannot be safely scoped');
  for(const [k,v] of Object.entries(node))if(!['loc','start','end','extra','comments','leadingComments','trailingComments','innerComments'].includes(k))scan(v);
}
function resolve(root,from,name,tracked){
  expect(typeof name==='string'&&name.length>0,'unknown import');
  if(packages.has(name))return null;
  expect(name.startsWith('./')||name.startsWith('../'),'package or alias import outside supported subset: '+name);
  const rel=path.relative(root,path.resolve(root,path.dirname(from),name)).split(path.sep).join('/');
  expect(!rel.startsWith('../')&&rel!=='..'&&!path.isAbsolute(rel),'import outside project: '+name);
  const extensions=['.ts','.tsx','.web.js','.js','.jsx','.mjs','.cjs'];
  // Directory/package resolution and extension collisions depend on webpack.
  expect(!fs.existsSync(path.join(root,rel))||!fs.statSync(path.join(root,rel)).isDirectory(),'directory import cannot be safely scoped: '+name);
  const candidates=path.extname(rel)?[rel]:[rel,...extensions.map(ext=>rel+ext)];
  const files=candidates.filter(p=>{try{return fs.statSync(path.join(root,p)).isFile();}catch{return false;}});
  expect(files.length===1&&tracked.has(files[0]),'unresolved, ambiguous or untracked import: '+name+' from '+from);
  expect(supportedSource.test(files[0]),'non-source import cannot be safely scoped: '+files[0]);
  return files[0];
}
function declarationIsInert(n){
  if(typeOnly(n))return true;
  if(n?.type==='FunctionDeclaration')return true;
  if(n?.type==='VariableDeclaration')return n.kind==='const'&&n.declarations.every(d=>d.id.type==='Identifier'&&inert(d.init));
  return false;
}
function moduleImports(ast){
  const imports=[];
  for(const n of ast.program.body){
    if(n.type==='ImportDeclaration'||n.type==='ExportAllDeclaration'||(n.type==='ExportNamedDeclaration'&&n.source)){imports.push(sourceOf(n));continue;}
    if(n.type==='ExportDefaultDeclaration'){expect(inert(n.declaration),'module-level default export is not inert');continue;}
    if(n.type==='ExportNamedDeclaration'){expect(!n.declaration||declarationIsInert(n.declaration),'module-level export has possible side effects');continue;}
    expect(declarationIsInert(n),'module-level execution or mutation cannot be safely scoped: '+n.type);
  }
  return imports;
}
function rootBody(n){
  if(n?.type==='FunctionDeclaration'||n?.type==='ArrowFunctionExpression'||n?.type==='FunctionExpression'){
    if(n.params.length!==0)return null;
    if(n.body.type==='BlockStatement')return n.body.body.length===1&&n.body.body[0].type==='ReturnStatement'?n.body.body[0].argument:null;
    return n.body;
  }
  return null;
}
function checkRoot(ast,root,entry,targets,tracked){
  const bindings=new Map(),components=new Set();let register=null,rootName=null,jsx=null,call=null;
  for(const n of ast.program.body){
    if(n.type==='ImportDeclaration'){
      const remote=sourceOf(n),resolved=resolve(root,entry,remote,tracked);
      for(const spec of n.specifiers){
        const local=spec.local.name;
        if(resolved)bindings.set(local,resolved);
        else if(remote==='remotion'&&spec.type==='ImportSpecifier'){
          if(spec.imported.name==='Composition')components.add(local);
          else if(spec.imported.name==='registerRoot')register=local;
          else throw Error('entry uses unsupported Remotion import: '+spec.imported.name);
        }
      }
      expect(n.specifiers.length>0,'entry has side-effect import');
    }else if(typeOnly(n))continue;
    else if(n.type==='FunctionDeclaration'||n.type==='VariableDeclaration'){
      expect(rootName===null,'entry must have one static root declaration');
      if(n.type==='FunctionDeclaration'){rootName=n.id?.name;jsx=rootBody(n);}
      else {expect(n.kind==='const'&&n.declarations.length===1&&n.declarations[0].id.type==='Identifier','entry root must be a static function');rootName=n.declarations[0].id.name;jsx=rootBody(n.declarations[0].init);}
    }else if(n.type==='ExpressionStatement'){
      expect(!call&&n.expression.type==='CallExpression','entry has extra execution');
      call=n.expression;
    }else throw Error('unsupported Remotion entry statement: '+n.type);
  }
  expect(rootName&&jsx&&register&&call?.callee?.name===register&&call.arguments.length===1&&call.arguments[0].name===rootName,'entry must directly register a static composition root');
  const children=jsx.type==='JSXFragment'?jsx.children.filter(c=>c.type!=='JSXText'||c.value.trim()):[jsx];
  expect(children.length===targets.size,'entry has unmatched or dynamic compositions');
  const seen=new Set(),used=new Set();
  for(const child of children){
    expect(child.type==='JSXElement'&&child.openingElement.name.type==='JSXIdentifier'&&components.has(child.openingElement.name.name)&&child.children.every(c=>c.type==='JSXText'&&!c.value.trim()),'entry must contain only static Composition elements');
    let id=null,component=null;
    for(const attr of child.openingElement.attributes){
      expect(attr.type==='JSXAttribute'&&attr.name.type==='JSXIdentifier','entry contains spread or unsupported attribute');
      const name=attr.name.name,value=attr.value;
      if(name==='id'){expect(id===null&&value?.type==='StringLiteral','composition id must be a static string');id=value.value;}
      else if(name==='component'){expect(component===null&&value?.type==='JSXExpressionContainer'&&value.expression.type==='Identifier','component binding must be a direct imported identifier');component=value.expression.name;}
      else expect(value===null||value.type==='StringLiteral'||(value.type==='JSXExpressionContainer'&&literal(value.expression)),'composition attributes must be static literals: '+name);
    }
    expect(id&&!seen.has(id)&&targets.has(id)&&bindings.get(component)===targets.get(id),'composition/module binding could not be verified: '+id);
    seen.add(id);used.add(component);
  }
  expect(used.size===bindings.size&&[...bindings.keys()].every(k=>used.has(k)),'entry imports extra local modules outside verified component bindings');
}
export function analyzeScoped(root,doc,all){
  try{
    const r=doc.remotion,scenes=doc.scenes.filter(s=>s.kind==='remotion');
    expect(scenes.length>0&&scenes.every(s=>s.module),'explicit module required for every Remotion scene');
    const targets=new Map(scenes.map(s=>[s.composition,s.module]));
    expect(targets.size===scenes.length,'scope requires unique compositions');
    const bundler=JSON.parse(fs.readFileSync(path.join(root,'node_modules','@remotion','bundler','package.json'),'utf8'));
    expect(bundler.version==='4.0.550','automatic dependency resolver is not verified for Remotion '+bundler.version);
    const tracked=new Set(all);
    const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
    expect(!pkg.browser&&!pkg.imports&&!all.some(f=>path.basename(f)==='package.json'),'package resolution overrides cannot be safely scoped');
    const req=createRequire(path.join(root,'package.json'));
    // Use the trusted project's installed parser; no runtime npm dependency or
    // implicit install. If unavailable, analysis is not possible.
    const parserPackage=fs.realpathSync(req.resolve('@babel/parser/package.json'));
    // Canonicalize both paths: macOS /var and /tmp are system symlinks.
    const parserRelative=path.relative(fs.realpathSync(root),parserPackage);
    expect(!path.isAbsolute(parserRelative)&&!parserRelative.startsWith('..'+path.sep),'parser is not installed inside project');
    const parser=req('@babel/parser');
    const parserVersion=req('@babel/parser/package.json').version;
    expect(/^7\./.test(parserVersion)&&typeof parser.parse==='function','unsupported project parser version');
    const parsed=new Map();
    function read(file){
      expect(tracked.has(file)&&supportedSource.test(file),'unsupported or untracked source: '+file);
      for(let dir=path.dirname(file);dir!=='.';dir=path.dirname(dir))expect(!fs.existsSync(path.join(root,dir,'package.json')),'nested package resolution cannot be safely scoped: '+dir);
      if(!parsed.has(file)){
        const ast=parser.parse(fs.readFileSync(path.join(root,file),'utf8'),{sourceType:'module',plugins:['typescript','jsx']});
        scan(ast);parsed.set(file,ast);
      }
      return parsed.get(file);
    }
    checkRoot(read(r.entry),root,r.entry,targets,tracked);
    const closure=new Map();
    for(const scene of scenes){
      const visited=new Set();
      function visit(file){
        if(visited.has(file))return;
        expect(file!==r.entry,'scene module imports Remotion entry');
        visited.add(file);
        for(const name of moduleImports(read(file))){
          const child=resolve(root,file,name,tracked);if(child)visit(child);
        }
      }
      visit(scene.module);closure.set(scene.id,visited);
    }
    const owners=new Map();
    for(const [id,files] of closure)for(const file of files){
      if(!owners.has(file))owners.set(file,new Set());owners.get(file).add(id);
    }
    const forcedGlobal=new Set([r.entry,...r.globalDeps]);
    const deps=Object.fromEntries([...closure].map(([id,files])=>[id,[...files].filter(f=>owners.get(f).size===1&&!forcedGlobal.has(f)).sort()]));
    return {scope:r.scope,deps,parserVersion,reason:'verified static module graph'};
  }catch(e){return {scope:'global',deps:{},reason:e.message};}
}
