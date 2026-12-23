// Use the Record layout's fonts, tokens and actual Astro artwork without
// importing marketing scripts or loading the website at request time.
import {readFileSync as read,writeFileSync as write,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import postcss from "postcss";
import {transform} from "@astrojs/compiler-rs";
import {experimental_AstroContainer as AstroContainer} from "astro/container";
import {build,transformSync} from "esbuild";
import {pathToFileURL} from "node:url";
const site=resolve(process.env.DJ_SITE_ROOT);
const source=f=>read(resolve(site,f),"utf8");
const root="public_html/static/";
const base=source("src/styles/record-base.css"),record=source("src/styles/record.css");
const sheet=root+"style.css";
// Import the public Record components with the matching styles. Keep marketing
// analytics, consent and inquiry scripts outside the private application.
const component=name=>source("src/components/record/"+name+".astro");
const sleeve=component("Sleeve"),logo=component("Logo");
const style=s=>s.match(/<style>([\s\S]+?)<\/style>/)[1].replaceAll(":global(svg)","svg");
const script=sleeve.match(/<script>([\s\S]+?)<\/script>/)[1];
write(root+"sleeve.js",transformSync(script,{loader:"ts",format:"iife"}).code);
const variables=s=>s.match(/(?:^|\n)(?::root|\.vinyl)\s*{([^}]+)}/)[1];
const tokens=(variables(base)+variables(record)).match(/--[\w-]+:[^;]+;/g);
const region=(s,from,to)=>s.slice(s.indexOf(from),s.indexOf(to));
const fonts=[base,record].map(css=>css.match(/@font-face\s*{[^}]+}/)[0]
  .replace("../fonts/","/static/fonts/").replace("montserrat-latin-wght-normal","montserrat-latin")).join("\n");
for(const face of ["montserrat","dm-sans"])
  assert(read(root+"fonts/"+(face==="montserrat"?"montserrat-latin":face+"-latin-wght-normal")+".woff2")
    .equals(read(resolve(site,"src/fonts/"+face+"-latin-wght-normal.woff2"))));
// Astro styles are normally scoped by the site build. Restore that boundary
// when composing the corresponding slotted sections in the standalone app.
function sectionRules(name,scope) {
  const css=postcss.parse(style(component(name)));
  css.walkRules(rule=>{
    rule.selectors=rule.selectors.map(selector=>{
      if(selector.startsWith(scope))return selector;
      // The FAQ plus animation belongs to the summary icon only.
      if(selector===".heading a")selector=".heading a:not(.action)";
      if(selector==="details[open] span")selector="details[open] summary > span";
      return scope+" "+selector;
    });
    if(name==="Services"&&rule.selector===".studio summary"){
      rule.selector+=", .service-list .service-command, .service-list > .btn";
    }
  });
  return css.toString();
}
const siteCSS=[base.slice(base.indexOf("* {")),record.slice(record.indexOf(".vinyl .mast {")),
  style(logo),style(sleeve),sectionRules("Services",".studio"),sectionRules("Questions",".answers")].join("\n").replace(/\.vinyl\s*{\s*--space:[^}]+}/g,"");
// Keep every imported color in the same token block, including record grooves.
const colors=new Map();
const template=siteCSS.replace(/#[a-f\d]{3,8}\b|\brgba?\([^)]+\)/ig,value=>{
  if(!colors.has(value))colors.set(value,"--record-color-"+(colors.size+1));
  return "var("+colors.get(value)+")";
});
const canonical=[...new Map(tokens.map(rule=>[rule.split(":")[0],rule])).values()];
const imported=canonical.concat(Array.from(colors,([v,k])=>k+": "+v+";")).join("\n  ");
const prior=read(sheet,"utf8");
const local=region(prior,"/* App tokens */","/* Record components */");
assert(local.includes("--font-ui:")&&template.includes(".pressing")&&template.includes(".mast"));
const controls=prior.slice(prior.indexOf("/* BASE, TYPE, AND SHARED COMPONENTS */"));
write(sheet,"/* Generated from the Go Event DJ Record theme by tools/render.mjs */\n"+fonts+"\n:root {\n  "+imported+"\n  "+local+
  "/* Record components */\n"+template.trim()+"\n\n"+controls);
function prepare(path){
  let text=read(path,"utf8");
  if(!path.startsWith(site+"/"))return text;
  text=text.replace(/<(script|style)>[\s\S]*?<\/\1>/g,"");
  if(path.endsWith("/Logo.astro"))text=text.replace("import { site } from '../../site'","const site={logo:'/static/images/go-event-dj-logo.svg'}");
  if(path.endsWith("/Arrow.astro"))text=text.replace(/style=\{[^}]+\}[^}]*\}/,'class={angle===-90?"arrow-up":angle===90?"arrow-down":"arrow-out"}');
  if(path.endsWith("/Sleeve.astro"))text=text.replaceAll("/images/sam.webp","/static/images/sam.webp");
  return text;
}
mkdirSync("dist",{recursive:true});
const container=await AstroContainer.create();
for(const name of ["guest","admin","qr","tv"]){
  const outfile=resolve("dist",name+".mjs");
  await build({entryPoints:["astro/"+name+".astro"],bundle:true,format:"esm",platform:"node",
    outfile,external:["astro/*"],alias:{"@site":site},plugins:[{name:"astro",setup(b){
      b.onLoad({filter:/\.astro$/},({path})=>({contents:transform(prepare(path),{filename:path,resolvePath:x=>x}).code,loader:"ts"}));
    }}]});
  const {default:Page}=await import(pathToFileURL(outfile));
  const html=await container.renderToString(Page);
  assert(!/cloudways|<style\b|\sstyle=|<script(?![^>]*src=)/i.test(html));
  write(root+name+".html","<!doctype html>\n"+html.trim().replace(/[ \t]+$/gm,"").replace(/^<!doctype html>\s*/i,"")+"\n");
}
