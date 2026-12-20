'use strict';
// An exact, MiB-aligned preview of the existing resize operation. Never writes to a disk.
(function(root) {
  const M=1048576;
  function geometry(d,s,next) {
    if (![d.size,s.offset,s.size].every(Number.isSafeInteger)||s.size<=0||s.offset<0||s.offset+s.size>d.size) throw Error('Nieprawidłowa geometria partycji.');
    let extent=s.size;
    if(next?.free&&next.offset===s.offset+s.size&&Number.isSafeInteger(next.size)&&next.size>0&&next.offset+next.size<=d.size)
      extent=Math.max(s.size,Math.min(next.offset+next.size,d.size-M)-s.offset);
    const v=s.volume;
    const used=v&&Number.isSafeInteger(v.size)&&Number.isSafeInteger(v.free)&&v.size>=v.free&&v.free>=0 ? v.size-v.free:null;
    return {current:s.size,extent,used,baseMin:Math.ceil(Math.max(16*M,used??0)/M),baseMax:Math.floor(extent/M)};
  }
  function limits(g,reported) {
    if (!reported||![reported.min,reported.max].every(Number.isSafeInteger)||reported.min<0||reported.max<reported.min) return null;
    const min=Math.max(g.baseMin,Math.ceil(reported.min/M)),max=Math.min(g.baseMax,Math.floor(reported.max/M));
    return min<=max?{min,max}:null;
  }
  function proposed(g,range,value) {
    return !!range&&Number.isSafeInteger(value)&&value>=range.min&&value<=range.max&&Math.abs(value*M-g.current)>=M;
  }
  function mount(container,{disk,part,next,format,onValid,translate=(x,...values)=>x.replace(/\{(\d+)\}/g,(_,i)=>String(values[i]??''))}) {
    const g=geometry(disk,part,next),t=translate;
    const q=s=>container.querySelector(s);
    container.innerHTML=`
      <div class="resize-help">Przeciągnij prawą krawędź partycji, aby zmienić jej rozmiar.</div>
      <div class="resize-original"><span>Obecny rozmiar</span><strong id="resizeOld"></strong></div>
      <div class="resize-map"><div class="resize-track" id="resizeTrack">
        <div class="resize-part" id="resizePart"><div class="resize-used" id="resizeUsed"></div></div>
        <div class="resize-marker" id="resizeMarker" aria-hidden="true"></div>
        <div class="resize-handle" id="resizeHandle" role="slider" tabindex="0" aria-label="Prawa krawędź partycji" aria-orientation="horizontal" aria-disabled="true" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><span aria-hidden="true">⋮⋮</span></div>
      </div></div>
      <div class="resize-legend">
        <span><i class="used"></i>Zajęte</span><span><i class="inside"></i>Wolne w partycji</span><span><i class="outside"></i>Nieprzydzielone</span>
      </div>
      <div class="resize-stats">
        <div><span>Nowy rozmiar</span><strong id="resizeNew">—</strong></div>
        <div><span>Wolne w partycji</span><strong id="resizeFree">—</strong></div>
        <div><span>Nieprzydzielone za partycją</span><strong id="resizeUnallocated">—</strong></div>
      </div>
      <div class="resize-controls"><label>Nowy rozmiar (MB): <input type="number" id="fSize" step="1" disabled></label>
        <div class="resize-quick"><button type="button" id="resizeMin" disabled>Minimum</button><button type="button" id="resizeReset" disabled>Przywróć rozmiar</button><button type="button" id="resizeMax" disabled>Maksimum</button></div>
      </div>
      <div id="resizeLimit" class="note" role="status">Sprawdzam dostępny zakres w Windows…</div>
      <p class="note">Powiększyć można tylko o wolne miejsce leżące zaraz za partycją.</p>
      <p class="note">Początek partycji pozostaje na miejscu. Zmiany trafią do kolejki.</p>`;
    const el=q('#fSize'),handle=q('#resizeHandle'),track=q('#resizeTrack'),minButton=q('#resizeMin'),resetButton=q('#resizeReset'),maxButton=q('#resizeMax');
    let range=null, selected=null, drag=null, busy=false;
    const pct=n=>Math.max(0,Math.min(100,n/g.extent*100))+'%';
    q('#resizeOld').textContent=format(g.current);
    const display=()=>{
      const bytes=selected==null?g.current:selected*M;
      q('#resizePart').style.width=pct(bytes);
      q('#resizeUsed').style.width=g.used==null?'0%':Math.min(100,g.used/Math.max(1,bytes)*100)+'%';
      q('#resizeNew').textContent=format(bytes);
      q('#resizeFree').textContent=g.used==null?'—':format(Math.max(0,bytes-g.used));
      q('#resizeUnallocated').textContent=format(Math.max(0,g.extent-bytes));
      handle.style.left=pct(bytes);
      q('#resizeMarker').style.left=pct(g.current);
      handle.setAttribute('aria-valuenow',String(range?Math.max(range.min,Math.min(range.max,selected??Math.round(g.current/M))):0));
      handle.setAttribute('aria-valuetext',format(bytes));
      handle.setAttribute('aria-disabled',String(!range||busy||range.min===range.max));
      handle.tabIndex=range&&!busy?0:-1;
      minButton.disabled=maxButton.disabled=resetButton.disabled=el.disabled=!range||busy;
      onValid(!busy&&proposed(g,range,selected)&&el.validity.valid&&Number(el.value)===selected);
    };
    const clamp=n=>Math.min(range.max,Math.max(range.min,Math.round(n)));
    const choose=n=>{if(!range||busy||!Number.isFinite(n))return;selected=clamp(n);el.value=String(selected);display();};
    const reset=()=>{if(!range||busy)return;selected=null;el.value=String(Math.round(g.current/M));display();};
    el.addEventListener('input',()=>{
      if(!range||busy)return;
      const n=el.valueAsNumber;
      if(Number.isSafeInteger(n)&&n>=range.min&&n<=range.max){selected=n;display();}
      else {onValid(false);}
    });
    minButton.onclick=()=>choose(range.min);maxButton.onclick=()=>choose(range.max);resetButton.onclick=reset;
    const active=()=>range&&!busy&&range.min!==range.max;
    handle.addEventListener('pointerdown',e=>{
      if(!active()||e.button!==0)return;
      e.preventDefault();handle.focus();handle.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX,from:selected??g.current/M,width:track.getBoundingClientRect().width};
    });
    handle.addEventListener('pointermove',e=>{
      if(!drag||drag.id!==e.pointerId||!active()||drag.width<=0)return;
      choose(drag.from+(e.clientX-drag.x)*g.extent/M/drag.width);
    });
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(ev,e=>{if(drag?.id===e.pointerId)drag=null;});
    handle.addEventListener('keydown',e=>{
      if(!active())return;
      const n=selected??Math.round(g.current/M),step=e.shiftKey?Math.max(1,Math.round((range.max-range.min)/100)):1;
      const v={ArrowLeft:n-step,ArrowDown:n-step,ArrowRight:n+step,ArrowUp:n+step,Home:range.min,End:range.max,PageDown:n-Math.max(1,Math.round((range.max-range.min)/10)),PageUp:n+Math.max(1,Math.round((range.max-range.min)/10))}[e.key];
      if(v!=null){e.preventDefault();choose(v);}
    });
    display();
    return {
      setRange(reported,pending=false) {
        range=limits(g,reported);
        if(!range){q('#resizeLimit').textContent=t('Brak dostępnego zakresu zmiany rozmiaru.');selected=null;display();return;}
        el.min=String(range.min);el.max=String(range.max);
        handle.setAttribute('aria-valuemin',el.min);handle.setAttribute('aria-valuemax',el.max);
        q('#resizeLimit').textContent=t(pending?'Zakres z podglądu kolejki: {0}–{1} MB. Windows sprawdzi go przed zapisem.':'Dozwolony zakres: {0}–{1} MB.',range.min,range.max);
        reset();
      },
      fail(message){range=null;selected=null;q('#resizeLimit').textContent=t('Nie udało się potwierdzić zakresu. Zmiana zablokowana.')+' '+message;display();},
      setBusy(value){busy=value;display();},
      size(){return !busy&&el.validity.valid&&Number(el.value)===selected&&proposed(g,range,selected)?selected*M:null;},
      geometry:g
    };
  }
  const api={geometry,limits,proposed,mount};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PakerResize=api;
})(typeof window==='undefined'?globalThis:window);
