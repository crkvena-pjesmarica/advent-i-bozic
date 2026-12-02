(function(){
  'use strict';
  const params=new URLSearchParams(location.search), entries=window.INACICE;
  const revizija=new URL(document.currentScript.src).search;
  const tiha=entries[0].skupina==='tiha-noc';
  const visejezicna=tiha && params.get('jezik')==='mul';
  function visejezicnaTihaNoc(){
    // Brojevi ovdje označuju kitice pojedine jezične inačice iz knjižice.
    const izbor=[['de',1],['la',3],['uk',3],['nl-BE',2],['fr',1],['de',6]];
    const verses=[],kitice=[],zvukovi=[],srodne=[],izvori=[];
    const jezici=new Set();
    for(const [lang,broj] of izbor){
      const pjesma=entries.find(p=>p.lang===lang);
      const note=pjesma.kitice.find(k=>k.broj===broj && !k.cjelovit);
      const i=verses.length;
      const jezik=pjesma.jezik.toLocaleLowerCase('hr');
      verses.push({...pjesma.verses[note.verseIndex],lang,label:(i+1)+'. '+jezik});
      kitice.push({...note,broj:i+1,verseIndex:i,zvuk:i,oznaka:jezik,lang});
      zvukovi.push(pjesma.zvukovi[note.zvuk]);
      if(!jezici.has(lang)){
        jezici.add(lang);
        const url='?jezik='+encodeURIComponent(lang);
        izvori.push({url:new URL(url,location.href).href,label:pjesma.jezik+' · '+pjesma.naslov});
        srodne.push({url,jezik:pjesma.jezik,naslov:pjesma.naslov});
      }
    }
    return {id:'tiha-noc',skupina:'tiha-noc',naslov:'Tiha noć',lang:'mul',jezik:'Višejezično',season:'bozic',
      pages:'103–106',verses,kitice,zvukovi,srodne,izvori};
  }
  const P=visejezicna?visejezicnaTihaNoc():entries.find(x=>x.lang===params.get('jezik'))||entries.find(x=>x.lang==='de')||entries[0];
  window.PJESMA=P;
  function el(tag,txt){const n=document.createElement(tag);if(txt)n.textContent=txt;return n;}
  const $=id=>document.getElementById(id);
  const title=tiha?'Tiha noć':P.naslov;
  $('naslov').textContent=title;
  document.title=title+' · Adventske i božićne pjesme';
  $('razdoblje').textContent=(P.literary?'Književni dodatak':P.season==='advent'?'Advent':'Božić')+' · '+P.jezik+(P.podrucje?' · '+P.podrucje:'')+(P.svjetovna?' · Svjetovna pjesma':'');
  if(tiha){
    const l=el('label','Jezik ili višejezična izvedba ');const select=el('select');select.id='izbor-jezika';
    const zajednicka=el('option','Višejezična izvedba · šest kitica');zajednicka.value='mul';select.append(zajednicka);
    entries.forEach(v=>{const o=el('option',v.jezik+' · '+v.naslov);o.value=v.lang;o.selected=v.id===P.id;select.append(o);});
    select.value=P.lang;
    select.addEventListener('change',()=>{params.set('jezik',select.value);location.search=params.toString();});
    l.append(select);$('jezici').append(l);
  }
  if(params.has('ugradeno')){document.body.classList.add('ugradeni-zapis','s-tekstom');}
  const list=$('tekst-kitica'); let n=0;
  const jezicneUpute={
    ga:['C se čita kao k. Znak iznad á, é, í, ó i ú označuje dug samoglasnik. Uz e i i mnogi se suglasnici izgovaraju mekše, a pojedina se slova pišu kako bi označila izgovor susjednog suglasnika. Izgovor pojedine riječi može se poslušati u rječniku.','Teanglann, zvučni rječnik triju irskih narječja','https://www.teanglann.ie/en/fuaim/'],
    mi:['Ng je jedan nosni glas, poput n u hrvatskom banka. Wh se najčešće čita kao f. Vodoravna crtica nad samoglasnikom označuje duljinu.','Sveučilište Victoria u Wellingtonu, izgovor maorskog jezika','https://www.wgtn.ac.nz/maori-at-victoria/rauemi/te-reo-at-university/te-reo-maori-pronunciation-guide'],
    sm:['Slovo g označuje nosni glas poput n u hrvatskom banka. Apostrof označuje kratak prekid glasa u grlu, a vodoravna crtica dug samoglasnik.','Samoan Language Resources, izgovor i zvučni primjeri','https://samoan.ws/pronounce']
  };
  const vodic=jezicneUpute[P.lang], izgovor=P.izgovor||vodic?.[0];
  if(izgovor){
    const uputa=el('p');uputa.className='izgovor-uputa';uputa.append(el('strong','Izgovor. '),document.createTextNode(izgovor));
    list.before(uputa);
  }
  P.verses.forEach((v,i)=>{
    const row=el('li');row.dataset.verse=i;const p=el('p');p.lang=v.lang||P.lang;
    const label=v.kind==='refren'?'Pripjev':String(++n)+'.';
    const b=el('span',v.label||label);b.className='broj';if(visejezicna)b.lang='hr';
    p.append(b);p.append(document.createTextNode(v.v||''));p.className='izvorni-stih';
    if(v.v)row.append(p);
    if(v.izgovor){const citaj=el('p',v.izgovor);citaj.className='izgovor-kitice';citaj.lang='hr';citaj.prepend(el('strong','Izgovor. '));row.append(citaj);}
    if(v.hr){const tr=el('p',v.hr);tr.className='prijevod';tr.lang='hr';if(!v.v){const uv=el('strong',(v.label||label)+' ');tr.prepend(uv);}row.append(tr);}
    list.append(row);
  });
  if(P.nepotpunTekst){
    $('tekst').querySelector('h2').textContent='Hrvatski prijevod';
    const info=$('tekst-napomena'); info.hidden=false;
    info.append(document.createTextNode('Pjevani tekst ove inačice tek treba dopuniti. Cjelovit izvornik potraži u '));
    const link=el('a','navedenim izvorima');link.href='#izvori';
    if(params.has('ugradeno')){const url=new URL(location.href);url.searchParams.delete('ugradeno');url.hash='izvori';link.href=url;link.target='_blank';link.rel='noopener';}
    info.append(link,document.createTextNode('.'));
  }
  if(!list.children.length && P.summary)list.append(el('li',P.summary));
  if(P.notnoIzdanje && /^https:\/\//.test(P.notnoIzdanje.url)){
    const p=el('p');p.className='notna-napomena';
    const link=el('a',P.notnoIzdanje.label||'Otvori tiskane note');
    link.href=P.notnoIzdanje.url;link.className='vanjske-note';
    p.append(link);$('note').before(p);
  }
  const sources=$('izvori').querySelector('ul');
  if(P.pages)sources.append(el('li','Tekst prema pjesmarici Silent Night II, str. '+P.pages+'.'));
  if(P.napjev)sources.append(el('li',P.napjev));
  for (const s of P.izvori){
    const li=el('li');
    if(s.url && /^(https?:\/\/|(?:\.\.\/|\.\/)?izvori\/)/i.test(s.url)){const a=el('a',s.label||s.url);a.href=s.url.startsWith('izvori/')?'../../'+s.url:s.url;li.append(a);}
    else if(s.label)li.textContent=s.label;else continue;
    sources.append(li);
  }
  if(vodic){
    const li=el('li'),a=el('a',vodic[1]);a.href=vodic[2];li.append(a);sources.append(li);
  }
  const linkFile=(ext,caption)=>{const a=el('a',caption);a.href=P.id+'.'+ext;const li=el('li');li.append(a);sources.append(li);};
  if(P.kitice.length && !visejezicna)linkFile('abc','Preuzmi notni zapis (ABC)');
  if(P.gabc)linkFile('gabc','Preuzmi gregorijanski zapis (GABC)');
  if(P.napomena)sources.append(el('li',P.napomena));
  const povezane=new Map(P.srodne.map(r=>[r.url,r]));
  const dodatne=$('dodatne-inacice');
  if(dodatne)for(const r of JSON.parse(dodatne.textContent)[P.id]||[])povezane.set(r.url,r);
  if(povezane.size&&!params.has('ugradeno')){
    const section=$('usporedba'), prostor=$('prostor-usporedbe');section.hidden=false;
    const label=el('label','Usporedi s drugom inačicom '),sel=el('select');sel.setAttribute('aria-label','Druga inačica');const none=el('option','Odaberi inačicu');none.value='';sel.append(none);
    povezane.forEach(s=>{const o=el('option',s.jezik+' · '+s.naslov);o.value=s.url;sel.append(o);});
    let okvir,observer,onPlay;
    sel.addEventListener('change',()=>{
      observer?.disconnect();if(onPlay)$('zvuk').removeEventListener('play',onPlay);
      prostor.replaceChildren();prostor.hidden=!sel.value;document.body.classList.toggle('ima-usporedbu',!!sel.value);
      if(!sel.value)return;
      okvir=el('iframe');okvir.className='drugi-zapis';okvir.title=sel.selectedOptions[0].textContent;
      const url=new URL(sel.value,location.href);url.searchParams.set('ugradeno','1');okvir.src=url;
      const naslov=el('h2',okvir.title);prostor.append(naslov,okvir);
      okvir.addEventListener('load',()=>{
        const doc=okvir.contentDocument;if(!doc?.body)return;
        observer=new ResizeObserver(()=>{okvir.style.height=Math.ceil(doc.body.getBoundingClientRect().height)+8+'px';});observer.observe(doc.body);
        const a=doc.querySelector('audio');if(!a)return;
        a.addEventListener('play',()=>$('zvuk').pause());onPlay=()=>a.pause();$('zvuk').addEventListener('play',onPlay);
      });
    });
    label.append(sel);section.append(label);
  }
  if(P.kitice.length){
    const js=el('script');js.src='../../zajednicko/abcjs-basic-min.js'+revizija;js.onload=()=>{const player=el('script');player.src='../../zajednicko/pjesma.js'+revizija;document.body.append(player);};document.body.append(js);
  } else {
    const note=$('note'), partitura=note.querySelector('.partitura-pdf');
    note.hidden=!partitura;
    if(partitura && navigator.pdfViewerEnabled===false)partitura.hidden=true;
    $('izbor-kitice').hidden=true;$('sviraj').hidden=true;document.querySelector('.redak-stanja').hidden=true;
    const controls=document.querySelector('.gumbi'),sizes=[.85,1,1.15,1.3,1.5,1.75];
    let size=1;
    try {const saved=sizes.indexOf(Number(localStorage.getItem('advent.velicina'))); if(saved>=0)size=saved;} catch(e){}
    const buttons=[[-1,'A−','Smanji tekst'],[1,'A+','Povećaj tekst']].map(([step,title,label])=>{
      const b=el('button',title);b.type='button';b.setAttribute('aria-label',label);
      b.addEventListener('click',()=>{size+=step;scale();try{localStorage.setItem('advent.velicina',sizes[size]);}catch(e){}});controls.append(b);return b;
    });
    const scale=()=>{list.style.fontSize=17*sizes[size]+'px';buttons[0].disabled=size===0;buttons[1].disabled=size===sizes.length-1;};
    scale();
    if(!partitura){const p=$('notna-napomena');p.hidden=false;p.textContent=P.nedostaje||'Notni zapis još se traži.';
      if(P.vanjskeNote){const a=el('a','Otvori note (PDF)');a.href=P.vanjskeNote;a.className='vanjske-note';p.append(document.createTextNode(' '),a);}
    }
  }
})();
