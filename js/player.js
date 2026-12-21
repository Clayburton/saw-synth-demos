/* player.js: the SUPER 3000 page's player (2026-12-17). Every sound is a recording of the real plugin
   (tools/web_audio.py). The knob plays twelve loops of one progression together and fades to the one the knob sits
   on, so each number shown is a real setting. Sounds and songs play once. One AnalyserNode before the volume feeds the
   glass. Audio loads only on a play action; nothing plays with sound by itself. */
(function () {
  "use strict";
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const AUDIO = "https://clayburton.github.io/saw-synth-demos/audio/";
  const WAVE = { EIGHTBIT: "8-BIT", FOURBIT: "4-BIT" };
  const fmt = n => n.toLocaleString("en-US");

  // The page's own bar (Clay, 2026-12-19): out of sight while the site's menu is on screen, then it slides in and
  // follows, as on /hot-mess/. On WordPress the block's top padding becomes the menu's real height (81 px on a
  // computer, 141 px when the menu wraps, 70 px on a phone), so no empty band is left under it, and the bar sits below
  // the WordPress toolbar whenever that toolbar is fixed (signed in). Its own try, so the player runs whatever happens.
  try {
    const bar = $("#s3kBar"), menu = document.getElementById("masthead"), root = document.getElementById("s3k");
    let barTop = 0;
    const follow = () => bar.classList.toggle("show", menu ? barTop + 1 >= menu.getBoundingClientRect().bottom : scrollY > 0);
    const fit = () => {
      const toolbar = document.getElementById("wpadminbar");
      barTop = toolbar && getComputedStyle(toolbar).position === "fixed" ? toolbar.offsetHeight : 0;
      const css = document.documentElement.style;
      css.setProperty("--s3kBarTop", barTop + "px");
      css.setProperty("--s3kBarOff", (barTop + bar.offsetHeight) + "px");
      if (menu && root) root.style.paddingTop = Math.max(0, Math.round(menu.getBoundingClientRect().bottom - root.getBoundingClientRect().top)) + "px";
      follow();
    };
    fit();
    addEventListener("scroll", follow, { passive: true });
    addEventListener("resize", fit);
    addEventListener("load", fit, { once: true });
    if (window.ResizeObserver) new ResizeObserver(fit).observe(menu || bar);
  } catch (e) { console.warn("Page bar", e); }

  const canvas = $("#glass");
  let glass = null, ticket = 0;
  try { glass = window.S3KGlass(canvas); } catch (e) { console.warn("Still glass", e); }
  const wrap = $(".glassWrap");
  const progress = input => input.style.setProperty("--pct", 100*(input.value-input.min)/(input.max-input.min)+"%");
  const clear = () => say(!$("#pKnob").hidden ? "Trance Messiah" : !$("#pSounds").hidden ? "Nine sounds" : patch.textContent);
  const count = $("#count"), waveLbl = $("#waveLbl"), knobIn = $("#knob"), playBtn = $("#play"), vol = $("#vol");
  const status = $("#status");
  let meta = null, ac = null, bus = null, master = null, analyser = null;
  let knobBufs = null, knobSrc = [], knobGain = [], knobOn = false, loading = false;
  let shot = null, shotRow = null;

  function say(t) { if (status) status.textContent = t; }
  function ensure() {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      bus = ac.createGain(); master = ac.createGain();       // the glass listens before the volume, so it moves
      analyser = ac.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = .55;   // the same at any level
      bus.connect(analyser); bus.connect(master); master.connect(ac.destination);
      master.gain.value = 0; setVol();
    }
    if (ac.state !== "running") ac.resume();
  }
  function setVol() {                                 // the slider is in dB, quiet by default
    songVol.value = vol.value; progress(songVol); progress(vol); const db = Number(vol.value);
    vol.setAttribute("aria-valuetext", db <= -59 ? "off" : db + " dB");
    if (master) master.gain.setTargetAtTime(db <= -59 ? 0 : Math.pow(10, db / 20), ac.currentTime, .03);
  }
  // Decoding needs no running context: before the first tap, an offline one decodes, so notes can be ready in
  // memory before anyone touches a key (AudioBuffers play in any context). Each take remembers where its sound
  // starts, so a key plays from its first sound, not from the encoder's silence.
  let offline = null;
  function decode(bytes) {
    const ctx = ac || (offline ??= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 48000));
    return ctx.decodeAudioData(bytes).then(buf => {
      const d = buf.getChannelData(0), n = Math.min(d.length, Math.round(buf.sampleRate * .2));
      let peak = 0; for (let i = 0; i !== n; i++) peak = Math.max(peak, Math.abs(d[i]));
      let i = 0; while (n > i && peak * .03 >= Math.abs(d[i])) i++;
      buf.onset = Math.max(0, i - Math.round(buf.sampleRate * .001)) / buf.sampleRate;
      return buf;
    });
  }
  let useFlac = false;
  async function fetchTake(file) {
    const r = await fetch(AUDIO + file);
    if (!r.ok) throw new Error(file);
    return decode(await r.arrayBuffer());
  }
  async function load(file) {
    // Some WebKit builds play AAC as media but reject it in decodeAudioData.
    if (!useFlac) {
      try { return await fetchTake(file); }
      catch (err) {
        if (err.name !== "EncodingError") throw err;
        useFlac = true;
      }
    }
    return fetchTake(file.replace(/\.m4a$/, ".flac"));
  }

  /* the knob */
  function showKnob(i) {
    const n = meta.knob.settings[i];
    progress(knobIn);
    wrap.style.setProperty("--turn", (270*i/knobIn.max)+"deg");
    count.textContent = fmt(n); waveLbl.textContent = "SAW";
    knobIn.setAttribute("aria-valuetext", fmt(n) + (n === 1 ? " saw" : " saws"));
    glass && glass.set({ count: n, knob: i / (meta.knob.settings.length - 1) });
    $$(".ticks li").forEach((li, j) => li.classList.toggle("on", j === i));
  }
  function fadeTo(i) {
    if (!knobOn) return;
    const t = ac.currentTime;
    knobGain.forEach((g, j) => { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(j === i ? 1 : 0, t, .07); });
  }
  let takesPending;
  async function startKnob(bar=0) {
    ensure(); quietPlayers(); const id = ++ticket;
    if (!knobBufs) {
      loading = true; playBtn.classList.add("busy"); playBtn.textContent = "Stop"; say("Loading audio\u2026");
      try {
        // Reuse one in-flight download if the listener chooses a different bar.
        takesPending ??= Promise.all(meta.knob.settings.map(n => load("knob-" + n + ".m4a")))
          .finally(()=>{ takesPending=null; });
        const bufs=await takesPending;
        knobBufs = bufs;
        if (id !== ticket) return;
      } catch (e) {
        if (id === ticket) { stopKnob(); say("Couldn\u2019t load audio. Try again."); }
        return;
      }
      loading = false; playBtn.classList.remove("busy");
    }
    const t0 = ac.currentTime + .06, i = Number(knobIn.value);
    knobSrc = knobBufs.map(b => { const s = ac.createBufferSource(); s.buffer = b; s.loop = true;
      s.loopStart = meta.knob.loopStart; s.loopEnd = meta.knob.loopEnd; return s; });
    knobGain = knobSrc.map((s, j) => { const g = ac.createGain(); g.gain.value = j === i ? 1 : 0; s.connect(g); g.connect(bus); return g; });
    knobSrc.forEach(s => s.start(t0, meta.knob.loopStart + 2*bar));
    knobOn = true; barStart=t0-2*bar; followBars(); playBtn.textContent = "Stop"; playBtn.setAttribute("aria-pressed", "true");
    say("Trance Messiah"); glass && glass.feed(analyser);
  }
  function stopKnob() {
    clearInterval(barTimer); markBar(-1);
    if (loading) {
      ticket++; loading = false; playBtn.textContent = "Play"; playBtn.classList.remove("busy"); clear();
    }
    if (!knobOn) return;
    const t = ac.currentTime;
    knobGain.forEach(g => g.gain.setTargetAtTime(0, t, .03));
    knobSrc.forEach(s => { try { s.stop(t + .15); } catch (e) {} });
    knobOn = false; playBtn.textContent = "Play"; playBtn.setAttribute("aria-pressed", "false");
    clear(); if (!shot) glass && glass.feed(null);
  }
  playBtn.addEventListener("click", () => { loading || knobOn ? stopKnob() : startKnob(); });
  knobIn.addEventListener("input", () => { const i = Number(knobIn.value); showKnob(i); fadeTo(i); });

  // A deliberate drag selects the real knob demo. Opening it never starts sound.
  (function drag() {
    let active, x, y, pos, axis, moved;
    function selectKnob() {
      if (!$("#pKnob").hidden) return;
      const index=meta.knob.settings.indexOf(Number(count.textContent.replace(/,/g,"")));
      if (waveLbl.textContent==="SAW" && index>=0) knobIn.value=index;
      $("#tabKnob").click();
    }
    wrap.addEventListener("pointerdown", e => {
      if (e.button || !e.isPrimary || !meta) return;
      active=e.pointerId; x=e.clientX; y=e.clientY; axis=null; moved=false;
      wrap.setPointerCapture(active);
    });
    wrap.addEventListener("pointermove", e => {
      if (active!==e.pointerId) return;
      const dx=e.clientX-x, dy=y-e.clientY;
      if (!axis) {
        const pan=e.pointerType==="touch";
        if (Math.max(Math.abs(dx),Math.abs(dy))<(pan?10:5)) return;
        if (pan && Math.abs(dy)>=Math.abs(dx)) { active=null; moved=true; return; }
        axis=Math.abs(dx)>=Math.abs(dy)?"x":"y";
        moved=true; selectKnob(); pos=Number(knobIn.value);
        wrap.classList.add("dragging");
      }
      const step=Math.max(14, wrap.clientWidth/18)*(e.shiftKey?2.5:1);
      pos=Math.min(+knobIn.max,Math.max(0,pos+(axis==="x"?dx:dy)/step));
      x=e.clientX; y=e.clientY;
      if (Math.abs(pos-knobIn.value)>.58) {
        knobIn.value=Math.round(pos); knobIn.dispatchEvent(new Event("input"));
      }
    });
    function end(e) {
      if (active!==e.pointerId) return;
      active=null; wrap.classList.remove("dragging");
    }
    for (const type of ["pointerup","pointercancel","lostpointercapture"]) wrap.addEventListener(type,end);
    wrap.onclick=e=>{
      if (!meta || (moved && e.detail)) return;
      selectKnob();
      knobIn.focus({preventScroll:true});
    };
  })();

  /* sounds and songs: one at a time, once through */
  function stopShot() {
    if (!shotRow) return;
    $("#note").textContent = "Pick a preset to hear a short performance.";
    try { if (shot) { shot.onended = null; shot.stop(); } } catch (e) {}
    shot = null;
    if (shotRow) { shotRow.classList.remove("on"); const b = shotRow.querySelector("button"); b.textContent = "Play"; b.setAttribute("aria-pressed", "false"); }
    shotRow = null; showKnob(Number(knobIn.value));
    if (!knobOn) glass && glass.feed(null);
  }
  async function playShot(row, item) {
    ensure();
    if (shotRow === row) { ticket++; stopShot(); clear(); return; }
    quietPlayers();
    const id = ++ticket;
    const b = row.querySelector("button"); shotRow = row; b.textContent = "Cancel"; say("Loading\u2026");
    let buf;
    try { buf = item.buf || (item.buf = await load(item.file)); }
    catch (e) { if (id === ticket) { stopShot(); say("Couldn\u2019t load audio. Try again."); } return; }
    if (id !== ticket) return;
    wrap.style.setProperty("--turn", (270*Math.log(item.super)/Math.log(3000))+"deg");
    const s = ac.createBufferSource(); s.buffer = buf; s.connect(bus); s.start(ac.currentTime + .03);
    shot = s; shotRow = row; row.classList.add("on"); b.textContent = "Stop"; b.setAttribute("aria-pressed", "true");
    count.textContent = fmt(item.super); waveLbl.textContent = WAVE[item.wave] || item.wave;
    glass?.set({count:item.super});
    $("#note").textContent=item.tip;
    say(item.name); glass && glass.feed(analyser);
    s.onended = () => { if (shot === s) { stopShot(); clear(); } };
  }
  function list(el, items) {
    items.forEach(item => {
      const li = document.createElement("li"), b = document.createElement("button");
      const name = document.createElement("span"), sub = document.createElement("span");
      name.className = "nm"; name.textContent = item.name.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
      sub.className = "sb";
      sub.textContent = (fmt(item.super) + " \u00d7 " + (WAVE[item.wave] || item.wave).toLowerCase());
      b.type = "button"; b.textContent = "Play"; b.setAttribute("aria-pressed", "false");
      b.id="listen-"+el.childElementCount; name.id=b.id+"-name";
      b.setAttribute("aria-labelledby",b.id+" "+name.id);
      b.addEventListener("click", () => playShot(li, item));
      li.append(name, sub, b); el.append(li);
    });
  }

  /* tabs: the keyboard, the knob, the sounds */
  $$(".tabs [role=tab]").forEach(tab => tab.addEventListener("click", () => {
    if (tab.id==="tabKnob" && showingFace) toggleFace(false);
    if (tab.getAttribute("aria-selected")==="true" || !meta) return;
    quietPlayers();
    $$(".tabs [role=tab]").forEach(t => { const on = t === tab; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
      $("#" + t.getAttribute("aria-controls")).hidden = !on; });
    $("#note").textContent = {tabKeys:keyNote,tabKnob:"Pick a chord, then drag the glass or slider.",tabSounds:"Pick a preset to hear a short performance."}[tab.id];
    $("#glassAction").textContent=tab.id==="tabKnob"?"Focus Super knob slider":"Open Super knob controls";
    document.querySelector(".lede").textContent={
      tabKeys:"Play a chord on three presets. Drag the glass to try up to 3,000 saws per note.",
      tabKnob:"Press Play and drag the glass. Hear the same four chords at twelve settings.",
      tabSounds:"Hear nine of the 100 factory sounds. Try Long Eight for the kick."
    }[tab.id];
    if (tab.id==="tabKeys") patchDisplay(); else { clear(); showKnob(Number(knobIn.value)); }
  }));

  $(".tabs").addEventListener("keydown", e => {
    const tabs = $$(".tabs button"), i = tabs.indexOf(e.target);
    const next = {ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2}[e.key];
    if (next != null) { e.preventDefault(); tabs[next].click(); tabs[next].focus(); }
  });
  // Key presses are discrete plugin recordings. No oscillators or pitch resampling.
  const keyPanel = $("#pKeys"), board = $("#keyboard"), patches = $$(".patches button");
  // Musical typing as in every DAW: white keys on A to ', black keys on W E T Y U O P, Z and X change octave.
  const typeCodes = ["KeyA","KeyW","KeyS","KeyE","KeyD","KeyF","KeyT","KeyG","KeyY","KeyH","KeyU","KeyJ",
                     "KeyK","KeyO","KeyL","KeyP","Semicolon","Quote"];
  const typeLabels = [..."awsedftgyhujkolp;'"];
  let typeBase = 0;
  const bindings = [];
  const names = ["C","C\u266f","D","D\u266f","E","F","F\u266f","G","G\u266f","A","A\u266f","B"];
  const keyNames = [], keys = [], voices = new Map(), samples = new Map();
  const hold=$("#hold");
  let holding=false;
  const holdHint="Tap keys to build a chord. Tap again to remove a note.";
  function setHold(on) {
    holding=on;
    hold.setAttribute("aria-pressed",String(on));
    if(!keyPanel.hidden) $("#note").textContent=on?holdHint:keyNote;
    lightKeys();
  }
  hold.onclick=()=>{
    if (holding) quietKeys();
    else setHold(true);
  };
  let patch = patches[0], keySerial = 0;
  let keyNote = matchMedia("(pointer:coarse)").matches
    ? "Touch several keys together or slide across them."
    : "Hold A, D and G for C major. Z and X change octave.";
  $("#note").textContent=keyNote;
  const patchInfo = {coreseven:[7,"SAW"], glasskeys:[29,"SINE"], floodlight:[3000,"SAW"]};
  function patchDisplay() {
    const [n,wave] = patchInfo[patch.dataset.patch];
    count.textContent = fmt(n); waveLbl.textContent = wave;
    wrap.style.setProperty("--turn", (270*Math.log(n)/Math.log(3000))+"deg");
    glass?.set({count:n});
    say(patch.textContent);
  }
  function lightKeys() {
    const notes = new Set(Array.from(voices.values(), v => v.index));
    keys.forEach((k,i)=>{
      k.classList.toggle("held",notes.has(i));
      if (holding) k.setAttribute("aria-pressed",String(notes.has(i)));
      else k.removeAttribute("aria-pressed");
    });
    if (!keyPanel.hidden) say(notes.size ? Array.from(notes).sort((a,b)=>a-b).map(i=>keyNames[i]).join(" ") : patch.textContent);
  }
  function release(id,force=false) {
    const v = voices.get(id);
    if (!v) return;
    v.up = true;
    if (!v.gain && !force) {
      // Allow a short tap on a cold cache, but never play a late, unexpected note.
      setTimeout(()=>{
        if(voices.get(id)===v && !v.gain) {
          release(id,true);
          if (!voices.size) say("Tap again to play.");
        }
      },1100);
      return;
    }
    voices.delete(id);
    if (v.gain) {
      const when = Math.max(ac.currentTime,v.at+(force ? 0 : .16));
      v.gain.gain.setTargetAtTime(0,when,force ? .008 : .072);
      v.src.stop(when+(force ? .05 : .42));
    }
    lightKeys();
  }
  function quietKeys(keepHold=false) {
    keySerial++; resetTriad();
    if (holding && !keepHold) setHold(false);
    for (const id of voices.keys()) release(id,true);
    if (!knobOn && !shot) glass?.feed(null);
  }
  function quietPlayers(keepHold=false) {
    stopTrack(); ticket++; stopKnob(); stopShot(); quietKeys(keepHold);
  }
  // A computer keeps every preset's notes once loaded (75 notes, about 110 MB decoded); a phone keeps 40.
  const keepNotes = matchMedia("(pointer:fine)").matches ? 80 : 40;
  function sample(index, name) {
    if (typeof name !== "string") name = patch.dataset.patch;      // also called as Array.map's callback
    const file = "keys/"+name+"/"+(48+index)+".mp3";
    if (!samples.has(file)) {
      samples.set(file,fetchTake(file).catch(err=>{ samples.delete(file); throw err; }));
      if (samples.size>keepNotes) samples.delete(samples.keys().next().value);
    }
    return samples.get(file);
  }
  // Crossfade into an earlier stretch of the same stereo recording. The
  // untouched attack plays once. Cache only as long as the original sample.
  const loops=new WeakMap();
  function sustain(buffer) {
    if (loops.has(buffer)) return loops.get(buffer);
    const rate=buffer.sampleRate;
    const bell=patch.dataset.patch==="glasskeys";
    const from=Math.round(rate*(bell ? .43:1.02));
    const end=Math.round(rate*(bell ? .96:2.88));
    const fade=Math.round(rate*(bell ? .13:.24));
    const copy=ac.createBuffer(buffer.numberOfChannels,end,rate);
    for(let c=0;c<buffer.numberOfChannels;c++){
      const input=buffer.getChannelData(c), output=copy.getChannelData(c);
      output.set(input.subarray(0,end));
      for(let i=0;i<fade;i++){
        const t=i/(fade-1), mix=t*t*(3-2*t);
        output[end-fade+i]=input[end-fade+i]*(1-mix)+input[from+i]*mix;
      }
    }
    const loop={buffer:copy,loopStart:(from+fade)/rate,loopEnd:end/rate,loop:true};
    loops.set(buffer,loop);
    return loop;
  }
  let lastStrikeMs = null;
  async function strike(id,index,ready,at) {
    const t0 = performance.now();
    if (keyPanel.hidden || index<0 || index>=keys.length) return;
    ensure();
    if (playing || fetching) stopTrack();
    // A held key belongs to its pitch, independent of pointer and key-up events.
    if (holding) {
      id="held"+index;
      if(voices.has(id)) {
        if (!ready) release(id,true);
        return;
      }
    }
    release(id,true);
    if (voices.size>=8) release(voices.keys().next().value,true);
    const v = {index,serial:keySerial,held:holding};
    voices.set(id,v); lightKeys();
    const bufferPromise = ready || sample(index);
    const loadingMessage = setTimeout(()=>{ if(voices.get(id)===v) say("Loading "+keyNames[index]+"\u2026"); },160);
    let buffer;
    try { buffer = await bufferPromise; }
    catch {
      if (voices.get(id)===v) { release(id,true); say("Couldn\u2019t load that note. Try again."); }
      return;
    } finally { clearTimeout(loadingMessage); }
    if (v.serial!==keySerial || voices.get(id)!==v || document.hidden) return;
    v.src=ac.createBufferSource();
    if(v.held) Object.assign(v.src,sustain(buffer));
    else v.src.buffer=buffer;
    v.gain=ac.createGain(); v.gain.gain.value=.74; v.src.connect(v.gain); v.gain.connect(bus);
    v.at=at ?? ac.currentTime; v.src.start(v.at, buffer.onset || 0); glass?.feed(analyser); lightKeys();
    lastStrikeMs = performance.now() - t0;
    v.src.onended=()=>{
      if (voices.get(id)===v) { voices.delete(id); lightKeys(); }
      if (!voices.size && !knobOn && !shot) glass?.feed(null);
    };
    if (v.up) release(id);
  }

  for (let i=0;i<25;i++) {
    const key=document.createElement("button"), name=names[i%12], black=name.includes("\u266f");
    keyNames.push(name+(3+Math.floor(i/12)));
    key.type="button"; key.dataset.index=i; key.className=black?"black":"white";
    key.title=keyNames[i];
    if (i%12===0) key.dataset.c=keyNames[i];
    key.addEventListener("click", e=>{
      if (e.detail!==0) return;
      const id="tap"+i;
      strike(id,i); release(id);
    });
    keys.push(key); board.append(key);
  }
  function labelKeys() {                     // the letters sit on the octave the typing keys play
    keys.forEach((k,i)=>{
      const t = i - typeBase, letter = t >= 0 && typeLabels.length > t ? typeLabels[t].toUpperCase() : "";
      bindings[i] = letter;
      k.textContent = letter;
      k.setAttribute("aria-label", (letter ? letter + " to play " : "Play ") + keyNames[i].replace("\u266f"," sharp "));
    });
  }
  labelKeys();
  const triad=$("#triad"), switches=$$("#octaves button"), shortcuts=$("#shortcuts");
  let base=0, compact, chordTimer, typing=true;
  function resetTriad() {
    clearTimeout(chordTimer);
    if (triad.classList.contains("active") && !keyPanel.hidden) say(patch.textContent);
    triad.classList.remove("active"); triad.textContent="Play C major";
  }
  triad.onclick=async()=>{
    const stop=triad.classList.contains("active");
    if (!holding || stop) quietPlayers(true);
    else if (playing || fetching) stopTrack();
    if(stop) return;
    ensure();
    const serial=keySerial, indices=[base,base+4,base+7];
    triad.classList.add("active"); triad.textContent="Cancel";
    say("Loading chord\u2026");
    try {
      // Start all three real takes on one audio clock tick even on a cold cache.
      const audio=await Promise.all(indices.map(sample));
      if(serial!==keySerial || document.hidden) return;
      const at=ac.currentTime+.025;
      indices.forEach((index,i)=>strike("chord"+i,index,audio[i],at));
      if (holding) { resetTriad(); lightKeys(); return; }
      triad.textContent="Stop chord";
      chordTimer=setTimeout(()=>{
        indices.forEach((_,i)=>release("chord"+i));
        resetTriad();
      },1800);
    } catch {
      if(serial===keySerial) { resetTriad(); say("Couldn\u2019t load chord. Try again."); }
    }
  };
  function octave(offset) {
    base=offset; typeBase=offset; labelKeys();
    $("#octaves").hidden=!compact;
    board.classList.toggle("compact",compact);
    switches.forEach((b,i)=>b.setAttribute("aria-pressed",String(base===12*i)));
    board.setAttribute("aria-label","Play recorded notes, "+keyNames[base]+" to "+keyNames[compact?base+12:24]);
    let whites=0;
    keys.forEach((k,i)=>{
      k.hidden=compact && (i<base || i>base+12);
      if(k.hidden) return;
      k.style.left=(100*whites/(compact?8:15))+"%";
      if(k.classList.contains("white")) whites++;
    });
  }
  switches.forEach((b,i)=>b.onclick=()=>{ if (!holding) quietKeys(); octave(12*i); });
  new ResizeObserver(()=>{
    if(keyPanel.hidden || !board.clientWidth) return;
    const small=board.clientWidth<465;
    if(compact!==small) { compact=small; octave(0); }
  }).observe(board);
  compact=board.clientWidth<465; octave(0);
  const typingHint=keyNote;
  shortcuts.onclick=()=>{
    if(!holding) quietKeys();
    typing=!typing;
    shortcuts.setAttribute("aria-pressed",String(typing));
    shortcuts.textContent=typing?"Typing keys on":"Typing keys off";
    board.classList.toggle("unbound",!typing);
    keyNote=typing?typingHint:"Click a key or slide across the keyboard.";
    $("#note").textContent=holding?holdHint:keyNote;
  };
  // Every note of the shown preset is fetched and decoded ahead, four at a time, so a key plays the moment it is
  // touched. It starts once the page has loaded and is idle, or at the first sign of a hand near the keyboard.
  // A preset also starts loading when the pointer reaches its button, so a note played right after a switch is ready.
  // The C major chord on the typing keys comes first, then the rest of their octave and a half, then the others.
  const warmed = new Set();
  function warmKeys(name) {
    if (typeof name !== "string") name = patch.dataset.patch;
    if (warmed.has(name)) return;
    warmed.add(name);
    const first=[0,4,7].map(i=>typeBase+i), rest=[...Array(keys.length).keys()].filter(i=>!first.includes(i));
    const order=first.concat(rest.filter(i=>i>=typeBase), rest.filter(i=>typeBase>i));
    const next=()=>{ if (!order.length) return; sample(order.shift(),name).catch(()=>warmed.delete(name)).then(next); };
    for (let k=0;k!==4;k++) next();
  }
  // The idle preload waits until half the keyboard is on screen, so a phone that never scrolls to it never downloads
  // its 2.4 MB (2026-12-20). On a computer the keyboard is in the first screen, so nothing changes there.
  const soon = window.requestIdleCallback ? f=>requestIdleCallback(f,{timeout:2500}) : f=>setTimeout(f,1200);
  const warmWhenSeen = () => {
    if (!window.IntersectionObserver) { soon(warmKeys); return; }
    const seen = new IntersectionObserver(list => { if (list.some(e => e.intersectionRatio > .45)) { seen.disconnect(); soon(warmKeys); } }, { threshold: .5 });
    seen.observe(board);
  };
  if (document.readyState==="complete") warmWhenSeen(); else addEventListener("load",warmWhenSeen,{once:true});
  for (const ev of ["pointerover","focusin","touchstart"]) $(".console").addEventListener(ev,()=>warmKeys(),{once:true,passive:true});
  patches.forEach(b=>{ for (const ev of ["pointerover","focus"]) b.addEventListener(ev,()=>warmKeys(b.dataset.patch),{passive:true}); });
  patches.forEach(b=>b.onclick=()=>{
    quietPlayers(true); patch=b;
    patches.forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
    patchDisplay(); warmKeys();
  });
  const pointers=new Map();
  board.onpointerdown=e=>{
    const key=e.target.closest("button");
    if (!key || e.button) return;
    e.preventDefault(); board.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,key); strike(e.pointerId,+key.dataset.index);
  };
  board.onpointermove=e=>{
    if (!pointers.has(e.pointerId)) return;
    const key=document.elementFromPoint(e.clientX,e.clientY)?.closest("#keyboard button");
    if (key===pointers.get(e.pointerId)) return;
    release(e.pointerId,true); pointers.set(e.pointerId,key);
    if (key) strike(e.pointerId,+key.dataset.index);
  };
  board.onlostpointercapture=board.onpointerup=board.onpointercancel=e=>{
    if (pointers.delete(e.pointerId)) release(e.pointerId,e.type==="pointercancel");
  };
  board.oncontextmenu=e=>e.preventDefault();
  document.addEventListener("keydown",e=>{
    if (e.key==="Escape" && holding) { quietKeys(); return; }
    if (!typing || e.repeat || e.altKey || e.metaKey || e.ctrlKey || e.target.matches("input,select,textarea,[contenteditable]") || keyPanel.hidden) return;
    const rect=board.getBoundingClientRect();
    if(rect.top>=innerHeight || rect.bottom<=0 || $(".film.full")) return;
    if (e.code==="KeyZ" || e.code==="KeyX") {
      e.preventDefault();
      const next = e.code==="KeyZ" ? 0 : 12;
      if (next!==typeBase) { if (compact) octave(next); else { typeBase=next; labelKeys(); } say("Typing keys "+keyNames[typeBase]+" and up"); }
      return;
    }
    const t=typeCodes.indexOf(e.code), i=t<0 ? -1 : typeBase+t;
    if(t<0 || i>=keys.length) return;
    e.preventDefault(); strike(e.code,i);
  });
  document.addEventListener("keyup",e=>release(e.code));
  window.addEventListener("blur",()=>quietKeys());
  document.addEventListener("visibilitychange",()=>{ if(document.hidden) quietPlayers(); });

  let barStart=0, barTimer;
  function markBar(i) {
    $$("#chords button").forEach((button,j)=>button.classList.toggle("current",j===i));
  }
  function followBars() {
    clearInterval(barTimer);
    if (paused || !knobOn) { markBar(-1); return; }
    const sync=()=>markBar(Math.floor(Math.max(0,ac.currentTime-barStart)/2)%4);
    sync(); barTimer=setInterval(sync,75);
  }
  $$("#chords button").forEach((button,i)=>{
    button.setAttribute("aria-label","Play from "+["Am (A minor)","F major","C major","G major"][i]);
    button.onclick=()=>{ if(loading) stopKnob(); if(knobOn) stopKnob(); markBar(i); startKnob(i); };
  });
  // Clip start bars from the two original 120 BPM session sheets. The audio
  // is the stereo mix. Block ends indicate MIDI clip boundaries, not FX tails.
  const sheets=[
    [["Airlock",1,7],["Dutch Gold",1,7,13],["Wood Cut",2,9,15],["Silver Rush",3,11],
     ["Long Eight",3,5,11,13],["Brush Tail",3,5,11,13],["Relay Clap",3,5,7,11,13],
     ["Floor Tom",4.5,9],["Floodlight",5,11,13],["Tin Ride",5,11],["Fault Line",7],["Cathedral",9,15]],
    [["Two Hertz",1,11],["Impulse",1.5,8],["Gas Law",2,8.5],["Minus One",3.25,5.25],
     ["Sieve",4],["Wood Cut",4.75],["Cloud Seed",6],["Totality",7],["Fold Back",10]]
  ];
  const seek=$("#seek"), songButtons=$$("#songChoice button"), track=$("#trackPlay");
  const message=$("#trackStatus"), songVol=$("#songVol");
  let tune=0, playing=false, fetching=false, began=0, pointer=0, trackTimer=0;
  const stamp=n=>"0:"+String(Math.floor(n)).padStart(2,"0");
  function songClock() {
    if (playing) pointer=Math.min(+seek.max,Math.max(0,ac.currentTime-began));
    seek.value=pointer; progress(seek); $("#time").textContent=stamp(pointer);
    $("#cursor").hidden=paused || (!playing && pointer===0);
    $("#cursor").style.left=100*pointer/seek.max+"%";
    $$(".part").forEach(el=>{
      const diff=pointer-Number(el.dataset.start);
      el.classList.toggle("lit",!paused && diff>=0 && diff<4);
    });
  }
  function stopTrack(reset=false) {
    if (playing) pointer=Math.max(0,ac.currentTime-began);
    if (playing || fetching) {
      ticket++;
      if (shot) { shot.onended=null; shot.stop(); shot=null; }
      glass?.feed(null);
    }
    playing=fetching=false; clearInterval(trackTimer);
    track.textContent="Play"; track.setAttribute("aria-pressed","false");
    message.textContent="Each strip is a two-bar MIDI part.";
    if(reset || pointer>=+seek.max) pointer=0;
    songClock();
  }
  function arrangement(i) {
    if(!meta) return;
    stopTrack(true); tune=i;
    songButtons.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
    $("#songTitle").textContent=meta.songs[i].name;
    $("#songData").textContent=sheets[i].length+" parts at 120 BPM";
    const max=i===0?34:26;
    seek.max=max; $("#length").textContent=stamp(max);
    const ruler=$("#ruler"), lanes=$("#lanes");
    ruler.replaceChildren(); lanes.replaceChildren();
    for (let bar=1;bar<max/2;bar+=2) {
      const b=document.createElement("button");
      b.textContent=bar; b.setAttribute("aria-label","Play bar "+bar);
      b.onclick=()=>playTrack((bar-1)*2);
      b.style.width=400/max+"%"; ruler.append(b);
    }
    for (const [name,...bars] of sheets[i]) {
      const lane=document.createElement("div"), line=document.createElement("div");
      lane.className="lane"; lane.textContent=name;
      for (const bar of bars) {
        const clip=document.createElement("button");
        clip.type="button"; clip.className="part"; clip.dataset.start=2*(bar-1);
        clip.style.left=200*(bar-1)/max+"%"; clip.style.width=400/max+"%";
        clip.title="Play mix at "+name+", bar "+bar; clip.setAttribute("aria-label",clip.title);
        clip.onclick=()=>playTrack(2*(bar-1)); line.append(clip);
      }
      lane.append(line); lanes.append(lane);
    }
    songClock(); paintNotes();
  }
  let rolls;
  function paintNotes() {
    if (!rolls) return;
    const ns="http://www.w3.org/2000/svg";
    $$(".lane>div").forEach((line,i)=>{
      const d=rolls[tune][sheets[tune][i][0]];
      if(!d || line.querySelector("svg")) return;
      const svg=document.createElementNS(ns,"svg"), path=document.createElementNS(ns,"path");
      svg.setAttribute("viewBox","0 0 "+(+seek.max*40)+" 20");
      svg.setAttribute("preserveAspectRatio","none"); svg.setAttribute("aria-hidden","true");
      path.setAttribute("d",d); svg.append(path); line.append(svg);
    });
  }
  
  async function playTrack(at) {
    if (!meta) return;
    ensure(); quietPlayers();
    const id=++ticket, item=meta.songs[tune];
    pointer=at>=+seek.max?0:at;
    fetching=true; message.textContent="Loading "+item.name+"\u2026";
    track.textContent="Cancel"; songClock();
    let buffer;
    try { buffer=item.buf || (item.buf=await load(item.file)); }
    catch {
      if (ticket===id) { stopTrack(); message.textContent="Couldn\u2019t load this song. Press Play to retry."; }
      return;
    }
    if (id!==ticket) return;
    shot=ac.createBufferSource(); shot.buffer=buffer; shot.connect(bus);
    began=ac.currentTime-pointer; shot.start(0,pointer);
    shot.onended=()=>{ if(id===ticket) stopTrack(true); };
    playing=true; fetching=false;
    track.textContent="Pause"; track.setAttribute("aria-pressed","true");
    message.textContent="You\u2019re hearing the full mix.";
    glass?.feed(analyser);
    songClock(); trackTimer=setInterval(songClock,paused?1000:60);
  }
  track.onclick=()=>playing || fetching ? stopTrack() : playTrack(pointer);
  songButtons.forEach((b,i)=>b.onclick=()=>arrangement(i));
  let resumeSong=false;
  seek.oninput=()=>{
    const to=Number(seek.value);
    if (playing || fetching) { resumeSong=true; stopTrack(); }
    pointer=to; songClock();
  };
  seek.onchange=()=>{ if(resumeSong) playTrack(pointer); resumeSong=false; };
  songVol.oninput=()=>{ vol.value=songVol.value; setVol(); };

  setVol();
  vol.addEventListener("input", setVol);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const pm = $("#pauseMotion");
  let paused = reduced.matches;
  function motion(value) {
    paused = value;
    pm.hidden = false;
    pm.textContent = value ? "Start motion" : "Pause motion";
    pm.classList.toggle("resume", value);
    glass?.pause(value || showingFace);
    updateStageFilm();
    followBars(); clearInterval(trackTimer);
    if (playing) trackTimer=setInterval(songClock,paused?1000:60);
    if (playing) songClock();
  }
  // Keep a stop button available when the active transport has scrolled away.
  let heroVisible=true, songVisible=false, holdVisible=true;
  const remote=$("#remote");
  function monitor() {
    const songActive=playing || fetching;
    const show=songActive ? !songVisible : (knobOn || loading || !!shotRow) && !heroVisible
      || (holding && voices.size>0 && !holdVisible);
    remote.hidden=!show;
    if (show) $("#nowPlaying").textContent=songActive ? $("#songTitle").textContent : status.textContent;
  }
  new IntersectionObserver(entries=>{
    for(const e of entries) {
      if(e.target===track) songVisible=e.isIntersecting;
      else heroVisible=e.isIntersecting;
    }
    monitor();
  }).observe(track);
  new IntersectionObserver(entries=>{ heroVisible=entries[0].isIntersecting; monitor(); }).observe($(".controls"));
  new IntersectionObserver(entries=>{ holdVisible=entries[0].isIntersecting; monitor(); }).observe(hold);
  const watch=new MutationObserver(monitor);
  for (const e of [track,status,playBtn]) watch.observe(e,{childList:true,subtree:true});
  $("#stopAll").onclick=()=>{ quietPlayers(); clear(); monitor(); };
  pm.onclick = () => motion(!paused);


  // The poster is the first frame. Only attach a source once visible.
  const video = $("#face"), film = $(".film"), btn = $("#pauseFilm"), detail = $("#detail");
  const codecs = [["av1","av01.0.08M.08"],["hevc","hvc1.1.6.L120.B0"],["h264","avc1.640032"]];
  const formats = codecs.filter(([,codec]) => video.canPlayType('video/mp4; codecs="'+codec+'"'));
  if (!formats.length) formats.push(["h264"]);
  const stageFilm=$("#stageFilm"), showFace=$("#showFace");
  const loadPoster=el=>{ if(!el.poster) el.poster=innerWidth<=800?"https://clayburton.github.io/saw-synth-demos/films/first-light.webp":el.dataset.poster; };
  const nearby=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries) if(isIntersecting) {
      if(target===video) loadPoster(video);
      else target.src=target.dataset.src;
      nearby.unobserve(target);
    }
  },{rootMargin:"350px"});
  nearby.observe(video); nearby.observe($(".fx img"));
  let showingFace=false, inView=false, stageFormat=0;
  function chooseSource(el,index) {
    if (el.hasAttribute("src")) return;
    const size = el.clientWidth * devicePixelRatio > 1080 ? 1760 : 1080;
    el.src="https://clayburton.github.io/saw-synth-demos/films/satin-"+size+"-"+formats[index][0]+".mp4";
  }
  function updateStageFilm() {
    if (!showingFace || paused || !inView || document.hidden) {
      stageFilm.pause(); return;
    }
    chooseSource(stageFilm,stageFormat);
    stageFilm.muted=true;
    stageFilm.play().catch(e=>{ if (e.name==="NotAllowedError") motion(true); });
  }
  function toggleFace(on) {
    showingFace=on;
    if (on) loadPoster(stageFilm);
    $(".glassSide").classList.toggle("viewFilm",on);
    showFace.textContent=on?"[ Back to glass ]":"[ View plugin ]";
    stageFilm.hidden=!on;
    $("#filmNote").hidden=!on;
    motion(paused);
  }
  showFace.onclick=()=>toggleFace(!showingFace);
  new IntersectionObserver(es=>{ inView=es[0].isIntersecting; updateStageFilm(); }).observe(stageFilm);
  document.addEventListener("visibilitychange",updateStageFilm);
  stageFilm.onerror=()=>{
    if (++stageFormat>=formats.length) {
      toggleFace(false); showFace.hidden=true; return;
    }
    stageFilm.removeAttribute("src"); updateStageFilm();
  };
  motion(paused);
  let wanted = !reduced.matches, seen = false, format = 0;
  function updateFilm() {
    const active = wanted && seen && !document.hidden && !video.hidden;
    btn.textContent = video.hidden ? "Back to film" : wanted ? "Pause film" : "Play film";
    if (!active) { video.pause(); return; }
    chooseSource(video,format);
    video.muted = true;
    video.play().catch(e => {
      if (e.name === "NotAllowedError") { wanted = false; updateFilm(); }
    });
  }
  video.onerror = () => {
    if (++format >= formats.length) { btn.hidden = true; wanted = false; return; }
    video.removeAttribute("src"); updateFilm();
  };
  document.addEventListener("visibilitychange",updateFilm);
  new IntersectionObserver(entries => { seen = entries[0].isIntersecting; updateFilm(); }).observe(film);
  reduced.addEventListener("change", () => { motion(reduced.matches); wanted = !reduced.matches; updateFilm(); });
  const features = $$("#features details");
  const crops = [[100,12,2.42],[0,100,3],[48,100,2.28],[100,45,2.38],[0,10,1.95],[0,0,1]];
  function focusPart(i) {
    film.classList.toggle("zoom",i>=0);
    video.hidden = i>=0;
    detail.hidden = i<0;
    btn.hidden = i<0 && format>=formats.length;
    $("#caption").textContent = i<0 ? "First Light" : features[i].querySelector("summary").textContent;
    if (i>=0) {
      if (!detail.src) detail.src=detail.dataset.src;
      const [x,y,z] = crops[i];
      detail.style.transformOrigin = x+"% "+y+"%";
      detail.style.transform = "scale("+z+")";
    }
    updateFilm();
  }
  features.forEach((item,i) => item.addEventListener("toggle", () => {
    if (item.open) {
      for (const other of features) if (other!==item) other.open=false;
      focusPart(i);
      if (matchMedia("(max-width:800px)").matches) item.scrollIntoView({block:"start"});
    } else if (!features.some(d => d.open)) focusPart(-1);
  }));
  btn.onclick = () => {
    if (video.hidden) { features.forEach(d => d.open=false); focusPart(-1); }
    else { wanted = !wanted; updateFilm(); }
  };
  const expand = $("#expand");
  function full(on) {
    film.classList.toggle("full",on);
    document.body.classList.toggle("expanded",on);
    expand.textContent = on ? "Close" : "Full screen";
    for (const el of $$("header,main> :not(.inside),.tour,footer")) el.inert = on;
    expand.focus({preventScroll:true});
  }
  expand.onclick = () => full(!film.classList.contains("full"));
  document.addEventListener("keydown",e => { if (e.key==="Escape" && film.classList.contains("full")) full(false); });
  updateFilm();

  $(".equation").addEventListener("change", () => {
    $("#total").textContent = fmt($("#notes").value * $("#cap").value);
  });

  // A browser starts its audio only on a click or a key, and the first start takes about 50 ms (Chrome, measured
  // 2026-12-20: the context is made in 20 ms and sounds 51 ms later). So the first click or key anywhere on the page
  // wakes it, silently, and the first note does not wait. Nothing plays until a key or a play button asks.
  for (const ev of ["pointerdown","keydown"]) document.addEventListener(ev, () => { try { ensure(); } catch (e) { /* the note itself retries */ } }, { once: true, capture: true, passive: true });

  /* test hook: what the glass hears right now (RMS in dB), whether the knob is running, the number shown */
  window.__s3k = () => { if (!analyser) return { on: false, shown: count.textContent, knob: Number(knobIn.value), glass: glass?.state() };
    const w = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(w);
    let m = 0; for (const x of w) m += x * x;
    return { strikeMs: lastStrikeMs == null ? null : +lastStrikeMs.toFixed(1), ready: samples.size, on: knobOn || !!shot || voices.size>0, notes:[...voices.values()].map(v=>keyNames[v.index]), ctx: ac.state, db: +(10 * Math.log10(m / w.length + 1e-12)).toFixed(1), shown: count.textContent, knob: Number(knobIn.value), glass: glass && glass.state() }; };

  fetch(AUDIO + "audio.json").then(r => r.json()).then(m => {
    meta = m; wrap.disabled = playBtn.disabled = knobIn.disabled = false;
    knobIn.max = String(meta.knob.settings.length - 1);
    const ticks = $(".ticks"), shown = new Set([1, 7, 60, 400, 3000]);     // five labels, so they never crowd
    meta.knob.settings.forEach(n => { const li = document.createElement("li"); li.textContent = fmt(n); if (!shown.has(n)) li.className = "quiet"; ticks.append(li); });
    list($("#soundsList"), meta.sounds); track.disabled=false; arrangement(0); patchDisplay();
  }).catch(() => say("The player could not start here."));
})();
