(() => {
    const panel=document.createElement('section');panel.className='panel';
    panel.innerHTML='<h2>Stripe tips</h2><p class="muted small">Connect your Go Event DJ Stripe account to accept tips inside song requests.</p><p id="stripe-setup-status" role="status">Checking setup…</p><form id="stripe-setup-form" class="stack" autocomplete="off"><div class="field"><label for="stripe-mode">Payment mode</label><select id="stripe-mode"><option value="test">Sandbox — test payments</option><option value="live">Live — real payments</option></select></div><p id="stripe-mode-help" class="small muted"></p><div class="field"><label for="stripe-pk">Publishable key</label><input id="stripe-pk" type="password" autocomplete="off" spellcheck="false" placeholder="pk_test_…"></div><div class="field"><label for="stripe-sk">Restricted or secret key</label><input id="stripe-sk" type="password" autocomplete="new-password" spellcheck="false" placeholder="rk_test_… or sk_test_…"></div><p class="small muted">Enter keys from your Go Event DJ account. Keys stay in private server configuration. Leave a saved key blank to keep it. Both keys are required when changing modes.</p><details><summary>Existing webhook signing secret (optional)</summary><div class="field"><label for="stripe-wh">Signing secret</label><input id="stripe-wh" type="password" autocomplete="new-password" spellcheck="false" placeholder="whsec_…"></div><p class="small muted">Leave blank to set up payment notifications automatically.</p></details><div class="actions"><button class="btn primary" id="stripe-save">Save & enable sandbox tips</button><button type="button" class="btn ghost" id="stripe-disable" hidden>Disable tips</button></div></form>';
    document.getElementById('settings-tab').prepend(panel);
    const get=id=>document.getElementById(id);let saved=null;
    function modeUI(){const mode=get('stripe-mode').value,live=mode==='live',same=saved?.mode===mode;
        get('stripe-mode-help').textContent=live?'Live mode accepts real payments. Saving sets up a live webhook and wallet domain registration.':'Sandbox mode uses test payments only.';
        get('stripe-save').textContent=live?'Save & enable live tips':'Save & enable sandbox tips';
        for(const [id,exists,prefix] of [['stripe-pk',saved?.has_publishable_key,'pk_'+mode+'_…'],['stripe-sk',saved?.has_secret_key,'rk_'+mode+'_… or sk_'+mode+'_…'],['stripe-wh',saved?.has_webhook_secret,'whsec_…']])get(id).placeholder=same&&exists?'Saved securely — leave blank to keep':prefix;
    }
    function render(s){saved=s;get('stripe-mode').value=s.mode||'test';
        get('stripe-setup-status').textContent=s.enabled?(s.sandbox?'Sandbox tips are enabled.':'Live tips are enabled — real payments.')+(s.account_name?' Connected to '+s.account_name+'.':''):s.has_secret_key?'Keys saved. Setup is not complete yet.':'Add your Stripe keys to enable tips.';
        get('stripe-disable').hidden=!s.enabled;modeUI();}
    async function refresh(){try{render(await api('/api/admin/stripe'));}catch(e){get('stripe-setup-status').textContent=e.message;}}
    document.querySelector('[data-tab="settings"]').addEventListener('click',refresh);
    get('stripe-mode').addEventListener('change',()=>{for(const id of ['stripe-pk','stripe-sk','stripe-wh'])get(id).value='';modeUI();});
    get('stripe-setup-form').addEventListener('submit',async e=>{e.preventDefault();const button=get('stripe-save');button.disabled=true;get('stripe-disable').disabled=true;get('stripe-setup-status').textContent='Connecting Stripe and setting up payment notifications…';
        try{const data=await api('/api/admin/stripe','POST',{mode:get('stripe-mode').value,publishable_key:get('stripe-pk').value,secret_key:get('stripe-sk').value,webhook_secret:get('stripe-wh').value});
            for(const id of ['stripe-pk','stripe-sk','stripe-wh'])get(id).value='';render(data);if(data.wallet_note)get('stripe-setup-status').textContent+=' '+data.wallet_note;
        }catch(err){get('stripe-setup-status').textContent=err.message;}finally{button.disabled=false;get('stripe-disable').disabled=false;}});
    get('stripe-disable').addEventListener('click',async()=>{try{render(await api('/api/admin/stripe','POST',{action:'disable'}));}catch(e){get('stripe-setup-status').textContent=e.message;}});
    document.getElementById('logout').addEventListener('click',()=>{for(const id of ['stripe-pk','stripe-sk','stripe-wh'])get(id).value='';});modeUI();
})();
