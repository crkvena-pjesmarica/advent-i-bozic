(function(){
  'use strict';
  const all=window.POPIS, $=id=>document.getElementById(id);
  const el=(tag,txt)=>{const a=document.createElement(tag);if(txt)a.textContent=txt;return a;};
  const collator=new Intl.Collator('hr',{sensitivity:'base'}), compare=(a,b)=>collator.compare(a,b);
  const norm=s=>s.toLocaleLowerCase('hr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'dj')
    .replace(/æ/g,'ae').replace(/œ/g,'oe').replace(/ß/g,'ss').replace(/['’ʼ]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const visejezicno='Višejezično';
  const jezikSkupine=s=>s.multi?visejezicno:s.jezik;
  const sections=[['sve','Sve'],['advent','Adventske'],['bozic','Božićne']];
  if(all.some(s=>s.tekstZaDopunu?.length||s.nepotpunTekst))sections.push(['tekst','Tekst za dopunu']);
  const state=new URLSearchParams(location.search);
  if(state.get('skupina')==='tiha'){
    state.set('skupina','bozic');
    if(!state.get('jezik'))state.set('jezik',visejezicno);
    else if(!state.get('q'))state.set('q','Tiha noć');
  }
  let filter=sections.some(([key])=>key===state.get('skupina'))?state.get('skupina'):'sve';
  let playing=null, audio=null,timer;
  function stop(){
    clearTimeout(timer);
    if(audio){audio.onended=null;audio.onerror=null;audio.pause();audio.removeAttribute('src');audio.load();audio=null;}
    if(playing){playing.setAttribute('aria-pressed','false');playing.textContent='♪ Početak';playing=null;}
  }
  function play(s,b){
    const wasPlaying=playing===b;stop();if(wasPlaying)return;
    const a=audio=new Audio(s.zvuk);playing=b;b.setAttribute('aria-pressed','true');b.textContent='Zaustavi';
    a.addEventListener('timeupdate',()=>{if(audio===a && a.currentTime>=s.trajanje)stop();});
    a.onended=stop;a.onerror=()=>{if(a!==audio)return;stop();$('rezultat-pretrage').textContent='Početak pjesme nije se mogao učitati.';};
    a.play().then(()=>{if(audio===a)timer=setTimeout(stop,(s.trajanje+.3)*1000);}).catch(()=>{if(audio===a)a.onerror();});
  }
  window.addEventListener('pagehide',stop);
  const langs=[...new Set(all.flatMap(s=>s.jezikPopis))].sort(compare);
  if(all.some(s=>s.multi)&&!langs.includes(visejezicno))langs.push(visejezicno);
  for(const name of langs){const option=el('option',name);option.value=name;$('jezik').append(option);}
  if(langs.includes(state.get('jezik')))$('jezik').value=state.get('jezik');
  $('trazi-pjesmu').value=state.get('q')||'';
  if(state.get('redoslijed')==='abeceda')$('redoslijed').value='abeceda';
  for(const [key,name] of sections){const b=el('button',name);b.type='button';b.dataset.filter=key;b.addEventListener('click',()=>{filter=key;render();});$('skupine').append(b);}
  function row(s){
    const li=el('li'),d=el('div'),a=el('a',s.title);a.href='pjesme/'+s.id+'/';d.append(a);
    const jezik=$('jezik').value, byLanguage=s.jezikPopis.indexOf(jezik);
    if(s.multi){
      const code=jezik===visejezicno?'mul':s.jezici[byLanguage];
      if(code)a.href+='?jezik='+encodeURIComponent(code);
    }
    const metadata=s.multi?s.jezikPopis.filter(name=>name!==visejezicno).join(' · '):s.pocetak;
    if(metadata && (s.multi || s.title.toLowerCase()!==metadata.toLowerCase()))d.append(el('small',metadata));
    li.append(d);
    if(s.zvuk){const b=el('button','♪ Početak');b.type='button';b.className='slusaj';b.setAttribute('aria-label','Poslušaj početak pjesme '+s.title);b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>play(s,b));li.append(b);}
    else if(s.vanjskeNote){const note=el('a','Note');note.className='vanjske-note';note.href=a.href+'#note';note.setAttribute('aria-label','Prikaži note za '+s.title);li.append(note);}
    return li;
  }
  function render(){
    stop();const holder=$('popis');holder.replaceChildren();
    const search=$('trazi-pjesmu').value.trim(),word=norm(search),lng=$('jezik').value,order=$('redoslijed').value;
    document.querySelectorAll('#skupine button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
    const items=all.filter(s=>{
      if(!norm(s.title+' '+s.trazenje+' '+jezikSkupine(s)).includes(word))return false;
      if(lng && lng!==jezikSkupine(s) && !s.jezikPopis.includes(lng))return false;
      if(filter==='tekst'){
        const jezici=s.tekstZaDopunu || (s.nepotpunTekst?s.jezikPopis:[]);
        return lng && lng!==visejezicno?jezici.includes(lng):jezici.length>0;
      }
      if(filter==='sve')return true;
      return !s.knjizevna&&s.season===filter;
    });
    const suffix=items.length%10===1 && items.length%100!==11?'pjesma':items.length%10>=2 && items.length%10<=4 && !(items.length%100>=12&&items.length%100<=14)?'pjesme':'pjesama';
    $('rezultat-pretrage').textContent=items.length?items.length+' '+suffix:'Nema pjesama za taj izbor.';
    const grouped=new Map();
    for(const s of items){
      const section=s.knjizevna?'Književni dodatak':s.season==='advent'?'Adventske pjesme':'Božićne pjesme';
      if(!grouped.has(section))grouped.set(section,[]);
      grouped.get(section).push(s);
    }
    function addList(container,records){const ul=el('ul');records.sort((a,b)=>compare(a.title,b.title)).forEach(s=>ul.append(row(s)));container.append(ul);}
    if(order==='abeceda')addList(holder,items);
    else for(const title of ['Adventske pjesme','Božićne pjesme','Književni dodatak']){
      if(!grouped.has(title))continue;const section=el('section');section.append(el('h2',title));holder.append(section);
      const subset=grouped.get(title);
      if(subset[0].knjizevna){addList(section,subset);continue;}
      const names=[...new Set(subset.map(jezikSkupine))].sort((a,b)=>
        Number(a===visejezicno)-Number(b===visejezicno)||compare(a,b));
      for(const name of names){
        section.append(el('h3',name));addList(section,subset.filter(s=>jezikSkupine(s)===name));
      }
    }
    const query=new URLSearchParams();if(filter!=='sve')query.set('skupina',filter);if(lng)query.set('jezik',lng);if(search)query.set('q',search);if(order!=='jezik')query.set('redoslijed',order);
    const q=query.toString();history.replaceState(null,'',location.pathname+(q?'?'+q:'')+location.hash);
  }
  const sizes=[.85,1,1.15,1.3,1.5,1.75];
  let zoom=1;try{const i=sizes.indexOf(Number(localStorage.getItem('advent.velicina')));if(i>=0)zoom=i;}catch(e){}
  function scale(){document.documentElement.style.setProperty('--vel-lista',sizes[zoom]);$('manje').disabled=zoom===0;$('vise').disabled=zoom===sizes.length-1;try{localStorage.setItem('advent.velicina',sizes[zoom]);}catch(e){}}
  $('manje').onclick=()=>{if(zoom>0){zoom--;scale();}};$('vise').onclick=()=>{if(zoom<sizes.length-1){zoom++;scale();}};
  $('trazi-pjesmu').addEventListener('input',render);$('jezik').onchange=render;$('redoslijed').onchange=render;render();scale();
})();
