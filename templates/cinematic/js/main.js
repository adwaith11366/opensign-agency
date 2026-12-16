/* ==========================================================
   CINEMATIC TEMPLATE — all animation modules
   No libraries. Each module is a small function at the bottom.
   ========================================================== */

/* ----------------------------------------------------------
   HERO FRAMES
   To use your own video as the scroll animation:
   1. Export it to frames, e.g. with ffmpeg:
        ffmpeg -i hero.mp4 -vf "fps=30,scale=1920:-1" -q:v 3 frames/frame_%04d.jpg
   2. Put the frames folder next to index.html.
   3. Set count to the number of frames.
   While count is 0, the photo scene below (HERO_SCENE) plays instead.
   ---------------------------------------------------------- */
const HERO_FRAMES = {
  count: 0,
  src: (i) => `frames/frame_${String(i).padStart(4, "0")}.jpg`, // i starts at 1
};

/* ----------------------------------------------------------
   HERO PHOTO SCENE (used while HERO_FRAMES.count is 0)
   Shot 1: the camera pushes in on the cup while steam rises.
   Shot 2: cross-fades to a top-down shot that pulls back.
   focus / steam are positions inside the photo (0..1 of width/height).
   Photos: Unsplash (Joy Biswas, Ceyda Çiftci). Swap in your own.
   ---------------------------------------------------------- */
const FX = window.SITE_FX || {};
const HERO_SCENE = FX.hero || {
  shot1: {
    src: "https://images.unsplash.com/photo-1661491737029-3530d4f67563?w=2400&q=80&auto=format",
    focus: [0.42, 0.5],
    steam: [0.42, 0.43],
  },
  shot2: {
    src: "https://images.unsplash.com/photo-1613158556069-e7d8eae76214?w=2400&q=80&auto=format",
    focus: [0.5, 0.5],
  },
};

/* ----------------------------------------------------------
   IMAGE TRAIL — photos that pop up behind the cursor.
   Photos: Unsplash. Replace with your own paths, e.g. "images/1.jpg".
   ---------------------------------------------------------- */
const u = (id) => `https://images.unsplash.com/photo-${id}?w=600&q=75&auto=format`;
const TRAIL_IMAGES = FX.trail || [
  u("1625221960558-bb4a74a88632"),
  u("1789009547716-bd710193c25d"),
  u("1749105504714-e36eb43eeaea"),
  u("1639109287285-b5bff71fe681"),
  u("1770462583469-d254dedb83e5"),
  u("1789700736868-519896438163"),
  u("1670404161056-5f160757fac3"),
  u("1769265558535-b9fbd7e84477"),
];

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const range = (p, start, end) => clamp((p - start) / (end - start)); // 0..1 within [start,end]
const ease = (t) => 1 - Math.pow(1 - t, 3);

/* ==========================================================
   MODULE: Scroll-scrubbed hero
   ========================================================== */
function heroModule() {
  const section = document.querySelector(".hero");
  const canvas = document.getElementById("heroCanvas");
  const ctx = canvas.getContext("2d");
  const content = document.querySelector(".hero__content");
  const late = document.querySelector(".hero__late");
  const hint = document.querySelector(".scroll-hint");
  const bar = document.getElementById("heroProgress");

  let w = 0, h = 0, dpr = 1;
  let progress = 0, drawn = -1;
  const frames = [];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, FX.video ? 1.25 : 1.5);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawn = -1;
  }

  // Preload frames if configured
  if (HERO_FRAMES.count > 0) {
    for (let i = 1; i <= HERO_FRAMES.count; i++) {
      const img = new Image();
      img.src = HERO_FRAMES.src(i);
      img.onload = () => { if (i === 1) drawn = -1; };
      frames.push(img);
    }
  }

  function drawFrame(p) {
    const idx = Math.min(frames.length - 1, Math.floor(p * frames.length));
    // Use the nearest loaded frame so fast scrolling never shows a blank
    let img = frames[idx];
    for (let k = idx; k >= 0 && !(img && img.complete && img.naturalWidth); k--) img = frames[k];
    if (!img || !img.naturalWidth) return;
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight); // "cover"
    const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
    ctx.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
  }

  // Scrolling only reads where the hero is; everything is drawn in one frame callback.
  let visible = true;
  function update() {
    const rect = section.getBoundingClientRect();
    const total = section.offsetHeight - window.innerHeight;
    progress = clamp(-rect.top / total);
    visible = rect.bottom > 0;
    kick();
  }
  let lastText = -1;
  function drawText() {
    if (Math.abs(progress - lastText) < 0.0005) return;
    lastText = progress;
    bar.style.transform = `scaleX(${progress.toFixed(4)})`;
    const out = range(progress, 0.02, 0.25);
    content.style.opacity = 1 - out;
    content.style.transform = `translate3d(0,${(-out * 80).toFixed(1)}px,0) scale(${1 - out * 0.08})`;
    hint.style.opacity = 1 - range(progress, 0, 0.05);
    const lateIn = ease(range(progress, 0.72, 0.9));
    late.style.opacity = lateIn;
    late.style.transform = `translate3d(0,${((1 - lateIn) * 50).toFixed(1)}px,0)`;
    late.classList.toggle("is-on", lateIn > 0.5);
    if (dim) dim.style.opacity = (0.45 * range(progress, 0.7, 0.92)).toFixed(3);
  }

  // The camera follows a smoothed copy of the scroll value, so it glides instead of jumping
  let smooth = 0;
  const scene = createPhotoScene();

  // VIDEO OPENING: a short clip that plays forward and back with the scroll. It is shown as a real
  // video element (sharp at any screen size, scaled by the graphics card), not painted onto the canvas.
  // Until it can be shown (or if it fails), the photo scene plays instead.
  let video = null, videoOk = false, dim = null;
  if (FX.video && FX.video.src && !reduceMotion) {
    video = document.createElement("video");
    video.className = "hero__video";
    video.muted = true; video.playsInline = true; video.preload = "auto";
    video.setAttribute("muted", ""); video.setAttribute("playsinline", ""); video.setAttribute("aria-hidden", "true");
    const f = FX.video.focus || [0.5, 0.5];
    video.style.objectPosition = `${f[0] * 100}% ${f[1] * 100}%`;
    video.style.transformOrigin = `${f[0] * 100}% ${f[1] * 100}%`;
    canvas.after(video);
    const grain = document.createElement("div");
    grain.className = "hero__grain";
    dim = document.createElement("div");
    dim.className = "hero__dim";
    video.after(grain, dim);
    // The whole clip is fetched first, so scrubbing never waits for the network.
    // Upright phones get the upright clip when there is one: a wide clip cropped to a tall screen is blurry.
    const tall = window.innerHeight > window.innerWidth;
    fetch((tall && FX.video.srcMobile) || FX.video.src).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => { video.src = URL.createObjectURL(b); }).catch(() => { video.remove(); video = null; });
    video.addEventListener("loadeddata", () => {
      videoOk = true;
      // Some phones show a video only after it has played once.
      video.play().then(() => video.pause()).catch(() => {});
      section.classList.add("has-video");
      kick();
    }, { once: true });
    video.addEventListener("error", () => { videoOk = false; section.classList.remove("has-video"); });
  }
  let lastSeek = -1;
  function showVideo(p) {
    if (!video.duration) return;
    const want = Math.min(video.duration - 0.05, p * video.duration);
    if (!video.seeking && Math.abs(want - lastSeek) > 1 / 48) { video.currentTime = want; lastSeek = want; }
    // A slow push-in on top of the clip's own movement.
    // Less push-in on upright phones, where the clip is already enlarged to fill the height.
    const push = window.innerHeight > window.innerWidth && !FX.video.srcMobile ? 0.04 : FX.video.push ?? 0.12;
    video.style.transform = `scale(${(1.02 + ease(p) * push).toFixed(4)})`;
  }

  // Runs only while something moves: the scroll is being caught up, or the photo scene is on screen.
  let running = false;
  function kick() { if (!running) { running = true; requestAnimationFrame(loop); } }
  function loop(now) {
    running = false;
    drawText();
    smooth += (progress - smooth) * (reduceMotion ? 1 : 0.16);
    if (Math.abs(progress - smooth) < 0.0004) smooth = progress;
    if (video && videoOk) {
      showVideo(smooth);
      if (smooth !== progress || video.seeking) kick();
      return;
    }
    if (!visible) return;
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize();
    if (frames.length) {
      if (Math.abs(smooth - drawn) > 0.0005) {
        ctx.clearRect(0, 0, w, h);
        drawFrame(smooth);
        drawn = smooth;
      }
      if (smooth !== progress) kick();
    } else {
      scene.draw(ctx, w, h, smooth, (now || 0) / 1000);
      kick();
    }
  }

  window.addEventListener("resize", () => { resize(); update(); });
  window.addEventListener("scroll", update, { passive: true });
  resize(); update();
}

/* ----------------------------------------------------------
   Photo scene (used when HERO_FRAMES.count is 0).
   Real photos + a camera push-in, live steam, warm light flicker
   and film grain. p goes 0 -> 1 with scroll, t is time in seconds.
   ---------------------------------------------------------- */
function createPhotoScene() {
  const load = (src) => { const i = new Image(); i.src = src; return i; };
  const shotA = load(HERO_SCENE.shot1.src);
  const shotB = HERO_SCENE.shot2 && HERO_SCENE.shot2.src ? load(HERO_SCENE.shot2.src) : new Image();

  // Film grain tile
  const grain = document.createElement("canvas");
  grain.width = grain.height = 180;
  const gctx = grain.getContext("2d");
  const noise = gctx.createImageData(180, 180);
  for (let i = 0; i < noise.data.length; i += 4) {
    const v = Math.random() * 255;
    noise.data[i] = noise.data[i + 1] = noise.data[i + 2] = v;
    noise.data[i + 3] = 255;
  }
  gctx.putImageData(noise, 0, 0);
  let grainPattern = null;

  // Steam: soft puffs that rise, swell, sway and fade
  const newPuff = (randomAge) => ({
    age: randomAge ? Math.random() : 0,
    life: 4 + Math.random() * 4,          // seconds
    x: (Math.random() - 0.5) * 0.9,
    drift: Math.random() - 0.5,
    size: 0.6 + Math.random() * 0.9,
    phase: Math.random() * Math.PI * 2,
  });
  const puffs = Array.from({ length: 80 }, () => newPuff(true));
  let lastT = 0;

  const ready = (img) => img.complete && img.naturalWidth > 0;

  // Cover-fit an image, zoomed by `scale` toward `focus`.
  // `center` (0..1) slides the focus point toward the middle of the screen.
  function place(img, w, h, scale, focus, center) {
    const base = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const s = base * scale;
    const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
    const fx0 = (w - img.naturalWidth * base) / 2 + focus[0] * img.naturalWidth * base;
    const fy0 = (h - img.naturalHeight * base) / 2 + focus[1] * img.naturalHeight * base;
    const tx = fx0 + (w / 2 - fx0) * center;
    const ty = fy0 + (h / 2 - fy0) * center;
    let x = tx - focus[0] * iw, y = ty - focus[1] * ih;
    x = Math.min(0, Math.max(w - iw, x)); // never show an empty edge
    y = Math.min(0, Math.max(h - ih, y));
    return { x, y, iw, ih };
  }

  const MODE = FX.particles || "steam";
  const ACCENT = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#d98a4b";
  function drawSteam(ctx, sx, sy, unit, dt, t, strength) {
    if (strength <= 0.01 || MODE === "none") return;
    if (MODE !== "steam") return drawOther(ctx, sx, sy, unit, dt, t, strength);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (const q of puffs) {
      q.age += dt / q.life;
      if (q.age >= 1) Object.assign(q, newPuff(false));
      const k = q.age;
      const rise = k * unit * 7;
      const sway =
        Math.sin(k * 5 + q.phase + t * 0.7) * unit * (0.3 + k * 1.6) + q.drift * unit * 2.5 * k;
      const x = sx + q.x * unit + sway;
      const y = sy - rise;
      const rad = unit * q.size * (0.35 + k * 2.2);
      const alpha = strength * 0.11 * Math.sin(Math.PI * k) * (1 - k * 0.5);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(255,238,220,${alpha})`);
      g.addColorStop(1, "rgba(255,238,220,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Embers rise and flicker; flour drifts down; bubbles rise in lines; petals spiral down.
  function drawOther(ctx, sx, sy, unit, dt, t, strength) {
    ctx.save();
    ctx.globalCompositeOperation = MODE === "embers" ? "lighter" : "source-over";
    for (const q of puffs) {
      q.age += dt / (MODE === "embers" ? q.life * 0.45 : q.life);
      if (q.age >= 1) Object.assign(q, newPuff(false));
      const k = q.age;
      const fall = MODE === "flour" || MODE === "petals";
      const x = sx + q.x * unit * (fall ? 9 : 3) + Math.sin(k * 6 + q.phase + t) * unit * (fall ? 1.6 : MODE === "bubbles" ? 0.25 : 0.8);
      const y = fall ? sy - unit * 6 + k * unit * 10 : sy - k * unit * (MODE === "embers" ? 9 : 7);
      const a = strength * Math.sin(Math.PI * k);
      ctx.beginPath();
      if (MODE === "embers") {
        const r = unit * (0.05 + q.size * 0.07);
        ctx.fillStyle = `rgba(255,140,40,${(a * (0.5 + Math.random() * 0.5)).toFixed(3)})`;
        ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      } else if (MODE === "flour") {
        ctx.fillStyle = `rgba(255,255,255,${(a * 0.35).toFixed(3)})`;
        ctx.arc(x, y, unit * 0.06 * q.size, 0, Math.PI * 2); ctx.fill();
      } else if (MODE === "bubbles") {
        ctx.strokeStyle = `rgba(255,255,255,${(a * 0.45).toFixed(3)})`; ctx.lineWidth = Math.max(1, unit * 0.03);
        ctx.arc(x, y, unit * (0.1 + q.size * 0.12), 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.globalAlpha = a * 0.7; ctx.fillStyle = ACCENT;
        ctx.translate(x, y); ctx.rotate(k * 6 + q.phase);
        ctx.ellipse(0, 0, unit * 0.22 * q.size, unit * 0.1 * q.size, 0, 0, Math.PI * 2); ctx.fill();
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  function draw(ctx, w, h, p, t) {
    const dt = Math.min(0.05, Math.max(0, t - lastT) || 0.016);
    lastT = t;

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#0b0807";
    ctx.fillRect(0, 0, w, h);

    const push = ease(range(p, 0, 0.75));   // shot 1 camera move
    const cross = ease(range(p, 0.55, 0.8)); // cross-fade to shot 2
    // Tiny handheld drift so the frame never feels frozen
    const shakeX = Math.sin(t * 0.7) * 3, shakeY = Math.cos(t * 0.53) * 2;

    if (ready(shotA) && cross < 1) {
      const r = place(shotA, w, h, 1.08 + push * 0.7, HERO_SCENE.shot1.focus, push);
      ctx.drawImage(shotA, r.x + shakeX, r.y + shakeY, r.iw, r.ih);

      const sx = r.x + shakeX + HERO_SCENE.shot1.steam[0] * r.iw;
      const sy = r.y + shakeY + HERO_SCENE.shot1.steam[1] * r.ih;
      const unit = r.iw * 0.035;

      // Warm candle-like light that breathes on the cup
      const flicker = FX.light === "none" ? 0 : 0.16 + Math.sin(t * 2.1) * 0.03 + Math.sin(t * 5.3) * 0.015;
      const LIGHT = FX.light === "cool" ? "170,205,255" : "255,150,60";
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const glow = ctx.createRadialGradient(sx, sy + unit * 2, 0, sx, sy + unit * 2, unit * 12);
      glow.addColorStop(0, `rgba(${LIGHT},${flicker * (1 - cross)})`);
      glow.addColorStop(1, `rgba(${LIGHT},0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      drawSteam(ctx, sx, sy, unit, dt, t, (0.6 + 0.4 * range(p, 0, 0.4)) * (1 - cross));
    }

    if (!HERO_SCENE.shot2 || !HERO_SCENE.shot2.src) { /* one strong photo only: push-in and grain */ }
    else if (ready(shotB) && cross > 0) {
      const pull = ease(range(p, 0.55, 1));
      const r = place(shotB, w, h, 1.7 - pull * 0.55, HERO_SCENE.shot2.focus, 1);
      ctx.save();
      ctx.globalAlpha = cross;
      ctx.translate(w / 2, h / 2);
      ctx.rotate((1 - pull) * 0.08);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(shotB, r.x + shakeX, r.y + shakeY, r.iw, r.ih);
      ctx.restore();
    }

    finish(ctx, w, h, p);
  }

  // Film grain and the closing darkening, shared with the video opening.
  function finish(ctx, w, h, p) {
    if (!grainPattern) grainPattern = ctx.createPattern(grain, "repeat");
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.globalCompositeOperation = "overlay";
    ctx.translate((Math.random() * 180) | 0, (Math.random() * 180) | 0);
    ctx.fillStyle = grainPattern;
    ctx.fillRect(-180, -180, w + 360, h + 360);
    ctx.restore();

    // Darken toward the end so the closing headline reads clearly
    ctx.fillStyle = `rgba(8,5,3,${0.45 * range(p, 0.7, 0.92)})`;
    ctx.fillRect(0, 0, w, h);
  }

  return { draw, finish };
}

/* ==========================================================
   MODULE: Nav background after scrolling
   ========================================================== */
function navModule() {
  const nav = document.getElementById("nav");
  const set = () => nav.classList.toggle("is-scrolled", window.scrollY > 40);
  window.addEventListener("scroll", set, { passive: true });
  set();
  phoneMenu(nav);
}

/* Phones: the section links hide behind a menu button that opens a full-screen menu;
   its links come in one after another, and a tap on any of them glides to the section. */
function phoneMenu(nav) {
  const links = nav.querySelector(".nav__links");
  if (!links || !links.children.length || nav.querySelector(".nav__toggle")) return;
  const btn = document.createElement("button");
  btn.className = "nav__toggle";
  btn.type = "button";
  btn.setAttribute("aria-label", "Menu");
  btn.setAttribute("aria-expanded", "false");
  btn.innerHTML = "<span></span><span></span>";
  const sheet = document.createElement("div");
  sheet.className = "nav__sheet";
  sheet.setAttribute("aria-hidden", "true");
  [...links.querySelectorAll("a")].forEach((a, i) => {
    const l = document.createElement("a");
    l.href = a.getAttribute("href");
    l.textContent = a.textContent;
    l.style.setProperty("--i", i);
    sheet.appendChild(l);
  });
  const cta = nav.querySelector(".btn");
  if (cta) { const c = cta.cloneNode(true); c.classList.add("nav__sheet-cta"); c.style.setProperty("--i", links.children.length); sheet.appendChild(c); }
  nav.appendChild(btn);
  document.body.appendChild(sheet);
  const open = (on) => {
    document.body.classList.toggle("menu-open", on);
    btn.setAttribute("aria-expanded", String(on));
    sheet.setAttribute("aria-hidden", String(!on));
  };
  btn.addEventListener("click", () => open(!document.body.classList.contains("menu-open")));
  sheet.addEventListener("click", (e) => { if (e.target.closest("a")) open(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") open(false); });
  matchMedia("(min-width: 761px)").addEventListener("change", (e) => e.matches && open(false));
}

/* ==========================================================
   MODULE: Kinetic marquee — data-marquee="1" or "-1" for direction
   ========================================================== */
function marqueeModule() {
  const tracks = [...document.querySelectorAll("[data-marquee]")];
  // The site's tempo: calm sites drift slower, lively ones quicker.
  const SPEED = 0.35 * ({ calm: 0.7, lively: 1.35 }[document.body.dataset.tempo] || 1);
  // Widths are measured once (content is duplicated, so half is where it repeats); scrolling only moves them.
  let halves = [], queued = false;
  const measure = () => { halves = tracks.map((t) => t.children[t.children.length / 2]?.offsetLeft || 1); };
  function draw() {
    queued = false;
    tracks.forEach((t, i) => {
      const dir = Number(t.dataset.marquee), half = halves[i];
      const shift = (window.scrollY * SPEED) % half;
      const x = dir > 0 ? -shift : -half + shift;
      t.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
    });
  }
  const update = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", () => { measure(); update(); });
  window.addEventListener("load", () => { measure(); update(); });
  measure(); draw();
}

/* ==========================================================
   MODULE: Reveal words / reveal up (on entering the viewport)
   ========================================================== */
function revealModule() {
  document.querySelectorAll(".reveal-words").forEach((el) => {
    const words = el.textContent.trim().split(/\s+/);
    el.innerHTML = words
      .map((wd, i) => `<span class="w"><span style="--i:${i}">${wd}</span></span>`)
      .join(" ");
  });
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
    }),
    { threshold: 0.25 }
  );
  document.querySelectorAll(".reveal-words, .reveal-up").forEach((el) => io.observe(el));
}

/* ==========================================================
   MODULE: Typewriter — data-typewriter="Line one|Line two|..."
   ========================================================== */
function typewriterModule() {
  document.querySelectorAll("[data-typewriter]").forEach((el) => {
    const lines = el.dataset.typewriter.split("|");
    if (reduceMotion) { el.textContent = lines[0]; return; }
    let li = 0, ci = 0, deleting = false;
    (function tick() {
      const line = lines[li];
      ci += deleting ? -1 : 1;
      el.textContent = line.slice(0, ci);
      let delay = deleting ? 35 : 75;
      if (!deleting && ci === line.length) { deleting = true; delay = 1600; }
      else if (deleting && ci === 0) { deleting = false; li = (li + 1) % lines.length; delay = 350; }
      setTimeout(tick, delay);
    })();
  });
}

/* ==========================================================
   MODULE: SVG draw on scroll — any <svg class="draw-svg">
   ========================================================== */
function svgDrawModule() {
  document.querySelectorAll(".draw-svg").forEach((svg) => {
    const shapes = [...svg.querySelectorAll("path, ellipse, circle, line, polyline")];
    shapes.forEach((s) => {
      const len = s.getTotalLength();
      s.style.strokeDasharray = len;
      s.style.strokeDashoffset = len;
      s.dataset.len = len;
    });
    let queued = false, last = -1;
    const update = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
    function draw() {
      queued = false;
      const r = svg.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = reduceMotion ? 1 : clamp((vh - r.top) / (vh * 0.55 + r.height * 0.5));
      if (Math.abs(p - last) < 0.002) return; // nothing to redraw (off screen, or already drawn)
      last = p;
      shapes.forEach((s, i) => {
        // stagger: each shape draws in its own slice of the progress
        const local = clamp((p - i * 0.04) / (1 - shapes.length * 0.04 + 0.04));
        s.style.strokeDashoffset = s.dataset.len * (1 - local);
      });
    }
    window.addEventListener("scroll", update, { passive: true });
    draw();
  });
}

/* ==========================================================
   MODULE: Count-up — data-count="2400" data-suffix="+"
   ========================================================== */
function countModule() {
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    const el = e.target, end = Number(el.dataset.count), suffix = el.dataset.suffix || "";
    const start = performance.now(), dur = reduceMotion ? 0 : 1800;
    (function step(now) {
      const t = dur ? clamp((now - start) / dur) : 1;
      el.textContent = Math.round(end * ease(t)).toLocaleString() + (t === 1 ? suffix : "");
      if (t < 1) requestAnimationFrame(step);
    })(start);
  }), { threshold: 0.6 });
  document.querySelectorAll("[data-count]").forEach((el) => io.observe(el));
}

/* ==========================================================
   MODULE: Accordion slider
   ========================================================== */
function accordionModule() {
  document.querySelectorAll(".accordion").forEach((acc) => {
    const panels = [...acc.querySelectorAll(".accordion__panel")];
    const activate = (p) => panels.forEach((x) => x.classList.toggle("is-active", x === p));
    panels.forEach((p) => {
      p.addEventListener("mouseenter", () => activate(p));
      p.addEventListener("click", () => activate(p));
    });
    // On phones each card's photo settles in as it scrolls into view.
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } }), { threshold: 0.3 });
    panels.forEach((p) => io.observe(p));
  });
}

/* ==========================================================
   MODULE: Image trail
   ========================================================== */
function trailModule() {
  const area = document.getElementById("trail");
  if (!area || reduceMotion) return;
  TRAIL_IMAGES.forEach((src) => { new Image().src = src; }); // preload so cards never pop in blank
  let lastX = -999, lastY = -999, n = 0;
  const GAP = 90; // px the mouse must travel before the next image

  area.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const r = area.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (Math.hypot(x - lastX, y - lastY) < GAP) return;
    lastX = x; lastY = y;
    spawn(x, y);
  });

  // Phones have no cursor: while the section is on screen, photos pop up on their own (a tap adds one too).
  if (matchMedia("(pointer: coarse)").matches) {
    let timer = null;
    const auto = () => {
      const r = area.getBoundingClientRect();
      spawn(r.width * (0.18 + Math.random() * 0.64), r.height * (0.2 + Math.random() * 0.6));
    };
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !timer) { auto(); timer = setInterval(auto, 700); }
      else if (!e.isIntersecting && timer) { clearInterval(timer); timer = null; }
    }, { threshold: 0.25 }).observe(area);
    area.addEventListener("pointerdown", (e) => { const r = area.getBoundingClientRect(); spawn(e.clientX - r.left, e.clientY - r.top); });
    const head = area.querySelector("h2");
    if (head && /cursor|mouse|kursor|pele|курсор|мыш/i.test(head.textContent)) head.textContent = "A closer look.";
  }

  function spawn(x, y) {
    n++;
    const img = document.createElement("div");
    img.className = "trail__img";
    img.style.left = x + "px";
    img.style.top = y + "px";
    img.style.setProperty("--r", (Math.random() * 16 - 8).toFixed(1) + "deg");
    if (TRAIL_IMAGES.length) {
      img.style.backgroundImage = `url("${TRAIL_IMAGES[n % TRAIL_IMAGES.length]}")`;
    } else {
      const hue = (20 + n * 23) % 360;
      img.style.backgroundImage =
        `radial-gradient(circle at 30% 25%, hsl(${hue} 80% 70%), transparent 60%),
         linear-gradient(150deg, hsl(${hue} 55% 40%), hsl(${(hue + 40) % 360} 45% 15%))`;
    }
    area.appendChild(img);
    img.addEventListener("animationend", () => img.remove());
  }
}

/* ==========================================================
   MODULE: Flip cards (tap support for touch screens)
   ========================================================== */
function flipModule() {
  document.querySelectorAll(".flip").forEach((c) =>
    c.addEventListener("click", () => c.classList.toggle("is-flipped"))
  );
}

/* ==========================================================
   MODULE: Magnetic button — add class="magnetic"
   ========================================================== */
function magneticModule() {
  // Only sites whose motion style is "magnetic" (or older pages without one); others lift or glow in CSS.
  const hover = document.body.dataset.hover;
  if (reduceMotion || (hover && hover !== "magnetic")) return;
  document.querySelectorAll(".magnetic").forEach((b) => {
    b.addEventListener("pointermove", (e) => {
      const r = b.getBoundingClientRect();
      const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      b.style.transform = `translate(${x * 0.3}px, ${y * 0.4}px)`;
    });
    b.addEventListener("pointerleave", () => (b.style.transform = ""));
  });
}

/* ==========================================================
   MODULE: Photo reveal + parallax — data-parallax="0.15" (strength)
   ========================================================== */
function parallaxModule() {
  const items = [...document.querySelectorAll("[data-parallax]")];
  // Watch the parent: a fully clipped element never counts as visible
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.querySelectorAll(".photo-reveal").forEach((f) => f.classList.add("is-in"));
    io.unobserve(e.target);
  }), { threshold: 0.2 });
  document.querySelectorAll(".photo-reveal").forEach((el) => io.observe(el.parentElement));
  if (reduceMotion) return;
  // All positions are read first, then all written, once per frame (mixing them forces extra layouts).
  let queued = false;
  function draw() {
    queued = false;
    const vh = window.innerHeight;
    const rects = items.map((el) => el.getBoundingClientRect());
    items.forEach((el, i) => {
      const r = rects[i];
      if (r.bottom < -200 || r.top > vh + 200) return;
      const offset = (r.top + r.height / 2 - vh / 2) * -Number(el.dataset.parallax);
      el.style.setProperty("--py", offset.toFixed(1) + "px");
    });
  }
  const update = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  window.addEventListener("scroll", update, { passive: true });
  draw();
}

/* ==========================================================
   MODULE: Social icons — fills every [data-socials] from js/data.js
   ========================================================== */
const SOCIAL_ICONS = {
  instagram: '<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><path d="M17.5 6.5h.01"/>',
  tiktok: '<path d="M15 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M15 3c.4 2.6 2.4 4.6 5 5"/>',
  facebook: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  youtube: '<path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/><path d="M9.75 15.02l5.75-3.27-5.75-3.27z"/>',
  x: '<path d="M4 4h4.5L20 20h-4.5z"/><path d="M20 4l-6.6 7.3M4 20l6.6-7.3"/>',
  whatsapp: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z"/>',
  maps: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
};

function socialsModule() {
  const list = (window.SITE && SITE.socials) || [];
  document.querySelectorAll("[data-socials]").forEach((box) => {
    const large = box.dataset.socials === "large";
    box.innerHTML = list
      .map((s) => `
        <a class="social-link${large ? " social-link--large" : ""}" href="${s.url}" target="_blank" rel="noopener" aria-label="${s.label}" data-tilt="soft">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${SOCIAL_ICONS[s.id] || SOCIAL_ICONS.maps}</svg>
          ${large ? `<span>${s.label}</span>` : ""}
        </a>`)
      .join("");
  });
}

/* ==========================================================
   MODULE: Full menu with tabs — data from js/data.js
   ========================================================== */
function menuModule() {
  const tabs = document.getElementById("menuTabs");
  const listEl = document.getElementById("menuList");
  if (!tabs || !window.SITE) return;
  const money = (n) => (n == null || n === "" ? "" : (SITE.currency || "€") + (Number.isInteger(n) ? n : Number(n).toFixed(2)));

  tabs.innerHTML =
    SITE.menu.map((c, i) => `<button role="tab" class="tab${i ? "" : " is-active"}" data-i="${i}">${c.category}<sup>${c.items.length}</sup></button>`).join("") +
    `<span class="tabs__ink"></span>`;
  const ink = tabs.querySelector(".tabs__ink");

  function moveInk(btn) {
    ink.style.width = btn.offsetWidth + "px";
    ink.style.transform = `translateX(${btn.offsetLeft}px)`;
  }

  function show(i) {
    const c = SITE.menu[i];
    listEl.classList.remove("is-in");
    listEl.innerHTML = c.items
      .map((it, k) => `
        <div class="dish" style="--k:${k}">
          <div class="dish__row"><h3>${it.name}</h3>${it.price == null || it.price === "" ? "" : `<span class="dish__dots"></span><span class="dish__price">${money(it.price)}</span>`}</div>
          <p>${it.desc || ""}${(it.tags || []).map((t) => ` <em>${t}</em>`).join("")}</p>
        </div>`)
      .join("");
    requestAnimationFrame(() => requestAnimationFrame(() => listEl.classList.add("is-in")));
    tabs.querySelectorAll(".tab").forEach((b) => b.classList.toggle("is-active", Number(b.dataset.i) === i));
    moveInk(tabs.querySelector(`.tab[data-i="${i}"]`));
  }

  tabs.addEventListener("click", (e) => {
    const b = e.target.closest(".tab");
    if (b) show(Number(b.dataset.i));
  });
  window.addEventListener("resize", () => moveInk(tabs.querySelector(".tab.is-active")));
  show(0);
  document.fonts && document.fonts.ready.then(() => moveInk(tabs.querySelector(".tab.is-active")));
}

/* ==========================================================
   MODULE: Preloader + hero title intro
   Counts to 100 while the hero photo and fonts load, then lifts.
   ========================================================== */
function loaderModule() {
  const loader = document.getElementById("loader");
  const count = document.getElementById("loaderCount");
  const line = document.getElementById("loaderLine");
  const title = document.querySelector(".hero__title");

  // Split the hero title into letters for the intro
  if (title) {
    // Letters are grouped per word so a word never breaks across lines
    let i = 0;
    title.innerHTML = title.textContent
      .split(" ")
      .map((word) => `<span class="word">${[...word].map((ch) => `<span class="char" style="--i:${i++}">${ch}</span>`).join("")}</span>`)
      .join(" ");
  }

  if (!loader) { document.body.classList.add("is-loaded"); return; }
  document.body.classList.add("is-loading");

  let target = 10, shown = 0;
  const bump = (v) => (target = Math.max(target, v));
  const img = new Image();
  img.onload = img.onerror = () => bump(85);
  img.src = HERO_SCENE.shot1.src;
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => bump(60));
  const start = performance.now();
  const MAX_WAIT = 1800;
  // A visitor who starts scrolling is never held by the counter.
  const skip = () => bump(100);
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach((ev) => window.addEventListener(ev, skip, { once: true, passive: true }));

  (function tick(now) {
    if (now - start > MAX_WAIT) bump(100);
    if (target >= 85 && now - start > 900) bump(100);
    if (target === 100) shown = Math.max(shown, 92);
    shown += (target - shown) * 0.08;
    if (target === 100 && shown > 99.4) shown = 100;
    count.textContent = Math.floor(shown);
    line.style.transform = `scaleX(${shown / 100})`;
    if (shown < 100) return requestAnimationFrame(tick);
    loader.classList.add("is-done");
    document.body.classList.remove("is-loading");
    document.body.classList.add("is-loaded");
    setTimeout(() => loader.remove(), 1400);
  })(start);
}

/* ==========================================================
   MODULE: Smooth (eased) wheel scrolling
   Native scroll position is kept, so sticky sections and anchors
   still work. Elements with data-native-scroll scroll normally.
   ========================================================== */
function smoothScrollModule() {
  // The wheel is left to the browser: its own scrolling runs off the main thread and never stutters.
  // (Easing the wheel in script fought the CSS smooth scrolling and felt stuck.) Anchor links glide.
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.getAttribute("href").length < 2) return;
    const el = document.querySelector(a.getAttribute("href"));
    if (!el) return;
    e.preventDefault();
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 70), behavior: reduceMotion ? "auto" : "smooth" });
  });
}

/* ==========================================================
   MODULE: Custom cursor — dot + trailing ring.
   Add data-cursor="Label" to any element to show a label.
   ========================================================== */
function cursorModule() {
  if (matchMedia("(pointer: coarse)").matches || reduceMotion) return;
  const c = document.querySelector(".cursor");
  if (!c) return;
  const dot = c.querySelector(".cursor__dot");
  const ring = c.querySelector(".cursor__ring");
  const label = c.querySelector(".cursor__label");
  let x = -100, y = -100, rx = -100, ry = -100;
  document.body.classList.add("has-cursor");

  let running = false;
  window.addEventListener("pointermove", (e) => { x = e.clientX; y = e.clientY; c.classList.add("is-visible"); if (!running) { running = true; requestAnimationFrame(loop); } });
  document.addEventListener("pointerleave", () => c.classList.remove("is-visible"));
  window.addEventListener("pointerdown", () => c.classList.add("is-down"));
  window.addEventListener("pointerup", () => c.classList.remove("is-down"));

  document.addEventListener("pointerover", (e) => {
    const lab = e.target.closest("[data-cursor]");
    const hot = e.target.closest("a, button, input, select, textarea, label, .accordion__panel, .flip");
    c.classList.toggle("is-hover", !!hot);
    c.classList.toggle("has-label", !!lab);
    label.textContent = lab ? lab.dataset.cursor : "";
    c.classList.toggle("is-text", !!e.target.closest("input, textarea"));
  });

  // Moves only while the ring is catching up with the pointer.
  function loop() {
    rx += (x - rx) * 0.22;
    ry += (y - ry) * 0.22;
    dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    ring.style.transform = `translate3d(${rx.toFixed(1)}px, ${ry.toFixed(1)}px, 0)`;
    if (Math.abs(x - rx) + Math.abs(y - ry) > 0.3) requestAnimationFrame(loop); else running = false;
  }
}

/* ==========================================================
   MODULE: 3D tilt with moving light — data-tilt (or data-tilt="soft")
   ========================================================== */
function tiltModule() {
  if (matchMedia("(pointer: coarse)").matches || reduceMotion) return;
  document.addEventListener("pointermove", (e) => {
    const el = e.target.closest && e.target.closest("[data-tilt]");
    document.querySelectorAll("[data-tilt].is-tilting").forEach((o) => {
      if (o !== el) { o.classList.remove("is-tilting"); o.style.transform = ""; }
    });
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const max = el.dataset.tilt === "soft" ? 4 : 9;
    el.classList.add("is-tilting");
    el.style.transform = `perspective(900px) rotateX(${(0.5 - py) * max}deg) rotateY(${(px - 0.5) * max}deg) translateZ(0)`;
    el.style.setProperty("--gx", (px * 100).toFixed(1) + "%");
    el.style.setProperty("--gy", (py * 100).toFixed(1) + "%");
  });
}

/* ==========================================================
   MODULE: Pinned horizontal scroll (the "process" section)
   ========================================================== */
function processModule() {
  const section = document.getElementById("process");
  const track = document.getElementById("processTrack");
  const bar = document.getElementById("processBar");
  if (!section || !track) return;
  let smoothP = 0, p = 0;

  function measure() {
    // Section height = the sideways distance + one screen, so the pin lasts exactly as long as the slide
    const distance = Math.max(0, track.scrollWidth - window.innerWidth + 80);
    // Shorter than the slide itself, so the cards move a little faster and the page is held less long.
    section.style.height = distance * 0.65 + window.innerHeight + "px";
    return distance;
  }
  // Card positions are measured once (not every frame), so moving them never forces a re-layout.
  const cards = [...track.querySelectorAll(".process__card")];
  let lefts = [], vw = window.innerWidth;
  function measureAll() {
    distance = measure();
    track.style.transform = "none";
    lefts = cards.map((c) => c.getBoundingClientRect().left);
    vw = window.innerWidth;
    running = false; kick();
  }
  let distance = 0, running = false;

  function update() {
    const r = section.getBoundingClientRect();
    p = clamp(-r.top / Math.max(1, section.offsetHeight - window.innerHeight));
    kick();
  }
  function kick() { if (!running) { running = true; requestAnimationFrame(loop); } }
  function loop() {
    smoothP += (p - smoothP) * (reduceMotion ? 1 : 0.14);
    if (Math.abs(p - smoothP) < 0.0004) smoothP = p;
    const x = -smoothP * distance;
    track.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
    bar.style.transform = `scaleX(${smoothP})`;
    cards.forEach((card, i) => {
      const left = lefts[i] + x;
      // Cards ease in from the right edge: slight scale + image parallax
      const fromRight = clamp((left - vw * 0.35) / (vw * 0.65));
      card.style.setProperty("--enter", (1 - fromRight).toFixed(3));
      card.style.setProperty("--shift", ((left / vw) * -40).toFixed(1) + "px");
    });
    // Stops when it has caught up; the next scroll starts it again.
    if (smoothP !== p) requestAnimationFrame(loop); else running = false;
  }
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", () => { measureAll(); update(); });
  window.addEventListener("load", () => { measureAll(); update(); });
  measureAll(); update();
}

/* ---------- Start everything ---------- */
loaderModule();
socialsModule();
menuModule();
heroModule();
navModule();
marqueeModule();
revealModule();
typewriterModule();
svgDrawModule();
countModule();
accordionModule();
trailModule();
flipModule();
magneticModule();
parallaxModule();
smoothScrollModule();
cursorModule();
tiltModule();
processModule();
