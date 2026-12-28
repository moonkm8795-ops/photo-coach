// 구도 판단 규칙. 화면·카메라와 무관한 순수 함수만 둔다.
// 좌표는 "똑바로 세운 사진" 기준 0~1 (왼쪽 위가 0,0).
// elev: 렌즈가 향한 높이(도). 0=수평, -90=바로 아래.  roll: 시계 방향 기울기(도).

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- 휴대폰 자세 ----------
export function attitude(beta, gamma, screenAngle = 0) {
  const b = rad(beta), g = rad(gamma);
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b), z = Math.cos(b) * Math.cos(g);
  const elev = deg(Math.asin(clamp(-z, -1, 1)));
  // 바닥이나 하늘을 향하면 좌우 기울기는 의미가 없다.
  // nadir: 바로 아래 지점이 보이는 방향(오른쪽 +, 아래 +, 탄젠트 값). 폰을 눕혀 내려다볼 때만 쓴다.
  const a = rad(-screenAngle), nx = -x / z, ny = y / z;
  const nadir = z > 0.5 ? { x: nx * Math.cos(a) - ny * Math.sin(a), y: nx * Math.sin(a) + ny * Math.cos(a) } : null;
  if (Math.hypot(x, y) < 0.42) return { elev, roll: null, nadir };
  let roll = deg(Math.atan2(-x, y)) + screenAngle;
  roll = ((((roll + 180) % 360) + 360) % 360) - 180;
  return { elev, roll, nadir };
}

// ---------- 장면 구분 ----------
const set = (s) => new Set(s.split(','));
const FOOD_OBJ = set('bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake');
const ITEM_OBJ = set('potted plant,laptop,mouse,remote,keyboard,cell phone,book,clock,vase,scissors,teddy bear,hair drier,toothbrush,handbag,backpack,sports ball');
const ANIMAL_OBJ = set('bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe');
const ROOM_OBJ = set('chair,couch,bed,dining table,toilet,tv,microwave,oven,sink,refrigerator');
const FOOD_LBL = set('plate,guacamole,consomme,hot pot,trifle,ice cream,ice lolly,French loaf,bagel,pretzel,cheeseburger,hotdog,mashed potato,head cabbage,broccoli,cauliflower,zucchini,cucumber,bell pepper,mushroom,Granny Smith,strawberry,orange,lemon,fig,pineapple,banana,pomegranate,carbonara,chocolate sauce,dough,meat loaf,pizza,potpie,burrito,red wine,espresso,cup,eggnog,coffee mug,soup bowl,wok,frying pan,mixing bowl,teapot,coffeepot,beer glass,goblet,tray');
const ARCH_LBL = set('altar,bannister,barbershop,barn,bell cote,boathouse,bookcase,bookshop,castle,church,cinema,cliff dwelling,dome,fountain,greenhouse,grocery store,home theater,library,mobile home,monastery,mosque,obelisk,palace,patio,planetarium,prison,restaurant,shoji,sliding door,stage,steel arch bridge,studio couch,stupa,suspension bridge,theater curtain,tile roof,totem pole,triumphal arch,vault,viaduct,wardrobe,window screen,window shade,china cabinet,four-poster,dining table,desk,entertainment center,fire screen,bakery,confectionery,shoe shop,tobacco shop,toyshop,butcher shop,streetcar,pedestal,beacon,water tower,flagpole');
const NATURE_LBL = set('alp,cliff,coral reef,geyser,lakeside,promontory,sandbar,seashore,valley,volcano,breakwater,pier,dam,rapeseed,hay,worm fence,mountain tent,canoe,dock,yawl,catamaran,schooner,trimaran');

const area = (b) => b.w * b.h;
export const people = (objs) => objs.filter((o) => o.name === 'person' && o.score > 0.45);

export function classify({ objects = [], labels = [], elev = null, vertical = 0 }) {
  if (people(objects).some((p) => p.h >= 0.35 && area(p) > 0.05)) return 'portrait';
  const objSum = (names, min) => objects.filter((o) => names.has(o.name) && area(o) >= min).reduce((s, o) => s + o.score, 0);
  const lblSum = (names) => labels.filter((l) => names.has(l.name)).reduce((s, l) => s + l.score, 0);
  const lookingUp = elev !== null && elev > 15;
  const score = {
    food: lookingUp ? 0 : objSum(FOOD_OBJ, 0.03) + objSum(ITEM_OBJ, 0.12) + objSum(ANIMAL_OBJ, 0.12) + lblSum(FOOD_LBL),
    arch: 0.7 * objSum(ROOM_OBJ, 0.05) + lblSum(ARCH_LBL) + 0.5 * vertical,
    land: lblSum(NATURE_LBL) + 0.15,
  };
  if (elev !== null && elev < -30) score.food += 0.6;
  return Object.keys(score).reduce((a, b) => (score[b] > score[a] ? b : a));
}

// ---------- 간단한 화소 분석 (gray: 밝기 배열) ----------
// 3x3 가중 평균으로 살짝 흐리기
function blur(src, w, h) {
  const out = Float32Array.from(src);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let s = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += src[(y + j) * w + x + i] * (2 - Math.abs(i)) * (2 - Math.abs(j));
    out[y * w + x] = s / 16;
  }
  return out;
}

// 좌우 대칭축. 햇빛 때문에 한쪽만 밝아도 찾도록 밝기가 아니라 윤곽선을 비교한다.
// 줄마다 평균을 빼서 가로줄만 있는 장면을 대칭이라 하지 않게 한다.
export function symmetry(gray, w, h) {
  let g = new Float32Array(gray.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    g[i] = Math.min(60, Math.hypot(gray[i + 1] - gray[i - 1], gray[i + w] - gray[i - w]));
  }
  g = blur(blur(g, w, h), w, h);
  let energy = 0;
  for (let y = 0; y < h; y++) {
    let m = 0;
    for (let x = 0; x < w; x++) m += g[y * w + x];
    m /= w;
    for (let x = 0; x < w; x++) { g[y * w + x] -= m; energy += g[y * w + x] ** 2; }
  }
  const best = { axis: 0.5, score: 0 };
  if (energy / g.length < 8) return best; // 거의 민무늬
  for (let c2 = Math.round(w * 0.7); c2 <= w * 1.3; c2++) {
    // 축 = c2/2, 짝: x ↔ c2-1-x
    let ab = 0, aa = 0, bb = 0;
    const x0 = Math.max(0, c2 - w);
    for (let y = 0; y < h; y++) for (let x = x0; x < c2 / 2; x++) {
      const a = g[y * w + x], b = g[y * w + c2 - 1 - x];
      ab += a * b; aa += a * a; bb += b * b;
    }
    const score = ab / (Math.sqrt(aa * bb) + 1e-6);
    if (score > best.score) { best.axis = c2 / 2 / w; best.score = score; }
  }
  return best;
}

// 세로 모서리가 차지하는 비율(0~1). 건물·실내일수록 크다.
export function verticality(gray, w, h) {
  let strong = 0, vert = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, gx = gray[i + 1] - gray[i - 1], gy = gray[i + w] - gray[i - w];
    if (Math.hypot(gx, gy) < 40) continue;
    strong++;
    if (Math.abs(gx) > 5 * Math.abs(gy)) vert++;
  }
  return strong < 30 ? 0 : clamp((vert / strong - 0.2) * 3, 0, 1);
}

// 유도선: 길·난간·복도처럼 비스듬한 선들이 한 점으로 모이는지 찾는다. 없으면 null.
export function vanishing(gray, w, h) {
  // 계단 현상으로 선 방향이 틀어지지 않게 먼저 살짝 흐린다.
  const g = blur(gray, w, h);
  const es = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    const gx = (g[i + 1] - g[i - 1]) * 2 + g[i + 1 - w] - g[i - 1 - w] + g[i + 1 + w] - g[i - 1 + w];
    const gy = (g[i + w] - g[i - w]) * 2 + g[i + w - 1] - g[i - w - 1] + g[i + w + 1] - g[i - w + 1];
    const m = Math.hypot(gx, gy);
    if (m < 70 || Math.abs(gx) < 0.3 * m || Math.abs(gy) < 0.3 * m) continue; // 가로·세로 선은 제외
    es.push([x, y, gx / m, gy / m]);
  }
  if (es.length < 40) return null;
  let best = null;
  for (let vy = h * 0.2; vy <= h * 0.75; vy += 2) for (let vx = w * 0.12; vx <= w * 0.88; vx += 2) {
    let left = 0, right = 0;
    for (const [x, y, nx, ny] of es) {
      if (y < vy + 3 || Math.abs((vx - x) * nx + (vy - y) * ny) > 1.6) continue;
      if (x < vx) left++; else right++;
    }
    const n = Math.min(left, right) * 2; // 양쪽에서 함께 모여야 한다
    if (!best || n > best.n) best = { x: vx / w, y: vy / h, n };
  }
  best.share = best.n / es.length;
  return best.share > 0.2 && best.n >= 30 ? best : null;
}

// ---------- 구도 안내 ----------
// 안내는 글이 아니라 "지금(now, 노란색)"을 "자리(goal, 흰색)"에 겹치는 그림이다.
//   frame: 피사체 틀 {x,y,w,h}   line: 가로선 높이(+기울기)   axis: 세로 중심축
//   lead: 유도선이 모이는 점 {x,y}
//   pillars: 기둥선(폰을 세우면 똑바로 선다)   dot: 바로 아래 지점(폰을 눕히면 가운데로 온다)
const union = (bs) => {
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};
const THIRDS = [1 / 3, 2 / 3], SPOTS = [1 / 3, 0.5, 2 / 3];
// 가장 가까운 자리. 직전에 고른 자리를 우대해 목표가 왔다 갔다 하지 않게 한다.
const pick = (v, list, before) => {
  const cost = (a) => Math.abs(a - v) - (Math.abs(a - before) < 0.01 ? 0.1 : 0);
  return list.reduce((a, b) => (cost(b) < cost(a) ? b : a));
};
const FIT = '노란 틀을 흰 틀에 겹치세요', LINE = '노란 선을 흰 선에 겹치세요';

/** 반환: guides(그릴 것들), tip(지금 할 일 하나: {id, guide, text}), ok, memo(다음 호출에 넘길 값) */
export function coach({ scene, objects = [], pose = null, elev = null, roll = null, nadir = null, sym = null, lead = null, vfov = 60, skyDetail = 0, selfie = false, zoom = 1, zoomMin = 1, zoomMax = 1, plan = null, prev = null, memo = {} }) {
  const tips = [], guides = {}, next = {};
  const want = plan ?? {}; // 도감에서 고른 구도
  let note = '', focus = null; // focus: 밝기를 잴 자리(얼굴·음식)
  const over = (id, err, tol) => Math.abs(err) > (prev === id ? tol * 0.6 : tol);
  // zoom을 주면 그 배율을 한 번에 적용하는 버튼이 뜬다.
  const add = (id, guide, text, zoom) => { tips.push({ id, guide, text, zoom }); };
  // 높이각 a인 가로선이 지금 화면 어디에 보이는지 (0=위, 1=아래)
  const lineY = (a) => clamp(0.5 + Math.tan(rad(clamp(elev - a, -70, 70))) / (2 * Math.tan(rad(vfov / 2))), 0.04, 0.96);

  const level = (tol) => {
    if (roll === null || !over('level', roll, tol)) return;
    guides.line ??= { now: 0.5, goal: 0.5 };
    add('level', 'line', LINE);
  };
  const fit = (now, goal, tolX, tolY, tolSize = 0.12, walk = false) => {
    guides.frame = { now, goal };
    const k = Math.log(goal.h / now.h), dx = goal.x + goal.w / 2 - now.x - now.w / 2, dy = goal.y + goal.h / 2 - now.y - now.h / 2;
    const size = () => {
      if (!over('size', k, tolSize)) return;
      const z = Math.round(clamp(zoom * Math.exp(k), zoomMin, zoomMax) * 10) / 10;
      // 배율만으로 거의 맞출 수 있으면 줌을, 아니면 걸음을 권한다.
      if (!walk && Math.abs(Math.log(z / zoom)) > 0.08 && Math.abs(Math.log(zoom * Math.exp(k) / z)) < tolSize) add('size', 'frame', k > 0 ? '줌인해서 크기를 맞추세요' : '줌아웃해서 크기를 맞추세요', z);
      else add('size', 'frame', k > 0 ? '흰 틀에 꽉 차게 다가가세요' : '흰 틀에 들어오게 물러나세요');
    };
    const move = () => { if (over('move', dx, tolX) || over('move', dy, tolY)) add('move', 'frame', FIT); };
    // 크기 먼저, 위치 다음. 단, 줌인하면 피사체가 화면 밖으로 밀려날 때는 위치부터.
    const reach = Math.max(0.5 - now.x, now.x + now.w - 0.5, 0.5 - now.y, now.y + now.h - 0.5);
    if (k > 0 && reach * Math.exp(k) > 0.52) { move(); size(); } else { size(); move(); }
  };
  const at = (b, cx, cy, k = 1) => ({ x: cx - (b.w * k) / 2, y: cy - (b.h * k) / 2, w: b.w * k, h: b.h * k });

  // 유도선이 모이는 점을 가운데나 3분할선에 둔다.
  const leading = () => {
    if (!lead) { if (want.lead) add('find', null, '길이나 벽이 한 점으로 모이는 쪽을 비추세요'); return; }
    const x = (next.lead = want.x ?? pick(lead.x, SPOTS, memo.lead));
    guides.lead = { now: { x: lead.x, y: lead.y }, goal: { x, y: lead.y } };
    note = '유도선';
    if (over('lead', x - lead.x, 0.05)) add('lead', 'lead', '노란 점을 흰 선에 맞추세요');
  };
  const spot = (x) => (Math.abs(x - 0.5) < 0.01 ? '중앙 구도' : '3분할 구도');

  ({ portrait, food, arch, land })[scene]();
  if (plan) note = plan.name;
  return { guides, note, focus, tip: tips[0] || null, tips, ok: tips.length === 0, memo: next };

  function portrait() {
    const ps = people(objects);
    if (!ps.length && !pose) return add('find', null, '인물을 화면에 담아 주세요');
    const big = ps.length ? Math.max(...ps.map(area)) : 0;
    const group = ps.filter((p) => area(p) > big * 0.3);
    if (want.people && group.length < (want.people === 'tri' ? 3 : 2)) return add('find', null, `${want.people === 'tri' ? '세' : '두'} 명 이상을 화면에 담아 주세요`);

    if (group.length > 1 || !pose) {
      level(2.5);
      const b = union(group), cx = b.x + b.w / 2;
      const k = b.w > 0.94 ? 0.85 : 1, h = b.h * k;
      const x = (next.x = want.x ?? (group.length > 1 || k < 1 ? 0.5 : pick(cx, SPOTS, memo.x)));
      const first = group.find((p) => area(p) === big);
      focus = { x: first.x + first.w * 0.3, y: first.y, w: first.w * 0.4, h: first.h * 0.18 };
      let y = b.y + b.h / 2;
      if (b.y < 0.035) y = 0.08 + h / 2; else if (b.y > 0.36) y = 0.27 + h / 2;
      fit(b, at(b, x, y, k), 0.08, 0.05);
      if (group.length > 1) heads(group, b);
      return;
    }

    const mid = (i, j) => ({ x: (pose[i].x + pose[j].x) / 2, y: (pose[i].y + pose[j].y) / 2, v: Math.max(pose[i].v, pose[j].v) });
    const seen = (p) => p.v > 0.5 && p.y > 0 && p.y < 0.98;
    const eye = mid(2, 5), ear = mid(7, 8), mouth = mid(9, 10), shoulder = mid(11, 12), hip = mid(23, 24), knee = mid(25, 26), ankle = mid(27, 28);
    const foot = Math.max(pose[29].y, pose[30].y, pose[31].y, pose[32].y);
    const face = Math.max(0.005, Math.abs(mouth.y - eye.y)); // 눈~입 거리
    const top = eye.y - 1.7 * face;
    // 무릎까지 보이는데 발목만 잘렸으면 전신으로 보고 틀을 화면 안으로 줄여 준다.
    const whole = seen(ankle) || (seen(knee) && knee.y < 0.93);
    const full = whole && !want.headH, half = !full && (whole || seen(hip));
    focus = { x: eye.x - face, y: eye.y - face * 0.8, w: face * 2, h: face * 2.4 };
    if (want.tall && !whole) add('size', null, '발끝까지 보이게 물러나세요', zoom > 1.05 ? Math.max(zoomMin, 1) : undefined);
    note = full ? '전신' : half ? '상반신' : '얼굴';

    // 카메라 높이: 기둥선이 벌어지거나 모이면 폰이 기울어진 것이다.
    // 셀카는 눈보다 살짝 위에서 내려다보는 각도가 자연스럽다.
    if (selfie && !full && elev !== null) {
      if (over('angle', elev + 15, 22)) {
        guides.line = { now: lineY(-15), goal: 0.5 };
        add('angle', 'line', elev > -15 ? '폰을 눈보다 살짝 위로 들어 두 선을 겹치세요' : '폰을 조금 내려 두 선을 겹치세요');
      }
    } else if (elev !== null && (full ? over('height', Math.min(0, elev), 8) : over('height', elev, 18))) {
      guides.pillars = true;
      add('height', 'pillars', full ? '폰을 허리 높이로 낮춰 선을 세우세요' : `폰을 눈높이로 ${elev > 0 ? '올려' : '낮춰'} 선을 세우세요`);
    }
    level(2.5);

    // 바라보는 쪽을 비운다: 코가 두 귀 가운데에서 벗어난 정도
    const gaze = (pose[0].x - ear.x) / (2 * face);
    const bx = full || half ? (shoulder.x + hip.x) / 2 : eye.x;
    let x = full || half ? pick(bx, SPOTS, memo.x) : 0.5;
    if (Math.abs(gaze) > (memo.gaze ? 0.3 : 0.45)) { x = gaze > 0 ? 1 / 3 : 2 / 3; next.gaze = true; note += ' · 시선 쪽 여백'; }
    else note += ` · ${spot(x)}`;
    if (want.x) x = want.x;
    next.x = x;

    if (full) {
      const tall = foot - top, xs = pose.map((p) => p.x);
      const now = { x: Math.min(...xs) - 0.02, y: top, w: 0, h: tall };
      now.w = Math.max(...xs) + 0.02 - now.x;
      // 여행 사진처럼 배경을 살릴 수 있게, 아주 작을 때만 다가가라고 한다.
      const k = want.tall ? Math.min(want.tall / tall, 0.96 / now.w) : tall < 0.38 ? 0.5 / tall : tall > 0.92 ? 0.85 / tall : now.w > 1 ? 0.94 / now.w : 1;
      const h = tall * k, w = now.w * k, off = (now.x + now.w / 2 - bx) * k;
      // 팔이나 몸이 화면 밖으로 잘리지 않는 자리까지만 옮긴다.
      const cx = w > 0.96 ? 0.5 : clamp(x + off, 0.02 + w / 2, 0.98 - w / 2);
      // 발을 사진 아래쪽에 가깝게 두면 다리가 길어 보인다.
      return fit(now, at(now, cx, Math.max(h / 2 + 0.04, 0.94 - h / 2), k), 0.07, 0.07);
    }
    // 넓은 렌즈를 얼굴 가까이 대면 코와 얼굴이 부풀어 보인다. 줌을 쓰고 그만큼 물러나게 한다.
    if (!selfie && zoom < 1.4 && zoomMax >= 2 && face > (prev === 'close' ? 0.085 : 0.1)) add('close', 'frame', '얼굴이 부풀어 보여요. 2배 줌 후 물러나세요', 2);
    // 상반신·얼굴은 머리와 어깨를 틀로 삼는다.
    const wide = Math.max(Math.abs(pose[11].x - pose[12].x), face * 3), h = Math.max(shoulder.y - top, face * 3);
    const now = { x: eye.x - wide / 2, y: top, w: wide, h };
    // 눈은 위쪽 3분할선에 둔다.
    const goal = { ...now, x: now.x + x - bx, y: Math.max(0.03, top + 1 / 3 - eye.y) };
    // 무릎에서 딱 잘리면 어색하다. 조금 다가가 허벅지에서 자른다.
    if (want.headH) {
      const k = want.headH / h;
      Object.assign(goal, { x: x - (wide * k) / 2, y: Math.max(0.03, 1 / 3 - (eye.y - top) * k), w: wide * k, h: h * k });
      return fit(now, goal, 0.07, 0.07, 0.14, zoom >= 1.4 && k < 1);
    }
    if (half && knee.v > 0.5 && knee.y > 0.92 && knee.y < (prev === 'size' ? 1.06 : 1.02)) {
      const k = 1.2, ex = goal.x + wide / 2, ey = goal.y + eye.y - top;
      Object.assign(goal, { x: ex - (wide * k) / 2, y: ey - (eye.y - top) * k, w: wide * k, h: h * k });
    }
    // 머리와 어깨가 화면에 다 안 들어오면 줄인다. 줌을 풀면 다시 왜곡되므로 걸음으로 맞춘다.
    const huge = h > (prev === 'size' ? 0.72 : 0.82) || wide > 1.05;
    if (huge) {
      const k = Math.min(0.68 / h, 0.9 / wide);
      Object.assign(goal, { x: 0.5 - (wide * k) / 2, y: 1 / 3 - (eye.y - top) * k, w: wide * k, h: h * k });
    }
    fit(now, goal, 0.07, 0.07, 0.12, huge);
  }

  // 여럿: 머리를 이은 선. 셋 이상이면 삼각형, 도감에서 고르면 그 모양이 될 때까지 안내한다.
  function heads(group, b) {
    const hs = group.map((p) => ({ x: p.x + p.w / 2, y: p.y })).sort((a, c) => a.x - c.x);
    const mode = want.people ?? (hs.length >= 3 ? 'tri' : null);
    if (!mode) return;
    if (mode === 'row') {
      const ys = hs.map((p) => p.y), mean = ys.reduce((a, c) => a + c, 0) / ys.length;
      guides.heads = { now: hs, goal: [{ x: hs[0].x, y: mean }, { x: hs.at(-1).x, y: mean }] };
      if (over('heads', Math.max(...ys) - Math.min(...ys), 0.09)) add('heads', 'heads', '머리 높이를 비슷하게 맞추게 하세요');
      return;
    }
    const mids = hs.slice(1, -1), peak = mids.reduce((a, c) => (c.y < a.y ? c : a)), sides = [hs[0], hs.at(-1)];
    const low = Math.min(sides[0].y, sides[1].y), rise = Math.max(0.05, b.w * 0.12);
    const apex = { x: b.x + b.w / 2, y: Math.max(0.03, Math.min(peak.y, low - rise)) };
    guides.heads = { now: [sides[0], peak, sides[1]], goal: [{ x: b.x, y: Math.min(1, b.y + b.h) }, apex, { x: b.x + b.w, y: Math.min(1, b.y + b.h) }] };
    note = '삼각 구도';
    const formed = low - peak.y > (prev === 'heads' ? rise : rise * 0.7);
    // 자동일 때는 권하기만 하고, 도감에서 고른 경우에만 맞을 때까지 안내한다.
    if (!formed && want.people) add('heads', 'heads', '가운데 사람은 서고 양옆은 낮추게 하세요');
    else if (!formed) note = '가운데를 높게 하면 삼각 구도';
  }

  function food() {
    const animals = objects.filter((o) => ANIMAL_OBJ.has(o.name) && area(o) > 0.04);
    const items = objects.filter((o) => (FOOD_OBJ.has(o.name) || ITEM_OBJ.has(o.name)) && area(o) > 0.015);
    const list = animals.length ? animals : items;
    const big = list.length ? Math.max(...list.map(area)) : 0;
    const main = list.filter((o) => area(o) > big * 0.35);
    const isTall = main.some((o) => ['bottle', 'wine glass', 'cup', 'cake', 'vase', 'potted plant', 'sandwich'].includes(o.name));
    const flat = elev !== null && elev < (memo.flat ? -56 : -62) && (!want.angle || want.angle === 'flat');
    next.flat = flat;

    if (elev !== null) {
      if (animals.length) {
        if (elev < (prev === 'angle' ? -18 : -28)) { guides.pillars = true; add('angle', 'pillars', '동물 눈높이로 낮춰 선을 세우세요'); }
      } else if (flat) {
        if (nadir) {
          guides.dot = nadir;
          if (over('flat', Math.hypot(nadir.x, nadir.y), 0.13)) add('flat', 'dot', '노란 점을 흰 원에 넣으세요');
        }
      } else {
        const [goal, tol] = { flat: [-88, 1], oblique: [-45, 15], side: [-5, 10] }[want.angle] ?? (isTall ? [-22, 27] : [-45, 20]);
        if (over('angle', elev - goal, tol)) { guides.line = { now: lineY(goal), goal: 0.5 }; add('angle', 'line', goal === -88 ? '폰을 접시 위로 들어 바닥을 보게 눕히세요' : elev > goal ? '폰을 들고 내려다보며 두 선을 겹치세요' : want.angle === 'side' ? '폰을 음식 높이로 낮춰 두 선을 겹치세요' : LINE); }
      }
    }
    if (!flat) level(3);
    if (!main.length) { if (plan) add('find', null, '음식이나 소품을 화면에 담아 주세요'); return; }
    const b = union(main), size = Math.max(b.w, b.h), cx = b.x + b.w / 2;
    const cut = [b.x < 0.01, b.y < 0.01, b.x + b.w > 0.99, b.y + b.h > 0.99].filter(Boolean).length;
    note = flat ? '바로 위에서' : '비스듬히 내려다보기';
    // 화면을 가득 채운 접사는 그대로 좋은 구도로 본다.
    focus = b;
    const k = want.size ? want.size / size : size < 0.42 ? 0.6 / size : cut === 3 && !animals.length ? 0.85 : 1;
    const x = (next.x = want.x ?? (size * k < 0.55 && !flat ? pick(cx, SPOTS, memo.x) : 0.5));
    fit(b, at(b, Math.min(x, Math.max(0.5, 0.99 - (b.w * k) / 2)), 0.5, k), 0.07, 0.09, 0.2);
  }

  function arch() {
    if (roll !== null || elev !== null) guides.pillars = true;
    if (elev !== null && elev > 25) add('upright', 'pillars', '뒤로 물러나 선을 똑바로 세우세요');
    else if ((elev !== null && over('upright', elev, 4)) || (roll !== null && over('upright', roll, 1.2))) add('upright', 'pillars', '노란 선을 흰 선에 맞춰 세우세요');
    if (!want.lead && sym && sym.score > (memo.sym ? 0.36 : 0.42)) {
      next.sym = true; note = '좌우 대칭';
      guides.axis = { now: sym.axis, goal: 0.5 };
      if (over('axis', sym.axis - 0.5, 0.025)) add('axis', 'axis', '노란 축을 가운데 흰 선에 맞추세요');
    } else if (want.sym) add('find', null, '건물 정면 한가운데로 가세요');
    else leading();
  }

  function land() {
    // 배경 속 인물이 있으면 인물 자리를 먼저 맞춘다.
    const subj = !plan && [...people(objects), ...objects.filter((o) => ANIMAL_OBJ.has(o.name) || o.name === 'boat')]
      .filter((o) => area(o) > 0.004).sort((a, b) => area(b) - area(a))[0];
    if (subj) {
      const x = (next.x = pick(subj.x + subj.w / 2, THIRDS, memo.x));
      const now = { x: subj.x, y: subj.y, w: subj.w, h: subj.h };
      note = '3분할 구도';
      // 배경 속 인물이 너무 작으면 알아볼 만큼 키운다.
      const k = subj.name === 'person' && subj.h < (prev === 'size' ? 0.24 : 0.2) ? Math.min(0.28 / subj.h, 3) : 1;
      fit(now, at(now, x, subj.y + subj.h / 2, k), 0.06, 1);
    }
    // 지평선은 렌즈 각도로 계산한다. 하늘이 밋밋하면 땅을, 볼거리가 있으면 하늘을 더 담는다.
    if (elev !== null && Math.abs(elev) < 28) {
      const now = lineY(0);
      const goal = want.line ? want.line : memo.line && Math.abs(now - memo.line) < 0.3 ? memo.line
        : now > 0.42 && now < 0.58 ? (skyDetail > 0.5 ? 2 / 3 : 1 / 3) : pick(now, THIRDS);
      next.line = goal;
      guides.line = { now, goal };
      if (over('line', goal - now, want.line === 0.5 ? 0.035 : 0.06) || (roll !== null && over('line', roll, 1.5))) add('line', 'line', LINE);
    } else level(1.5);
    if (!subj) leading();
    note ||= guides.line ? '3분할 구도' : '';
  }
}

// ---------- 밝기 추천 ----------
// 돌려주는 값은 맞춰야 할 밝기(0=그대로, +면 밝게)이고, 지금 값과 비슷하면 null.
// 피부색은 사람마다 달라서 얼굴이 어둡다는 이유만으로는 권하지 않고, 아주 어둡거나 역광일 때만 권한다.
export function exposure({ scene, spot = null, around = 128, whole = 128, ev = 0, builtin = false }) {
  const loose = ev && !builtin ? 15 : 0; // 이미 적용했다면 기준선 근처에서 껐다 켰다 하지 않게
  let to = null, from = spot ?? whole;
  if (scene === 'portrait') {
    if (spot === null) return null;
    if (spot < 50 + loose || (spot < 85 + loose && around - spot > 50)) to = 105;
    else if (spot > 222 - loose) to = 185;
  } else if (scene === 'food') {
    if (from < 80 + loose) to = 120; else if (from > 215 - loose) to = 180;
  } else {
    from = whole; // 노을과 야경의 어두움은 살린다
    if (from < 32 + loose) to = 60; else if (from > 210 - loose) to = 175;
  }
  if (to === null && builtin) return null;
  const step = to === null ? 0 : 2.2 * Math.log2(to / Math.max(8, from));
  const goal = Math.round(clamp((builtin ? ev : 0) + step, -1.5, 1.5) * 10) / 10;
  return Math.abs(goal - ev) >= 0.4 ? goal : null;
}
export const evGain = (ev) => 2 ** (ev / 2.2); // 화소값에 곱할 배수
