/*
 * Stranica pjesme: prikaz nota (abcjs), izbor kitice i reprodukcija.
 *
 * Zvuk se reproducira običnim <audio> elementom iz zvučne datoteke unutar
 * projekta (ne Web Audio sintezom), pa ga mobitel pušta kao i svaki drugi
 * zvučni zapis. Trenutačna nota i slog ističu se isključivo prema
 * audio.currentTime: ako zvuk ne svira, ništa se ne pomiče.
 *
 * Podatke (ABC za svaku kiticu, vremena nota u zvučnoj datoteci) daje
 * podaci.js koji izrađuje alati/izradi.mjs.
 */
(function () {
  'use strict';

  var P = window.PJESMA;
  var $ = function (id) { return document.getElementById(id); };
  var zvuk = $('zvuk');
  var gumbSviraj = $('sviraj');
  var odabirBrzine = $('brzina');
  var stanje = $('stanje');
  var noteDiv = $('note');
  var izborKitice = $('izbor-kitice');
  var tekstKitica = $('tekst-kitica');

  var kitica = 0;
  var cijelaPjesma = false;
  var trazenoVrijeme = null;
  var dogadaji = [];
  var prikazaniZapisi = new Map();
  var promatracZapisa;
  var prikaz = '';
  var prolazi = [];
  var aktivniProlaz = -1;
  var elementi = []; // indeks note -> { abcelem, svg: [] }
  var trenutna = -1;
  var animacija = null;
  var animacijaPomaka = null;
  var zadnjiRedak = null;
  var sirinaCrtanja = 0;
  var velicine = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
  var odabranaVelicina = noteDiv.clientWidth < 320 ? 1 : 2;
  var kljucVelicine = 'advent.velicina';
  var cekaSeZvuk = false;
  var snimke = new Map();
  var zahtjevZaNotu = 0;
  var dodirnuta = -1; // nota koju je korisnik dodirnuo kao početak sviranja (svjetlocrveno)

  if (!P || !window.ABCJS) {
    stanje.textContent = 'Podaci pjesme nisu učitani.';
    stanje.classList.add('greska');
    return;
  }

  var uDrugomZapisu = window.parent !== window &&
    new URLSearchParams(location.search).has('ugradeno');
  var okvirUsporedbe = uDrugomZapisu && window.frameElement && window.frameElement.matches('iframe.drugi-zapis')
    ? window.frameElement : null;
  var prozorPracenja = okvirUsporedbe ? window.parent : window;
  var izborPracenja = null;
  var kljucPracenja = 'advent.pratiNote';
  var trakaSviranja = gumbSviraj.closest('.upravljanje');
  if (uDrugomZapisu) {
    document.body.classList.add('ugradeni-zapis');
    if (new URLSearchParams(location.search).has('tekst')) document.body.classList.add('s-tekstom');
  }

  // ---------------------------------------------------------------- note

  /**
   * Naslov i tempo već su prikazani izvan crtovlja.
   */
  function abcZaPrikaz(abc, velicinaSloga) {
    return abc
      .replace(/^(T|B|S|Z|N|Q):.*\n/gm, '')
      .replace(/^K:/m, '%%stretchlast 0\n%%vocalfont Georgia ' + velicinaSloga.toFixed(2) + '\n%%annotationfont Georgia 13\nK:');
  }

  // Iz prvog crteža preuzimamo stvarne širine nota, slogova i taktnih crta.
  // Prijelom se bira prema raspoloživom prostoru. Uz sličnu popunjenost
  // prednost imaju taktna crta, kraj riječi i cjelovita skupina osminki.
  function prijelomiZapisa(red, sirina) {
    if (!red.staff || red.staff.length !== 1 || red.staff[0].voices.length !== 1) return [];
    var glas = red.staff[0].voices[0];
    var skupine = [];
    var pocetak = 0, uGredi = false;
    glas.forEach(function (el, i) {
      if (el.el_type !== 'note') return;
      var kraj = i + 1;
      while (kraj < glas.length && glas[kraj].el_type === 'bar') kraj++;
      var slog = el.lyric && el.lyric[0];
      if (el.startBeam) uGredi = true;
      if (el.endBeam) uGredi = false;
      var trosakReza = kraj > i + 1 ? 0 : slog && slog.divider === ' ' ? 0.08 : 0.18;
      if (uGredi) trosakReza += 2;
      var sirinaSkupine = glas.slice(pocetak, kraj).reduce(function (zbroj, znak) {
        var a = znak.abselem;
        return zbroj + (a ? a.w - a.extraw + a.minspacing + 3 : 0);
      }, 0);
      skupine.push({ sirina: sirinaSkupine, kraj: kraj, trosak: trosakReza });
      pocetak = kraj;
    });
    var broj = skupine.length;
    if (broj < 2) return [];
    var elementiRetka = red.staffGroup.voices[0].children;
    var prvi = elementiRetka.find(function (e) { return e.abcelem.el_type === 'note'; });
    if (!prvi) return [];
    // Lijevi rub uključuje ključ, predznake i, u prvom retku, mjeru.
    var prostor = Math.max(1, sirina - (prvi.x + prvi.extraw) - 3);
    var cijena = new Array(broj + 1), sljedeci = new Array(broj);
    cijena[broj] = 0;
    for (var i = broj - 1; i >= 0; i--) {
      var zauzeto = 0;
      cijena[i] = Infinity;
      for (var j = i; j < broj; j++) {
        zauzeto += skupine[j].sirina;
        if (zauzeto > prostor && j > i) break;
        var prazno = Math.max(0, 1 - zauzeto / prostor);
        var trosak = 1 + prazno * prazno + cijena[j + 1] + (j + 1 < broj ? skupine[j].trosak : 0);
        if (trosak < cijena[i]) {
          cijena[i] = trosak;
          sljedeci[i] = j + 1;
        }
      }
    }
    var rezovi = [];
    for (var k = sljedeci[0]; k < broj; k = sljedeci[k]) rezovi.push(skupine[k - 1].kraj);
    return rezovi;
  }

  function razdijeliRetke(tune, prijelomi) {
    var rezultat = [];
    tune.lines.forEach(function (red, i) {
      var rezovi = prijelomi[i];
      if (!rezovi || !rezovi.length) { rezultat.push(red); return; }
      var crtovlje = red.staff[0], glas = crtovlje.voices[0], pocetak = 0;
      var zaglavlje = Object.assign({}, crtovlje);
      // Greda koja prelazi rub retka ispisuje se zasebno na svakoj strani.
      var granice = new Set(rezovi), otvorenaGreda = false;
      glas.forEach(function (znak, j) {
        if (granice.has(j) && otvorenaGreda && znak.el_type === 'note') {
          glas[j - 1].endBeam = true;
          if (!znak.endBeam) znak.startBeam = true;
        }
        if (znak.startBeam) otvorenaGreda = true;
        if (znak.endBeam) otvorenaGreda = false;
      });
      rezovi.concat(glas.length).forEach(function (kraj) {
        var dio = glas.slice(pocetak, kraj);
        rezultat.push(Object.assign({}, red, { staff: [Object.assign({}, zaglavlje, { voices: [dio] })] }));
        delete zaglavlje.meter;
        dio.forEach(function (znak) {
          if (znak.el_type === 'key' || znak.el_type === 'clef') zaglavlje[znak.el_type] = znak;
        });
        pocetak = kraj;
      });
    });
    tune.lines = rezultat;
  }

  function nacrtajZapis(okvirZapisa, indeksKitice) {
    var velicina = velicine[odabranaVelicina];
    // Slogovi rastu kao tekst kitice. Umjerenije povećanje crtovlja ostavlja
    // im više mjesta iza ključa i predznaka na uskom zaslonu.
    var mjerilo = velicina <= 1 ? velicina : 1 + (velicina - 1) / 2;
    var dostupno = Math.max(1, sirinaCrtanja - 8);
    var jedinice = Math.floor(dostupno / mjerilo);
    var k = P.kitice[indeksKitice];
    var abc = abcZaPrikaz(k.abc || P.kitice[P.cjelina].abc, 12.75 * velicina / mjerilo);
    var usko = jedinice < 550;
    function spojiRetke(tune) {
      if (usko) tune.lines = tune.deline({ lineBreaks: false });
    }
    var parametri = {
      staffwidth: Math.max(80, jedinice - 8),
      add_classes: true, selectTypes: false, minPadding: 3, afterParsing: spojiRetke,
      paddingleft: 4, paddingright: 4, paddingtop: 4, paddingbottom: 10
    };
    var vo = window.ABCJS.renderAbc(okvirZapisa, abc, parametri)[0];
    var svg = okvirZapisa.querySelector('svg');
    if (svg.width.baseVal.value > jedinice) {
      var prijelomi = vo.lines.map(function (red) { return prijelomiZapisa(red, parametri.staffwidth); });
      if (prijelomi.some(function (r) { return r.length; })) {
        parametri.afterParsing = function (tune) { spojiRetke(tune); razdijeliRetke(tune, prijelomi); };
        vo = window.ABCJS.renderAbc(okvirZapisa, abc, parametri)[0];
        svg = okvirZapisa.querySelector('svg');
      }
    }
    var sirina = svg.width.baseVal.value;
    var visina = svg.height.baseVal.value;
    // Jedna notna jedinica ima jednaku veličinu u svakoj pjesmi i kitici.
    // Prazan prostor na kraju retka ne utječe na veličinu slova i nota.
    // Samo ako ni prijelom između nota ne pomogne, zapis se smanji na širinu okvira.
    if (sirina > dostupno / mjerilo) mjerilo = dostupno / sirina;
    sirina = Math.max(sirina, dostupno / mjerilo);
    svg.setAttribute('viewBox', '0 0 ' + sirina + ' ' + visina);
    svg.setAttribute('width', sirina * mjerilo);
    svg.setAttribute('height', visina * mjerilo);
    // abcjs okviru upiše visinu nepovećanog zapisa i overflow: hidden; bijeli okvir
    // mora rasti s povećanim zapisom, inače se odsijeku zadnji redci i slogovi.
    okvirZapisa.style.removeProperty('height');
    okvirZapisa.style.removeProperty('overflow');
    okvirZapisa.style.removeProperty('min-height');

    // abcjs ispisuje znak „_” (produljenje sloga) kao dio sloga; pjevaču je dovoljan sam slog.
    Array.prototype.forEach.call(okvirZapisa.querySelectorAll('.abcjs-lyric'), function (el) {
      var hodac = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      for (var n = hodac.nextNode(); n; n = hodac.nextNode()) {
        if (/_\s*$/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/_+\s*$/, '');
      }
    });

    // Za svaku notu: njezini SVG elementi i nota koja nosi slog (kod više
    // nota na istom slogu to je prva od njih, pa slog ostaje istaknut).
    var nacrtano = [];
    var vlasniciSlogova = [];
    var zavrsetak = 0;
    vo.lines.forEach(function (redak, r) {
      if (!redak.staff) return;
      redak.staff[0].voices[0].forEach(function (el) {
        if (el.el_type === 'bar') {
          if (el.endEnding) zavrsetak = 0;
          if (el.startEnding) zavrsetak = Number(el.startEnding) || 0;
        }
        if (el.el_type !== 'note') return;
        var svg = (el.abselem && el.abselem.elemset) || [];
        var slogovi = [];
        svg.forEach(function (s) {
          s.setAttribute('data-nota', nacrtano.length);
          // I prazna sredina notne glave i prostor neposredno uz nju primaju dodir.
          if (s.tagName.toLowerCase() === 'g') {
            var okvir = s.getBBox();
            var dodir = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            dodir.setAttribute('x', okvir.x - 2);
            dodir.setAttribute('y', okvir.y - 2);
            dodir.setAttribute('width', okvir.width + 4);
            dodir.setAttribute('height', okvir.height + 4);
            dodir.setAttribute('opacity', '0');
            dodir.setAttribute('pointer-events', 'all');
            s.insertBefore(dodir, s.firstChild);
          }
          if (s.classList && s.classList.contains('abcjs-lyric')) slogovi.push(s);
          if (s.querySelectorAll) Array.prototype.push.apply(slogovi, s.querySelectorAll('.abcjs-lyric'));
        });
        var slogoviNote = el.lyric || [];
        slogoviNote.forEach(function (slog, red) {
          if (slog.syllable) vlasniciSlogova[red] = nacrtano.length;
        });
        nacrtano.push({
          abcelem: el, svg: svg, slogovi: slogovi, redak: r, zavrsetak: zavrsetak,
          vlasnici: el.rest ? [] : vlasniciSlogova.slice()
        });
      });
    });
    return nacrtano;
  }

  function iscrtajKiticu(i) {
    var zapis = prikazaniZapisi.get(i);
    if (!zapis.elementi) {
      zapis.elementi = nacrtajZapis(zapis.okvir, i);
      if (promatracZapisa) promatracZapisa.unobserve(zapis.okvir);
    }
    return zapis.elementi;
  }

  function nacrtajNote() {
    var sve = cijelaPjesma && !P.dionice && P.cjelina === undefined &&
      P.kitice.length > 1 && P.kitice.every(function (k) { return !k.bezPodteksta; });
    var noviPrikaz = [sve ? 'sve' : kitica, noteDiv.clientWidth, odabranaVelicina].join('/');
    if (prikaz !== noviPrikaz) {
      prikaz = noviPrikaz;
      var prije = noteDiv.getBoundingClientRect();
      var ispod = prije.height && prije.bottom <= document.querySelector('.upravljanje').getBoundingClientRect().bottom;
      var polozaj = window.pageYOffset;
      noteDiv.style.minHeight = prije.height ? prije.height + 'px' : '';
      sirinaCrtanja = noteDiv.clientWidth;
      if (promatracZapisa) promatracZapisa.disconnect();
      prikazaniZapisi.clear();
      noteDiv.replaceChildren();
      var indeksi = sve ? P.kitice.map(function (_, i) { return i; }) : [kitica];
      indeksi.forEach(function (i) {
        if (sve) {
          var naslov = document.createElement('h2');
          naslov.className = 'naslov-notne-kitice';
          naslov.textContent = P.kitice[i].lang ? P.kitice[i].broj + '. ' + P.kitice[i].oznaka : P.kitice[i].oznaka || P.kitice[i].broj + '. kitica';
          noteDiv.appendChild(naslov);
        }
        var okvir = document.createElement('div');
        okvir.dataset.kitica = i;
        if (P.kitice[i].lang) okvir.lang = P.kitice[i].lang;
        noteDiv.appendChild(okvir);
        prikazaniZapisi.set(i, {okvir: okvir, elementi: null});
      });
      // Na dugim pjesmama iscrtavaj udaljene kitice tek kad se približe zaslonu.
      iscrtajKiticu(kitica);
      var visina = prikazaniZapisi.get(kitica).okvir.offsetHeight;
      if (sve && indeksi.length > 6 && 'IntersectionObserver' in window) {
        promatracZapisa = new IntersectionObserver(function (unosi) {
          unosi.forEach(function (u) {
            var i = Number(u.target.dataset.kitica);
            if (u.isIntersecting && prikazaniZapisi.get(i)?.okvir === u.target) iscrtajKiticu(i);
          });
        }, {rootMargin:'500px 0px'});
        indeksi.forEach(function (i) {
          if (i === kitica) return;
          var okvir = prikazaniZapisi.get(i).okvir;
          okvir.style.minHeight = visina + 'px';
          promatracZapisa.observe(okvir);
        });
      } else {
        indeksi.forEach(iscrtajKiticu);
      }
      noteDiv.style.minHeight = '';
      if (ispod) {
        var cilj = polozaj + noteDiv.getBoundingClientRect().height - prije.height;
        if (Math.abs(window.pageYOffset - cilj) > 0.5) window.scrollTo(0, cilj);
      }
    }
    elementi = iscrtajKiticu(kitica);
    trenutna = -1;
    aktivniProlaz = -1;
    dodirnuta = -1;
    zadnjiRedak = null;
    osvjezi();
  }

  function nacrtajVidljiveKitice(sve) {
    prikazaniZapisi.forEach(function (z, i) {
      if (z.elementi) return;
      var p = z.okvir.getBoundingClientRect();
      if (sve || (p.bottom >= -500 && p.top <= window.innerHeight + 500)) iscrtajKiticu(i);
    });
  }
  window.addEventListener('beforeprint', function () { nacrtajVidljiveKitice(true); });
  var odgodaPregleda;
  window.addEventListener('scroll', function () {
    if (prikazaniZapisi.size <= 6 || odgodaPregleda) return;
    odgodaPregleda = window.setTimeout(function () {
      odgodaPregleda = null;
      nacrtajVidljiveKitice(false);
    }, 40);
  }, {passive:true});

  /** Svjetlocrvena oznaka dodirnute note; nestaje čim sviranje od nje krene. */
  function oznaciDodir(indeks) {
    if (dodirnuta >= 0 && elementi[dodirnuta]) {
      elementi[dodirnuta].svg.forEach(function (s) { s.classList.remove('dodirnuta'); });
    }
    dodirnuta = indeks;
    if (indeks >= 0 && elementi[indeks]) {
      elementi[indeks].svg.forEach(function (s) { s.classList.add('dodirnuta'); });
    }
  }

  // Svaka nota u drugom završetku svira se prvi put, ali pjeva se donji red teksta.
  function redPotpisaZaProlaz(indeks, prolaz) {
    var e = elementi[indeks];
    if (!e) return prolaz;
    var brojRedova = e.abcelem.lyric?.length || e.vlasnici.length;
    return e.zavrsetak > 0 && e.zavrsetak <= brojRedova ? e.zavrsetak - 1 : prolaz;
  }

  function oznaci(indeks, ukljuci) {
    var e = elementi[indeks];
    if (!e) return;
    e.svg.forEach(function (s) { s.classList.toggle('trenutna', ukljuci); });
    var red = Math.min(aktivniProlaz < 0 ? 0 : aktivniProlaz, e.vlasnici.length - 1);
    var vlasnik = elementi[e.vlasnici[red]];
    if (vlasnik) {
      vlasnik.slogovi.forEach(function (s) {
        if (vlasnik !== e) s.classList.toggle('trenutna', ukljuci);
        if ((vlasnik.abcelem.lyric || []).length > 1) {
          Array.from(s.querySelectorAll('tspan')).forEach(function (dio, i) {
            dio.classList.toggle('drugi-prolaz', ukljuci && i !== red);
          });
        }
      });
    }
  }

  function zaustaviPomak() {
    if (animacijaPomaka !== null) window.cancelAnimationFrame(animacijaPomaka);
    animacijaPomaka = null;
  }

  function pratiNotniRedak(redak) {
    zaustaviPomak();
    // Usporedna inačica zauzima punu visinu zapisa, pa se pomiče zajednička stranica.
    var vrh = redak.getBoundingClientRect().top;
    if (okvirUsporedbe) vrh += okvirUsporedbe.getBoundingClientRect().top + okvirUsporedbe.clientTop;
    var rub = Math.min(32, Math.round(prozorPracenja.innerHeight * 0.04));
    if (!okvirUsporedbe && window.getComputedStyle(trakaSviranja).position === 'sticky') {
      rub += trakaSviranja.offsetHeight;
    }
    var pomak = vrh - rub;
    if (Math.abs(pomak) <= 2) return;
    var pocetak = prozorPracenja.scrollY;
    if (Math.abs(pomak) >= prozorPracenja.innerHeight / 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      prozorPracenja.scrollTo(prozorPracenja.scrollX, pocetak + pomak);
      return;
    }
    // Kratak pomak između susjednih redaka prekida se odmah na pauzi ili pri ručnom pomicanju.
    var vrijeme = performance.now(), prethodni = pocetak;
    function korak(sada) {
      animacijaPomaka = null;
      if (zvuk.paused || Math.abs(prozorPracenja.scrollY - prethodni) > 2) return;
      var dio = Math.min(1, Math.max(0, (sada - vrijeme) / 180));
      prozorPracenja.scrollTo(prozorPracenja.scrollX, pocetak + pomak * (1 - (1 - dio) * (1 - dio)));
      prethodni = prozorPracenja.scrollY;
      if (dio < 1) animacijaPomaka = window.requestAnimationFrame(korak);
    }
    animacijaPomaka = window.requestAnimationFrame(korak);
  }

  function pratiTrenutniRedak() {
    var e = elementi[trenutna];
    if (!izborPracenja || !izborPracenja.checked || izborPracenja.disabled || zvuk.paused ||
        !e || e.redak === zadnjiRedak) return;
    var redak = e.svg[0] && e.svg[0].closest('.abcjs-staff-wrapper');
    if (redak) {
      zadnjiRedak = e.redak;
      pratiNotniRedak(redak);
    }
  }

  function postaviTrenutnu(indeks, prolaz) {
    if (indeks === trenutna && prolaz === aktivniProlaz) return;
    if (trenutna >= 0) oznaci(trenutna, false);
    trenutna = indeks;
    aktivniProlaz = prolaz;
    if (indeks < 0) return;
    oznaci(indeks, true);
    var e = elementi[indeks];
    if (e && e.svg[0] && !zvuk.paused && noteDiv.scrollWidth > noteDiv.clientWidth + 1) {
      var okvir = noteDiv.getBoundingClientRect();
      var nota = e.svg[0].getBoundingClientRect();
      if (nota.left < okvir.left || nota.right > okvir.right) {
        noteDiv.scrollLeft += nota.left - okvir.left - 12;
      }
    }
    pratiTrenutniRedak();
  }

  // ------------------------------------------------- vrijeme reprodukcije

  function indeksZaVrijeme(t) {
    // zadnji događaj koji je počeo do trenutka t
    var lo = 0, hi = dogadaji.length - 1, n = -1;
    while (lo <= hi) {
      var m = (lo + hi) >> 1;
      if (dogadaji[m][0] <= t) { n = m; lo = m + 1; } else { hi = m - 1; }
    }
    return n;
  }

  function osvjezi() {
    var t = zvuk.currentTime || 0;
    var i = indeksZaVrijeme(t);
    if (i >= 0 && !zvuk.paused && !zvuk.ended) {
      var d = dogadaji[i];
      var poslijeKraja = i === dogadaji.length - 1 && t > d[0] + d[1] + 0.3;
      if (poslijeKraja) postaviTrenutnu(-1);
      else postaviTrenutnu(d[2], redPotpisaZaProlaz(d[2], prolazi[i]));
    } else {
      postaviTrenutnu(-1);
    }
    prikaziStanje(t, i);
  }

  function prikaziStanje(t, i) {
    if (stanje.classList.contains('greska')) return;
    var oznaka = P.dionice ? P.kitice[kitica].oznaka : P.kitice[kitica].cjelovit ? 'Cijela pjesma' : P.kitice[kitica].broj + '. kitica' + (P.kitice[kitica].oznaka ? ' (' + P.kitice[kitica].oznaka + ')' : '');
    if (zvuk.paused) {
      if (zvuk.ended || (P.kitice[kitica].do !== undefined && t >= P.kitice[kitica].do - 0.02)) {
        stanje.textContent = cijelaPjesma ? 'Pjesma je odsvirana do kraja.' : oznaka + ' – kraj.';
      } else if (t > (P.kitice[kitica].od || 0) + 0.05) {
        stanje.textContent = oznaka + ' – pauza.';
      } else {
        stanje.textContent = oznaka + ' – spremno. Dodirnite „Sviraj”.';
      }
      return;
    }
    if (cekaSeZvuk) {
      stanje.textContent = oznaka + ' – učitava se zvuk…';
      return;
    }
    stanje.textContent = oznaka + (cijelaPjesma && !P.kitice[kitica].cjelovit && P.kitice.length > 1 ? ' od ' + P.kitice.length + ' – svira cijela pjesma.' : ' – svira.');
  }

  function petlja() {
    prijelazAkoTreba();
    osvjezi();
    animacija = zvuk.paused ? null : window.requestAnimationFrame(petlja);
  }

  function pokreniPetlju() {
    if (animacija === null) animacija = window.requestAnimationFrame(petlja);
  }

  // ------------------------------------------------------------ radnje

  function prikaziGresku(poruka) {
    stanje.textContent = poruka;
    stanje.classList.add('greska');
  }

  function ocistiGresku() {
    stanje.classList.remove('greska');
  }

  function sviraj() {
    ocistiGresku();
    var obecanje = zvuk.play();
    if (obecanje && obecanje.catch) {
      obecanje.catch(function (e) {
        if (e && e.name === 'AbortError') return;
        prikaziGresku('Zvuk se nije pokrenuo (' + (e && e.name ? e.name : 'greška') +
          '). Provjerite glasnoću i dodirnite „Sviraj” ponovno.');
      });
    }
  }

  function postaviVrijeme(t) {
    trazenoVrijeme = t;
    if (zvuk.readyState >= 1) primijeniVrijeme();
  }

  function primijeniVrijeme() {
    if (trazenoVrijeme !== null) {
      zvuk.currentTime = trazenoVrijeme;
      trazenoVrijeme = null;
    }
  }

  zvuk.addEventListener('loadedmetadata', primijeniVrijeme);

  gumbSviraj.addEventListener('click', function () {
    zahtjevZaNotu++;
    if (!zvuk.paused) {
      zvuk.pause();
      return;
    }
    if (zvuk.ended || (P.kitice[kitica].do !== undefined && zvuk.currentTime >= P.kitice[kitica].do - 0.02)) {
      odaberiKiticu(cijelaPjesma ? (P.cjelina || 0) : kitica, cijelaPjesma);
    }
    sviraj();
  });

  function postaviBrzinu(v) {
    zvuk.defaultPlaybackRate = v;
    zvuk.playbackRate = v;
  }

  odabirBrzine.addEventListener('change', function () {
    postaviBrzinu(parseFloat(odabirBrzine.value) || 1);
  });

  /** Pri svakom otvaranju stranice: brzina 1× i odabir „Sve”. */
  function pocetnoStanje() {
    if (izborPracenja) {
      try { izborPracenja.checked = localStorage.getItem(kljucPracenja) !== '0'; }
      catch (e) { /* Bez pohrane vrijedi izbor na otvorenoj stranici. */ }
    }
    odabirBrzine.value = '1';
    postaviBrzinu(1);
    odaberiKiticu(P.cjelina || 0, !P.dionice);
  }

  // Lokalna kopija MP3-a omogućuje skok i kada poslužitelj zanemari Range.
  function pripremiSnimku(putanja) {
    if (!snimke.has(putanja)) {
      var snimka = { url: null };
      snimka.spremna = fetch(putanja).then(function (odgovor) {
        if (!odgovor.ok) throw Error(odgovor.status);
        return odgovor.blob();
      }).then(function (blob) {
        snimka.url = URL.createObjectURL(blob);
      }).catch(function () {
        snimke.delete(putanja); // Izravni MP3 ostaje dostupan.
      });
      snimke.set(putanja, snimka);
    }
    return snimke.get(putanja);
  }

  function odabraniDogadaj(indeks) {
    // U ponovljenom dijelu ostani u prolazu koji se trenutačno sluša.
    var j = Math.max(0, indeksZaVrijeme(zvuk.currentTime));
    while (j > 0 && dogadaji[j - 1][2] <= dogadaji[j][2]) j--;
    for (var n = j; n < dogadaji.length; n++) {
      if (n > j && dogadaji[n][2] < dogadaji[n - 1][2]) break;
      if (dogadaji[n][2] === indeks) return dogadaji[n];
    }
    return dogadaji.find(function (d) { return d[2] === indeks; });
  }

  noteDiv.addEventListener('click', function (e) {
    var nota = e.target.closest('[data-nota]');
    if (!nota) return;
    var novaKitica = Number(nota.closest('[data-kitica]').dataset.kitica);
    if (novaKitica !== kitica) odaberiKiticu(novaKitica, cijelaPjesma);
    var i = Number(nota.getAttribute('data-nota'));
    var potpis = e.target.closest('.abcjs-lyric tspan');
    var redPotpisa = potpis ? Array.prototype.indexOf.call(potpis.parentNode.children, potpis) : -1;
    var d = redPotpisa < 0 || (elementi[i].abcelem.lyric || []).length < 2
      ? odabraniDogadaj(i)
      : dogadaji.find(function (dogadaj, j) {
        return dogadaj[2] === i && redPotpisaZaProlaz(i, prolazi[j]) === redPotpisa;
      });
    if (!d) return;
    var k = P.kitice[kitica];
    if (k.od !== undefined && (d[0] < k.od || d[0] >= k.do)) odaberiKiticu(P.cjelina, true);
    var zahtjev = ++zahtjevZaNotu;
    var putanja = P.zvukovi[P.kitice[kitica].zvuk].datoteka;
    var snimka = pripremiSnimku(putanja);
    function kreni() {
      if (zahtjev !== zahtjevZaNotu) return;
      if (snimka.url && zvuk.getAttribute('src') !== snimka.url) {
        zvuk.src = snimka.url;
        zvuk.load();
      }
      postaviVrijeme(d[0]);
      postaviTrenutnu(-1);
      oznaciDodir(i);
      sviraj();
    }
    if (snimka.url) kreni();
    else {
      // Aktiviraj audio u samom dodiru i pričekaj preuzimanje prije skoka.
      sviraj();
      zvuk.pause();
      snimka.spremna.then(kreni);
    }
  });

  function osvjeziGumb() {
    gumbSviraj.textContent = zvuk.paused ? 'Sviraj' : 'Pauziraj';
  }

  zvuk.addEventListener('play', function () {
    osvjeziGumb();
    pokreniPetlju();
  });
  zvuk.addEventListener('pause', function () {
    if (izborPracenja && zadnjiRedak !== null && zvuk.paused) {
      zaustaviPomak();
      zadnjiRedak = null;
    }
    cekaSeZvuk = false;
    osvjeziGumb();
    osvjezi();
  });
  // Kad reprodukcija zapne (učitavanje), currentTime stoji pa stoji i oznaka.
  zvuk.addEventListener('waiting', function () { cekaSeZvuk = true; osvjezi(); });
  zvuk.addEventListener('playing', function () { cekaSeZvuk = false; oznaciDodir(-1); osvjezi(); });
  zvuk.addEventListener('seeked', osvjezi);
  function sljedecaKitica() {
    odaberiKiticu(kitica + 1, true);
    sviraj();
  }

  function prijelazAkoTreba() {
    var k = P.kitice[kitica];
    if (!zvuk.paused && !zvuk.seeking && k.do !== undefined && zvuk.currentTime >= k.do) {
      zvuk.pause();
      postaviVrijeme(k.do);
      return;
    }
    if (!cijelaPjesma || kitica + 1 >= P.kitice.length || zvuk.paused || zvuk.seeking) return;
    var zadnji = dogadaji[dogadaji.length - 1];
    if (zvuk.currentTime >= zadnji[0] + zadnji[1]) sljedecaKitica();
  }

  zvuk.addEventListener('timeupdate', prijelazAkoTreba);
  zvuk.addEventListener('ended', function () {
    if (!zvuk.ended) return;
    if (cijelaPjesma && kitica + 1 < P.kitice.length) sljedecaKitica();
    else osvjezi();
  });
  zvuk.addEventListener('error', function () {
    prikaziGresku('Zvučna datoteka se ne može učitati (' + zvuk.currentSrc.split('/').pop() + ').');
  });

  // ----------------------------------------------------------- kitice

  function odaberiKiticu(k, cijela) {
    zahtjevZaNotu++;
    cijelaPjesma = !!cijela;
    if (izborPracenja) {
      izborPracenja.disabled = !cijelaPjesma && !P.dionice;
      izborPracenja.parentNode.title = izborPracenja.disabled ? 'Za praćenje nota odaberi „Sve”.' : '';
    }
    postaviTrenutnu(-1);
    oznaciDodir(-1);
    zvuk.pause();
    kitica = k;
    var z = P.zvukovi[P.kitice[k].zvuk];
    dogadaji = z.dogadaji;
    var posjeti = [];
    prolazi = dogadaji.map(function (d) {
      var p = posjeti[d[2]] || 0;
      posjeti[d[2]] = p + 1;
      return p;
    });
    var snimka = pripremiSnimku(z.datoteka);
    var stariIzvor = zvuk.getAttribute('src');
    if (stariIzvor !== z.datoteka && (!snimka.url || stariIzvor !== snimka.url)) {
      zvuk.setAttribute('src', z.datoteka);
      zvuk.load();
    }
    postaviVrijeme(P.kitice[k].od || 0);
    Array.prototype.forEach.call(izborKitice.querySelectorAll('button'), function (b, i) {
      b.setAttribute('aria-pressed', cijelaPjesma ? b.id === 'sve' : i === k);
    });
    Array.prototype.forEach.call(tekstKitica.children, function (li, i) {
      li.classList.toggle('odabrana', P.kitice.length > 1 && Number(li.dataset.verse) === P.kitice[k].verseIndex);
    });
    var odabrana = P.kitice[k];
    var poruka = $('notna-napomena');
    poruka.replaceChildren();
    if (odabrana.od !== undefined) {
      poruka.textContent = 'Prikazana je cijela partitura. Svira se odabrana kitica.';
    } else if (odabrana.osnovni && odabrana.tekst.some(Boolean)) {
      poruka.textContent = 'Tekst odabrane kitice za pjevanje uz napjev';
    } else if (odabrana.bezPodteksta) {
      poruka.textContent = 'Slogovi još nisu potpisani pod note.';
    }
    if (odabrana.osnovni && odabrana.tekst.some(Boolean)) {
      var rijeci = document.createElement('span');
      rijeci.className = 'tekst-za-pjevanje';
      rijeci.textContent = odabrana.broj + '. ' + odabrana.tekst.join(' ');
      poruka.appendChild(rijeci);
    }
    poruka.hidden = !poruka.textContent;
    ocistiGresku();
    nacrtajNote();
    osvjeziGumb();
  }

  function izradiIzbor() {
    var oznaka = document.createElement('span');
    oznaka.className = 'oznaka';
    if (P.kitice.length === 1 && P.kitice[0].cjelovit) { izborKitice.hidden = true; return; }
    oznaka.textContent = P.dionice ? 'Dionica' : 'Kitica';
    if (P.dionice) izborKitice.setAttribute('aria-label', 'Izbor dionice');
    izborKitice.appendChild(oznaka);
    P.kitice.forEach(function (k, i) {
      if (k.cjelovit) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = P.dionice ? k.oznaka : k.broj + '.';
      b.setAttribute('aria-label', P.dionice ? k.oznaka : k.broj + '. kitica' + (k.lang ? ' · ' + k.oznaka : ''));
      if (k.lang) b.title = b.getAttribute('aria-label');
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { odaberiKiticu(i); });
      izborKitice.appendChild(b);
    });
    if (P.dionice) return;
    var sve = document.createElement('button');
    sve.type = 'button';
    sve.id = 'sve';
    sve.textContent = 'Sve';
    sve.addEventListener('click', function () { odaberiKiticu(P.cjelina || 0, true); });
    izborKitice.appendChild(sve);
  }

  function poveziTekst() {
    Array.from(tekstKitica.children).forEach(function (li) {
      var i = P.kitice.findIndex(function (k) { return k.verseIndex === Number(li.dataset.verse); });
      if (i < 0 || P.kitice.length < 2) return;
      li.addEventListener('click', function () { odaberiKiticu(i); });
    });
  }

  /** Veličina zapamćena na naslovnici ili drugoj pjesmi (zajednički ključ). */
  function procitajVelicinu() {
    try {
      var zapis = localStorage.getItem(kljucVelicine);
      var indeks = velicine.indexOf(Number(zapis));
      if (indeks >= 0) odabranaVelicina = indeks;
    } catch (e) { /* Preglednik može zabraniti pohranu. */ }
  }

  var osvjeziVelicinu = function () {};

  function dodajIzborPracenja() {
    if (uDrugomZapisu && !okvirUsporedbe) return;
    var grupa = document.createElement('div');
    grupa.className = 'sviranje-i-pracenje';
    var oznaka = document.createElement('label');
    izborPracenja = document.createElement('input');
    izborPracenja.type = 'checkbox';
    izborPracenja.id = 'prati-note';
    izborPracenja.checked = true;
    oznaka.append(izborPracenja, 'Prati note');
    gumbSviraj.before(grupa);
    grupa.append(gumbSviraj, oznaka);
    function primijeniPracenje() {
      zaustaviPomak();
      zadnjiRedak = null;
      pratiTrenutniRedak();
    }
    izborPracenja.addEventListener('change', function () {
      primijeniPracenje();
      try { localStorage.setItem(kljucPracenja, izborPracenja.checked ? '1' : '0'); }
      catch (e) { /* Odabir vrijedi i kada preglednik ne dopušta pohranu. */ }
    });
    window.addEventListener('storage', function (e) {
      if (e.key !== kljucPracenja) return;
      izborPracenja.checked = e.newValue !== '0';
      primijeniPracenje();
    });
  }

  function dodajIzborVelicine() {
    procitajVelicinu();

    var grupa = document.createElement('div');
    grupa.className = 'velicina-zapisa';
    grupa.setAttribute('role', 'group');
    grupa.setAttribute('aria-label', 'Veličina nota i teksta');
    var gumbi = [-1, 1].map(function (korak) {
      var gumb = document.createElement('button');
      gumb.type = 'button';
      gumb.textContent = korak < 0 ? 'A−' : 'A+';
      gumb.title = korak < 0 ? 'Smanji note i tekst' : 'Povećaj note i tekst';
      gumb.setAttribute('aria-label', gumb.title);
      gumb.addEventListener('click', function () {
        odabranaVelicina += korak;
        try { localStorage.setItem(kljucVelicine, velicine[odabranaVelicina]); } catch (e) { /* Samo za ovaj prikaz. */ }
        osvjeziVelicinu();
        nacrtajNote();
      });
      grupa.appendChild(gumb);
      return gumb;
    });
    osvjeziVelicinu = function () {
      tekstKitica.style.fontSize = (17 * velicine[odabranaVelicina]) + 'px';
      gumbi[0].disabled = odabranaVelicina === 0;
      gumbi[1].disabled = odabranaVelicina === velicine.length - 1;
    };
    gumbSviraj.parentNode.appendChild(grupa);
    osvjeziVelicinu();
  }

  var odgoda = null;
  function nakonPromjeneSirine() {
    window.clearTimeout(odgoda);
    odgoda = window.setTimeout(function () {
      if (noteDiv.clientWidth !== sirinaCrtanja) nacrtajNote();
    }, 200);
  }
  if ('ResizeObserver' in window) new ResizeObserver(nakonPromjeneSirine).observe(noteDiv);
  else window.addEventListener('resize', nakonPromjeneSirine);

  dodajIzborVelicine();
  dodajIzborPracenja();
  izradiIzbor();
  poveziTekst();
  pocetnoStanje();
  gumbSviraj.disabled = false;
  // Povratak gumbom Natrag (stranica iz predmemorije) počinje kao novo otvaranje.
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    procitajVelicinu();
    osvjeziVelicinu();
    pocetnoStanje();
  });

  // za automatske provjere (alati/provjeri.mjs)
  window.PJESMA_STANJE = function () {
    return {
      kitica: kitica,
      vrijeme: zvuk.currentTime,
      pauzirano: zvuk.paused,
      trenutna: trenutna,
      slog: trenutna >= 0 && elementi[trenutna].abcelem.lyric
        ? elementi[trenutna].abcelem.lyric[Math.min(aktivniProlaz || 0, elementi[trenutna].abcelem.lyric.length - 1)]?.syllable
        : null,
      oznaceno: document.querySelectorAll('#note .trenutna').length,
      oznacenTekst: Array.prototype.map.call(document.querySelectorAll('#note .trenutna'), function (e) { return e.textContent; }).join(''),
      brojNota: elementi.length,
      brojRedaka: elementi.length ? elementi[elementi.length - 1].redak + 1 : 0,
      melizme: elementi.map(function (e, i) { return e.vlasnici.some(function (v) { return v !== i; }) ? i : -1; }).filter(function (i) { return i >= 0; }),
      gumb: gumbSviraj.textContent,
      dodirnuta: dodirnuta,
      brzine: Array.prototype.map.call(odabirBrzine.options, function (o) { return o.value; }),
    };
  };
})();

