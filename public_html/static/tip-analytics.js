(() => {
    const panel=document.createElement('section');panel.className='panel tip-analytics';panel.hidden=true;
    document.getElementById('live-tab').append(panel);
    const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
    const quantity=(n,singular)=>n+' '+singular+(n===1?'':'s');
    const guestName=g=>(g.guest_name||'Guest')+(g.guest_number?' #'+g.guest_number:'');
    let version=0;
    function ranking(title,guests,type){
        const section=el('section','tip-ranking');section.append(el('h3','',title));
        const list=el('ol','tip-leaderboard');
        if(!guests.length)section.append(el('p','muted small',type==='requests'?'No requesters yet.':'No confirmed tips yet.'));
        guests.forEach((g,index)=>{
            const row=el('li','tip-guest');row.hidden=index>=5;
            const name=el('div','tip-guest-name',guestName(g));
            if(type==='tips')name.append(el('div','muted small',quantity(g.requests,'request')+' · '+quantity(g.tips,'tip')));
            row.append(el('span','tip-rank',index+1),name,el('strong','tip-guest-value',type==='requests'?quantity(g.requests,'request'):money(g.gross)));list.append(row);
        });
        section.append(list);
        if(guests.length>5){
            const more=el('button','btn ghost small','Show all');more.type='button';more.setAttribute('aria-expanded','false');
            more.addEventListener('click',()=>{const expand=more.getAttribute('aria-expanded')!=='true';more.setAttribute('aria-expanded',String(expand));more.textContent=expand?'Show fewer':'Show all';[...list.children].forEach((row,i)=>row.hidden=!expand&&i>=5);});section.append(more);
        }
        return section;
    }
    document.addEventListener('ged-admin-event',async e=>{
        const current=++version,id=e.detail;
        if(!id){panel.hidden=true;return;}
        try {
            const data=await api('/api/admin/events/'+id+'/tip-analytics');
            if(current!==version)return;
            const heading=el('div','tip-analytics-heading');heading.append(el('h2','','Event analytics'),el('span','badge',data.sandbox?'Sandbox':'Live'));
            panel.replaceChildren(heading,el('p','muted small tip-event-caption','Totals for this event'));
            const metrics=el('div','tip-metrics');
            for(const [label,value,help] of [
                ['Requests',data.summary.requests,'All songs submitted for this event.'],
                ['Attendees',data.summary.attendees,'Estimated unique guests using the app. A different browser or cleared cookies counts separately.'],
                ['Tipped requests',data.summary.tipped_requests,'Distinct song requests with a confirmed tip.'],
                ['Total tips',money(data.summary.total_tips),'Confirmed tip amounts for this event.']
            ]){const card=el('div','tip-metric');card.title=help;card.append(el('span','muted small',label),el('strong','',value));metrics.append(card);}
            const rankings=el('div','tip-rankings');rankings.append(ranking('Top requesters',data.requesters,'requests'),ranking('Top tippers',data.guests,'tips'));
            panel.append(metrics,rankings);panel.hidden=false;
        } catch { if(current===version)panel.hidden=true; }
    });
})();
