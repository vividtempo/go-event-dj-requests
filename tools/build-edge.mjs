import {build} from "esbuild";
import {readFileSync,writeFileSync,readdirSync,lstatSync,mkdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve,extname} from "node:path";
import assert from "node:assert/strict";
const dir=resolve(process.env.GED_LAUNCH_ROOT,"production");
const files={},templates={},assets={},manifest={};
const types={".js":"application/javascript",".json":"application/json",".webmanifest":"application/manifest+json",".css":"text/css",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".woff2":"font/woff2",".md":"text/markdown",".txt":"text/plain"};
function add(path){
 const disk="public_html"+path;
 const entry=lstatSync(disk);
 assert(!entry.isSymbolicLink()&&!path.includes("/."));
 if(entry.isDirectory())return readdirSync(disk).forEach(name=>add(path+"/"+name));
 const type=types[extname(path)];
 if(!type)return;
 const bytes=readFileSync(disk);
 assert(!/cloudways|config\.php|[rs]k_(live|test)_[A-Za-z0-9]{12}/i.test(bytes.toString("utf8")),path);
 const digest=createHash("sha256").update(bytes).digest("hex");
 files[path]=digest.slice(0,12);
 const hash=digest.slice(0,32);
 manifest[path]={hash,size:bytes.length};
 assets[hash]={type,body:bytes.toString("base64")};
}
add("/static");add("/dj-sw.js");
for(const page of ["guest","admin","qr","tv"]){
 const html=readFileSync("public_html/static/"+page+".html","utf8");
 templates[page]=html.replace(/((?:href|src)=")(\/static\/[\w.\/-]+\.(?:js|css))(?:\?[^"]*)?"/g,(_,attribute,url)=>{
   assert(files[url],url);
   return attribute+url+"?v="+files[url]+'"';
 });
}
const csp=readFileSync("public_html/index.php","utf8").match(/header\("Content-Security-Policy: ([^"]+)"\)/)[1];
assert(csp.includes("frame-ancestors 'none'")&&!csp.includes("$"));
const release={app:"requests",files,templates,csp};
mkdirSync("dist",{recursive:true});
await build({entryPoints:[resolve(dir,"backend/edge.js")],external:["cloudflare:workers"],
 bundle:true,format:"esm",minify:true,define:{RELEASE:JSON.stringify(release)},outfile:"dist/edge.js"});
const code=readFileSync("dist/edge.js","utf8");
assert(code.includes(".BACKEND.handle(")&&!(/cloudways|IMPORT_KEY|config\.php|\.VAULT\./i.test(code)));
writeFileSync("dist/release.json",JSON.stringify(release));
writeFileSync("dist/upload.json",JSON.stringify({manifest,assets,code}));
console.log(Object.keys(files).length,"assets");
