// A refresh keeps the current slide and deadline; new images enter the next rotation.
class TVPlaylist {
    constructor(){this.items=[];this.current=null;this.deadline=0;this.interval=15000;}
    update(items,seconds,now){
        const interval=seconds*1000;
        if(interval!==this.interval){this.interval=interval;this.deadline=now+interval;}
        this.items=items;
        if(!items.includes(this.current)){this.current=items[0]??null;this.deadline=now+this.interval;}
        return this.current;
    }
    tick(now){
        if(!this.items.length||now<this.deadline)return false;
        this.current=this.items[(this.items.indexOf(this.current)+1)%this.items.length];
        this.deadline=now+this.interval;
        return true;
    }
}
globalThis.TVPlaylist=TVPlaylist;
