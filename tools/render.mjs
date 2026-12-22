// Use the Record layout's fonts, tokens and actual Astro artwork without
// importing marketing scripts or loading the website at request time.
import {readFileSync as read,writeFileSync as write,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {transform} from "@astrojs/compiler-rs";
import {experimental_AstroContainer as AstroContainer} from "astro/container";
import {build} from "esbuild";
import {pathToFileURL} from "node:url";
const site=resolve(process.env.DJ_SITE_ROOT);
const source=f=>read(resolve(site,f),"utf8");
const root="public_html/static/";
const base=source("src/styles/record-base.css"),record=source("src/styles/record.css");
const sheet=root+"style.css";
const shared=source("scripts/app-kit/shared.css");
const rules=base.match(/:root\s*{([^}]+)}/)[1]+record.match(/\.vinyl\s*{([^}]+)}/)[1];
const tokens=[...rules.matchAll(/(--[\w-]+):\s*([^;]+);/g)]
  .filter(([,key])=>!key.startsWith("--c-")).map(([,k,v])=>"  "+k+": "+v+";").join("\n");
const fonts=[base,record].map(css=>css.match(/@font-face\s*{[^}]+}/)[0]
  .replace("../fonts/","/static/fonts/").replace("montserrat-latin-wght-normal","montserrat-latin")).join("\n");
for(const face of ["montserrat","dm-sans"])
  assert(read(root+"fonts/"+(face==="montserrat"?"montserrat-latin":face+"-latin-wght-normal")+".woff2")
    .equals(read(resolve(site,"src/fonts/"+face+"-latin-wght-normal.woff2"))));
const css=read(sheet,"utf8").split("/* Side A · Astro Components Kit")[0].trimEnd()
  .replace(/\/\* Record tokens \*\/[\s\S]*?\/\* App tokens \*\//,
    "/* Record tokens */\n"+fonts+"\n:root {\n"+tokens+"\n  /* App tokens */");
assert(css.includes("--grotesk:")&&shared.startsWith("/* Side A"));
write(sheet,css+"\n\n"+shared.trimEnd()+"\n");
mkdirSync("dist",{recursive:true});
const container=await AstroContainer.create();
for(const name of ["guest","admin","qr","tv"]){
  const outfile=resolve("dist",name+".mjs");
  await build({entryPoints:["astro/"+name+".astro"],bundle:true,format:"esm",platform:"node",
    outfile,external:["astro/*"],alias:{"@site":site},plugins:[{name:"astro",setup(b){
      b.onLoad({filter:/\.astro$/},({path})=>({contents:transform(read(path,"utf8"),{filename:path,resolvePath:x=>x}).code,loader:"ts"}));
    }}]});
  const {default:Page}=await import(pathToFileURL(outfile));
  const html=await container.renderToString(Page);
  assert(!/cloudways|<style\b|\sstyle=|<script(?![^>]*src=)/i.test(html));
  write(root+name+".html","<!doctype html>\n"+html.trim().replace(/[ \t]+$/gm,"").replace(/^<!doctype html>\s*/i,"")+"\n");
}
