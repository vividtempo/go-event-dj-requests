(() => {
    const byId=id=>document.getElementById(id);
    let config=null,eventId=null,checkout=null,generation=0,pending=null,choice='0',pollTimer;
    const status=text=>{byId('tip-status').textContent=text;};
    const source=new URLSearchParams(location.search).get('source')==='table-tent'?'table-tent':'';
    async function call(url,body) {
        const res=await fetch(url,{credentials:'same-origin',method:body===undefined?'GET':'POST',
            headers:body===undefined?{}:{'Content-Type':'application/json','X-Tip-Token':config?.token||''},
            body:body===undefined?undefined:JSON.stringify(body)});
        const data=await res.json();if(!res.ok)throw Error(data.detail||'Unable to load tips. Please try again.');return data;
    }
    function setChoice(value) {
        choice=value;byId('tip-custom').hidden=value!=='custom';
        for(const b of document.querySelectorAll('[data-tip-amount]'))b.setAttribute('aria-pressed',String(b.dataset.tipAmount===value));
        byId('submit-btn').textContent=value==='0'?'Send Request':'Send Request & Continue to Tip';
    }
    function amount() {
        if(!config?.enabled||choice==='0')return 0;
        const raw=choice==='custom'?byId('tip-amount').value.trim():choice;
        if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error('Enter a tip with up to two decimal places.');
        const cents=Math.round(Number(raw)*100);if(cents<100||cents>50000)throw Error('Choose a tip from $1 to $500.');return cents;
    }
    function storageKey(p){return 'ged-tip:'+(config?.sandbox===false?'live':'test')+':'+p.eventId+':'+(p.requestId||'request')+':'+p.amount;}
    function attempt(p) {
        try{const saved=JSON.parse(sessionStorage.getItem(storageKey(p)));if(saved?.created>Date.now()-3540000)return saved.id;}catch{}
        const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
        try{sessionStorage.setItem(storageKey(p),JSON.stringify({id,created:Date.now()}));}catch{}return id;
    }
    function clearAttempt(p){try{sessionStorage.removeItem(storageKey(p));}catch{}}
    function resetCheckout(){generation++;clearTimeout(pollTimer);checkout?.destroy();checkout=null;byId('tip-checkout').replaceChildren();}
    function cancel(){resetCheckout();pending=null;byId('tip-payment').hidden=true;byId('submit-btn').hidden=false;
        byId('tip-options').hidden=!config?.enabled;byId('requester').readOnly=false;byId('note').readOnly=false;setChoice('0');}
    async function stripeScript() {
        if(window.Stripe)return;
        if(!window.gedStripeLoading)window.gedStripeLoading=new Promise((resolve,reject)=>{
            const s=document.createElement('script');s.src='https://js.stripe.com/endive/stripe.js';
            s.onload=resolve;s.onerror=()=>{s.remove();window.gedStripeLoading=null;reject(Error('Payment form could not load. Your song request is already sent.'));};document.head.append(s);
        });await window.gedStripeLoading;
    }
    async function pollPaid(version,count=0) {
        if(version!==generation||!pending)return;
        try{const data=await call('/api/tips/'+pending.tipId);if(version!==generation)return;
            if(data.status==='paid'){byId('tip-heading').textContent='Request sent. Tip confirmed.';byId('tip-description').hidden=true;byId('tip-retry').hidden=true;status('Thank you! Your '+new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(data.amount/100)+' tip is confirmed.');clearAttempt(pending);return;}}
        catch{/* Keep waiting on a temporary connection error. */}
        byId('tip-heading').textContent='Request sent. Confirming your tip…';byId('tip-description').hidden=true;
        status('You can return to requests while confirmation finishes. Please don’t submit another payment.');
        if(count<20)pollTimer=setTimeout(()=>pollPaid(version,count+1),2000);
        else status('Confirmation is taking longer. Your tip will be recorded when Stripe confirms it. Please don’t pay again.');
    }
    async function mount() {
        resetCheckout();const version=generation;const p=pending;
        byId('tip-retry').hidden=true;status('Loading secure payment…');
        try{
            await stripeScript();if(version!==generation)return;
            const data=await call('/api/tips/checkout',{sandbox:config.sandbox!==false,event_id:p.eventId,amount:p.amount,attempt_key:p.attempt,guest_name:p.name,request_id:p.requestId});
            if(version!==generation)return;p.tipId=data.tip_id;
            if(data.status==='paid'||data.status==='complete'){await pollPaid(version);return;}
            if(data.status!=='open'){clearAttempt(p);throw Error('This payment session ended. Your request was sent; no new tip has been charged.');}
            const instance=await window.Stripe(config.publishable_key).createEmbeddedCheckoutPage({clientSecret:data.client_secret,
                onComplete:()=>{checkout?.destroy();checkout=null;pollPaid(version);}});
            if(version!==generation){instance.destroy();return;}checkout=instance;checkout.mount('#tip-checkout');status('');
        }catch(err){if(version===generation){status(err.message);byId('tip-retry').hidden=/expired|ended|event has changed/i.test(err.message);if(byId('tip-retry').hidden)clearAttempt(p);}}
    }
    async function start(p) {
        byId('tip-heading').textContent='Request sent. Complete your optional tip below.';byId('tip-description').hidden=false;
        pending={...p,attempt:attempt(p)};byId('tip-payment').hidden=false;byId('tip-options').hidden=true;
        byId('submit-btn').hidden=true;byId('change-song').disabled=true;byId('requester').readOnly=true;byId('note').readOnly=true;
        await mount();
    }
    for(const b of document.querySelectorAll('[data-tip-amount]'))b.addEventListener('click',()=>{
        setChoice(b.dataset.tipAmount);
        if(choice!=='0')call('/api/tips/visit',{event_id:eventId,source,opened:true}).catch(()=>{});
        if(choice==='custom')byId('tip-amount').focus();
    });
    byId('tip-retry').addEventListener('click',()=>{if(pending)mount();});
    byId('tip-done').addEventListener('click',()=>{cancel();document.dispatchEvent(new CustomEvent('ged-tip-finished'));});
    async function update(nextEvent) {
        if(nextEvent===eventId&&config)return;
        if(pending)cancel();eventId=nextEvent;byId('tip-options').hidden=true;
        try{const c=await call('/api/tips/config');if(nextEvent!==eventId)return;
            config={...c,enabled:c.enabled&&c.event_id===eventId};byId('tip-mode-badge').hidden=c.sandbox===false;byId('tip-options').hidden=!config.enabled;
            document.dispatchEvent(new CustomEvent('ged-tips-enabled',{detail:config.enabled}));
            if(config.enabled)call('/api/tips/visit',{event_id:eventId,source}).catch(()=>{});
        }catch{config=null;}
    }
    window.gedTips={amount,start,cancel,isPaying:()=>Boolean(pending)};
    document.addEventListener('ged-board',e=>update(e.detail.event?.id??null));
})();
