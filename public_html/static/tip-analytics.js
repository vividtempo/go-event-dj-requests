(() => {
    const panel=document.createElement('section');panel.className='panel tip-analytics';panel.hidden=true;
    document.getElementById('live-tab').append(panel);
    const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
    let version=0;
    document.addEventListener('ged-admin-event',async e=>{
        const current=++version;const id=e.detail;
        if(!id){panel.hidden=true;return;}
        try {
            const data=await api('/api/admin/events/'+id+'/tip-analytics');
            if(current!==version)return;
            panel.replaceChildren(el('h2','','Tips & guest activity'),el('p','muted small','Sandbox data · Unique browsers, not verified people.'));
            const metrics=el('div','tip-metrics');
            for(const [label,value] of [
                ['Guest browsers',data.visits.browsers],['Table-tent browsers',data.visits.qr_browsers],
                ['QR browsers requesting',data.qr_requesters],['Browsers selecting a tip',data.visits.tip_openers],
                ['Confirmed tips',data.totals.confirmed_tips],['Gross tips',money(data.totals.gross)],
                ['Refunded',money(data.totals.refunded)],['Disputed / at risk',money(data.totals.disputed)],
                ['After refunds',money(data.totals.gross-data.totals.refunded)]
            ]){const card=el('div','tip-metric',label);card.append(el('strong','',value));metrics.append(card);}
            panel.append(metrics,el('p','muted small','Amounts are before Stripe fees. Disputed amounts are shown separately. Guest activity tracking starts when this integration is enabled.'));
            panel.append(el('h3','','Guests who tipped'));
            const guests=el('div','tip-guests');
            if(!data.guests.length)guests.append(el('p','muted','No confirmed tips yet.'));
            for(const g of data.guests){const row=el('div','tip-guest');
                const name=el('div','',(g.guest_name||'Guest')+' · '+g.guest_ref);
                name.append(el('div','muted small',g.requests+' song requests · '+g.tips+' tips'));
                row.append(name,el('strong','',money(g.gross-g.refunded)));guests.append(row);}
            panel.append(guests);panel.hidden=false;
        } catch { if(current===version)panel.hidden=true; }
    });
})();
