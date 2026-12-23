(() => {
    const dialog=$('tv-settings');
    let eventId=null, settings=null, busy=false, generation=0;
    const notice=text=>{$('tv-settings-message').textContent=text;};
    function setBusy(value) {
        busy=value;
        for (const node of dialog.querySelectorAll('button,input')) node.disabled=value;
    }
    function renderSlides() {
        const list=$('tv-slide-list'); list.replaceChildren();
        if (!settings.slides.length) list.append(el('p','muted small','No image slides yet.'));
        if (!settings.show_requests && !settings.slides.some(slide=>slide.visible)) {
            list.append(el('p','small','Nothing is selected for the TV. Enable requests or show an image slide.'));
        }
        for (const [index,slide] of settings.slides.entries()) {
            const row=el('article','tv-slide-row');
            const image=el('img'); image.src=slide.url; image.alt='';
            const details=el('div','stack'); details.append(el('strong','',slide.label));
            const actions=el('div','record-actions');
            const command=(label, handler)=>recordButton(label, handler, 'line secondary');
            const up=command('Move up',()=>change({action:'up',slide_id:slide.id})); up.disabled=index===0;
            const down=command('Move down',()=>change({action:'down',slide_id:slide.id})); down.disabled=index===settings.slides.length-1;
            actions.append(command(slide.visible?'Hide':'Show',()=>change({action:'visibility',slide_id:slide.id,visible:!slide.visible})),up,down,
                command('Remove',()=>{if(confirm('Remove “'+slide.label+'” from this event’s display?'))change({action:'delete',slide_id:slide.id});}));
            details.append(actions); row.append(image,details); list.append(row);
        }
    }
    window.openTVSettings=async event=>{
        if (busy) return;
        const version=++generation; eventId=event.id; settings=null;
        $('tv-event-name').textContent=event.name;
        $('tv-open').removeAttribute('href'); $('tv-slide-list').replaceChildren();
        notice('Loading display settings…'); dialog.showModal(); setBusy(true);
        try {
            const data=await api('/api/admin/events/'+eventId+'/tv');
            if (version!==generation) return;
            settings=data;
            $('tv-title').value=data.title; $('tv-title').placeholder=data.event_name;
            $('tv-show').checked=data.show_requests; $('tv-seconds').value=data.interval_seconds;
            $('tv-open').href=data.url; notice('');
        } catch(error) {notice(error.message);}
        finally {setBusy(false); if(settings) renderSlides();}
    };
    async function change(data) {
        if (busy||!settings) return;
        setBusy(true); notice('Saving…');
        try {
            settings=await api('/api/admin/events/'+eventId+'/tv','POST',{...data,revision:settings.revision});
            notice('Saved. Connected displays will update automatically.');
        } catch(error) {notice(error.message);}
        finally {setBusy(false);renderSlides();}
    }
    $('tv-form').addEventListener('submit',event=>{
        event.preventDefault(); change({action:'settings',title:$('tv-title').value,
            show_requests:$('tv-show').checked,interval_seconds:Number($('tv-seconds').value)});
    });
    $('tv-upload').addEventListener('change',async()=>{
        if (busy||!settings) return;
        const files=Array.from($('tv-upload').files); if(!files.length)return;
        setBusy(true);
        let completed=0;
        try {
            for (const file of files) {
                if (!['image/jpeg','image/png'].includes(file.type)||file.size>8*1024*1024) throw Error(file.name+': choose a JPEG or PNG up to 8 MB.');
                notice('Uploading '+(completed+1)+' of '+files.length+'…');
                const body=new FormData(); body.append('slide',file);body.append('label',file.name.slice(0,120));body.append('revision',settings.revision);
                const response=await fetch('/api/admin/events/'+eventId+'/tv/upload',{method:'POST',headers:{'x-csrf-token':csrf},credentials:'same-origin',body});
                const data=await response.json().catch(()=>({}));
                if(!response.ok)throw Error(data.detail||'Upload failed. Check the file size and try again.');
                settings=data;completed++;
            }
            notice(completed+' image'+(completed===1?'':'s')+' added. Connected displays will update automatically.');
        } catch(error) {notice((completed?completed+' uploaded. ':'')+error.message);}
        finally {$('tv-upload').value='';setBusy(false);renderSlides();}
    });
    $('tv-copy').addEventListener('click',async()=>{
        if(!settings)return;
        try{await navigator.clipboard.writeText(settings.url);notice('Display link copied.');}
        catch{notice('Display link: '+settings.url);}
    });
    $('tv-close').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
})();
