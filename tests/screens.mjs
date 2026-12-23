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
   // Use a square stand-in to check QR geometry without calling the provider.
   if(u.host==="api.qrserver.com")return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="white"/><text x="200" y="210" text-anchor="middle" font-size="28">QR fixture</text></svg>'});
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
   for(const width of name==="tv"?[390,768,1280,1920,3840]:[320,390,1440]){
     const height=name==="tv"?(width===390?844:width===768?1024:width*9/16):840;
     await page.setViewportSize({width,height});
     await page.goto("https://fixture.test/"+(name==="tv"?"tv/"+"a".repeat(64):"static/"+name+".html"));
     await page.locator(selector).first().waitFor();
     await page.evaluate(()=>document.fonts.ready);
     assert.ok(await page.evaluate(()=>document.compatMode==="CSS1Compat"&&document.documentElement.scrollWidth<=innerWidth+1),name+" "+width);
     if(name==="tv"){
       const rows=width<700?2:5;
       for(const list of ['pending','accepted']){
         assert.equal(await page.locator('#'+list+'-list .song-row').count(),rows);
       }
       const checkScreen=async()=>{
         const errors=await page.evaluate(()=>{
           const issues=[];
           const rect=e=>e.getBoundingClientRect();
           const qr=rect(document.querySelector('#request-qr'));
           const title=rect(document.querySelector('#event-title')),button=rect(document.querySelector('#fullscreen'));
           if(title.top<button.bottom && title.right>button.left)issues.push('title overlaps fullscreen');
           if(Math.abs(qr.width-qr.height)>1||qr.width<innerWidth*.14)issues.push('QR dimensions '+qr.width+'x'+qr.height);
           for(const el of document.querySelectorAll('.song-row,.tv-qr-copy,.tv-qr-address,.tv-footer')){
             const box=rect(el);
             if(box.bottom>innerHeight+1||box.right>innerWidth+1)issues.push('off screen '+el.className);
             if(el.matches('.song-row')){
               for(const child of el.children){
                 const bounds=rect(child);
                 if(bounds.top<box.top-1||bounds.bottom>box.bottom+1)issues.push(child.className+' overlaps its row');
               }
             }
           }
           return [...new Set(issues)];
         });
         assert.deepEqual(errors,[],width+': '+errors.join(', '));
       };
       await checkScreen();
       if(process.env.SHOTS)await page.screenshot({path:".local/tv"+width+".png"});
       await page.evaluate(()=>{
         document.querySelector('#event-title').textContent='A very long event title '.repeat(5);
         document.querySelector('#qr-caption').textContent='Stay connected with Go Event DJ';
         document.querySelector('#qr-detail').textContent='Requests for this event are closed';
       });
       await checkScreen();
     }
     if(process.env.SHOTS&&name!=="tv"&&width<1500)await page.screenshot({path:".local/"+name+width+".png"});
   }
 }
 assert.deepEqual(errors,[]);
 console.log("Passed TV, QR, sign-in and closed states");
}finally{await browser.close()}
