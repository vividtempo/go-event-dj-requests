import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const {JSDOM}=createRequire(import.meta.url)('jsdom');
const root=new URL('../public_html/static/',import.meta.url);
const tick=()=>new Promise(r=>setTimeout(r,20));
async function scenario(wallets){
 const dom=new JSDOM(readFileSync(new URL('guest.html',root),'utf8'),{url:'https://ged.test/requests',runScripts:'outside-only'});
 const w=dom.window,d=w.document;let confirmed=0,paid=false,release,submittedError=null;const handlers={};let mountedCard=false;
 w.setInterval=()=>0;
 w.Stripe=()=>({elements:()=>({
  create:(type,options)=>({on:(name,fn)=>{if(type==='expressCheckout')handlers[name]=fn;},mount:()=>{if(type==='payment')mountedCard=true;else queueMicrotask(()=>handlers.ready({availablePaymentMethods:wallets?{applePay:true}:null}));},destroy:()=>{}}),
  submit:async()=>({error:submittedError})}),
  confirmPayment:async options=>{confirmed++;assert.equal(options.redirect,'if_required');assert.match(options.confirmParams.return_url,/tip_return=a{32}/);await new Promise(r=>release=r);return {paymentIntent:{status:'succeeded'}};}});
 w.fetch=async(url,opts={})=>({ok:true,json:async()=>{
  if(url==='/api/board')return {state:'open',event:{id:1,name:'Test'},requests:[],active_guests:1,links:{}};
  if(url==='/api/tips/config')return {enabled:true,event_id:1,token:'token',publishable_key:'pk_test_fixture',sandbox:true,flow:'express'};
  if(url==='/api/requests')return {ok:true,request_id:77};
  if(url==='/api/tips/checkout')return {tip_id:'a'.repeat(32),client_secret:'fixture',status:'open',flow:'express'};
  return {status:paid?'paid':'pending',amount:500};
 }});
 for(const script of ['icons.js','tracks.js','guest.js','tips.js'])w.eval(readFileSync(new URL(script,root),'utf8'));
 await tick();w.choose({title:'Test song',artist:'Test artist'});d.querySelector('[data-tip-amount="5"]').click();d.getElementById('entry').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
 assert.equal(d.getElementById('tip-card-area').hidden,wallets);
 assert.equal(mountedCard,!wallets,'card fallback opens automatically without wallets');
 if(wallets){d.getElementById('tip-more').click();assert.equal(mountedCard,true);}
 submittedError={message:'Check your card details'};d.getElementById('tip-pay').click();await tick();
 assert.equal(confirmed,0);assert.match(d.getElementById('tip-status').textContent,/Check your card/);assert.equal(d.getElementById('tip-pay').disabled,false);
 submittedError=null;
 handlers.confirm();handlers.confirm();await tick();assert.equal(confirmed,1,'wallet double confirm cannot duplicate payment');
 assert.equal(d.getElementById('tip-done').disabled,true);assert.ok(JSON.parse(w.sessionStorage.getItem('ged-tip-return')).tipId);
 release();await tick();assert.doesNotMatch(d.getElementById('tip-status').textContent,/tip is confirmed/,'browser success alone is not proof');
 // Restore the redirect state into a fresh page to exercise real return navigation.
 const saved=w.sessionStorage.getItem('ged-tip-return');w.close();
 for(const closed of [false,true]){
  const rd=new JSDOM(readFileSync(new URL('guest.html',root),'utf8'),{url:'https://ged.test/requests?tip_return='+ 'a'.repeat(32)+'&payment_intent_client_secret=secret&redirect_status=succeeded',runScripts:'outside-only'});
  const rw=rd.window;rw.setInterval=()=>0;if(!closed)rw.sessionStorage.setItem('ged-tip-return',saved);paid=true;
  rw.fetch=async(url,options)=>{
   if(closed&&url==='/api/board')return {ok:true,json:async()=>({state:'closed',event:null,requests:[],links:{}})};
   if(closed&&url==='/api/tips/config')return {ok:true,json:async()=>({enabled:false,event_id:null,sandbox:true})};
   return w.fetch(url,options);
  };
  for(const script of ['icons.js','tracks.js','guest.js','tips.js'])rw.eval(readFileSync(new URL(script,root),'utf8'));
  await tick();assert.equal(rw.location.search,'');assert.equal(rw.document.getElementById('song-details').classList.contains('hidden'),false);
  assert.equal(rw.document.getElementById('entry').classList.contains('hidden'),false);
  assert.match(rw.document.getElementById('tip-status').textContent,/tip is confirmed/,'return works after event closes without saved browser state');rw.close();
 }
}
await scenario(true);await scenario(false);
console.log('Express UI passed: wallet-first layout, automatic fallback, validation errors, duplicate confirmation, server verification, redirect recovery and URL secret cleanup.');
