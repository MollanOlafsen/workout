// Treningsapp for 28-dagersprogrammet. Ren JavaScript, ingen byggesteg.
// Fremgangen lagres i nettleseren (localStorage) på den enheten du bruker.

(function () {
  'use strict';

  var STORAGE_KEY = 'kalisthenics28';
  var TOTAL = PLAN.length;

  // ---- Lagring -----------------------------------------------------------

  // state.sets[dag][øvelsesindeks] = antall fullførte sett
  // state.done[dag] = ISO-dato dagen ble fullført
  // state.tests[dag] = antall armhevinger på maks-testen
  // state.started[dag] = tidspunkt (ms) for første sett, state.minutes[dag] = minutter brukt
  function emptyState() { return { v: 1, sets: {}, done: {}, tests: {}, started: {}, minutes: {} }; }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      var s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return emptyState();
      return { v: 1, sets: s.sets || {}, done: s.done || {}, tests: s.tests || {},
        started: s.started || {}, minutes: s.minutes || {} };
    } catch (e) {
      return emptyState();
    }
  }

  var storageOk = true;
  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      storageOk = false;
    }
  }

  var state = load();
  var viewDay = null;       // dagen som vises under «I dag»; null = gjeldende dag
  var confirmReset = false;
  var celebrate = null;     // dagen som nettopp ble fullført; viser feiringen

  // ---- Tale -----------------------------------------------------------------
  //
  // Appen leser opp pauser, nedtelling og neste sett med en norsk stemme
  // (Web Speech API). Kan slås av i toppen. iOS krever et trykk før første tale.

  var SPEECH_KEY = 'kalisthenics28-tale';
  var speechOn = (function () {
    try { return localStorage.getItem(SPEECH_KEY) !== 'av'; } catch (e) { return true; }
  })();
  var canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  var voice = null;
  var speechUnlocked = false;

  function pickVoice() {
    if (!canSpeak) return;
    var voices = window.speechSynthesis.getVoices() || [];
    var prefer = ['nb-NO', 'nb', 'no-NO', 'no', 'nn-NO', 'da-DK', 'sv-SE'];
    for (var i = 0; i < prefer.length && !voice; i++) {
      for (var j = 0; j < voices.length; j++) {
        var lang = (voices[j].lang || '').replace('_', '-');
        if (lang.toLowerCase().indexOf(prefer[i].toLowerCase()) === 0) { voice = voices[j]; break; }
      }
    }
  }
  if (canSpeak) {
    pickVoice();
    if (window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener('voiceschanged', pickVoice);
  }

  // interrupt: avbryt det som blir sagt nå (brukes til nedtellingstall).
  // Stavemåter som talemotoren uttaler riktig. «Armhevinger» ble lest som «uthevninger».
  var SPOKEN = [
    [/Incline-armhevinger/g, 'skrå arm-hevinger'],
    [/Decline-armhevinger/g, 'arm-hevinger med beina høyt'],
    [/[Aa]rmhevinger/g, 'arm-hevinger'],
    [/Høye kneløft/g, 'høye kne-løft'],
    [/høye kneløft/g, 'høye kne-løft'],
  ];
  function spoken(text) {
    SPOKEN.forEach(function (r) { text = text.replace(r[0], r[1]); });
    return text;
  }

  function say(text, interrupt) {
    if (!speechOn || !canSpeak) return;
    try {
      if (interrupt) window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(spoken(text));
      u.lang = voice ? voice.lang : 'nb-NO';
      if (voice) u.voice = voice;
      u.rate = 1.05;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function unlockSpeech() {
    if (speechUnlocked || !canSpeak || !speechOn) return;
    speechUnlocked = true;
    try {
      var u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  document.addEventListener('click', unlockSpeech, true);
  document.addEventListener('touchend', unlockSpeech, true);

  function toggleSpeech() {
    speechOn = !speechOn;
    try { localStorage.setItem(SPEECH_KEY, speechOn ? 'på' : 'av'); } catch (e) {}
    if (!speechOn && canSpeak) window.speechSynthesis.cancel();
    else { speechUnlocked = false; unlockSpeech(); say('Tale er på'); }
    renderSpeechButton();
  }

  function renderSpeechButton() {
    var btn = document.getElementById('speech-toggle');
    if (!btn) return;
    btn.hidden = !canSpeak;
    btn.textContent = speechOn ? 'Tale på' : 'Tale av';
    btn.setAttribute('aria-pressed', speechOn ? 'true' : 'false');
  }

  // Sier nedtellingen ved 10, 3, 2 og 1 sekunder. Husker hva som er sagt.
  function countdownSpeech(obj, left) {
    var sec = Math.ceil(left);
    if (sec === obj.spoken) return;
    if (sec === 10 && obj.total > 25) { obj.spoken = sec; say('10 sekunder igjen', true); }
    else if (sec >= 1 && sec <= 3) { obj.spoken = sec; say(String(sec), true); }
  }

  function secondsText(n) { return n + ' sekunder'; }

  // ---- Klokke for øvelser på tid ------------------------------------------

  // Én klokke om gangen: { day, i, total, left (sekunder), endAt (ms) eller null når den står }
  var timer = null;
  var tickHandle = null;

  function timerFor(day, i) { return timer && timer.day === day && timer.i === i ? timer : null; }

  function timeLeft(t) {
    return t.endAt ? Math.max(0, (t.endAt - Date.now()) / 1000) : t.left;
  }

  function fmtClock(sec) {
    var s = Math.ceil(sec);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : r);
  }

  function startTimer(day, i, total) {
    stopRest();
    var t = timerFor(day, i);
    if (!t) { stopTicking(); t = timer = { day: day, i: i, total: total, left: total, endAt: null }; }
    if (t.left <= 0) t.left = total;
    var resumed = t.left < total;
    markStarted(day);
    t.endAt = Date.now() + t.left * 1000;
    t.spoken = null;
    say(resumed ? 'Fortsett' : 'Start. ' + secondsText(total) + ' ' + EXERCISES[PLAN[day - 1].items[i][0]].name.toLowerCase(), true);
    startTicking();
    render();
  }

  function pauseTimer() {
    if (!timer || !timer.endAt) return;
    say('Stopp', true);
    timer.left = timeLeft(timer);
    timer.endAt = null;
    stopTicking();
    render();
  }

  function resetTimer() {
    stopTicking();
    timer = null;
    render();
  }

  function startTicking() {
    stopTicking();
    tickHandle = setInterval(onTick, 200);
  }

  function stopTicking() {
    if (tickHandle) clearInterval(tickHandle);
    tickHandle = null;
  }

  function onTick() {
    if (!timer || !timer.endAt) return stopTicking();
    var left = timeLeft(timer);
    var face = document.getElementById('clock-face');
    if (face) face.textContent = fmtClock(left);
    if (left > 0) {
      if (!timer.half && timer.total >= 20 && left <= timer.total / 2) { timer.half = true; say('Halvveis', true); }
      countdownSpeech(timer, left);
      return;
    }
    var day = timer.day, i = timer.i;
    stopTicking();
    timer = null;
    say('Ferdig! Bra jobba.', true);
    signalDone();
    if (setsFor(day, i) < 1) tapSet(day, i, 1, true); else render();
  }

  // Kort pip og vibrasjon når tiden er ute.
  function signalDone() {
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
    if (speechOn && canSpeak) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      [0, 0.25].forEach(function (at) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.25, ctx.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.2);
        o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.2);
      });
    } catch (e) {}
  }

  function clockBox(day, i, total) {
    var t = timerFor(day, i);
    var running = !!(t && t.endAt);
    var left = t ? timeLeft(t) : total;
    var buttons = [
      running
        ? h('button', { class: 'btn small', type: 'button', text: 'Stopp', onclick: pauseTimer })
        : h('button', { class: 'btn small', type: 'button', text: t && left < total ? 'Fortsett' : 'Start',
            onclick: function () { startTimer(day, i, total); } }),
    ];
    if (t) buttons.push(h('button', { class: 'btn ghost small', type: 'button', text: 'Nullstill', onclick: resetTimer }));
    return h('div', { class: 'clock' + (running ? ' running' : '') }, [
      h('div', { class: 'clock-face', id: running ? 'clock-face' : null, 'aria-live': 'off', text: fmtClock(left) }),
      h('div', { class: 'clock-buttons' }, buttons),
    ]);
  }

  // ---- Hjelpere ----------------------------------------------------------

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    (children || []).forEach(function (c) { if (c) el.appendChild(c); });
    return el;
  }

  function currentDay() {
    for (var d = 1; d <= TOTAL; d++) if (!state.done[d]) return d;
    return null; // alt fullført
  }

  function doneCount() { return Object.keys(state.done).length; }

  function setsFor(day, i) { return (state.sets[day] && state.sets[day][i]) || 0; }

  function targetSets(item) { return item.length === 3 ? item[1] : 1; }

  function allSetsDone(day) {
    var items = PLAN[day - 1].items;
    return items.every(function (item, i) { return setsFor(day, i) >= targetSets(item); });
  }

  function fmtDate(iso) {
    var p = iso.split('-');
    return p[2] + '.' + p[1] + '.' + p[0];
  }

  function todayIso() {
    var n = new Date();
    var m = String(n.getMonth() + 1), d = String(n.getDate());
    return n.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (d.length < 2 ? '0' + d : d);
  }

  var TYPE_LABEL = { work: 'Trening', rest: 'Hviledag', test: 'Maks-test', final: 'Slutt-test' };

  // ---- Handlinger --------------------------------------------------------

  function markStarted(day) {
    if (!state.started[day] && !state.done[day]) { state.started[day] = Date.now(); save(); }
  }

  // timedDone: klokka har allerede sagt «Ferdig! Bra jobba.», så da roses det ikke en gang til.
  function tapSet(day, i, n, timedDone) {
    if (!state.sets[day]) state.sets[day] = {};
    var undo = setsFor(day, i) === n;
    state.sets[day][i] = undo ? n - 1 : n;
    if (!undo) markStarted(day);
    save();
    if (undo) { stopRest(); render(); return; }

    var item = PLAN[day - 1].items[i];
    var ex = EXERCISES[item[0]];
    var praise = PRAISE[Math.floor(Math.random() * PRAISE.length)];
    if (allSetsDone(day)) {
      stopRest();
      toast('Alle sett er tatt! Trykk «Fullfør dag ' + day + '».');
      say((timedDone ? '' : praise + ' ') + 'Alle sett er tatt. Trykk fullfør.', !timedDone);
    } else if (setsFor(day, i) >= targetSets(item)) {
      toast(ex.name + ' er ferdig! ' + praise);
      startRestAfter(day, i, timedDone ? '' : ex.name + ' er ferdig. ');
      autoAdvance(day, i);
    } else {
      toast(praise + ' Sett ' + setsFor(day, i) + ' av ' + targetSets(item) + ' er tatt.');
      startRestAfter(day, i, timedDone ? '' : praise + ' ');
    }
    render();
  }

  function completeDay(day) {
    if (timer && timer.day === day) { stopTicking(); timer = null; }
    stopRest();
    state.done[day] = todayIso();
    var start = state.started[day];
    if (start) {
      var min = Math.round((Date.now() - start) / 60000);
      if (min >= 1 && min <= 90) state.minutes[day] = min;
    }
    save();
    var type = PLAN[day - 1].type;
    var m = milestone(day);
    say((type === 'rest' ? 'God hvile.' : 'Bra jobba! Dag ' + day + ' er fullført.') + (m ? ' ' + m.title + '.' : ''), true);
    var t = document.getElementById('toast');
    if (t) t.classList.remove('show');
    viewDay = null;
    celebrate = day;
    render();
    window.scrollTo(0, 0);
  }

  function undoDay(day) {
    delete state.done[day];
    delete state.minutes[day];
    if (celebrate === day) celebrate = null;
    save();
    render();
  }

  function saveTest(day, value) {
    var n = parseInt(value, 10);
    if (isNaN(n) || n < 0) return;
    state.tests[day] = n;
    completeDay(day);
  }

  function resetAll() {
    state = emptyState();
    save();
    confirmReset = false;
    viewDay = null;
    location.hash = '#i-dag';
    render();
  }

  // ---- Pause mellom settene ----------------------------------------------

  var REST_SECONDS = 45;
  var rest = null;        // { endAt (ms), next (tekst) }
  var restHandle = null;

  // Starter pausen etter et sett. Neste sett kan være i samme øvelse eller neste øvelse.
  function startRestAfter(day, i, prefix) {
    var items = PLAN[day - 1].items;
    var next = null, cue = null, nextI = null;
    for (var k = i; k < items.length; k++) {
      var have = setsFor(day, k), want = targetSets(items[k]);
      if (have < want) {
        var ex = EXERCISES[items[k][0]].name;
        next = items[k].length === 3 ? ex + ', sett ' + (have + 1) + ' av ' + want : ex;
        // Huskeregel før en ny øvelse, ikke før hvert sett.
        if (have === 0 || k !== i) cue = EXERCISES[items[k][0]].cue || null;
        nextI = k;
        break;
      }
    }
    if (!next) { stopRest(); return; }
    // Er neste øvelse på tid, starter klokka av seg selv når pausen er over.
    var timed = items[nextI].length === 2;
    rest = { endAt: Date.now() + REST_SECONDS * 1000, next: next, cue: cue, total: REST_SECONDS, spoken: null,
      day: day, i: nextI, timed: timed };
    say((prefix || '') + 'Pause. ' + secondsText(REST_SECONDS) + '. Neste: ' + next + '.' +
      (timed ? ' Klokka starter av seg selv.' : '') + (cue ? ' Husk: ' + cue : ''));
    if (restHandle) clearInterval(restHandle);
    restHandle = setInterval(onRestTick, 200);
  }

  function stopRest() {
    if (restHandle) clearInterval(restHandle);
    restHandle = null;
    rest = null;
    var bar = document.getElementById('rest-bar');
    if (bar) bar.remove();
  }

  function addRest(sec) {
    if (!rest) return;
    rest.endAt += sec * 1000;
    rest.total += sec;
    rest.spoken = null;
    say('15 sekunder ekstra', true);
    onRestTick();
  }

  function onRestTick() {
    if (!rest) return stopRest();
    var left = Math.max(0, (rest.endAt - Date.now()) / 1000);
    var face = document.getElementById('rest-face');
    if (face) face.textContent = fmtClock(left);
    if (left > 0) { countdownSpeech(rest, left); return; }
    var r = rest;
    stopRest();
    signalDone();
    if (r.timed) { autoStart(r.day, r.i); return; }
    say('Kjør! ' + r.next, true);
  }

  // Starter klokka for en øvelse på tid uten at du må trykke. Viser øvelsen først.
  function autoStart(day, i) {
    if (state.done[day] || setsFor(day, i) >= 1) return;
    slide = { day: day, i: i };
    startTimer(day, i, PLAN[day - 1].items[i][1]);
    var face = document.getElementById('clock-face');
    if (face && !document.body.classList.contains('wide') && face.scrollIntoView) {
      face.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  // «Hopp over» før en øvelse på tid gir 5 sekunder til å komme i posisjon.
  function skipRest() {
    if (!rest) return;
    if (rest.timed && (rest.endAt - Date.now()) > 5500) {
      rest.endAt = Date.now() + 5000;
      rest.total = 5;
      rest.spoken = null;
      rest.next = 'Gjør deg klar: ' + EXERCISES[PLAN[rest.day - 1].items[rest.i][0]].name;
      say('Gjør deg klar. Starter om 5 sekunder.', true);
      render();
      return;
    }
    var r = rest;
    stopRest();
    if (r.timed) autoStart(r.day, r.i);
    else say('Kjør! ' + r.next, true);
  }

  function restBar() {
    if (!rest) return null;
    var left = Math.max(0, (rest.endAt - Date.now()) / 1000);
    return h('div', { class: 'rest-bar', id: 'rest-bar', role: 'status' }, [
      h('div', { class: 'rest-text' }, [
        h('div', { class: 'kicker', text: 'Pause' }),
        h('div', { class: 'rest-next', text: 'Neste: ' + rest.next }),
        rest.cue ? h('div', { class: 'rest-cue', text: rest.cue }) : null,
        rest.timed ? h('div', { class: 'rest-auto', text: 'Klokka starter av seg selv' }) : null,
      ]),
      h('div', { class: 'rest-face', id: 'rest-face', text: fmtClock(left) }),
      h('div', { class: 'rest-buttons' }, [
        h('button', { class: 'btn ghost small', type: 'button', text: '+15 s', onclick: function () { addRest(15); } }),
        h('button', { class: 'btn small', type: 'button', text: 'Hopp over', onclick: skipRest }),
      ]),
    ]);
  }

  // ---- Hold skjermen våken ------------------------------------------------
  //
  // Bruker Screen Wake Lock der nettleseren støtter det. Ellers spilles en
  // liten, stum video i løkke, som også hindrer skjermen i å slukke.

  var wakeLock = null;
  var wakeVideo = null;

  function keepAwake() {
    if (document.visibilityState !== 'visible') return;
    if ('wakeLock' in navigator) {
      if (wakeLock) return;
      navigator.wakeLock.request('screen').then(function (lock) {
        wakeLock = lock;
        lock.addEventListener('release', function () { wakeLock = null; });
      }).catch(function () { videoFallback(); });
      return;
    }
    videoFallback();
  }

  function videoFallback() {
    try {
      if (!wakeVideo) {
        wakeVideo = document.createElement('video');
        wakeVideo.setAttribute('playsinline', '');
        wakeVideo.setAttribute('muted', '');
        wakeVideo.setAttribute('aria-hidden', 'true');
        wakeVideo.muted = true;
        wakeVideo.loop = true;
        wakeVideo.src = 'nosleep.mp4';
        wakeVideo.className = 'nosleep';
        document.body.appendChild(wakeVideo);
      }
      var p = wakeVideo.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  // Må startes av et trykk første gang; fornyes når appen kommer tilbake i forgrunnen.
  document.addEventListener('click', keepAwake, true);
  document.addEventListener('touchend', keepAwake, true);
  document.addEventListener('visibilitychange', keepAwake);

  // ---- Trenertips ---------------------------------------------------------
  //
  // Forklaringene er åpne første gang du møter en øvelse, og lukket når du har
  // gjort den før. Åpner eller lukker du dem selv, huskes det på enheten.

  var TIPS_KEY = 'kalisthenics28-tips';
  var tipsState = (function () {
    try { return JSON.parse(localStorage.getItem(TIPS_KEY)) || {}; } catch (e) { return {}; }
  })();

  function tipsToggle(id, open) {
    tipsState[id] = open ? 'open' : 'closed';
    try { localStorage.setItem(TIPS_KEY, JSON.stringify(tipsState)); } catch (e) {}
  }

  // Eldre versjoner lagret 1 for lukket.
  function tipsOpen(id, byDefault) {
    var v = tipsState[id];
    if (v === 'open') return true;
    if (v === 'closed' || v === 1) return false;
    return byDefault;
  }

  function foldout(id, title, cls, children, byDefault) {
    var d = h('details', { class: 'coach' + (cls ? ' ' + cls : ''),
      open: tipsOpen(id, byDefault === undefined ? true : byDefault) }, [
      h('summary', { text: title }),
    ].concat(children));
    d.addEventListener('toggle', function () { tipsToggle(id, d.open); });
    return d;
  }

  function list(items, ordered) {
    return h(ordered ? 'ol' : 'ul', { class: 'coach-list' }, items.map(function (t) { return h('li', { text: t }); }));
  }

  function tipLine(label, text, cls) {
    if (!text) return null;
    var p = h('p', { class: 'coach-line' + (cls ? ' ' + cls : '') }, [h('strong', { text: label + ' ' })]);
    p.appendChild(document.createTextNode(text));
    return p;
  }

  // Har øvelsen vært med på en fullført dag før denne?
  function seenBefore(key, day) {
    for (var d = 1; d < day; d++) {
      if (!state.done[d] || PLAN[d - 1].type !== 'work') continue;
      if (PLAN[d - 1].items.some(function (item) { return item[0] === key; })) return true;
    }
    return false;
  }

  function exerciseTips(key, day) {
    var ex = EXERCISES[key];
    if (!ex.steps) return null;
    var first = !seenBefore(key, day || 1);
    return h('div', { class: 'ex-tips' }, [
      foldout('ex-' + key, 'Slik gjør du det', null, [
        list(ex.steps, true),
        tipLine('Pust:', ex.breath),
        tipLine('Vanlig feil:', ex.avoid, 'avoid'),
      ], first),
      ex.easy ? foldout('easy-' + key, 'For tungt? Ta den lette varianten', 'easy', [
        h('p', { class: 'coach-line', text: ex.easy }),
      ], false) : null,
    ]);
  }

  function coachCard(day) {
    var week = Math.min(COACH_WEEKS.length - 1, Math.floor((day - 1) / 7));
    return h('section', { class: 'card coach-card' }, [
      h('div', { class: 'kicker', text: 'Treneren sier' }),
      h('p', { class: 'coach-quote', text: COACH_WEEKS[week] }),
      foldout('warmup', 'Oppvarming, 2 minutter', null, [list(WARMUP)]),
      h('p', { class: 'hint', text: SAFETY }),
    ]);
  }
  // ---- Fremgang og motivasjon -----------------------------------------
  //
  // Dager på rad, sum av alle repetisjoner og milepæler. Alt regnes ut fra state.

  function isoOf(date) {
    var m = String(date.getMonth() + 1), d = String(date.getDate());
    return date.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (d.length < 2 ? '0' + d : d);
  }

  // Antall kalenderdager på rad med minst én fullført dag (hviledager teller),
  // som slutter i dag eller i går.
  function streak() {
    var dates = {};
    Object.keys(state.done).forEach(function (d) { dates[state.done[d]] = 1; });
    var cursor = new Date();
    if (!dates[isoOf(cursor)]) cursor.setDate(cursor.getDate() - 1);
    var n = 0;
    while (dates[isoOf(cursor)]) { n++; cursor.setDate(cursor.getDate() - 1); }
    return n;
  }

  // Øvelser slås sammen i grupper: alle armhevingsvariantene teller som armhevinger.
  var GROUPS = [
    { keys: ['pu', 'pi', 'pd'], name: 'armhevinger' },
    { keys: ['sq'], name: 'knebøy' },
    { keys: ['lu'], name: 'utfall' },
    { keys: ['pl'], name: 'planke', timed: true },
    { keys: ['kn'], name: 'kneløft', timed: true },
  ];

  // Repetisjoner (eller sekunder) per gruppe for én dag, eller for alle dager.
  function tally(onlyDay) {
    var sum = {};
    for (var day = 1; day <= TOTAL; day++) {
      if (onlyDay && day !== onlyDay) continue;
      var entry = PLAN[day - 1];
      if (entry.type !== 'work') continue;
      entry.items.forEach(function (item, i) {
        var n = setsFor(day, i);
        if (!n) return;
        sum[item[0]] = (sum[item[0]] || 0) + (item.length === 3 ? n * item[2] : item[1]);
      });
    }
    var out = [];
    GROUPS.forEach(function (g) {
      var v = 0;
      g.keys.forEach(function (k) { v += sum[k] || 0; });
      if (v) out.push({ name: g.name, value: v, timed: !!g.timed });
    });
    return out;
  }

  function fmtDuration(sec) {
    if (sec < 60) return sec + ' s';
    var m = Math.floor(sec / 60), r = sec % 60;
    return m + ' min' + (r ? ' ' + r + ' s' : '');
  }

  function tallyText(list) {
    return list.map(function (t) {
      return t.timed ? fmtDuration(t.value) + ' ' + t.name : t.value + ' ' + t.name;
    }).join(' · ');
  }

  function testDays() {
    var out = [];
    PLAN.forEach(function (entry, idx) { if (entry.type === 'test' || entry.type === 'final') out.push(idx + 1); });
    return out;
  }

  // Milepæl for en fullført dag, eller null.
  function milestone(day) {
    if (day === TOTAL) return { title: 'Alle 28 dager er fullført', text: 'Du har gjennomført hele programmet. Det er det få som gjør. Vær stolt!' };
    if (day === 1) return { title: 'Første økt er i boks', text: 'Det vanskeligste er å begynne, og det har du nå gjort.' };
    if (day === 7) return { title: 'Første uke er ferdig', text: 'Én uke med trening. Det er her vanen begynner å sitte.' };
    if (day === 14) return { title: 'Halvveis', text: 'To uker er gjennomført. Du er halvveis gjennom programmet.' };
    if (day === 21) return { title: 'Tre uker er ferdig', text: 'Bare én uke igjen. Nå er det innspurt!' };
    var s = streak();
    if (s === 3 || s === 7 || s === 10 || s === 14 || s === 21) {
      return { title: s + ' dager på rad', text: 'Du har ikke hoppet over en eneste dag. Sånn bygges form.' };
    }
    return null;
  }

  function previewText(day) {
    var entry = PLAN[day - 1];
    if (entry.type === 'rest') return 'Hviledag';
    if (entry.type !== 'work') return 'Maks armhevinger';
    return entry.items.map(function (item) {
      var name = EXERCISES[item[0]].name;
      return item.length === 3 ? name + ' ' + item[1] + ' × ' + item[2] : name + ' ' + item[1] + ' s';
    }).join(' · ');
  }

  // Kort beskjed øverst på skjermen, f.eks. ros etter et sett.
  var toastHandle = null;
  function toast(text) {
    var el = document.getElementById('toast');
    if (!el) {
      el = h('div', { class: 'toast', id: 'toast', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth; // start animasjonen på nytt
    el.classList.add('show');
    if (toastHandle) clearTimeout(toastHandle);
    toastHandle = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function statusLine(have, want) {
    if (have === 0) return 'Klar? Start med oppvarmingen.';
    if (have >= want) return 'Alle sett er tatt. Sterkt!';
    if (want - have === 1) return 'Siste sett. Du klarer det!';
    if (have >= want / 2) return 'Over halvveis. Stå på!';
    return 'Godt i gang!';
  }

  function pill(text, cls) { return h('span', { class: 'pill' + (cls ? ' ' + cls : ''), text: text }); }

  function stat(num, lbl) {
    return h('div', { class: 'result' }, [
      h('div', { class: 'lbl', text: lbl }),
      h('div', { class: 'num', text: num }),
    ]);
  }

  // ---- Oppsett: én eller to kolonner ------------------------------------
  //
  // «auto» gir to kolonner på brede skjermer (f.eks. iPad liggende).
  // Valget huskes på enheten.

  var LAYOUT_KEY = 'kalisthenics28-oppsett';
  var layout = (function () {
    try { return localStorage.getItem(LAYOUT_KEY) || 'auto'; } catch (e) { return 'auto'; }
  })();

  function applyLayout() {
    var w = window.innerWidth;
    var wide = layout === 'two' ? w >= 700 : layout === 'auto' ? w >= 900 : false;
    document.body.classList.toggle('wide', wide);
  }

  function setLayout(v) {
    layout = v;
    try { localStorage.setItem(LAYOUT_KEY, v); } catch (e) {}
    applyLayout();
    render();
  }

  window.addEventListener('resize', applyLayout);
  window.addEventListener('orientationchange', applyLayout);

  // ---- Visning: I dag ----------------------------------------------------

  function totalSets(day) {
    var have = 0, want = 0;
    PLAN[day - 1].items.forEach(function (item, i) {
      want += targetSets(item);
      have += Math.min(setsFor(day, i), targetSets(item));
    });
    return { have: have, want: want };
  }

  // Det mørke toppfeltet: dag, uke, dager på rad, dagens mål og fremdrift i økta.
  function dayHero(day, cur) {
    var entry = PLAN[day - 1];
    var isTest = entry.type === 'test' || entry.type === 'final';
    var s = streak();
    var week = Math.floor((day - 1) / 7) + 1;
    var parts = [
      h('div', { class: 'kicker' + (isTest ? ' test' : ''), text: TYPE_LABEL[entry.type] }),
      h('h1', { text: 'Dag ' + day }),
      h('div', { class: 'pills' }, [
        pill('Uke ' + week + ' av 4'),
        pill(doneCount() + ' av ' + TOTAL + ' dager fullført'),
        s >= 2 ? pill(s + ' dager på rad', 'gold') : null,
      ]),
    ];
    if (DAY_FOCUS[day - 1]) {
      parts.push(h('div', { class: 'focus' }, [
        h('div', { class: 'focus-label', text: 'Dagens mål' }),
        h('p', { text: DAY_FOCUS[day - 1] }),
      ]));
    }
    if (entry.type === 'work' && !state.done[day]) {
      var t = totalSets(day);
      var fill = h('div');
      fill.style.width = Math.round((t.have / t.want) * 100) + '%';
      parts.push(h('div', { class: 'session' }, [
        h('div', { class: 'session-top' }, [
          h('span', { class: 'session-status', text: statusLine(t.have, t.want) }),
          h('span', { class: 'session-count', text: t.have + ' av ' + t.want + ' sett' }),
        ]),
        h('div', { class: 'bar hero-bar', role: 'progressbar', 'aria-label': 'Sett i dagens økt',
          'aria-valuemin': '0', 'aria-valuemax': String(t.want), 'aria-valuenow': String(t.have) }, [fill]),
      ]));
    }
    if (cur && day !== cur) {
      parts.push(h('button', { class: 'btn ghost small', type: 'button', text: 'Til dagens økt (dag ' + cur + ')',
        onclick: function () { viewDay = null; render(); } }));
    }
    return h('div', { class: 'day-head' }, parts);
  }

  function exerciseCard(day, item, i) {
    var ex = EXERCISES[item[0]];
    var timed = item.length === 2;
    var target = timed ? item[1] + ' s' : item[1] + ' × ' + item[2];
    var n = targetSets(item);
    var have = setsFor(day, i);
    var finished = have >= n;
    var buttons = [];
    for (var s = 1; s <= n; s++) {
      (function (s) {
        buttons.push(h('button', {
          class: 'set', type: 'button',
          'aria-pressed': have >= s ? 'true' : 'false',
          'aria-label': ex.name + ', ' + (timed ? item[1] + ' sekunder' : 'sett ' + s + ' av ' + n),
          text: timed ? item[1] + ' s' : String(item[2]),
          onclick: function () { tapSet(day, i, s); },
        }));
      })(s);
    }

    var cap = h('div', { class: 'fig-caption', 'aria-hidden': 'true' });
    var fig = FIGURES.create(item[0], ex.name + ', vist med en figur', { hot: ex.hot, caption: cap, labels: ex.phases });

    return h('section', { class: 'card ex-card' + (finished ? ' finished' : '') }, [
      h('div', { class: 'ex-head' }, [
        h('div', { class: 'ex-name' }, [
          h('span', { class: 'ex-num', text: String(i + 1) }),
          document.createTextNode(ex.name),
        ]),
        h('div', { class: 'ex-target', text: finished ? 'Ferdig ✓' : target }),
      ]),
      h('div', { class: 'figure-wrap ex-fig' }, [fig, cap]),
      h('div', { class: 'ex-act' }, [
        timed ? clockBox(day, i, item[1]) : null,
        h('div', { class: 'sets-label', text: timed ? 'Klokka starter av seg selv når pausen er over. Du kan også trykke Start.' : 'Trykk på et sett når du har tatt det' }),
        h('div', { class: 'sets' }, buttons),
      ]),
      h('div', { class: 'ex-info' }, [
        ex.how ? h('p', { class: 'ex-how', text: ex.how }) : null,
        ex.hint ? h('p', { class: 'hint', text: ex.hint }) : null,
        ex.feel ? h('div', { class: 'info-row feel' }, [
          h('span', { class: 'dot', 'aria-hidden': 'true' }),
          h('p', {}, [h('strong', { text: 'Kjenn det her (oransje på figuren): ' }), document.createTextNode(ex.feel)]),
        ]) : null,
        ex.cue ? h('div', { class: 'info-row cue' }, [
          h('span', { class: 'dot', 'aria-hidden': 'true' }),
          h('p', {}, [h('strong', { text: 'Husk: ' }), document.createTextNode(ex.cue)]),
        ]) : null,
        ex.why ? h('div', { class: 'info-row why' }, [
          h('span', { class: 'dot', 'aria-hidden': 'true' }),
          h('p', {}, [h('strong', { text: 'Derfor: ' }), document.createTextNode(ex.why)]),
        ]) : null,
        exerciseTips(item[0], day),
      ]),
    ]);
  }

  // ---- Én øvelse om gangen på bred skjerm (iPad) -------------------------
  //
  // Øvelsene ligger side om side, og bare én vises. Når alle settene i en øvelse
  // er tatt, glir neste øvelse inn fra høyre. Du kan også sveipe, bruke pilene,
  // trykke på navnene øverst eller bruke piltastene.

  var slide = null;        // { day, i }: øvelsen som vises
  var shownSlide = null;   // { day, i }: det som ble vist sist, så overgangen kan animeres
  var slideTimer = null;

  function firstOpen(day) {
    var items = PLAN[day - 1].items;
    for (var i = 0; i < items.length; i++) if (setsFor(day, i) < targetSets(items[i])) return i;
    return items.length - 1;
  }

  function slideIndex(day) {
    if (!slide || slide.day !== day) slide = { day: day, i: firstOpen(day) };
    return slide.i;
  }

  function goSlide(day, i) {
    var n = PLAN[day - 1].items.length;
    if (i < 0 || i >= n) return;
    if (slideTimer) { clearTimeout(slideTimer); slideTimer = null; }
    slide = { day: day, i: i };
    render();
  }

  // Kalles når et sett er tatt: er øvelsen ferdig, gli videre etter et øyeblikk.
  function autoAdvance(day, i) {
    if (!document.body.classList.contains('wide')) return;
    if (slideTimer) clearTimeout(slideTimer);
    slideTimer = setTimeout(function () {
      slideTimer = null;
      if (state.done[day]) return;
      var items = PLAN[day - 1].items;
      for (var k = i + 1; k < items.length; k++) {
        if (setsFor(day, k) < targetSets(items[k])) { slide = { day: day, i: k }; render(); return; }
      }
    }, 900);
  }

  function carousel(day, items) {
    var cur = slideIndex(day);
    var from = shownSlide && shownSlide.day === day ? shownSlide.i : cur;
    shownSlide = { day: day, i: cur };

    var track = h('div', { class: 'ex-track' },
      items.map(function (item, i) {
        var card = exerciseCard(day, item, i);
        if (i !== cur) { card.setAttribute('aria-hidden', 'true'); card.inert = true; }
        return h('div', { class: 'ex-slide' }, [card]);
      }));
    track.style.transform = 'translateX(' + (-from * 100) + '%)';
    if (from !== cur) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          track.classList.add('animate');
          track.style.transform = 'translateX(' + (-cur * 100) + '%)';
        });
      });
    }

    // Sveip til siden. Loddrette bevegelser er vanlig rulling og overlates til nettleseren.
    var x0 = null, y0 = null;
    track.addEventListener('touchstart', function (e) {
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    track.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) goSlide(day, cur + (dx < 0 ? 1 : -1));
    });

    var tabs = items.map(function (item, i) {
      var finished = setsFor(day, i) >= targetSets(item);
      return h('button', {
        class: 'slide-tab' + (finished ? ' finished' : ''), type: 'button',
        'aria-current': i === cur ? 'step' : null,
        onclick: function () { goSlide(day, i); },
      }, [
        h('span', { class: 'ex-num', text: finished ? '✓' : String(i + 1) }),
        document.createTextNode(EXERCISES[item[0]].name),
      ]);
    });

    return h('div', { class: 'carousel' }, [
      h('div', { class: 'slide-nav' }, [
        h('button', { class: 'slide-arrow', type: 'button', 'aria-label': 'Forrige øvelse', text: '‹',
          disabled: cur === 0, onclick: function () { goSlide(day, cur - 1); } }),
        h('div', { class: 'slide-tabs' }, tabs),
        h('button', { class: 'slide-arrow', type: 'button', 'aria-label': 'Neste øvelse', text: '›',
          disabled: cur === items.length - 1, onclick: function () { goSlide(day, cur + 1); } }),
      ]),
      h('div', { class: 'ex-viewport' }, [track]),
    ]);
  }

  document.addEventListener('keydown', function (e) {
    if (!slide || !document.body.classList.contains('wide') || location.hash === '#oversikt') return;
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') goSlide(slide.day, slide.i + 1);
    else if (e.key === 'ArrowLeft') goSlide(slide.day, slide.i - 1);
  });

  // Feiring rett etter at en dag er fullført.
  function renderCelebration(root, day) {
    var entry = PLAN[day - 1];
    var m = milestone(day);
    var s = streak();
    var left = TOTAL - doneCount();
    var confetti = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    for (var c = 0; c < 18; c++) {
      var piece = h('i');
      piece.style.left = (4 + Math.random() * 92) + '%';
      piece.style.animationDelay = (Math.random() * 0.6) + 's';
      piece.style.transform = 'rotate(' + Math.round(Math.random() * 360) + 'deg)';
      confetti.appendChild(piece);
    }

    var title = entry.type === 'rest' ? 'God hvile!' : entry.type === 'work' ? 'Bra jobba!' : 'Testen er tatt!';
    root.appendChild(h('div', { class: 'day-head celebrate' }, [
      confetti,
      h('div', { class: 'kicker', text: 'Dag ' + day + ' er fullført' }),
      h('h1', { text: title }),
      m ? h('p', { class: 'milestone' }, [h('strong', { text: m.title + '. ' }), document.createTextNode(m.text)]) : null,
    ]));

    var stats = [];
    if (state.minutes[day]) stats.push(stat(String(state.minutes[day]), 'Minutter'));
    stats.push(stat(String(s), s === 1 ? 'Dag på rad' : 'Dager på rad'));
    stats.push(stat(String(left), left === 1 ? 'Dag igjen' : 'Dager igjen'));
    var side = [h('div', { class: 'results' }, stats)];

    if (entry.type === 'work') {
      side.push(h('section', { class: 'card' }, [
        h('div', { class: 'kicker', text: 'Dette gjorde du i dag' }),
        h('p', { class: 'big-line', text: tallyText(tally(day)) }),
        h('p', { class: 'hint', text: 'Totalt i programmet: ' + tallyText(tally()) }),
      ]));
    }
    if (entry.type === 'test' || entry.type === 'final') {
      var v = state.tests[day];
      var prev = testDays().filter(function (d) { return d < day && state.tests[d] !== undefined; });
      var text = v + ' armhevinger på rad.';
      if (prev.length) {
        var diff = v - state.tests[prev[0]];
        text += diff > 0 ? ' Det er ' + diff + ' flere enn på dag ' + prev[0] + '!'
          : diff === 0 ? ' Like mange som på dag ' + prev[0] + '. Formen holder.'
          : ' Litt færre enn på dag ' + prev[0] + ', og det er helt normalt en dag. Det er treningen som teller.';
      } else {
        text += ' Det er tallet du skal slå på neste test.';
      }
      side.push(h('section', { class: 'card test' }, [
        h('div', { class: 'kicker', text: 'Resultat' }),
        h('p', { class: 'big-line', text: text }),
      ]));
    }

    var next = day < TOTAL ? day + 1 : null;
    var nextCard = next ? h('section', { class: 'card next-card' }, [
      h('div', { class: 'kicker', text: 'Neste gang · dag ' + next }),
      h('p', { class: 'next-plan', text: previewText(next) }),
      DAY_FOCUS[next - 1] ? h('p', { class: 'hint', text: DAY_FOCUS[next - 1] }) : null,
      h('button', { class: 'btn', type: 'button', text: 'Se dag ' + next,
        onclick: function () { celebrate = null; render(); window.scrollTo(0, 0); } }),
    ]) : h('section', { class: 'card next-card' }, [
      h('p', { text: 'Se alle resultatene dine under Oversikt.' }),
      h('a', { class: 'btn', href: '#oversikt', text: 'Se oversikten' }),
    ]);

    root.appendChild(h('div', { class: 'day-grid' }, [
      h('div', { class: 'day-side' }, side),
      h('div', { class: 'day-main' }, [
        nextCard,
        h('button', { class: 'btn ghost small', type: 'button', text: 'Angre fullføringen',
          onclick: function () { undoDay(day); } }),
      ]),
    ]));
  }

  function renderDay(root) {
    if (celebrate && state.done[celebrate]) { renderCelebration(root, celebrate); return; }
    celebrate = null;

    var cur = currentDay();
    var day = viewDay || cur;

    if (!day) {
      root.appendChild(h('div', { class: 'day-head' }, [
        h('div', { class: 'kicker', text: 'Alle 28 dager' }),
        h('h1', { text: 'Fullført' }),
        h('p', { text: 'Programmet er gjennomført. Resultatene dine ligger under Oversikt.' }),
      ]));
      root.appendChild(h('a', { class: 'link', href: '#oversikt', text: 'Se oversikten' }));
      return;
    }

    var entry = PLAN[day - 1];
    var done = state.done[day];
    root.appendChild(dayHero(day, cur));

    var side = h('div', { class: 'day-side' });
    var main = h('div', { class: 'day-main' });
    root.appendChild(h('div', { class: 'day-grid' }, [side, main]));

    if (entry.type === 'work') {
      side.appendChild(coachCard(day));
      if (document.body.classList.contains('wide')) {
        main.appendChild(carousel(day, entry.items));
      } else {
        entry.items.forEach(function (item, i) { main.appendChild(exerciseCard(day, item, i)); });
      }

      if (done) {
        main.appendChild(doneRow(day, done));
      } else {
        var ready = allSetsDone(day);
        main.appendChild(h('button', {
          class: 'btn finish', type: 'button', disabled: !ready,
          text: ready ? 'Fullfør dag ' + day : 'Kryss av alle sett først',
          onclick: function () { completeDay(day); },
        }));
      }
      return;
    }

    if (entry.type === 'rest') {
      main.appendChild(h('section', { class: 'card rest' }, [
        h('h2', { text: 'Ingen trening i dag' }),
        h('p', { text: 'Hviledagen er en del av programmet. Musklene blir sterkere når de får hvile.' }),
        list(REST_TIPS),
        done ? null : h('button', { class: 'btn', type: 'button', text: 'Marker som fullført',
          onclick: function () { completeDay(day); } }),
      ]));
      if (done) main.appendChild(doneRow(day, done));
      return;
    }

    // Maks-test og slutt-test
    var input = h('input', {
      type: 'number', id: 'test-input', inputmode: 'numeric', min: '0', step: '1',
      value: state.tests[day] !== undefined ? String(state.tests[day]) : null,
    });
    var prev = testDays().filter(function (d) { return d < day && state.tests[d] !== undefined; });
    side.appendChild(coachCard(day));
    var cap = h('div', { class: 'fig-caption', 'aria-hidden': 'true' });
    main.appendChild(h('section', { class: 'card test' }, [
      h('div', { class: 'figure-wrap' }, [
        FIGURES.create('pu', 'Armhevinger, vist med en figur', { hot: EXERCISES.pu.hot, caption: cap, labels: EXERCISES.pu.phases }),
        cap,
      ]),
      h('h2', { text: 'Maks armhevinger' }),
      h('p', { text: 'Ta så mange armhevinger du klarer på rad, og skriv inn antallet.' }),
      prev.length ? h('p', { class: 'beat', text: 'Tallet å slå: ' + state.tests[prev[prev.length - 1]] + ' (dag ' + prev[prev.length - 1] + ')' }) : null,
      list(TEST_TIPS),
      exerciseTips('pu', day),
      h('div', { class: 'row' }, [
        h('label', { for: 'test-input', text: 'Antall' }),
        input,
        h('button', { class: 'btn', type: 'button', text: done ? 'Oppdater' : 'Lagre',
          onclick: function () { saveTest(day, input.value); } }),
      ]),
    ]));
    if (done) main.appendChild(doneRow(day, done));
  }
  function doneRow(day, iso) {
    return h('div', { class: 'row' }, [
      h('p', { class: 'done-note', text: 'Fullført ' + fmtDate(iso) }),
      h('button', { class: 'btn ghost small', type: 'button', text: 'Angre',
        onclick: function () { undoDay(day); } }),
    ]);
  }

  // ---- Visning: Oversikt -------------------------------------------------

  function renderOverview(root) {
    var cur = currentDay();
    var n = doneCount();

    var s = streak();
    root.appendChild(h('div', { class: 'day-head' }, [
      h('div', { class: 'kicker', text: 'Fremgang' }),
      h('h1', { text: n + ' av ' + TOTAL }),
      h('div', { class: 'pills' }, [
        pill(s === 1 ? '1 dag på rad' : s + ' dager på rad', s >= 2 ? 'gold' : null),
        pill((TOTAL - n) + ' dager igjen'),
      ]),
    ]));

    var fill = h('div');
    fill.style.width = Math.round((n / TOTAL) * 100) + '%';
    root.appendChild(h('div', {
      class: 'bar', role: 'progressbar',
      'aria-valuemin': '0', 'aria-valuemax': String(TOTAL), 'aria-valuenow': String(n),
      'aria-label': 'Fullførte dager',
    }, [fill]));

    var SHORT = { rest: 'Hvile', test: 'Test', final: 'Test' };
    var cells = PLAN.map(function (entry, idx) {
      var day = idx + 1;
      var cls = 'cell';
      if (entry.type === 'test' || entry.type === 'final') cls += ' test';
      if (state.done[day]) cls += ' done';
      if (day === cur) cls += ' current';
      var label = 'Dag ' + day + ', ' + TYPE_LABEL[entry.type] +
        (state.done[day] ? ', fullført' : '') + (day === cur ? ', dagens økt' : '');
      return h('button', {
        class: cls, type: 'button', 'aria-label': label,
        onclick: function () { viewDay = day; celebrate = null; location.hash = '#i-dag'; render(); window.scrollTo(0, 0); },
      }, [
        h('span', { text: String(day) }),
        SHORT[entry.type] ? h('small', { text: SHORT[entry.type] }) : null,
      ]);
    });
    root.appendChild(h('div', { class: 'grid' }, cells));
    root.appendChild(h('p', { class: 'hint', text: 'Mørk = fullført. Gullramme = dagens økt. Trykk på en dag for å åpne den.' }));

    var totals = tally();
    if (totals.length) {
      root.appendChild(h('h2', { text: 'Så langt har du tatt' }));
      root.appendChild(h('div', { class: 'results totals' }, totals.map(function (t) {
        return stat(t.timed ? fmtDuration(t.value) : String(t.value), t.name);
      })));
    }

    root.appendChild(h('h2', { text: 'Maks armhevinger' }));
    var tests = testDays();
    root.appendChild(h('div', { class: 'results' }, tests.map(function (d) {
      var v = state.tests[d];
      return h('div', { class: 'result' }, [
        h('div', { class: 'lbl', text: 'Dag ' + d }),
        h('div', { class: 'num', text: v !== undefined ? String(v) : '–' }),
      ]);
    })));

    var recorded = tests.filter(function (d) { return state.tests[d] !== undefined; });
    if (recorded.length >= 2) {
      var first = state.tests[recorded[0]];
      var last = state.tests[recorded[recorded.length - 1]];
      var diff = last - first;
      root.appendChild(h('p', {
        text: 'Endring fra dag ' + recorded[0] + ' til dag ' + recorded[recorded.length - 1] + ': ' +
          (diff > 0 ? '+' : '') + diff + ' armhevinger.',
      }));
    }

    root.appendChild(h('h2', { text: 'Oppsett' }));
    var opts = [['auto', 'Automatisk'], ['one', 'Én kolonne'], ['two', 'To kolonner']];
    root.appendChild(h('div', { class: 'segmented', role: 'group', 'aria-label': 'Oppsett' }, opts.map(function (o) {
      return h('button', { type: 'button', 'aria-pressed': layout === o[0] ? 'true' : 'false', text: o[1],
        onclick: function () { setLayout(o[0]); } });
    })));
    root.appendChild(h('p', { class: 'hint', text: 'Automatisk gir to kolonner på brede skjermer, som iPad liggende, og én kolonne når du holder den stående. To kolonner krever minst et nettbrett.' }));

    if (!storageOk) {
      root.appendChild(h('p', { class: 'hint', text: 'Nettleseren lar ikke appen lagre fremgangen. Den forsvinner når siden lukkes.' }));
    }

    if (confirmReset) {
      root.appendChild(h('section', { class: 'card' }, [
        h('p', { text: 'Dette sletter all fremgang og alle testresultater.' }),
        h('div', { class: 'row' }, [
          h('button', { class: 'btn small', type: 'button', text: 'Ja, start på nytt', onclick: resetAll }),
          h('button', { class: 'btn ghost small', type: 'button', text: 'Avbryt',
            onclick: function () { confirmReset = false; render(); } }),
        ]),
      ]));
    } else {
      root.appendChild(h('button', { class: 'btn ghost small', type: 'button', text: 'Start programmet på nytt',
        onclick: function () { confirmReset = true; render(); } }));
    }
  }

  // ---- Ruting ------------------------------------------------------------

  function render() {
    applyLayout();
    var route = location.hash === '#oversikt' ? 'oversikt' : 'i-dag';
    var root = document.getElementById('view');
    root.textContent = '';
    root.setAttribute('data-route', route);
    if (route === 'oversikt') renderOverview(root); else renderDay(root);
    var oldBar = document.getElementById('rest-bar');
    if (oldBar) oldBar.remove();
    var bar = restBar();
    if (bar) document.body.appendChild(bar);

    document.getElementById('count').textContent = doneCount() + ' / ' + TOTAL;
    ['i-dag', 'oversikt'].forEach(function (r) {
      var tab = document.getElementById('tab-' + r);
      if (r === route) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
    });
  }

  window.addEventListener('hashchange', function () {
    confirmReset = false;
    if (location.hash === '#oversikt') celebrate = null;
    render();
  });
  var speechBtn = document.getElementById('speech-toggle');
  if (speechBtn) speechBtn.addEventListener('click', toggleSpeech);
  renderSpeechButton();
  render();
})();
