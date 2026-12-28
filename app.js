import { attitude, classify, coach, evGain, exposure, people, symmetry, vanishing, verticality } from './coach.js';
import { findPlan, PLANS, sketch } from './plans.js';

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const $ = (id) => document.getElementById(id);
const video = $('video'), over = $('over'), view = $('view'), stage = $('stage'), hud = $('hud');

const state = {
  mode: 'auto', scene: 'land', candidate: null, since: 0,
  att: { elev: null, roll: null, nadir: null }, quarter: 0,
  objects: [], labels: [], pose: null, sym: null, lead: null, seenLead: null, vertical: 0, skyDetail: 0,
  tip: null, tipAt: 0, memo: {}, okSince: 0, result: null, front: false, plan: null,
  ev: 0, evCam: null, light: null, evWant: null, // 밝기: 지금 값, 카메라 지원, 측정값, 추천값
  zoom: 1, digital: 1, native: null, // zoom=전체 배율, digital=그중 화면을 잘라 키운 몫 running: false,
};
const ai = { pose: null, objects: null, scene: null };
let stream = null, photo = null;

// ---------- 시작 ----------
// 앱을 열면 바로 카메라를 켠다. 실패했을 때만 안내와 버튼을 보여 준다.
async function start() {
  $('err').textContent = '';
  try {
    if (!navigator.mediaDevices) throw new Error('insecure');
    await openCamera();
  } catch (e) {
    $('intro').hidden = false; $('cam').hidden = true;
    $('err').textContent =
      e.name === 'NotAllowedError' ? '카메라가 허용되지 않았어요. 버튼을 다시 누르고 허용해 주세요. 계속 안 되면 아이폰 설정 > 앱 > Safari > 카메라에서 허용으로 바꿔 주세요.'
      : e.message === 'insecure' ? '카메라는 https 주소에서만 켜져요.'
      : `카메라를 켜지 못했어요. 다른 앱이 카메라를 쓰고 있는지 확인해 주세요. (${e.name})`;
    return;
  }
  $('intro').hidden = true; $('cam').hidden = false;
  layout();
  if (state.running) return;
  state.running = true;
  requestAnimationFrame(draw);
  think();
  loadAI();
}
$('start').onclick = start;

// 아이폰은 화면을 누른 순간에만 동작 센서 허락을 물을 수 있다.
// 먼저 조용히 시도하고, 안 되면 다음 터치(촬영 버튼 포함) 때 한 번 요청한다.
let motionOn = false;
async function enableMotion() {
  const ask = globalThis.DeviceOrientationEvent?.requestPermission;
  let r = 'granted';
  if (ask) try { r = await ask.call(DeviceOrientationEvent); } catch { r = 'needs-tap'; }
  if (r === 'granted' && !motionOn) { motionOn = true; addEventListener('deviceorientation', onOrientation); }
  if (r === 'needs-tap') addEventListener('click', enableMotion, { once: true, capture: true });
  motionState = r;
  showStatus();
}
let motionState = 'granted', aiState = '';
function showStatus() {
  $('status').textContent = aiState
    || (motionState === 'needs-tap' ? '화면을 한 번 누르면 수평 안내가 켜져요'
      : motionState === 'denied' ? '동작 센서가 꺼져 있어 수평·각도 안내는 빠져요' : '');
}

async function openCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: state.front ? 'user' : 'environment' }, width: { ideal: 4032 }, height: { ideal: 3024 }, aspectRatio: { ideal: 4 / 3 } },
  });
  video.srcObject = stream;
  await video.play();
  setupZoom();
  setupLight();
}

// ---------- 줌: 카메라가 지원하는 만큼은 카메라로, 나머지는 화면을 잘라서 ----------
function setupZoom() {
  const track = stream.getVideoTracks()[0], cap = track.getCapabilities?.().zoom, base = track.getSettings?.().zoom;
  state.native = cap && base && cap.max > cap.min ? { track, base, min: cap.min / base, max: cap.max / base, now: 1, want: 1, busy: false } : null;
  state.zoom = state.digital = 1;
  const set = [1, 2, 3];
  if (zoomRange().min <= 0.6) set.unshift(0.5);
  $('zooms').replaceChildren(...set.map((z) => Object.assign(document.createElement('button'), { value: z, onclick: () => setZoom(z) })));
  showZoom();
}
const zoomRange = () => ({ min: Math.max(0.5, Math.min(1, state.native?.min ?? 1)), max: 5 });

function setZoom(z) {
  const { min, max } = zoomRange(), n = state.native;
  z = Math.min(max, Math.max(min, z));
  // 이미 찾은 위치를 새 배율로 옮겨 틀이 끊기지 않게 한다.
  const r = z / state.zoom, m = (v) => 0.5 + (v - 0.5) * r;
  state.pose = state.pose?.map((p) => ({ ...p, x: m(p.x), y: m(p.y) })) ?? null;
  state.objects = state.objects.map((o) => ({ ...o, x: m(o.x), y: m(o.y), w: o.w * r, h: o.h * r }));
  crop = null; eased = {};
  state.zoom = z;
  if (n) { n.want = Math.min(n.max, Math.max(n.min, z)); pushNative(n); }
  state.digital = Math.max(1, z / (n?.now ?? 1));
  showZoom();
}
async function pushNative(n) {
  if (n.busy) return;
  n.busy = true;
  while (n.now !== n.want && state.native === n) {
    const want = n.want;
    try { await n.track.applyConstraints({ advanced: [{ zoom: want * n.base }] }); n.now = want; }
    catch (e) { console.info('카메라 줌 불가', e.message); state.native = null; n.now = 1; }
    if (state.native !== n) { if (state.zoom < 1) state.zoom = 1; }
    state.digital = Math.max(1, state.zoom / n.now);
    showZoom();
  }
  n.busy = false;
}
function showZoom() {
  video.style.transform = `scale(${state.front ? -state.digital : state.digital},${state.digital})`;
  const bs = [...$('zooms').children], z = state.zoom;
  const near = bs.reduce((a, b) => (Math.abs(Math.log(b.value / z)) < Math.abs(Math.log(a.value / z)) ? b : a));
  for (const b of bs) {
    b.setAttribute('aria-pressed', b === near);
    b.textContent = `${b === near ? Math.round(z * 10) / 10 : b.value}×`;
  }
}

// ---------- 밝기: 카메라 노출을 쓸 수 있으면 노출로, 아니면 화면과 사진을 함께 밝게 ----------
function setupLight() {
  const track = stream.getVideoTracks()[0], c = track.getCapabilities?.().exposureCompensation;
  state.evCam = c && c.max > c.min ? { track, min: c.min, max: c.max } : null;
  state.light = null;
  setLight(0);
}
async function setLight(ev) {
  const cam = state.evCam;
  if (cam) {
    ev = Math.min(cam.max, Math.max(cam.min, ev));
    try { if (ev !== state.ev) await cam.track.applyConstraints({ advanced: [{ exposureCompensation: ev }] }); }
    catch (e) { console.info('카메라 노출 불가', e.message); state.evCam = null; }
    state.light = null;
  }
  state.ev = ev; state.evWant = null;
  video.style.filter = !state.evCam && ev ? `brightness(${evGain(ev)})` : '';
  $('evNow').hidden = !ev;
  $('evNow').textContent = `밝기 ${ev > 0 ? '+' : ''}${ev} ✕`;
  $('evNow').setAttribute('aria-label', '밝기 조절 취소');
}
$('evNow').onclick = () => setLight(0);
$('lightTip').onclick = () => { if (state.evWant !== null) setLight(state.evWant); };

// 화면에 보인 밝기 그대로 사진에도 적용한다. 큰 사진도 되도록 나눠서 처리한다.
function brighten(ctx, gain) {
  const { width: w, height: h } = ctx.canvas, lut = Uint8ClampedArray.from({ length: 256 }, (_, i) => i * gain);
  for (let y = 0; y < h; y += 256) {
    const im = ctx.getImageData(0, y, w, Math.min(256, h - y)), d = im.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
    ctx.putImageData(im, 0, y);
  }
}
function measureLight(g, w, h) {
  const f = state.result?.focus;
  let all = 0, inn = 0, n = 0;
  for (const v of g) all += v;
  if (f) {
    const x0 = Math.max(0, Math.floor(f.x * w)), x1 = Math.min(w, Math.ceil((f.x + f.w) * w)), y0 = Math.max(0, Math.floor(f.y * h)), y1 = Math.min(h, Math.ceil((f.y + f.h) * h));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { inn += g[y * w + x]; n++; }
  }
  const now = { spot: n ? inn / n : null, around: n && n < g.length ? (all - inn) / (g.length - n) : all / g.length, whole: all / g.length }, o = state.light;
  for (const k in now) if (o && o[k] !== null && now[k] !== null) now[k] = o[k] + (now[k] - o[k]) * 0.3;
  state.light = now;
}

// 두 손가락으로 벌리고 오므리기
const fingers = new Map();
let pinch = null;
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
stage.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  pinch = fingers.size === 2 ? { d: Math.max(20, spread()), z: state.zoom } : null;
});
addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && fingers.size === 2) setZoom((pinch.z * spread()) / pinch.d);
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { fingers.delete(e.pointerId); pinch = null; });
addEventListener('gesturestart', (e) => e.preventDefault());
$('zoomTip').onclick = () => { if (state.tip?.zoom) { setZoom(state.tip.zoom); state.tip = null; state.tipAt = 0; } };

async function loadAI() {
  try {
    aiState = 'AI 준비 중…'; showStatus();
    const v = await import(`${CDN}/vision_bundle.mjs`);
    const files = await v.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const opt = (model, more) => ({ baseOptions: { modelAssetPath: `models/${model}`, delegate: 'CPU' }, runningMode: 'VIDEO', ...more });
    const make = {
      pose: (m) => v.PoseLandmarker.createFromOptions(files, opt(m, { numPoses: 1 })),
      objects: (m) => v.ObjectDetector.createFromOptions(files, opt(m, { scoreThreshold: 0.35, maxResults: 12 })),
    };
    ai.pose = await make.pose('pose.task');
    ai.objects = await make.objects('objects.tflite');
    ai.scene = await v.ImageClassifier.createFromOptions(files, opt('scene.tflite', { maxResults: 8 }));
    aiState = ''; showStatus();
    upgrade(make);
  } catch (e) {
    console.error(e);
    aiState = 'AI를 불러오지 못했어요. 인터넷 연결 후 다시 열어 주세요'; showStatus();
  }
}

// 가벼운 AI로 바로 시작하고, 상위 AI가 준비되면 쓴다.
// 이 폰에서 너무 느리면 가벼운 AI로 되돌리고 다음부터는 시도하지 않는다.
const BETTER = { pose: { file: 'pose-full.task', budget: 110 }, objects: { file: 'objects-2.tflite', budget: 280 } };
const better = {}, cost = { pose: [], objects: [] };
const saved = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };

async function upgrade(make) {
  for (const k of ['pose', 'objects']) {
    if (saved(`slow-${BETTER[k].file}`)) continue;
    try { better[k] = await make[k](BETTER[k].file); } catch (e) { console.info('상위 AI 생략', k, e.message); }
  }
}
// 사물 상위 AI는 정확하지만 느려서, 빠르게 따라갈 필요가 적은 인물·풍경에서만 쓴다.
function detect(k, cv, ts, useBetter = true) {
  const b = useBetter && better[k];
  if (!b) return ai[k].detectForVideo(cv, ts);
  const t = performance.now(), out = b.detectForVideo(cv, ts), c = cost[k];
  c.push(performance.now() - t);
  if (c.length > 7) c.shift();
  // 처음 몇 번은 준비 시간이 섞이므로 7번을 채운 뒤 가운데 값으로 판단한다.
  if (c.length === 7 && typical(k) > BETTER[k].budget) {
    b.close(); delete better[k]; cost[k] = [];
    saved(`slow-${BETTER[k].file}`, '1');
    console.info('가벼운 AI로 전환', k);
  }
  return out;
}
const typical = (k) => [...cost[k]].sort((a, b) => a - b)[cost[k].length >> 1] ?? 0;

document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state.running) return;
  const t = stream?.getVideoTracks()[0];
  if (!t || t.readyState === 'ended' || t.muted) openCamera().catch(console.error);
  else video.play().catch(() => {});
});

// ---------- 기울기 ----------
function onOrientation(e) {
  if (e.beta === null) return;
  let a = attitude(e.beta, e.gamma, globalThis.orientation ?? screen.orientation?.angle ?? 0);
  // 전면 카메라는 반대쪽을 보므로 렌즈 높이각이 뒤집힌다.
  if (state.front) a = { elev: -a.elev, roll: a.roll, nadir: null };
  const s = state.att, k = 0.25;
  const mix = (from, to) => (from === null || to === null || Math.abs(to - from) > 90 ? to : from + (to - from) * k);
  state.att = { elev: mix(s.elev, a.elev), roll: mix(s.roll, a.roll), nadir: a.nadir };
  // 화면 회전을 잠근 채 가로로 들어도 안내와 사진이 똑바로 서게 한다.
  const r = state.att.roll;
  if (r !== null) {
    let d = r - state.quarter * 90;
    d = ((d + 540) % 360) - 180;
    if (Math.abs(d) > 55) { state.quarter = Math.round(r / 90); if (state.quarter === -2) state.quarter = 2; layout(); }
  }
}
const residualRoll = () => {
  const r = state.att.roll;
  return r === null ? null : ((r - state.quarter * 90 + 540) % 360) - 180;
};

// 바로 아래 지점을 화면 비율 좌표(가운데 0,0)로 바꾼다.
function nadirOnScreen(tall) {
  const n = state.att.nadir;
  if (!n) return null;
  const a = (state.quarter * Math.PI) / 2, t = (d) => (2 * Math.tan((d * Math.PI) / 360)) / state.zoom;
  return { x: (n.x * Math.cos(a) - n.y * Math.sin(a)) / t(tall ? 51 : 65), y: (n.x * Math.sin(a) + n.y * Math.cos(a)) / t(tall ? 65 : 51) };
}

// ---------- 화면 배치: 보이는 그대로 찍히도록 영상 전체를 보여 준다 ----------
function layout() {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !stage.clientWidth) return;
  const k = Math.min(stage.clientWidth / vw, stage.clientHeight / vh);
  const w = Math.floor(vw * k), h = Math.floor(vh * k);
  Object.assign(view.style, { width: `${w}px`, height: `${h}px`, left: `${(stage.clientWidth - w) / 2}px`, top: `${(stage.clientHeight - h) / 2}px` });
  const dpr = Math.min(devicePixelRatio || 1, 2);
  over.width = w * dpr; over.height = h * dpr;
  const side = state.quarter % 2 !== 0;
  Object.assign(hud.style, { width: `${side ? h : w}px`, height: `${side ? w : h}px`, transform: `translate(-50%,-50%) rotate(${-state.quarter * 90}deg)` });
}
addEventListener('resize', layout);
video.addEventListener('resize', layout);

// 원본(영상·사진)을 똑바로 세워 캔버스에 그린다.
// 셀카는 화면처럼 거울로 뒤집어 그린다. 저장할 때(save)는 아이폰 기본 카메라처럼 뒤집지 않는다.
function drawUpright(ctx, src, sw, sh, scale, save = false) {
  const d = state.digital, cw = sw / d, ch = sh / d; // 줌한 만큼 가운데만 쓴다
  const side = state.quarter % 2 !== 0, w = Math.round(cw * scale), h = Math.round(ch * scale);
  const c = ctx.canvas, W = side ? h : w, H = side ? w : h;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  ctx.setTransform(1, 0, 0, 1, W / 2, H / 2);
  if (state.front && save) ctx.scale(-1, 1);
  ctx.rotate((state.quarter * Math.PI) / 2);
  if (state.front) ctx.scale(-1, 1);
  ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// ---------- AI 인식과 안내 ----------
const work = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const tiny = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const last = { objects: 0, scene: 0, pixels: 0 };
let lastTs = 0;

function analyze(now) {
  const vw = video.videoWidth, vh = video.videoHeight;
  drawUpright(work, video, vw, vh, (512 * state.digital) / Math.max(vw, vh));
  const cv = work.canvas, W = cv.width, H = cv.height;
  const ts = (lastTs = Math.max(lastTs + 1, Math.round(now)));
  const scene = currentScene();

  const wide = scene === 'portrait' || scene === 'land';
  if (ai.objects && now - last.objects > (scene === 'portrait' ? 600 : wide ? Math.max(110, typical('objects') * 2) : 110)) {
    last.objects = now;
    state.objects = detect('objects', cv, ts, wide).detections.map(({ boundingBox: b, categories: [c] }) => {
      const x0 = Math.max(0, b.originX / W), y0 = Math.max(0, b.originY / H);
      return { name: c.categoryName, score: c.score, x: x0, y: y0, w: Math.min(1, (b.originX + b.width) / W) - x0, h: Math.min(1, (b.originY + b.height) / H) - y0 };
    });
  }
  if (ai.scene && state.mode === 'auto' && now - last.scene > 1000) {
    last.scene = now;
    state.labels = (ai.scene.classifyForVideo(cv, ts).classifications[0]?.categories ?? []).map((c) => ({ name: c.categoryName, score: c.score }));
  } else if (ai.pose && scene === 'portrait') {
    const z = zoomOnPerson(cv);
    const p = detect('pose', z ? z.canvas : cv, ts).landmarks[0];
    const next = p?.map((l) => (z ? { x: z.x + l.x * z.w, y: z.y + l.y * z.h, v: l.visibility ?? 1 } : { x: l.x, y: l.y, v: l.visibility ?? 1 })) ?? null;
    state.pose = next && state.pose ? next.map((l, i) => ({ x: (l.x + state.pose[i].x) / 2, y: (l.y + state.pose[i].y) / 2, v: l.v })) : next;
  }
  if (scene !== 'portrait') state.pose = null;

  if (now - last.pixels > 300) {
    last.pixels = now;
    const w = 64, h = Math.round((64 * H) / W);
    if (tiny.canvas.width !== w || tiny.canvas.height !== h) { tiny.canvas.width = w; tiny.canvas.height = h; }
    tiny.drawImage(cv, 0, 0, w, h);
    const d = tiny.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
    measureLight(g, w, h);
    state.vertical = verticality(g, w, h);
    if (scene === 'arch') state.sym = symmetry(g, w, h);
    // 유도선은 두 번 연속 비슷한 곳에서 찾았을 때만 믿는다.
    const v = scene === 'arch' || scene === 'land' ? vanishing(g, w, h) : null, o = state.seenLead;
    state.lead = v && o && Math.hypot(v.x - o.x, v.y - o.y) < 0.12 ? { x: (v.x + o.x) / 2, y: (v.y + o.y) / 2 } : null;
    state.seenLead = v;
    // 위쪽 1/3에 볼거리가 얼마나 있는지
    let e = 0, n = 0;
    for (let y = 0; y < h / 3; y++) for (let x = 1; x < w; x++) { e += Math.abs(g[y * w + x] - g[y * w + x - 1]); n++; }
    state.skyDetail = Math.min(1, e / n / 8);
  }
}

// 자세 AI는 작은 사람을 놓친다. 멀리 있는 인물은 그 부분만 잘라 크게 보여 준다.
const cropCtx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
let crop = null;
function zoomOnPerson(cv) {
  const p = people(state.objects).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (!p || p.h > (crop ? 0.65 : 0.55)) { crop = null; return null; }
  const W = cv.width, H = cv.height, cx = p.x + p.w / 2, cy = p.y + p.h / 2, side = Math.max(p.w * W, p.h * H) * 1.6;
  // 자른 자리가 매번 움직이면 추적이 끊기므로, 많이 벗어났을 때만 다시 자른다.
  const stale = !crop || Math.hypot((cx - crop.cx) * W, (cy - crop.cy) * H) > side * 0.15 || Math.abs(Math.log(side / crop.side)) > 0.25;
  if (stale) crop = { cx, cy, side };
  const w = crop.side / W, h = crop.side / H, x = crop.cx - w / 2, y = crop.cy - h / 2, c = cropCtx.canvas;
  if (c.width !== 384) c.width = c.height = 384;
  cropCtx.fillStyle = '#000'; cropCtx.fillRect(0, 0, 384, 384);
  cropCtx.drawImage(cv, x * W, y * H, crop.side, crop.side, 0, 0, 384, 384);
  return { canvas: c, x, y, w, h };
}

const currentScene = () => (state.mode !== 'auto' ? state.mode : state.front ? 'portrait' : state.scene);

function think() {
  const now = performance.now();
  if (video.readyState >= 2 && video.videoWidth && !document.hidden && $('review').hidden) {
    try { analyze(now); } catch (e) { console.error(e); }
    if (state.mode === 'auto' && ai.scene) {
      const c = classify({ objects: state.objects, labels: state.labels, elev: state.att.elev, vertical: state.vertical });
      if (c === state.scene) state.candidate = null;
      else if (c !== state.candidate) { state.candidate = c; state.since = now; }
      else if (now - state.since > 1300) { state.scene = c; state.candidate = null; }
    }
    guide(now);
  }
  setTimeout(think, 60);
}

function guide(now) {
  const scene = currentScene(), tall = work.canvas.height >= work.canvas.width;
  const r = coach({
    scene, objects: state.objects, pose: state.pose, sym: state.sym, lead: state.lead, skyDetail: state.skyDetail,
    elev: state.att.elev, roll: residualRoll(), nadir: nadirOnScreen(tall), vfov: (360 / Math.PI) * Math.atan(Math.tan(((tall ? 65 : 51) * Math.PI) / 360) / state.zoom),
    zoom: state.zoom, zoomMin: zoomRange().min, zoomMax: 3, selfie: state.front, plan: state.plan, prev: state.tip?.id, memo: state.memo,
  });
  state.memo = r.memo;
  // 안내는 최소 0.5초 유지, 초록불은 0.3초 이상 맞아야 켠다.
  const same = r.tip?.id === state.tip?.id && !r.tip?.zoom === !state.tip?.zoom;
  // 추천 배율은 0.2배 넘게 달라질 때만 바꿔 버튼 숫자가 떨리지 않게 한다.
  if (same && r.tip?.zoom && Math.abs(r.tip.zoom - state.tip.zoom) < 0.25) r.tip.zoom = state.tip.zoom;
  if (same) state.tip = r.tip;
  else if (now - state.tipAt > 500) { state.tip = r.tip; state.tipAt = now; }
  if (!r.ok) state.okSince = 0; else if (!state.okSince) state.okSince = now;
  // AI나 센서 없이는 "좋다"고 단정하지 않는다.
  const known = ai.scene && state.att.elev !== null;
  const ok = Boolean(known && state.okSince && now - state.okSince > 300 && !state.tip);
  state.result = { ...r, ok };

  const tip = state.tip;
  $('tip').hidden = !tip && !ok;
  $('tip').className = ok ? 'ok' : '';
  const text = ok ? '지금 찍으세요' : tip?.text ?? '';
  if ($('tipText').textContent !== text) $('tipText').textContent = text;
  const z = ok ? null : tip?.zoom;
  $('zoomTip').hidden = !z;
  if (z) { const t = `${z}×로 ${z > state.zoom ? '줌인' : '줌아웃'}`; if ($('zoomTip').textContent !== t) $('zoomTip').textContent = t; }
  // 밝기는 줌으로 크기를 맞춘 다음에 권한다. 촬영을 막지는 않는다.
  state.evWant = !z && ai.scene && state.light ? exposure({ scene, ...state.light, ev: state.ev, builtin: Boolean(state.evCam) }) : null;
  $('lightTip').hidden = state.evWant === null;
  if (state.evWant !== null) {
    const v = state.evWant, t = v === 0 ? '밝기 원래대로' : `밝기 ${v > 0 ? '+' : ''}${v} 적용`;
    if ($('lightTip').textContent !== t) $('lightTip').textContent = t;
  }
  $('note').hidden = !r.note; $('note').textContent = r.note ?? '';
  view.classList.toggle('ok', ok); $('shot').classList.toggle('ok', ok);
  for (const b of $('scenes').children) b.classList.toggle('found', state.mode === 'auto' && Boolean(ai.scene) && b.dataset.s === scene);
}

// ---------- 지시선 그리기: 흰색=맞출 자리, 노란색=지금, 초록색=맞음 ----------
const NOW = '#ffd60a', GOAL = '#ffffff', OK = '#4ade80';
let eased = {};
// 목표·현재 값을 부드럽게 따라가게 해 선이 튀지 않게 한다.
function ease(key, v) {
  const o = eased[key];
  if (typeof v === 'number') return (eased[key] = o === undefined ? v : o + (v - o) * 0.22);
  return (eased[key] = Object.fromEntries(Object.entries(v).map(([k, n]) => [k, o ? o[k] + (n - o[k]) * 0.22 : n])));
}
function draw() {
  requestAnimationFrame(draw);
  if (!$('review').hidden) return;
  const c = over.getContext('2d'), side = state.quarter % 2 !== 0;
  const W = side ? over.height : over.width, H = side ? over.width : over.height, u = Math.min(W, H) / 100;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, over.width, over.height);
  c.translate(over.width / 2, over.height / 2);
  c.rotate((-state.quarter * Math.PI) / 2);
  c.translate(-W / 2, -H / 2);
  const r = state.result;
  if (!r) return;
  const g = r.guides, active = state.tip?.guide, roll = residualRoll() ?? 0;
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = u;
  for (const k of Object.keys(eased)) if (!g[k.split('.')[0]]) delete eased[k];

  // 지금 맞출 것만 또렷하게, 나머지는 흐리게
  const pen = (guide, color, width, dash = []) => {
    const done = r.ok || (r.tips.every((t) => t.guide !== guide));
    c.globalAlpha = r.ok || active === guide ? 1 : active ? 0.35 : 0.8;
    c.strokeStyle = c.fillStyle = done ? OK : color; c.lineWidth = u * width; c.setLineDash(dash.map((d) => d * u));
  };
  const line = (x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const tilted = (y, fn) => { c.save(); c.translate(W / 2, y); c.rotate((-roll * Math.PI) / 180); fn(); c.restore(); };
  const corners = ({ x, y, w, h }) => {
    const l = Math.min(w * W, h * H) * 0.22;
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x + w, y + h, -1, -1], [x, y + h, 1, -1]]) {
      c.beginPath(); c.moveTo(cx * W + sx * l, cy * H); c.lineTo(cx * W, cy * H); c.lineTo(cx * W, cy * H + sy * l); c.stroke();
    }
  };
  const arrow = (x1, y1, x2, y2) => {
    const d = Math.hypot(x2 - x1, y2 - y1);
    if (d < u * 6) return;
    const a = Math.atan2(y2 - y1, x2 - x1);
    line(x1, y1, x2, y2);
    c.setLineDash([]);
    for (const s of [2.6, -2.6]) line(x2, y2, x2 + Math.cos(a + s) * u * 4, y2 + Math.sin(a + s) * u * 4);
  };

  if (g.line) {
    const now = ease('line.now', g.line.now) * H, goal = ease('line.goal', g.line.goal) * H;
    pen('line', GOAL, 0.7); line(0, goal, W, goal);
    pen('line', NOW, 0.9, [4, 2.5]); tilted(now, () => line(-W, 0, W, 0));
    if (active === 'line') { pen('line', NOW, 0.9); arrow(W / 2, now, W / 2, goal); }
  }
  if (g.pillars) {
    pen('pillars', GOAL, 0.6); for (const f of [0.22, 0.78]) line(W * f, 0, W * f, H);
    // 실제 기둥이 모이는 모양. 작은 기울기도 보이게 2.5배로 과장한다.
    const e = Math.max(-60, Math.min(60, ease('pillars.elev', state.att.elev ?? 0) * 2.5)) * Math.PI / 180;
    pen('pillars', NOW, 0.9, [4, 2.5]);
    tilted(H / 2, () => {
      const half = H * 0.6, bend = (Math.tan(e) * half * 1.2) / H;
      for (const s of [-1, 1]) {
        const x = s * 0.28 * W, at = (y) => x * Math.max(0.05, 1 + bend * (y / half));
        line(at(-half), -half, at(half), half);
      }
    });
  }
  if (g.axis) {
    const x = ease('axis.now', g.axis.now) * W;
    pen('axis', GOAL, 0.7); line(W / 2, 0, W / 2, H);
    pen('axis', NOW, 0.9, [4, 2.5]); line(x, 0, x, H);
    if (active === 'axis') { pen('axis', NOW, 0.9); arrow(x, H / 2, W / 2, H / 2); }
  }
  if (g.lead) {
    const p = ease('lead.now', g.lead.now), x = p.x * W, y = p.y * H, gx = ease('lead.goal', g.lead.goal.x) * W;
    pen('lead', GOAL, 0.7); line(gx, 0, gx, H);
    pen('lead', NOW, 0.8, [4, 2.5]);
    for (const s of [-1, 1]) line(x, y, x + s * W * 0.45, H);
    if (active === 'lead') { pen('lead', NOW, 0.9); arrow(x, y, gx, y); }
    pen('lead', NOW, 0.9); c.beginPath(); c.arc(x, y, u * 2.2, 0, 7); c.fill();
  }
  if (g.heads) {
    const { now, goal } = g.heads;
    pen('heads', GOAL, 0.7, [2.5, 2]); c.beginPath();
    goal.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p.x * W, p.y * H)); c.stroke();
    pen('heads', NOW, 0.9);
    for (const p of now) { c.beginPath(); c.arc(p.x * W, p.y * H, u * 1.8, 0, 7); c.fill(); }
  }
  if (g.dot) {
    const p = ease('dot', g.dot), m = 0.44;
    const x = W / 2 + Math.max(-m, Math.min(m, p.x)) * W, y = H / 2 + Math.max(-m, Math.min(m, p.y)) * H;
    pen('dot', GOAL, 0.8); c.beginPath(); c.arc(W / 2, H / 2, u * 9, 0, 7); c.stroke();
    if (active === 'dot') { pen('dot', NOW, 0.7, [3, 2]); arrow(x, y, W / 2, H / 2); }
    pen('dot', NOW, 0.9); c.beginPath(); c.arc(x, y, u * 3.5, 0, 7); c.fill();
  }
  // 줌 지시선: 줌인하면 화면에 남을 범위, 줌아웃이면 바깥으로 벌어지는 귀퉁이 화살표
  const z = r.ok ? 0 : state.tip?.zoom / state.zoom;
  if (z > 1.05) {
    c.globalAlpha = 1; c.strokeStyle = OK; c.lineWidth = u * 0.9; c.setLineDash([u * 3, u * 2]);
    c.strokeRect((W - W / z) / 2, (H - H / z) / 2, W / z, H / z);
  } else if (z && z < 0.95) {
    c.globalAlpha = 1; c.strokeStyle = OK; c.lineWidth = u * 1.1; c.setLineDash([]);
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) arrow(W * (0.5 + sx * 0.34), H * (0.5 + sy * 0.34), W * (0.5 + sx * 0.45), H * (0.5 + sy * 0.45));
  }
  if (g.frame) {
    const now = ease('frame.now', g.frame.now), goal = ease('frame.goal', g.frame.goal);
    const cx = (b) => (b.x + b.w / 2) * W, cy = (b) => (b.y + b.h / 2) * H;
    // 자리: 화면 끝까지 뻗은 중심선 + 흰 틀
    pen('frame', GOAL, 0.35, [1.5, 2]); line(cx(goal), 0, cx(goal), H);
    pen('frame', GOAL, 0.9); c.beginPath(); c.rect(goal.x * W, goal.y * H, goal.w * W, goal.h * H); c.stroke();
    pen('frame', NOW, 1.2); corners(now);
    c.beginPath(); c.arc(cx(now), cy(now), u * 1.4, 0, 7); c.fill();
    if (active === 'frame') { pen('frame', NOW, 0.9, [3, 2]); arrow(cx(now), cy(now), cx(goal), cy(goal)); }
  }
}

// ---------- 촬영·저장 ----------
const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

async function takeStill() {
  const vw = video.videoWidth, vh = video.videoHeight;
  // 지원하는 기기에서는 더 선명한 정지 사진을 쓰고, 화면과 비율이 다르면 영상 장면을 쓴다.
  // 카메라 줌이 걸려 있으면 정지 사진에 줌이 빠질 수 있어 영상 장면을 쓴다.
  if (globalThis.ImageCapture && (state.native?.now ?? 1) === 1) {
    try {
      const blob = await limit(new ImageCapture(stream.getVideoTracks()[0]).takePhoto(), 2500);
      const img = await createImageBitmap(blob);
      if (img.width > vw && Math.abs(img.width / img.height - vw / vh) < 0.03) return [img, img.width, img.height];
    } catch (e) { console.info('takePhoto', e.message); }
  }
  return [video, vw, vh];
}

$('shot').onclick = async () => {
  $('shot').disabled = true;
  try {
    const [src, w, h] = await takeStill();
    const ctx = document.createElement('canvas').getContext('2d');
    drawUpright(ctx, src, w, h, Math.min(1, Math.sqrt((16e6 * state.digital ** 2) / (w * h))), true); // 아이폰 캔버스 한도
    if (state.ev && !state.evCam) brighten(ctx, evGain(state.ev));
    const blob = await new Promise((r) => ctx.canvas.toBlob(r, 'image/jpeg', 0.95));
    if (!blob) throw new Error('no image');
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    photo = new File([blob], `구도코치_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`, { type: 'image/jpeg' });
    URL.revokeObjectURL($('shotImg').src);
    $('shotImg').src = URL.createObjectURL(photo);
    $('save').textContent = '사진 저장';
    $('review').hidden = false;
  } catch (e) {
    console.error(e);
    $('status').textContent = '사진을 찍지 못했어요. 다시 눌러 주세요';
  }
  $('shot').disabled = false;
};
$('again').onclick = () => { $('review').hidden = true; video.play().catch(() => {}); };
$('save').onclick = async () => {
  if (navigator.canShare?.({ files: [photo] })) {
    try { await navigator.share({ files: [photo] }); } catch (e) { if (e.name !== 'AbortError') console.error(e); return; }
  } else {
    const a = Object.assign(document.createElement('a'), { href: $('shotImg').src, download: photo.name });
    a.click();
  }
  $('again').click();
};

$('flip').onclick = async () => {
  $('flip').disabled = true;
  const turn = async () => {
    state.front = !state.front;
    await openCamera();
  };
  try { await turn(); } catch (e) {
    console.error(e);
    await turn().catch(console.error); // 전면 카메라가 안 켜지면 원래 카메라로
  }
  $('flip').setAttribute('aria-label', state.front ? '뒤쪽 카메라로 전환' : '셀카 카메라로 전환');
  Object.assign(state, { objects: [], labels: [], pose: null, sym: null, lead: null, seenLead: null, tip: null, tipAt: 0, okSince: 0, result: null, memo: {}, candidate: null, att: { elev: null, roll: null, nadir: null } });
  crop = null; eased = {};
  layout();
  $('flip').disabled = false;
};

// ---------- 구도 도감 ----------
function setPlan(plan) {
  Object.assign(state, { plan, mode: plan?.scene ?? 'auto', memo: {}, tip: null, tipAt: 0, okSince: 0 });
  for (const x of $('scenes').children) x.setAttribute('aria-pressed', x.dataset.s === state.mode);
  for (const x of document.querySelectorAll('.cards button')) x.setAttribute('aria-pressed', x.value === plan?.id);
  $('book').classList.toggle('on', Boolean(plan));
}
for (const { group, list } of PLANS) {
  const h = Object.assign(document.createElement('h3'), { textContent: group }), cards = Object.assign(document.createElement('div'), { className: 'cards' });
  cards.innerHTML = list.map((p) => `<button value="${p.id}" aria-pressed="false">${sketch(p)}<b>${p.name}</b><span>${p.how}</span></button>`).join('');
  $('list').append(h, cards);
}
const closePlans = () => { $('plans').hidden = true; $('book').focus({ preventScroll: true }); };
$('book').onclick = () => { $('plans').hidden = false; $('closePlans').focus({ preventScroll: true }); };
$('closePlans').onclick = closePlans;
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('plans').hidden) closePlans(); });
$('list').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  setPlan(b.id === 'auto' ? null : findPlan(b.value));
  closePlans();
};

$('scenes').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  setPlan(null);
  state.mode = b.dataset.s; state.memo = {}; state.tip = null; state.tipAt = 0;
  for (const x of $('scenes').children) x.setAttribute('aria-pressed', x === b);
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);

enableMotion();
start();
