import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const browser=await chromium.launch({channel:"chrome"});
try{
 const page=await browser.newPage({reducedMotion:"reduce"});
 page.setDefaultTimeout(6000);
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",route=>{
   const u=new URL(route.request().url()),path=u.pathname;
   if(u.host!=="fixture.test")return route.abort();
   if(path.startsWith("/api/tv/"))return route.fulfill({json:{title:"Reception on the Emerald Coast",show_requests:true,requests_open:true,
     interval_seconds:15,request_count:10,guest_count:6,slides:[],request_url:"https://fixture.test/requests",
     requests:Array.from({length:10},(_,i)=>({title:"Dancing until the sun comes up",artist:"Test artist",votes:i,status:i%2?"accepted":"pending"}))}});
   if(path==="/api/admin/qr-link")return route.fulfill({json:{url:"https://fixture.test/requests",is_configured:true}});
   if(path==="/api/board")return route.fulfill({json:{state:"none",links:{},requests:[]}});
   if(path.startsWith("/api/"))return route.fulfill({status:401,json:{detail:"Sign in"}});
   return route.fulfill({path:"public_html"+(path.startsWith("/tv/")?"/static/tv.html":path)});
 });
 for(const [name,selector] of [["tv","#pending-list .song-row"],["qr","#print"],["admin","#login-btn"],["guest","#closed-message"]]){
   for(const width of name==="tv"?[1280,1920,3840]:[320,390,1440]){
     const height=name==="tv"?width*9/16:840;
     await page.setViewportSize({width,height});
     await page.goto("https://fixture.test/"+(name==="tv"?"tv/"+"a".repeat(64):"static/"+name+".html"));
     await page.locator(selector).first().waitFor();
     await page.evaluate(()=>document.fonts.ready);
     assert.ok(await page.evaluate(()=>document.compatMode==="CSS1Compat"&&document.documentElement.scrollWidth<=innerWidth+1),name+" "+width);
     if(name==="tv"){
       assert.equal(await page.locator(".song-row").count(),10);
       assert.ok(await page.locator(".song-row").last().evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
     }
     if(process.env.SHOTS&&width<1500)await page.screenshot({path:".local/"+name+width+".png"});
   }
 }
 assert.deepEqual(errors,[]);
 console.log("Passed TV, QR, sign-in and closed states");
}finally{await browser.close()}
