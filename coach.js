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
// 좌우 대칭축. 줄마다 평균을 빼서 하늘·바닥 밝기 차이만으로 대칭이라 하지 않게 한다.
export function symmetry(gray, w, h) {
  const g = new Float32Array(gray.length);
  let energy = 0;
  for (let y = 0; y < h; y++) {
    let m = 0;
    for (let x = 0; x < w; x++) m += gray[y * w + x];
    m /= w;
    for (let x = 0; x < w; x++) { const v = gray[y * w + x] - m; g[y * w + x] = v; energy += v * v; }
  }
  const best = { axis: 0.5, score: 0 };
  if (energy / g.length < 60) return best; // 거의 민무늬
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

// ---------- 구도 안내 ----------
// 안내는 글이 아니라 "지금(now, 노란색)"을 "자리(goal, 흰색)"에 겹치는 그림이다.
//   frame: 피사체 틀 {x,y,w,h}   line: 가로선 높이(+기울기)   axis: 세로 중심축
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
export function coach({ scene, objects = [], pose = null, elev = null, roll = null, nadir = null, sym = null, vfov = 60, skyDetail = 0, prev = null, memo = {} }) {
  const tips = [], guides = {}, next = {};
  let note = '';
  const over = (id, err, tol) => Math.abs(err) > (prev === id ? tol * 0.6 : tol);
  const add = (id, guide, text) => { tips.push({ id, guide, text }); };
  // 높이각 a인 가로선이 지금 화면 어디에 보이는지 (0=위, 1=아래)
  const lineY = (a) => clamp(0.5 + Math.tan(rad(clamp(elev - a, -70, 70))) / (2 * Math.tan(rad(vfov / 2))), 0.04, 0.96);

  const level = (tol) => {
    if (roll === null || !over('level', roll, tol)) return;
    guides.line ??= { now: 0.5, goal: 0.5 };
    add('level', 'line', LINE);
  };
  const fit = (now, goal, tolX, tolY, tolSize = 0.12) => {
    guides.frame = { now, goal };
    const k = Math.log(goal.h / now.h), dx = goal.x + goal.w / 2 - now.x - now.w / 2, dy = goal.y + goal.h / 2 - now.y - now.h / 2;
    if (over('size', k, tolSize)) add('size', 'frame', k > 0 ? '흰 틀에 꽉 차게 다가가세요' : '흰 틀에 들어오게 물러나세요');
    if (over('move', dx, tolX) || over('move', dy, tolY)) add('move', 'frame', FIT);
  };
  const at = (b, cx, cy, k = 1) => ({ x: cx - (b.w * k) / 2, y: cy - (b.h * k) / 2, w: b.w * k, h: b.h * k });

  ({ portrait, food, arch, land })[scene]();
  return { guides, note, tip: tips[0] || null, tips, ok: tips.length === 0, memo: next };

  function portrait() {
    const ps = people(objects);
    if (!ps.length && !pose) return add('find', null, '인물을 화면에 담아 주세요');
    const big = ps.length ? Math.max(...ps.map(area)) : 0;
    const group = ps.filter((p) => area(p) > big * 0.3);

    if (group.length > 1 || !pose) {
      level(2.5);
      const b = union(group), cx = b.x + b.w / 2;
      const k = b.w > 0.94 ? 0.85 : 1, h = b.h * k;
      const x = (next.x = group.length > 1 || k < 1 ? 0.5 : pick(cx, SPOTS, memo.x));
      let y = b.y + b.h / 2;
      if (b.y < 0.035) y = 0.08 + h / 2; else if (b.y > 0.36) y = 0.27 + h / 2;
      return fit(b, at(b, x, y, k), 0.08, 0.05);
    }

    const mid = (i, j) => ({ x: (pose[i].x + pose[j].x) / 2, y: (pose[i].y + pose[j].y) / 2, v: Math.max(pose[i].v, pose[j].v) });
    const seen = (p) => p.v > 0.5 && p.y > 0 && p.y < 0.98;
    const eye = mid(2, 5), ear = mid(7, 8), mouth = mid(9, 10), shoulder = mid(11, 12), hip = mid(23, 24), knee = mid(25, 26), ankle = mid(27, 28);
    const foot = Math.max(pose[29].y, pose[30].y, pose[31].y, pose[32].y);
    const face = Math.max(0.005, Math.abs(mouth.y - eye.y)); // 눈~입 거리
    const top = eye.y - 1.7 * face;
    // 무릎까지 보이는데 발목만 잘렸으면 전신으로 보고 틀을 화면 안으로 줄여 준다.
    const full = seen(ankle) || (seen(knee) && knee.y < 0.93), half = !full && seen(hip);
    note = full ? '전신' : half ? '상반신' : '얼굴';

    // 카메라 높이: 기둥선이 벌어지거나 모이면 폰이 기울어진 것이다.
    if (elev !== null && (full ? over('height', Math.min(0, elev), 12) : over('height', elev, 18))) {
      guides.pillars = true;
      add('height', 'pillars', full ? '폰을 허리 높이로 낮춰 선을 세우세요' : `폰을 눈높이로 ${elev > 0 ? '올려' : '낮춰'} 선을 세우세요`);
    }
    level(2.5);

    // 바라보는 쪽을 비운다: 코가 두 귀 가운데에서 벗어난 정도
    const gaze = (pose[0].x - ear.x) / (2 * face);
    const bx = full || half ? (shoulder.x + hip.x) / 2 : eye.x;
    let x = full || half ? pick(bx, SPOTS, memo.x) : 0.5;
    if (Math.abs(gaze) > (memo.gaze ? 0.3 : 0.45)) { x = gaze > 0 ? 1 / 3 : 2 / 3; next.gaze = true; note += ' · 시선 쪽 여백'; }
    next.x = x;

    if (full) {
      const tall = foot - top, xs = pose.map((p) => p.x);
      const now = { x: Math.min(...xs) - 0.02, y: top, w: 0, h: tall };
      now.w = Math.max(...xs) + 0.02 - now.x;
      const k = tall < 0.48 ? 0.6 / tall : tall > 0.92 ? 0.85 / tall : now.w > 1 ? 0.94 / now.w : 1;
      const h = tall * k, w = now.w * k, off = (now.x + now.w / 2 - bx) * k;
      // 팔이나 몸이 화면 밖으로 잘리지 않는 자리까지만 옮긴다.
      const cx = w > 0.96 ? 0.5 : clamp(x + off, 0.02 + w / 2, 0.98 - w / 2);
      return fit(now, at(now, cx, clamp(0.54, h / 2 + 0.04, 0.96 - h / 2), k), 0.07, 0.07);
    }
    // 상반신·얼굴은 머리와 어깨를 틀로 삼는다.
    const wide = Math.max(Math.abs(pose[11].x - pose[12].x), face * 3), h = Math.max(shoulder.y - top, face * 3);
    const now = { x: eye.x - wide / 2, y: top, w: wide, h };
    const goal = { ...now, x: now.x + x - bx, y: Math.max(0.03, top + (half ? 0.3 : 0.38) - eye.y) };
    fit(now, goal, 0.07, 0.07);
  }

  function food() {
    const animals = objects.filter((o) => ANIMAL_OBJ.has(o.name) && area(o) > 0.04);
    const items = objects.filter((o) => (FOOD_OBJ.has(o.name) || ITEM_OBJ.has(o.name)) && area(o) > 0.015);
    const list = animals.length ? animals : items;
    const big = list.length ? Math.max(...list.map(area)) : 0;
    const main = list.filter((o) => area(o) > big * 0.35);
    const isTall = main.some((o) => ['bottle', 'wine glass', 'cup', 'cake', 'vase', 'potted plant', 'sandwich'].includes(o.name));
    const flat = elev !== null && elev < (memo.flat ? -56 : -62);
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
        const goal = isTall ? -22 : -45;
        if (over('angle', elev - goal, isTall ? 27 : 20)) { guides.line = { now: lineY(goal), goal: 0.5 }; add('angle', 'line', elev > goal ? '폰을 들고 내려다보며 두 선을 겹치세요' : LINE); }
      }
    }
    if (!flat) level(3);
    if (!main.length) return;
    const b = union(main), size = Math.max(b.w, b.h), cx = b.x + b.w / 2;
    const cut = [b.x < 0.01, b.y < 0.01, b.x + b.w > 0.99, b.y + b.h > 0.99].filter(Boolean).length;
    // 화면을 가득 채운 접사는 그대로 좋은 구도로 본다.
    const k = size < 0.42 ? 0.6 / size : cut === 3 && !animals.length ? 0.85 : 1;
    const x = (next.x = size * k < 0.55 && !flat ? pick(cx, SPOTS, memo.x) : 0.5);
    fit(b, at(b, x, flat ? 0.5 : 0.54, k), 0.07, 0.09, 0.2);
  }

  function arch() {
    if (roll !== null || elev !== null) guides.pillars = true;
    if (elev !== null && elev > 25) add('upright', 'pillars', '뒤로 물러나 선을 똑바로 세우세요');
    else if ((elev !== null && over('upright', elev, 4)) || (roll !== null && over('upright', roll, 1.2))) add('upright', 'pillars', '노란 선을 흰 선에 맞춰 세우세요');
    if (sym && sym.score > (memo.sym ? 0.45 : 0.55)) {
      next.sym = true; note = '좌우 대칭';
      guides.axis = { now: sym.axis, goal: 0.5 };
      if (over('axis', sym.axis - 0.5, 0.025)) add('axis', 'axis', '노란 축을 가운데 흰 선에 맞추세요');
    }
  }

  function land() {
    // 지평선은 렌즈 각도로 계산한다. 하늘이 밋밋하면 땅을, 볼거리가 있으면 하늘을 더 담는다.
    if (elev !== null && Math.abs(elev) < 28) {
      const now = lineY(0);
      const goal = memo.line && Math.abs(now - memo.line) < 0.3 ? memo.line
        : now > 0.42 && now < 0.58 ? (skyDetail > 0.5 ? 2 / 3 : 1 / 3) : pick(now, THIRDS);
      next.line = goal;
      guides.line = { now, goal };
      if (over('line', goal - now, 0.06) || (roll !== null && over('line', roll, 1.5))) add('line', 'line', LINE);
    } else level(1.5);
    const subj = [...people(objects), ...objects.filter((o) => ANIMAL_OBJ.has(o.name) || o.name === 'boat')]
      .filter((o) => area(o) > 0.004).sort((a, b) => area(b) - area(a))[0];
    if (subj) {
      const x = (next.x = pick(subj.x + subj.w / 2, THIRDS, memo.x));
      const now = { x: subj.x, y: subj.y, w: subj.w, h: subj.h };
      fit(now, at(now, x, subj.y + subj.h / 2), 0.06, 1);
    }
  }
}
