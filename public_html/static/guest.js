const $ = id => document.getElementById(id);
let board = {state: 'none', requests: []};
let selected = null;
let filter = 'queue';
let searchTimer, searchController, flashTimer;
let loadVersion = 0;
let sending = false;

function show(id, visible) { $(id).classList.toggle('hidden', !visible); }
function message(text, bad = false) {
    $('flash').textContent = text;
    $('flash').className = bad ? 'flash bad' : 'flash';
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => show('flash', false), 5500);
}
async function api(url, body, signal) {
    const options = {credentials: 'same-origin', signal};
    if (body !== undefined) Object.assign(options, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok) throw Error(data.detail || 'Please try again.');
    return data;
}

function updateSubmit() {
    $('submit-btn').disabled = sending || Boolean(window.gedTips?.isPaying()) || board.state !== 'open' || !selected;
    $('change-song').disabled = sending || Boolean(window.gedTips?.isPaying());
}

function stopSearch() {
    clearTimeout(searchTimer);
    searchController?.abort();
    $('suggestions').replaceChildren();
    $('search-hint').textContent = '';
}
function setSelection(song) {
    stopSearch();
    selected = song;
    $('selection').replaceChildren();
    if (song) $('selection').append(trackIdentity(song));
    show('catalog-entry', !song);
    show('song-details', Boolean(song));
    updateSubmit();
}

function choose(song) {
    setSelection(song);
    $('selection').focus({preventScroll: true});
}

function searchCatalog() {
    stopSearch();
    const term = $('lookup').value.trim();
    if (term.length < 2) return;
    searchTimer = setTimeout(async () => {
        const controller = new AbortController();
        searchController = controller;
        $('search-hint').textContent = 'Searching…';
        try {
            const {songs} = await api('/api/catalog?q='+encodeURIComponent(term), undefined, controller.signal);
            if (controller.signal.aborted) return;
            $('search-hint').textContent = songs.length ? '' : 'No matches. Try a different title or artist.';
            for (const [index, song] of songs.entries()) {
                const row = el('div', 'search-result');
                const button = el('button', 'choose-song');
                button.type = 'button';
                button.setAttribute('aria-label', 'Choose '+song.title+' by '+song.artist);
                button.append(interfaceIcon('plus'));
                button.addEventListener('click', () => choose(song));
                row.append(trackIdentity(song, {index}), button);
                $('suggestions').append(row);
            }
        } catch {
            if (!controller.signal.aborted) $('search-hint').textContent = 'Song search is unavailable. Please try again.';
        }
    }, 400);
}
$('lookup').addEventListener('input', searchCatalog);
$('lookup').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        searchCatalog();
    }
});
$('change-song').addEventListener('click', () => {
    setSelection(null);
    $('lookup').focus();
    $('lookup').select();
    searchCatalog();
});
let savedRequester = null;
try {
    savedRequester = JSON.parse(sessionStorage.getItem('gedj.requester'));
} catch { /* Storage is optional. Keep the current tab working in memory. */ }

function rememberRequester(eventId, name) {
    savedRequester = {eventId, name: name.trim()};
    try {
        if (savedRequester.name) sessionStorage.setItem('gedj.requester', JSON.stringify(savedRequester));
        else sessionStorage.removeItem('gedj.requester');
    } catch { /* The in-memory value still works between requests. */ }
}

function resetEntry(eventId) {
    $('entry').reset();
    $('requester').value = savedRequester && savedRequester.eventId === eventId ? savedRequester.name : '';
    setSelection(null);
}

function renderSongs() {
    const songs = board.requests || [];
    // Keep the same pending order the DJ sees.
    const items = filter === 'played'
        ? songs.filter(song => song.status === 'played')
        : [...songs.filter(song => song.status === 'accepted'), ...songs.filter(song => song.status === 'pending')];
    for (const button of document.querySelectorAll('[data-filter]')) {
        button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    }
    const list = $('requests-list');
    list.replaceChildren();
    if (!items.length) {
        list.append(el('p', 'empty', filter === 'played' ? 'No songs played yet.' : 'No songs in the queue yet.'));
    }
    for (const [index, song] of items.entries()) {
        const row = $('record-track').content.firstElementChild.cloneNode(true);
        row.querySelector('[data-position]').textContent = String(index+1).padStart(2,'0')+' / '+song.status;
        row.querySelector('.track-info').append(trackIdentity(song, {titleTag:'h3', index}));
        const votes = row.querySelector('.queue-tools');
        votes.setAttribute('role','group');
        for (const direction of [1,-1]) {
            if (direction === -1) votes.append(el('span','vote-score',song.votes));
            if (board.state !== 'open' || song.status === 'played') continue;
            const button = el('button','btn icon-button');
            button.append($(direction === 1 ? 'vote-up' : 'vote-down').content.cloneNode(true));
            button.type = 'button';
            button.setAttribute('aria-label',(direction === 1 ? 'Upvote ' : 'Downvote ')+song.title);
            button.setAttribute('aria-pressed',String(song.my_vote === direction));
            button.disabled = song.my_vote === direction;
            button.addEventListener('click', async () => {
                for (const b of votes.querySelectorAll('button')) b.disabled = true;
                try {
                    await api('/api/requests/'+song.id+'/vote',{direction});
                    await load();
                } catch (e) { message(e.message, true); renderSongs(); }
            });
            votes.append(button);
        }
        votes.setAttribute('aria-label',song.votes+' net votes');
        list.append(row);
    }
}
for (const b of document.querySelectorAll('[data-filter]')) b.addEventListener('click', () => { filter = b.dataset.filter; renderSongs(); });

const platforms = [
    ['instagram.com','instagram'],['facebook.com','facebook'],['fb.me','facebook'],['youtube.com','youtube'],['youtu.be','youtube'],
    ['tiktok.com','tiktok'],['spotify.com','spotify'],['music.apple.com','applemusic'],['popl.co','contact'],['poplme.co','contact'],['linkedin.com','linkedin'],
    ['cash.app','tip'],['venmo.com','tip'],['paypal.me','tip'],['paypal.com','tip'],['x.com','x'],['twitter.com','x']
];
function renderLinks() {
    const links = board.links || {};
    const items = [
        {label:'Book Go Event DJ',url:links.booking_url,icon:'booking'},
        {label:'Save Our Contact',url:links.contact_url,icon:'contact'},
        {label:'Leave a Review',url:links.review_url,icon:'review'},
        {label:'Tip Your DJ',url:links.tip_url,icon:'tip'},
        ...(links.custom_links || [])
    ];
    const box = $('guest-link-buttons');
    const custom = $('custom-link-buttons');
    const booking = $('booking-link');
    booking.replaceChildren();
    box.replaceChildren();
    custom.replaceChildren();
    for (const item of items) {
        let url;
        try { url = new URL(item.url); } catch { continue; }
        if (!['https:','mailto:','tel:'].includes(url.protocol)) continue;
        const platform = platforms.find(([host]) => url.hostname === host || url.hostname.endsWith('.'+host));
        const icon = item.icon || (url.protocol === 'tel:' ? 'phone' : url.protocol === 'mailto:' ? 'email' : platform?.[1] || 'link');
        const link = el('a', item.icon === 'booking' ? 'action' : item.icon ? 'service-command' : 'btn');
        link.href = url.href;
        if (url.protocol === 'https:') { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
        if (item.icon) {
            link.append(document.createTextNode(item.label), $('link-arrow').content.cloneNode(true));
            (item.icon === 'booking' ? booking : box).append(link);
        } else {
            link.append(interfaceIcon(icon));
            link.title = item.label;
            link.setAttribute('aria-label', item.label);
            // Keep user-defined labels visible when a generic icon cannot identify the destination.
            if (!platform && url.protocol === 'https:') link.append(document.createTextNode(item.label));
            custom.append(link);
        }
    }
    show('social-links',custom.childElementCount > 0);
    show('external-links',booking.childElementCount + box.childElementCount + custom.childElementCount > 0);
}
function render() {
    const event = board.event;
    const open = board.state === 'open';
    show('loading',false);
    show('board',true);
    show('entry',open || Boolean(window.gedTips?.isPaying()));
    updateSubmit();
    show('queue',Boolean(event));
    $('event-name').textContent = event?.name || '';
    show('event-name', Boolean(event?.name));
    $('entry-heading').textContent = open ? 'Request a Song' : 'Requests Closed';
    show('closed-message', !open);
    if (!open) $('closed-message').textContent = event ? 'Thanks for joining us.' : 'Check back when the event begins.';
    show('presence', Boolean(event));
    if (event) {
        $('presence-count').textContent = board.active_guests+' active';
        $('presence').setAttribute('aria-label', board.active_guests+' active guest'+(board.active_guests === 1 ? '' : 's'));
    }
    if (event) renderSongs();
    renderLinks();
    document.dispatchEvent(new CustomEvent('ged-board',{detail:board}));
}
async function load() {
    const version = ++loadVersion;
    try {
        const next = await api('/api/board');
        if (version !== loadVersion) return;
        if (next.event?.id !== board.event?.id || (next.state !== board.state && !window.gedTips?.isPaying())) {
            window.gedTips?.cancel();
            resetEntry(next.event?.id);
            filter = 'queue';
        }
        board = next;
        render();
    } catch (e) { if (version === loadVersion) message(e.message,true); }
}
$('entry').addEventListener('submit',async e => {
    e.preventDefault();
    if (sending || window.gedTips?.isPaying() || board.state !== 'open' || !selected) return;
    let tipAmount=0;
    try { tipAmount=window.gedTips?.amount()||0; } catch(err) {message(err.message,true);return;}
    const data = {
        event_id: board.event.id, title: selected.title, artist: selected.artist, catalog: selected,
        requester_name: $('requester').value, note: $('note').value, website: $('website').value
    };
    sending = true;
    updateSubmit();
    try {
        const result = await api('/api/requests',data);
        if (data.event_id !== board.event?.id) return;
        filter = result.status === 'played' ? 'played' : 'queue';
        message(result.duplicate ? (result.voted ? 'Already requested. Your vote was added.' : 'That song is already on the board.') : 'Request received. Thanks!');
        rememberRequester(data.event_id, data.requester_name);
        if (tipAmount>0 && result.request_id) {
            await window.gedTips.start({eventId:data.event_id,requestId:result.request_id,name:data.requester_name,amount:tipAmount});
            await load();
            return;
        }
        window.gedTips?.cancel();
        resetEntry(data.event_id);
        if (board.state === 'open') $('lookup').focus({preventScroll: true});
        await load();
    } catch (err) { message(err.message,true); }
    finally { sending = false; updateSubmit(); }
});
document.addEventListener('ged-tip-finished',()=>{resetEntry(board.event?.id);load();});
load();
setInterval(() => { if (!document.hidden) load(); },12000);
document.addEventListener('visibilitychange',() => { if (!document.hidden) load(); });

