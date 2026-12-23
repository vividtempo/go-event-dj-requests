(() => {
    const $=id=>document.getElementById(id), playlist=new TVPlaylist();
    const token=location.pathname.split('/').pop();
    document.querySelector('meta[name="theme-color"]').content=getComputedStyle(document.documentElement).getPropertyValue('--navy').trim();
    const images=new Map(), failures=new Map();
    let board=null, page=0, qrURL='', pollTimer, controlTimer;
    const node=(tag,className,text)=>{const n=document.createElement(tag);n.className=className||'';if(text!==undefined)n.textContent=text;return n;};
    function groups(){return ['pending','accepted'].map(status=>board.requests.filter(song=>song.status===status));}
    function pageSize(){return window.innerWidth < 700 ? 2 : 5;}
    function pageCount(){return Math.max(1,...groups().map(rows=>Math.ceil(rows.length/pageSize())));}
    function renderRequests(){
        $('event-title').textContent=board.title;document.title=board.title+' | Go Event DJ';
        $('request-count').textContent=board.request_count+' request'+(board.request_count===1?'':'s');
        $('guest-count').textContent=board.guest_count+' guest'+(board.guest_count===1?'':'s');
        $('live-label').textContent=board.requests_open?'Requests open':'REQUESTS CLOSED';
        $('live-label').className='badge '+(board.requests_open?'open':'closed');
        $('qr-invite').textContent=board.requests_open?'Join in':'Go Event DJ';
        $('qr-caption').textContent=board.requests_open?'Scan to request or vote':'Stay connected with Go Event DJ';
        $('qr-detail').textContent=board.requests_open?'Pick a favorite. Vote for the next one.':'Requests for this event are closed';
        if(qrURL!==board.request_url){qrURL=board.request_url;$('request-qr').src='https://api.qrserver.com/v1/create-qr-code/?size=400x400&margin=12&data='+encodeURIComponent(qrURL);}
        const all=groups();page%=pageCount();
        all.forEach((songs,index)=>{
            const status=index?'accepted':'pending';
            $(status+'-count').textContent=songs.length;
            const list=$(status+'-list');list.replaceChildren();
            const pages=Math.max(1,Math.ceil(songs.length/pageSize())), offset=(page%pages)*pageSize();
            for(const [i,song] of songs.slice(offset,offset+pageSize()).entries()){
                const row=node('article','queue-card song-row'),fallback=node('span','track-cover cover','♫');
                row.append(node('span','rank',offset+i+1));
                const credit=node('div','track-credit');
                credit.append(node('div','song-artist',song.artist));
                if(/^https:\/\/[a-z0-9-]+\.mzstatic\.com\/image\//i.test(song.artwork_url||'')){
                    const image=node('img','track-cover cover');image.alt='';
                    image.referrerPolicy='no-referrer';
                    if(/^https:\/\/(music|itunes)\.apple\.com\//i.test(song.store_url||'')){
                        const link=node('a','store-badge'),badge=node('img');
                        link.href=song.store_url;link.target='_blank';link.rel='noopener noreferrer';
                        link.setAttribute('aria-label',song.title+' by '+song.artist+' on the iTunes Store');
                        badge.src='/static/images/itunes-store-small.svg';badge.alt='iTunes Store';
                        link.append(badge);credit.append(link);
                    }
                    image.addEventListener('error',()=>{
                        image.replaceWith(fallback);credit.querySelector('.store-badge')?.remove();
                    },{once:true});image.src=song.artwork_url;row.append(image);
                }else row.append(fallback);
                const identity=node('div','song');identity.append(node('div','song-title',song.title),credit);
                const score=node('div','tv-score',song.votes);score.append(node('small','',song.votes===1?'VOTE':'VOTES'));row.append(identity,score);list.append(row);
            }
            if(!songs.length)list.append(node('p','empty',index?'Accepted songs will appear here.':'Your requests will appear here.'));
        });
        $('page-status').textContent=pageCount()>1?'Page '+(page+1)+' of '+pageCount():'';
    }
    function reconcile(){
        if(!board)return;
        const items=board.show_requests?['requests']:[];
        for(const slide of board.slides)if(images.get(slide.id)?.complete&&images.get(slide.id)?.naturalWidth)items.push('image:'+slide.id);
        const before=playlist.current;playlist.update(items,board.interval_seconds,Date.now());
        if(before!==playlist.current)show();
    }
    function show(){
        const current=playlist.current;
        $('request-slide').hidden=current!=='requests';
        $('image-slide').hidden=!current?.startsWith('image:');
        $('display-message').hidden=!!current;
        if(!current){$('display-message').textContent=board?.slides.length?'Loading event slides…':'No slides selected for this display.';return;}
        if(current==='requests')renderRequests();
        else {const image=images.get(Number(current.slice(6)));if(image)$('image-slide').replaceChildren(image);}
    }
    function prepareImages(){
        const ids=new Set(board.slides.map(s=>s.id));
        for(const id of images.keys())if(!ids.has(id)){images.delete(id);failures.delete(id);}
        for(const slide of board.slides){
            if(images.has(slide.id)||(failures.get(slide.id)||0)>Date.now())continue;
            const image=new Image();image.alt=slide.label;images.set(slide.id,image);
            image.onload=()=>{failures.delete(slide.id);reconcile();};
            image.onerror=()=>{images.delete(slide.id);failures.set(slide.id,Date.now()+30000);reconcile();
                if(!playlist.current)$('display-message').textContent='Slides are temporarily unavailable. Retrying…';};
            image.src=slide.url;
        }
    }
    async function poll(){
        clearTimeout(pollTimer);
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
        try{
            const response=await fetch('/api/tv/'+token,{cache:'no-store',signal:controller.signal});
            if(!response.ok){
                if(response.status===404){board=null;playlist.update([],15,Date.now());show();$('display-message').textContent='Display link not found. Open TV Display from your event settings.';}
                throw Error('Display unavailable');
            }
            board=await response.json();$('connection-status').hidden=true;
            prepareImages();reconcile();if(playlist.current==='requests')renderRequests();
            if(!playlist.current)show();
        }catch{
            $('connection-status').hidden=false;$('connection-status').textContent='Reconnecting…';
        }finally{clearTimeout(timeout);pollTimer=setTimeout(poll,5000);}
    }
    setInterval(()=>{
        if(!board)return;
        if(playlist.tick(Date.now())){if(playlist.current==='requests')page=(page+1)%pageCount();show();}
    },250);
    const controls=()=>{document.body.classList.add('controls');clearTimeout(controlTimer);controlTimer=setTimeout(()=>document.body.classList.remove('controls'),3000);};
    document.addEventListener('pointermove',controls);document.addEventListener('keydown',controls);controls();
    let wakeLock;
    async function keepAwake(){try{if('wakeLock'in navigator&&document.visibilityState==='visible')wakeLock=await navigator.wakeLock.request('screen');}catch{}}
    $('fullscreen').addEventListener('click',async()=>{try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen();await keepAwake();}catch{$('fullscreen').textContent='Use your browser’s full-screen menu';}});
    document.addEventListener('fullscreenchange',()=>{$('fullscreen').textContent=document.fullscreenElement?'Exit full screen':'Full screen';});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')keepAwake();});
    window.addEventListener('resize',()=>{if(board&&playlist.current==='requests'){page=0;renderRequests();}});
    keepAwake();poll();
})();
