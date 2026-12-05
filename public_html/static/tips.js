(() => {
    const byId=id=>document.getElementById(id);
    let config=null,eventId=null,checkout=null,generation=0,pending=null,choice='0',pollTimer,busy=false,returnHandled=false;
    const status=text=>{byId('tip-status').textContent=text;};
    const source=new URLSearchParams(location.search).get('source')==='table-tent'?'table-tent':'';
    const returnedTip=new URLSearchParams(location.search).get('tip_return');
    if(returnedTip){const url=new URL(location.href);for(const key of ['payment_intent','payment_intent_client_secret','redirect_status','tip_return'])url.searchParams.delete(key);history.replaceState(null,'',url);}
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
    function resetCheckout(){generation++;clearTimeout(pollTimer);checkout?.destroy();checkout=null;byId('tip-checkout').replaceChildren();byId('tip-checkout').classList.remove('express-payment');busy=false;byId('tip-done').disabled=false;}
    function cancel(){if(busy)return;resetCheckout();pending=null;byId('tip-payment').hidden=true;byId('submit-btn').hidden=false;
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
            if(data.status==='paid'){byId('tip-heading').textContent='Request sent. Tip confirmed.';byId('tip-description').hidden=true;byId('tip-retry').hidden=true;status('Thank you! Your '+new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(data.amount/100)+' tip is confirmed.');clearAttempt(pending);try{sessionStorage.removeItem('ged-tip-return');}catch{}return;}
            if(data.status==='canceled'||data.status==='expired'){status('This tip was not completed. Your song request is already sent.');return;}}
        catch{/* Keep waiting on a temporary connection error. */}
        byId('tip-heading').textContent='Request sent. Confirming your tip…';byId('tip-description').hidden=true;
        status('You can return to requests while confirmation finishes. Please don’t submit another payment.');
        if(count<20)pollTimer=setTimeout(()=>pollPaid(version,count+1),3000);
        else status('Confirmation is taking longer. Your tip will be recorded when Stripe confirms it. Please don’t pay again.');
    }
    function mountExpress(stripe,data,version,p) {
        const container=byId('tip-checkout');
        container.classList.add('express-payment');
        container.innerHTML='<div class="tip-summary"><div><span class="tip-summary-label">Tip to your DJ</span><span class="tip-summary-note">One-time payment</span></div><strong class="tip-total"></strong></div><div class="tip-wallet-section"><p class="tip-method-label">Express pay</p><div id="tip-wallets"></div></div><div id="tip-divider" class="tip-divider"><span>or</span></div><button type="button" id="tip-more" class="btn tip-card-toggle" aria-expanded="false" aria-controls="tip-card-area"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 9h20M6 15h4"/></svg><span>Card or Cash App Pay</span><span class="tip-toggle-arrow" aria-hidden="true">›</span></button><div id="tip-card-area" hidden><div id="tip-card"></div><button type="button" id="tip-pay" class="btn primary full space-top"></button></div><p class="tip-secure"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>Secure payment with Stripe</p>';
        const total=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(p.amount/100);
        container.querySelector('.tip-total').textContent=total;
        byId('tip-pay').textContent='Pay '+total+' tip';
        // Stripe renders in an iframe: bridge the global CSS tokens through its Appearance API.
        const theme=getComputedStyle(document.documentElement);
        const token=name=>theme.getPropertyValue(name).trim();
        const stylesheet=document.querySelector('link[rel="stylesheet"]');
        const elements=stripe.elements({clientSecret:data.client_secret,
            fonts:[{cssSrc:new URL(stylesheet.getAttribute('href'),location.origin).href}],
            appearance:{theme:'night',variables:{
                colorPrimary:token('--red'),colorText:token('--text'),colorTextSecondary:token('--muted'),
                colorBackground:token('--navy-deep'),colorDanger:token('--rose'),
                borderRadius:token('--radius-control'),fontFamily:token('--font-ui'),
                fontWeightMedium:token('--weight-label'),fontWeightBold:token('--weight-emphasis'),
                spacingUnit:token('--space-1'),gridRowSpacing:token('--space-3'),gridColumnSpacing:token('--space-3')
            }}});
        const express=elements.create('expressCheckout',{buttonHeight:48,layout:{maxColumns:2,overflow:'never'},buttonType:{applePay:'plain',googlePay:'plain'},paymentMethods:{applePay:'always',googlePay:'always'},paymentMethodOrder:['apple_pay','google_pay','link','amazon_pay']});
        const payment=elements.create('payment',{layout:'tabs',fields:{billingDetails:{address:'if_required'}},wallets:{applePay:'never',googlePay:'never',link:'never'}});
        let cardMounted=false;
        function showCard(){byId('tip-card-area').hidden=false;byId('tip-more').hidden=true;byId('tip-more').setAttribute('aria-expanded','true');if(!cardMounted){payment.mount('#tip-card');cardMounted=true;}}
        byId('tip-more').addEventListener('click',showCard);
        function noWallets(){container.querySelector('.tip-wallet-section').hidden=true;byId('tip-divider').hidden=true;showCard();}
        express.on('ready',event=>{if(version!==generation)return;if(!event.availablePaymentMethods||!Object.values(event.availablePaymentMethods).some(Boolean))noWallets();});
        express.on('loaderror',()=>{if(version===generation)noWallets();});
        async function pay(){
            if(busy||version!==generation)return;
            busy=true;byId('tip-pay').disabled=true;byId('tip-done').disabled=true;status('Confirming your tip…');
            try{
                const submitted=await elements.submit();if(submitted.error)throw submitted.error;
                if(version!==generation)return;
                const returnUrl=new URL('/requests',location.origin);returnUrl.searchParams.set('tip_return',p.tipId);
                try{sessionStorage.setItem('ged-tip-return',JSON.stringify({...p,sandbox:config.sandbox!==false}));}catch{}
                const result=await stripe.confirmPayment({elements,clientSecret:data.client_secret,confirmParams:{return_url:returnUrl.href},redirect:'if_required'});
                if(version!==generation)return;
                if(result.error)throw result.error;
                // Only the server's verified Stripe response can mark a tip paid.
                checkout?.destroy();checkout=null;container.replaceChildren();await pollPaid(version);
            }catch(err){if(version===generation)status(err.message||'Payment could not be confirmed. Retry with the same payment form.');}
            finally{if(version===generation){busy=false;byId('tip-done').disabled=false;const button=byId('tip-pay');if(button)button.disabled=false;}}
        }
        express.on('confirm',pay);byId('tip-pay').addEventListener('click',pay);
        express.mount('#tip-wallets');
        return {destroy(){express.destroy();payment.destroy();}};
    }
    async function mount() {
        resetCheckout();const version=generation;const p=pending;
        byId('tip-retry').hidden=true;status('Loading secure payment…');
        try{
            await stripeScript();if(version!==generation)return;
            const data=await call('/api/tips/checkout',{sandbox:config.sandbox!==false,event_id:p.eventId,amount:p.amount,attempt_key:p.attempt,guest_name:p.name,request_id:p.requestId});
            if(version!==generation)return;p.tipId=data.tip_id;
            if(data.status==='paid'||data.status==='complete'||data.status==='processing'){await pollPaid(version);return;}
            if(data.status!=='open'){clearAttempt(p);throw Error('This payment session ended. Your request was sent; no new tip has been charged.');}
            if(data.flow==='express'){checkout=mountExpress(window.Stripe(config.publishable_key),data,version,p);status('');return;}
            const instance=await window.Stripe(config.publishable_key).createEmbeddedCheckoutPage({clientSecret:data.client_secret,
                onComplete:()=>{checkout?.destroy();checkout=null;pollPaid(version);}});
            if(version!==generation){instance.destroy();return;}checkout=instance;checkout.mount('#tip-checkout');status('');
        }catch(err){if(version===generation){status(err.message);byId('tip-retry').hidden=/expired|ended|event has changed/i.test(err.message);if(byId('tip-retry').hidden)clearAttempt(p);}}
    }
    async function start(p) {
        byId('tip-heading').textContent='Your request is sent. Finish your tip.';byId('tip-description').textContent='Tips are optional and don’t change the song queue.';byId('tip-description').hidden=false;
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
    byId('tip-done').addEventListener('click',()=>{if(busy)return;cancel();document.dispatchEvent(new CustomEvent('ged-tip-finished'));});
    async function update(nextEvent) {
        if(nextEvent===eventId&&config)return;
        if(pending)cancel();eventId=nextEvent;byId('tip-options').hidden=true;
        try{const c=await call('/api/tips/config');if(nextEvent!==eventId)return;
            config={...c,enabled:c.enabled&&c.event_id===eventId};byId('tip-mode-badge').hidden=c.sandbox===false;byId('tip-options').hidden=!config.enabled;
            document.dispatchEvent(new CustomEvent('ged-tips-enabled',{detail:config.enabled}));
            if(config.enabled)call('/api/tips/visit',{event_id:eventId,source}).catch(()=>{});
            if(!returnHandled&&returnedTip&&!pending&&/^[a-f0-9]{32}$/.test(returnedTip)){
                returnHandled=true;
                let saved=null;try{saved=JSON.parse(sessionStorage.getItem('ged-tip-return'));}catch{}
                // The guest-owned server lookup works even after the event closes or
                // storage is unavailable. The return URL is never proof of payment.
                pending=saved&&saved.tipId===returnedTip&&saved.sandbox===(config.sandbox!==false)?saved:{tipId:returnedTip};
                byId('tip-payment').hidden=false;byId('tip-options').hidden=true;byId('submit-btn').hidden=true;
                byId('entry').classList.remove('hidden');byId('song-details').classList.remove('hidden');byId('catalog-entry').classList.add('hidden');
                byId('change-song').disabled=true;byId('requester').readOnly=true;byId('note').readOnly=true;
                await pollPaid(generation);
            }
        }catch{config=null;}
    }
    window.gedTips={amount,start,cancel,isPaying:()=>Boolean(pending)};
    document.addEventListener('ged-board',e=>update(e.detail.event?.id??null));
})();
