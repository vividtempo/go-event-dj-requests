const $ = id=>document.getElementById(id);
let csrf='', events=[],selectedEvent=Number(new URLSearchParams(location.search).get('event'))||null, songs=[], scheduleConflict=false, statusFilter='queue';
function msg(text,bad=false){const x=$('flash');x.textContent=text;x.className='flash'+(bad?' bad':'');clearTimeout(window.flashTimer);window.flashTimer=setTimeout(()=>x.className='hidden',5500)}
async function api(url, method='GET', body=null){const headers={};if(body!==null)headers['content-type']='application/json';if(csrf&&method!=='GET')headers['x-csrf-token']=csrf;const res=await fetch(url,{method,headers,credentials:'same-origin',body:body!==null?JSON.stringify(body):undefined});const data=await res.json().catch(()=>({}));if(!res.ok){if(res.status===401&&url!=='/api/admin/login')showLogin();throw Error(data.detail||'Request failed')}return data;}
function showLogin(){$('login-screen').className='record-store login';$('dashboard').className='hidden';csrf='';clearApiKey()}
function showDashboard(){$('login-screen').className='hidden';$('dashboard').className='';djAlerts.setup();}
function btn(text,action,variant='small'){const b=el('button','btn '+variant,text);b.type='button';b.addEventListener('click',action);return b}
function recordButton(text,action,kind='line') {
    const button=el('button',kind,text);
    button.type='button';
    if(kind==='action'||kind==='line')button.append($('record-arrow').content.cloneNode(true));
    button.addEventListener('click',action);
    return button;
}
function serviceCommand(number,label,action) {
    const button=$('record-command').content.firstElementChild.cloneNode(true);
    button.querySelector('.eyebrow').textContent='A'+number;
    button.querySelector('[data-label]').textContent=label;
    button.addEventListener('click',action);
    return button;
}
function options(parent,items){parent.replaceChildren(...items)}
function selectedTab(name){for(const b of document.querySelectorAll('[data-tab]'))b.classList.toggle('active',b.dataset.tab===name);for(const id of ['live','events','settings'])$(id+'-tab').className=id===name?'stack':'hidden'}
async function refresh(){const data=await api('/api/admin/events');events=data.events;scheduleConflict=data.schedule_conflict;const active=events.find(e=>e.is_active);if(!selectedEvent||!events.some(e=>e.id===selectedEvent))selectedEvent=active?.id||(events[0]?.id??null);renderActive();renderEvents();if(selectedEvent)await loadQueue();else{$('queue-state').classList.add('hidden');songs=[];renderStats(0);renderQueue();$('queue-event-name').textContent='Select an event';$('queue-list').replaceChildren(el('div','empty','Create and activate an event to start.'))}$('qr-url').textContent=(await api('/api/admin/qr-link')).url;}
function renderActive() {
    const active = events.find(event => event.is_active);
    renderQueueEventControls(events.find(event => event.id === selectedEvent));
    const target = $('active-summary');
    target.replaceChildren();
    if (!active) {
        target.append(el('h2', '', 'No active event'), el('p', 'muted small', scheduleConflict
            ? 'Two scheduled events overlap. Select Activate on the correct event to go live.'
            : 'Scheduled events open automatically. To open a manual event, select Activate under Events.'));
        return;
    }
    if (active.id !== selectedEvent) target.append(el('p', 'muted small', 'Live event · '+active.name));
    target.append(
        serviceCommand(1, active.requests_open ? 'Close requests' : 'Open requests',
            () => eventAction(active.id, active.requests_open ? 'close' : 'open')),
        serviceCommand(2, active.scheduled ? 'Pause & deselect' : 'Deactivate',
            () => eventAction(active.id, 'deactivate')),
        serviceCommand(3, 'Print QR', () => window.open('/qr','_blank','noopener'))
    );
}
function renderEvents(){const list=$('event-list');list.replaceChildren();if(!events.length){list.append(el('div','empty','No events yet.'));return;}for(const e of events){const row=el('div','event-row');const head=el('div','row wrap');const name=el('div');name.append(el('div','event-name',e.name));name.append(el('div','muted small',[e.event_date,e.venue].filter(Boolean).join(' · ')||'No date or venue entered'));if(e.scheduled){const fmt=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:e.timezone});name.append(el('div','muted small',e.opens_at>0?fmt.format(e.opens_at*1000)+' to '+fmt.format(e.closes_at*1000)+' ('+e.timezone+')':'Planner schedule disabled'));}
head.append(name,el('span','badge '+(e.is_active?'open':e.archived?'archived':'closed'),e.is_active?'Active':e.archived?'Archived':e.paused?'Paused':e.scheduled?'Scheduled':'Inactive'));const actions=el('div','actions');name.append(el('div','muted small','Request event #'+e.id));actions.append(btn('View Queue',async()=>{selectedEvent=e.id;await loadQueue();selectedTab('live')},'small'));actions.append(btn('Edit Event',()=>openEventEditor(e),'small ghost'));actions.append(btn('TV Display',()=>openTVSettings(e),'small ghost'));if(e.scheduled&&e.paused&&!e.archived)actions.append(btn('Resume Schedule',()=>eventAction(e.id,'auto'),'small ghost'));if(!e.is_active&&!e.archived&&(!e.scheduled||e.in_window))actions.append(btn('Activate',()=>eventAction(e.id,'activate'),'small success'));if(e.archived)actions.append(btn('Restore',()=>eventAction(e.id,'restore'),'small ghost'));else if(!e.is_active)actions.append(btn('Archive',()=>eventAction(e.id,'archive'),'small ghost'));row.append(head,actions);list.append(row);}}
async function eventAction(id,action){try{await api(`/api/admin/events/${id}/action`,'POST',{action});if(action==='activate')selectedEvent=id;msg(action==='activate'?'Event is live. Guests can submit requests.':`Event ${action} successful.`);await refresh();}catch(e){msg(e.message,true)}}
let queueVersion = 0;
async function loadQueue() {
    if (!selectedEvent) return;
    const id = selectedEvent;
    const version = ++queueVersion;
    const data = await api(`/api/admin/events/${id}/requests`);
    if (version !== queueVersion || id !== selectedEvent) return;
    const event = events.find(event => event.id === id);
    $('queue-event-name').textContent = event?.name || 'Event queue';
    const live = event?.is_active && event.requests_open;
    const state = $('queue-state');
    state.className = 'badge '+(live ? 'open' : 'closed');
    state.textContent = live ? 'Live' : event?.archived ? 'Archived' : 'Requests closed';
    renderActive();
    songs = data.requests;
    renderStats(data.active_guests);
    renderQueue();
    document.dispatchEvent(new CustomEvent('ged-admin-event',{detail:id}));
}

function renderStats(activeGuests) {
    $('active-guests').textContent = activeGuests;
    $('total-requests').textContent = songs.length;
    $('played-requests').textContent = songs.filter(song => song.status === 'played').length;
}

function copySongButton(song) {
    const label = 'Copy '+song.title+' by '+song.artist;
    const button = btn('', async () => {
        try {
            await navigator.clipboard.writeText(song.title+' · '+song.artist);
            msg('Song and artist copied.');
        } catch {
            msg('Clipboard unavailable. Select the song title and artist to copy them.', true);
        }
    }, 'icon-button');
    button.append(interfaceIcon('copy'));
    button.title = label;
    button.setAttribute('aria-label', label);
    return button;
}

// Search only the current view. Polling, counts, and action IDs still use the original queue.
const queueSearch = $('find-request');
const clearQueueFilter = document.querySelector('[data-clear-filter]');
queueSearch?.addEventListener('input', renderQueue);
clearQueueFilter?.addEventListener('click', () => {
    queueSearch.value = '';
    renderQueue();
    queueSearch.focus();
});
queueSearch?.addEventListener('keydown', e => {
    if (e.key === 'Escape') clearQueueFilter.click();
});
let filterEvent;
function renderQueue() {
    if (filterEvent !== selectedEvent && queueSearch) {
        queueSearch.value = '';
        filterEvent = selectedEvent;
    }
    const box = $('queue-list');
    box.replaceChildren();
    const views = {
        queue: [...songs.filter(song => song.status === 'accepted'), ...songs.filter(song => song.status === 'pending')],
        played: songs.filter(song => song.status === 'played'),
        declined: songs.filter(song => song.status === 'declined')
    };
    const labels = {queue:'In the Queue', played:'Played', declined:'Declined'};
    for (const tab of document.querySelectorAll('[data-status]')) {
        const status = tab.dataset.status;
        tab.setAttribute('aria-pressed', String(status === statusFilter));
        tab.textContent = labels[status]+' ('+views[status].length+')';
    }
    const term = queueSearch?.value.trim().toLowerCase() || '';
    const filtered = !term ? views[statusFilter] : views[statusFilter].filter(song =>
        [song.title, song.artist, song.requester_name, song.guest_number].join(' ').toLowerCase().includes(term));
    if (clearQueueFilter) {
        clearQueueFilter.hidden = !term;
        const count = document.querySelector('[data-filter-count]');
        const label = term ? filtered.length+' of '+views[statusFilter].length+' requests' : '';
        if (count.textContent !== label) count.textContent = label;
    }
    if (term && !filtered.length) {
        box.append(el('div','empty','No match in this view. Try another title, artist or name.'));
        return;
    }
    if (!filtered.length) box.append(el('div', 'empty', statusFilter === 'queue' ? 'No songs in the queue.' : 'No '+statusFilter+' requests.'));
    const positions = new Map(views[statusFilter].map((song,index)=>[song,index+1]));
    for (const [index, song] of filtered.entries()) {
        const card = $('record-track').content.firstElementChild.cloneNode(true);
        const time = new Date(song.created_at*1000).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
        const name = (song.requester_name || 'Anonymous') + (song.guest_number ? ' #'+song.guest_number : '');
        const count = song.request_number ? 'Request '+song.request_number+' of '+song.request_total : '';
        const state = {pending:'Pending', accepted:'Accepted', declined:'Declined', played:'Played'}[song.status];
        const position=positions.get(song);
        card.querySelector('[data-position]').textContent=String(position).padStart(2,'0')+' / '+state;
        const notes=card.querySelector('.track-notes');
        const byline=el('div','request-by','Requested by '+name);
        byline.append(el('div','small',(count ? count+' · ' : '')+time));
        notes.append(byline);
        if (song.note) notes.append(el('p','note',song.note));
        const identity = trackIdentity(song, {titleTag:'h3', index});
        if(song.has_tip){
            const indicator=el('span','request-tip-indicator');indicator.title='Tip received';
            indicator.setAttribute('role','img');indicator.setAttribute('aria-label','Tip received');
            const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
            const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M12 3v18m4-14H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H7');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2');path.setAttribute('stroke-linecap','round');
            svg.append(path);indicator.append(svg);identity.querySelector('.song-title').append(indicator);
        }

        const tools = card.querySelector('.queue-tools');
        const votes = el('span', 'vote-score', song.votes);
        votes.setAttribute('aria-label', song.votes+' net votes');
        votes.prepend(interfaceIcon('arrow-up'));
        if (song.votes < 0) votes.classList.add('negative');
        tools.append(votes, copySongButton(song));

        const actions = card.querySelector('.record-actions');
        const change = (title, status, kind) => recordButton(title, () => setStatus(song.id, status), kind);
        if (song.status === 'pending') actions.append(change('Accept','accepted','action'));
        if (song.status === 'pending' || song.status === 'accepted') {
            actions.append(change('Mark Played','played',song.status==='accepted'?'action':'line secondary'),
                change('Decline','declined','line secondary'));
        } else {
            actions.append(change('Restore','pending','action'));
        }
        card.querySelector('.track-info').append(identity);
        box.append(card);
    }
}
async function setStatus(id,status){try{await api(`/api/admin/requests/${id}/status`,'POST',{status});await loadQueue();}catch(e){msg(e.message,true)}}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();$('login-btn').disabled=true;try{const r=await api('/api/admin/login','POST',{password:$('password').value});csrf=r.csrf;$('password').value='';showDashboard();await refresh();await loadSettings();}catch(err){msg(err.message,true)}finally{$('login-btn').disabled=false}});
$('event-form').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/admin/events','POST',{name:$('event-name').value,date:$('event-date').value,venue:$('event-venue').value,song_limit:Number($('create-song-limit').value),window_minutes:Number($('create-window-minutes').value)});e.target.reset();msg('Event created. Activate it to receive requests.');await refresh();}catch(err){msg(err.message,true)}});
async function loadSettings(){const r=await api('/api/admin/settings');$('booking-url').value=r.booking_url||'';$('contact-url').value=r.contact_url||'';$('tip-url').value=r.tip_url||'';$('review-url').value=r.review_url||'';renderCustomLinks(r.custom_links||[]);await loadApiSettings()}
$('settings-form').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/admin/settings','POST',{booking_url:$('booking-url').value,contact_url:$('contact-url').value,tip_url:$('tip-url').value,review_url:$('review-url').value,custom_links:readCustomLinks()});msg('Links saved.');}catch(err){msg(err.message,true)}});
$('logout').addEventListener('click',async()=>{try{await api('/api/admin/logout','POST',{});}finally{showLogin()}});
$('refresh').addEventListener('click',()=>refresh().catch(e=>msg(e.message,true)));
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>selectedTab(b.dataset.tab));
for(const b of document.querySelectorAll('[data-status]'))b.addEventListener('click',()=>{statusFilter=b.dataset.status;renderQueue();});
async function init(){try{const r=await api('/api/admin/me');csrf=r.csrf;showDashboard();await refresh();await loadSettings();}catch{showLogin()}}
document.addEventListener('DOMContentLoaded',init);setInterval(async()=>{if(!csrf)return;try{await refresh()}catch{}},12000);

function clearApiKey(){ $('api-key').value='';$('api-key-result').className='hidden space-top'; }
function apiStatus(enabled){$('api-status').textContent=enabled?'API access is enabled.':'API access is disabled.';$('api-generate').textContent=enabled?'Replace API key':'Create API key';$('api-generate').dataset.enabled=String(enabled);$('api-revoke').classList.toggle('hidden',!enabled);}
async function loadApiSettings(){try{const r=await api('/api/admin/automation');apiStatus(r.enabled);}catch(e){$('api-status').textContent='API setup unavailable: '+e.message;}}
$('api-generate').addEventListener('click',async()=>{if($('api-generate').dataset.enabled==='true'&&!confirm('Replace your API key? Workflows using the old key will stop until you update them.'))return;$('api-generate').disabled=true;clearApiKey();try{const r=await api('/api/admin/automation','POST',{action:'rotate'});apiStatus(true);$('api-key').value=r.key;$('api-key-result').className='space-top';}catch(e){msg(e.message,true)}finally{$('api-generate').disabled=false}});
$('api-revoke').addEventListener('click',async()=>{if(!confirm('Revoke API access? Connected workflows will stop working.'))return;$('api-revoke').disabled=true;try{await api('/api/admin/automation','POST',{action:'revoke'});clearApiKey();apiStatus(false);msg('API access revoked.');}catch(e){msg(e.message,true)}finally{$('api-revoke').disabled=false}});
$('api-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('api-key').value);msg('API key copied. Store it in your n8n credential.');}catch{$('api-key').select();msg('Select and copy the key manually.');}});
$('api-hide').addEventListener('click',clearApiKey);

function renderCustomLinks(links){const box=$('custom-link-fields');box.replaceChildren();for(let i=0;i<5;i++){const row=el('div','grid two');for(const [field,title,placeholder,max] of [['label','Button label',i===0?'Contact / Book me':'e.g. Follow on Instagram',40],['url','Link address','https://…',500]]){const wrap=el('div','field');const label=el('label','',title+' '+(i+1));label.htmlFor=`custom-${field}-${i}`;const input=el('input');input.id=label.htmlFor;input.maxLength=max;input.placeholder=placeholder;input.value=links[i]?.[field]||(i===0&&field==='label'?'Contact / Book me':'');wrap.append(label,input);row.append(wrap);}box.append(row);}}
function readCustomLinks(){const result=[];for(let i=0;i<5;i++){const url=$(`custom-url-${i}`).value.trim();if(url)result.push({label:$(`custom-label-${i}`).value.trim(),url});}return result;}

