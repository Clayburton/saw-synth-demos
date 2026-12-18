/* glass.js: the live glass on the SUPER 3000 page (2026-12-17). A WebGL drawing made for this page, in the spirit of
   the plugin's own centre: liquid in the middle, a fan of saw blades, a ring that traces the waveform, the knob's arc on
   the rim. Knobs grow the structure, sound moves the light: the number of blades follows the SUPER setting, everything
   else follows the audio coming out of the page's player (an AnalyserNode). Nothing here is the plugin's code or its
   mappings; it is a drawing of the idea.
   window.S3KGlass(canvas) -> { set({count, knob}), feed(analyser|null), pause(bool), destroy() } */
(function () {
  "use strict";
  const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
  const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime, uLevel, uBlades, uFlash;
uniform vec4 uBands; uniform sampler2D uScope;
const float PI = 3.14159265, TAU = 6.2831853;
float line(float x,float w){return 1.-smoothstep(0.,w,abs(x));}
void main(){
  vec2 p=(2.*gl_FragCoord.xy-uRes)/uRes.y;
  float r=length(p), a=atan(p.y,p.x), px=2./uRes.y, t=uTime;
  vec3 lime=vec3(.75,1.,.12), mint=vec3(.45,1.,.8);
  float L=uLevel, glow=.48+L*.4+uFlash*.18;
  vec3 col=mix(vec3(.086,.254,.144),vec3(.009,.05,.032),smoothstep(.3,1.,r));
  col+=lime*.06*glow+vec3(.13,.24,.15)*exp(-10.*length(p-vec2(-.41,.62)));
  float grid=min(abs(fract(r*8.+.5)-.5)/8.,abs(fract(a*32./TAU+.5)-.5)*r*.196);
  col+=mint*.072*line(grid,px)*smoothstep(.2,.6,r);
  // Liquid surface. Periodic folds move with four bands and the envelope.
  float k=a+.23*sin(3.*a+.64*t+3.*r)+.31*sin(4.*r-.64*t+uBands.z);
  float peak=.49+.11*L+.045*uBands.x+.019*sin(2.*t)
    +.096*sin(3.*a-.53*t)+.053*cos(5.*k+t*.74)+.036*sin(8.*a+.81*t+uBands.y)
    +(.018+.025*uBands.w)*sin(13.*k-.72*t)+.012*sin(24.*a+t);
  float d=r-peak;
  float f=16.*d+1.7*sin(8.*k+t+6.*r)+.74*cos(13.*k-t*1.18+3.*d);
  float shine=.5+.5*cos(f+2.3*sin(3.*a-6.*d+t*.39));
  float silk=.5+.5*cos(f*2.2+1.6*sin(9.*a-t)+3.*sin(f*.52));
  float hue=.5+.5*sin(k*3.+.74*t-4.*r+.7*cos(f));
  vec3 gel=mix(vec3(.012,.19,.15),vec3(.28,.87,.61),shine);
  gel=mix(gel,lime,hue*hue*(.43+.6*silk));
  gel+=mint*pow(silk,6.)*.36+vec3(.73,1.,.99)*pow(shine,15.)*(.33+.27*silk);
  col+=lime*(.1+.24*L)*exp(-15.*abs(d));
  col=mix(col,gel*(.81+.34*glow),1.-smoothstep(-.026,.003,d));
  col+=mint*(line(d,.012)*.66+line(d-.033,.006)*.27+line(d+.045,.012)*.45);
  // Each fin is folded down its centre. Quantise density to close the seam at pi.
  float B=floor(max(uBlades,1.)+.5);
  float turn=(a-PI*.5+.12*sin(t*.37)+.34*(r-.72)+.05*sin(a*3.+t))*B/TAU;
  float side=fract(turn+.5)-.5, x=abs(side)*TAU*r/B;
  float tip=.70+.117*L+.03*sin(a*5.+t*.6)+.025*uBands.y;
  float edge=min(.39*TAU*r/B,.24)*max(0.,1.-r/tip);
  float fine=smoothstep(10.,75.,B);
  float blade=line(max(x-edge,0.),px)*smoothstep(.0,.02,tip-r);
  float ridge=x/max(.0001,edge);
  float facet=step(0.,side);
  vec3 steel=mix(vec3(.06,.32,.27),vec3(.62,1.,.82),facet*.6+.24*sin(r*7.+t+a));
  steel+=vec3(.29,.53,.4)*r+mint*.26*line(ridge-.82,.17);
  col=mix(col,steel,blade*mix(.86,.45,fine));
  col+=mint*(line(x-edge,1.2*px)*.57+.22*line(x,px))*smoothstep(.01,.08,tip-r)*smoothstep(.05,.24,r);
  float sampleY=texture2D(uScope,vec2((a+PI)/TAU,.5)).r*2.-1.;
  float ring=r-(.832+sampleY*(.018+.05*L));
  col+=lime*(.12+.3*L)*exp(-50.*abs(ring));
  col=mix(col,vec3(.92,1.,.63),line(ring,px*1.8)*(.79+.18*L));
  float ticks=abs(fract(a*120./TAU+.5)-.5);
  col+=mint*line(ticks,px*26.)*.52*step(.89,r)*step(r,.91+.023*step(.96,cos(24.*a)));
  col+=mint*(.24*line(r-.875,px)+.35*line(r-.955,px*1.4));
  vec3 hub=vec3(.024,.063,.044)+vec3(.23,.3,.27)*line(length(p-vec2(-.02,.029)),.066);
  hub+=mint*(line(r-.065,px*1.5)*.63+line(r-.05,px)*.36);
  col=mix(col,hub,1.-smoothstep(.072,.072+px,r));
  gl_FragColor=vec4(col,1.);
}`;

  // Only the audio analysis and visibility checks need the document.
  // The same renderer works on a transferred canvas or directly on Safari.
  function renderer(canvas) {
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) { throw new Error("WebGL unavailable"); }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; ["uRes", "uTime", "uLevel", "uBlades", "uFlash", "uBands", "uScope"].forEach(k => U[k] = gl.getUniformLocation(prog, k));
    const SCOPE = 256;
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(U.uScope, 0);


    return ({w,clock,level,blades,flash,bands,scopeBytes}) => {
      if (canvas.width!==w) { canvas.width=w; canvas.height=w; }
      gl.viewport(0,0,w,w);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, SCOPE, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, scopeBytes);
      gl.uniform2f(U.uRes, canvas.width, canvas.height); gl.uniform1f(U.uTime, clock);
      gl.uniform1f(U.uLevel, level); gl.uniform1f(U.uBlades, blades); gl.uniform1f(U.uFlash, flash);
      gl.uniform4f(U.uBands, bands[0], bands[1], bands[2], bands[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

    };
  }

  if (typeof document === "undefined") {
    let paint;
    self.onmessage = ({data}) => {
      if (data.canvas) paint=renderer(data.canvas);
      else paint(data);
      self.postMessage("ready");
    };
    return;
  }

  const scriptURL=URL.createObjectURL(new Blob(["importScripts("+JSON.stringify(document.currentScript.src)+")"],{type:"text/javascript"}));
  window.S3KGlass = function (canvas) {
    const SCOPE=256, scopeBytes=new Uint8Array(SCOPE);
    let worker,paint,pending=false,retired=false;
    const original=canvas;
    const fail=()=>{
      if (retired) return;
      worker?.terminate(); worker=null;
      if (canvas===original && transferred) {
        const next=canvas.cloneNode(false);
        io.unobserve(canvas); ro.unobserve(canvas);
        canvas.replaceWith(next); canvas=next;
        io.observe(canvas); ro.observe(canvas);
      }
      pending=false;
      try {
        paint=renderer(canvas);
        canvas.addEventListener("webglcontextlost",()=>{ lost=true; });
        dirty=true; schedule();
      } catch { lost=true; }
    };
    let transferred=false;
    function boot() {
      if(retired || lost || paint || worker || !visible || document.hidden) return;
      try {
        if (!canvas.transferControlToOffscreen || !window.Worker) return fail();
        worker=new Worker(scriptURL);
        worker.onerror=e=>{e.preventDefault();fail();};
        worker.onmessage=()=>{pending=false; schedule();};
        const surface=canvas.transferControlToOffscreen();
        transferred=true; pending=true;
        worker.postMessage({canvas:surface},[surface]);
      } catch { fail(); }
    }
    let analyser = null, freq = null, wave = null, paused = matchMedia('(prefers-reduced-motion: reduce)').matches, visible = false, raf = 0, last = 0, clock = 0;
    let level = 0, bands = [0, 0, 0, 0], blades = 7, bladesTarget = 7, flash = 0;
    let dirty = true, lost = false;

    let w=0;
    function size() {
      const ratio=Math.min(devicePixelRatio||1,canvas.clientWidth<420?1.5:2);
      w=Math.min(1120, Math.round(canvas.clientWidth*ratio));
    }
    function bandOf(lo, hi) {                       // mean of the analyser's 0..255 dB bytes between lo and hi Hz
      const nyq = analyser.context.sampleRate / 2, n = freq.length;
      let s = 0, c = 0;
      for (let i = Math.max(1, Math.floor(lo / nyq * n)); i <= Math.min(n - 1, Math.ceil(hi / nyq * n)); i++) { s += freq[i]; c++; }
      return c ? s / c / 255 : 0;
    }
    function listen() {
      if (!analyser) {                              // idle: a slow breath, a gentle shimmer on the ring
        level += (0 - level) * .05;
        for (let i = 0; i < SCOPE; i++) scopeBytes[i] = 128 + Math.round(10 * Math.sin(i / SCOPE * Math.PI * 6 + clock * .7) * Math.sin(clock * .4));
        bands = bands.map(b => b + (0 - b) * .05);
        return;
      }
      analyser.getByteFrequencyData(freq); analyser.getFloatTimeDomainData(wave);
      let ms = 0; for (let i = 0; i < wave.length; i++) ms += wave[i] * wave[i];
      const rms = Math.sqrt(ms / wave.length), target = Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-6) + 42) / 34));
      level += (target - level) * (target > level ? .35 : .08);
      const nb = [bandOf(30, 160), bandOf(160, 700), bandOf(700, 3000), bandOf(3000, 12000)];
      bands = bands.map((b, i) => { const v = Math.max(0, (nb[i] - .35) / .5); return b + (v - b) * (v > b ? .3 : .07); });
      let z = 0; for (let i = 1; i < wave.length - SCOPE; i++) if (wave[i - 1] < 0 && wave[i] >= 0) { z = i; break; }
      let peak = 1e-4; for (let i = 0; i < SCOPE; i++) peak = Math.max(peak, Math.abs(wave[z + i]));
      for (let i = 0; i < SCOPE; i++) scopeBytes[i] = 128 + Math.round(120 * wave[z + i] / Math.max(peak, .25));
    }
    function draw(now) {
      raf = 0;
      if (document.hidden || !visible || (paused && !dirty)) return;
      if (!dirty && now - last < (analyser || flash>.1 ? 24 : 50)) return schedule();
      dirty = false;
      const dt = paused ? 0 : Math.min(.05, (now - last) / 1000 || 0); last = now;
      clock += dt;
      if (!paused) listen();
      blades = bladesTarget; flash *= .9;
      if (paused) { flash = 0; if (clock === 0) scopeBytes.fill(128); }
      if(!w) size();
      const frame={w,clock,level,blades,flash,bands,scopeBytes};
      if(worker) { pending=true; worker.postMessage(frame); }
      else { paint(frame); schedule(); }
    }
    function schedule() {
      if(retired || lost || raf || pending || !visible || document.hidden || (paused&&!dirty)) return;
      if(!worker&&!paint) { boot(); return; }
      raf=requestAnimationFrame(draw);
    }
    const io=new IntersectionObserver(entries=>{ visible=entries[0].isIntersecting; schedule(); });
    const ro=new ResizeObserver(()=>{ size(); dirty=true; schedule(); });
    io.observe(canvas); ro.observe(canvas);
    document.addEventListener("visibilitychange",schedule);
    return {
      set(o) {
        dirty = true;
        if (o.count != null) {                      // the blades a count of saws shows: every one up to 24, then fewer, finer
          const c = o.count;
          bladesTarget = c <= 24 ? c : Math.round(24 + 25 * Math.log10(c / 24));
          if (blades !== bladesTarget) flash = 1;
        }
        schedule();
      },
      feed(a) {
        analyser = a;
        if (a) { freq = new Uint8Array(a.frequencyBinCount); wave = new Float32Array(a.fftSize); }
        schedule();
      },
      pause(p) { paused = p; schedule(); },
      state() { return { blades: +blades.toFixed(2), target: +bladesTarget.toFixed(2), level: +level.toFixed(2), clock: +clock.toFixed(1) }; },
      destroy() { retired=true; worker?.terminate(); io.disconnect(); ro.disconnect(); document.removeEventListener("visibilitychange", schedule); cancelAnimationFrame(raf); }
    };
  };
})();
