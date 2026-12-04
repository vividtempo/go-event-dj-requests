// Run with PHP_WASM_DIR pointing to installed @php-wasm/node and universal packages.
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const runtime=resolve(process.env.PHP_WASM_DIR||'node_modules');
const {PHP,loadPHPRuntime}=await import(pathToFileURL(resolve(runtime,'@php-wasm/universal/index.js')));
const {getPHPLoaderModule}=await import(pathToFileURL(resolve(runtime,'@php-wasm/node/index.js')));
const php=new PHP(await loadPHPRuntime(await getPHPLoaderModule('8.3'),{processId:11}));
function copy(dir,dest) {php.mkdir(dest);for(const f of readdirSync(dir,{withFileTypes:true})){if(f.isDirectory())copy(resolve(dir,f.name),dest+'/'+f.name);else php.writeFile(dest+'/'+f.name,readFileSync(resolve(dir,f.name)));}}
const root=resolve(new URL('..',import.meta.url).pathname);
copy(resolve(root,'private'),'/private');php.mkdir('/tests');
php.writeFile('/tests/stripe-tips.php',readFileSync(resolve(root,'tests/stripe-tips.php')));
try {const result=await php.run({scriptPath:'/tests/stripe-tips.php'});assert.equal(result.errors,'');assert.equal(result.exitCode,0,result.text);console.log(result.text.trim());}
finally {php.exit();}
