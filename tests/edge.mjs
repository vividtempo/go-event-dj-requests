import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {application}=await import(pathToFileURL(resolve(process.env.GED_LAUNCH_ROOT,"production/app.js")));
const release=JSON.parse(readFileSync("dist/release.json"));
const host="https://requests.goeventdj.com";
const env={ASSETS:{fetch:r=>{
  assert(!r.headers.has("cookie")&&!new URL(r.url).search);
  return new Response(readFileSync("public_html"+new URL(r.url).pathname));
}}};
const get=(path,handler=()=>assert.fail(path))=>application(new Request(host+path),env,release,handler);
for(const path of Object.keys(release.files))assert.equal((await get(path+"?private=1")).status,200);
for(const path of ["/requests","/admin","/tv/"+"a".repeat(64),"/qr"]){
 const r=await get(path+"?private=1",()=>new Response("ok",{headers:{"Content-Type":"text/html"}}));
 assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"private, no-store");
 const s=await r.text();
 assert(!s.includes("private=1")&&!/cloudways/i.test(s));
 assert(s.includes("style.css?v="+release.files["/static/style.css"]));
}
assert.equal((await get("/qr",()=>new Response(null,{status:401}))).status,401);
assert.equal((await get("/static/qr.html")).status,404);
for(const path of ["/api/stripe/webhook","/api/requests","/api/v1/events/planner-sync","/api/admin/login"]){
 const post=new Request(host+path,{method:"POST",body:"original",headers:{Cookie:"test=fixture"}});
 const r=await application(post,env,release,async req=>{
   assert.equal(req,post);assert.equal(await req.text(),"original");
   return new Response(null,{status:204,headers:{"set-cookie":"fixture"}});
 });
 assert.equal(r.headers.get("set-cookie"),"fixture");
}
console.log("Asset isolation, private pages, QR gate and unmodified payment, planner and request traffic passed");
