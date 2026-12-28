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
  if (Math.hypot(x, y) < 0.42) return { elev, roll: null };
  let roll = deg(Math.atan2(-x, y)) + screenAngle;
  roll = ((((roll + 180) % 360) + 360) % 360) - 180;
  return { elev, roll };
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
const union = (bs) => {
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};
const nearest = (v, list) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const THIRDS = [1 / 3, 2 / 3], SPOTS = [1 / 3, 0.5, 2 / 3];

/** 급한 순서의 안내(tips)와 화면 표시용 점(subject→target)을 돌려준다.
 *  prev: 직전 안내 id. 같은 안내는 더 정확히 맞아야 사라져서 문구가 깜빡이지 않는다. */
export function coach({ scene, objects = [], pose = null, elev = null, roll = null, sym = null, vfov = 60, skyDetail = 0, prev = null }) {
  const tips = [];
  const out = { subject: null, target: null, horizon: null, horizonTarget: null };
  const over = (id, err, tol) => Math.abs(err) > (prev === id ? tol * 0.6 : tol);
  const add = (id, text, dir) => { tips.push({ id, text, dir }); };

  const levelTip = (tol) => {
    if (roll === null || !over('level', roll, tol)) return;
    const n = Math.max(1, Math.round(Math.abs(roll)));
    add('level', `폰을 ${roll > 0 ? '왼쪽' : '오른쪽'}으로 ${n}° 기울이세요`, roll > 0 ? 'ccw' : 'cw');
  };
  // 피사체가 목표 쪽으로 가려면 폰은 반대로 움직인다.
  const place = (subject, target, tolX, tolY) => {
    out.subject = subject; out.target = target;
    const dx = target.x - subject.x, dy = target.y - subject.y;
    const X = () => { if (over('panx', dx, tolX)) add('panx', `폰을 ${dx > 0 ? '왼쪽' : '오른쪽'}으로 향하세요`, dx > 0 ? 'left' : 'right'); };
    const Y = () => { if (tolY && over('pany', dy, tolY)) add('pany', `폰을 살짝 ${dy > 0 ? '위' : '아래'}로 향하세요`, dy > 0 ? 'up' : 'down'); };
    if (Math.abs(dx) >= Math.abs(dy)) { X(); Y(); } else { Y(); X(); }
  };

  ({ portrait, food, arch, land })[scene]();
  return { ...out, tip: tips[0] || null, tips, ok: tips.length === 0 };

  function portrait() {
    const ps = people(objects);
    if (!ps.length && !pose) return add('find', '인물을 화면에 담아 주세요', null);
    const big = ps.length ? Math.max(...ps.map(area)) : 0;
    const group = ps.filter((p) => area(p) > big * 0.3);

    if (group.length > 1 || !pose) {
      const b = union(group), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      if (b.w > 0.94) add('back', '한 걸음 뒤로 가서 모두 담으세요', 'back');
      if (b.y < (prev === 'headroom' ? 0.035 : 0.015)) add('headroom', '머리 위 공간이 필요해요. 폰을 살짝 위로 향하세요', 'up');
      levelTip(2.5);
      place({ x: cx, y: cy }, { x: group.length > 1 ? 0.5 : nearest(cx, SPOTS), y: cy }, 0.08, 0);
      if (b.y > 0.36) add('pany', '머리 위가 너무 비었어요. 폰을 살짝 아래로 향하세요', 'down');
      return;
    }

    const mid = (i, j) => ({ x: (pose[i].x + pose[j].x) / 2, y: (pose[i].y + pose[j].y) / 2, v: Math.max(pose[i].v, pose[j].v) });
    const seen = (p) => p.v > 0.5 && p.y > 0 && p.y < 0.98;
    const eye = mid(2, 5), ear = mid(7, 8), mouth = mid(9, 10), shoulder = mid(11, 12), hip = mid(23, 24), knee = mid(25, 26), ankle = mid(27, 28);
    const foot = Math.max(pose[29].y, pose[30].y, pose[31].y, pose[32].y);
    const face = Math.max(0.005, Math.abs(mouth.y - eye.y)); // 눈~입 거리
    const top = eye.y - 1.7 * face;
    const full = seen(ankle), half = !full && seen(hip);
    out.note = full ? '전신' : half ? '상반신' : '얼굴';

    // 1) 잘림
    if (full && foot > (prev === 'feet' ? 0.965 : 0.985)) {
      if (top < 0.05) add('back', '몸이 꽉 찼어요. 한 걸음 뒤로 가세요', 'back');
      else add('feet', '발끝이 잘려요. 폰을 살짝 아래로 향하세요', 'down');
    } else if (!full && seen(knee) && knee.y < 0.93) add('feet', '발목에서 잘려요. 한 걸음 뒤로 가세요', 'back');
    if ((full || half) && top < (prev === 'headroom' ? 0.03 : 0.01)) {
      if (full && foot > 0.93) add('back', '몸이 꽉 찼어요. 한 걸음 뒤로 가세요', 'back');
      else add('headroom', '머리 위 공간이 필요해요. 폰을 살짝 위로 향하세요', 'up');
    }
    // 2) 카메라 높이
    if (elev !== null) {
      if (full && over('height', Math.min(0, elev), 12)) add('height', '다리가 짧아 보여요. 폰을 허리 높이로 낮추고 세우세요', 'lower');
      else if (!full && over('height', elev, 18)) {
        if (elev > 0) add('height', '올려다보고 있어요. 폰을 눈높이로 올리세요', 'raise');
        else add('height', '내려다보고 있어요. 폰을 눈높이로 낮추세요', 'lower');
      }
    }
    // 3) 수평
    levelTip(2.5);
    // 4) 크기와 위치
    const tall = foot - top;
    if (full && tall < (prev === 'closer' ? 0.5 : 0.42)) add('closer', '인물이 작아요. 두 걸음 다가가세요', 'forward');
    // 고개 돌림: 코가 두 귀 가운데에서 벗어난 정도. 바라보는 쪽을 비운다.
    const gaze = (pose[0].x - ear.x) / (2 * face);
    const body = full || half ? { x: (shoulder.x + hip.x) / 2 } : eye;
    let x = full || half ? nearest(body.x, SPOTS) : 0.5;
    if (Math.abs(gaze) > 0.45) { x = gaze > 0 ? 1 / 3 : 2 / 3; out.note += ' · 시선 쪽 여백'; }
    // 팔이나 몸이 화면 밖으로 잘릴 만큼은 옮기지 않는다.
    if (group.length === 1) {
      const b = group[0], lo = Math.min(0, 0.02 - b.x), hi = Math.max(0, 0.98 - b.x - b.w);
      x = body.x + clamp(x - body.x, lo, hi);
    }
    if (full) {
      const y = tall > 0.92 ? 0.5 : clamp(0.54, tall / 2 + 0.04, 0.96 - tall / 2);
      place({ x: body.x, y: (top + foot) / 2 }, { x, y }, 0.07, 0.07);
    } else place({ x: body.x, y: eye.y }, { x, y: half ? 0.3 : 0.38 }, 0.07, 0.08);
  }

  function food() {
    const animals = objects.filter((o) => ANIMAL_OBJ.has(o.name) && area(o) > 0.04);
    const items = objects.filter((o) => (FOOD_OBJ.has(o.name) || ITEM_OBJ.has(o.name)) && area(o) > 0.015);
    const list = animals.length ? animals : items;
    const big = list.length ? Math.max(...list.map(area)) : 0;
    const main = list.filter((o) => area(o) > big * 0.35);
    const isTall = main.some((o) => ['bottle', 'wine glass', 'cup', 'cake', 'vase', 'potted plant', 'sandwich'].includes(o.name));
    const flat = elev !== null && elev < -62;
    const again = prev === 'angle';

    if (elev !== null) {
      if (animals.length) {
        if (elev < (again ? -18 : -28)) add('angle', '동물 눈높이까지 폰을 낮추세요', 'lower');
      } else if (flat) {
        if (elev > (again ? -84 : -80)) add('angle', '폰을 바닥과 나란히 눕혀 바로 위에서 찍으세요', 'down');
      } else if (elev > (isTall ? 5 : -22) - (again ? 5 : 0)) {
        if (isTall) add('angle', '폰을 살짝 아래로 향하세요', 'down');
        else add('angle', '폰을 들어 45° 정도로 내려다보세요', 'raise');
      }
    }
    if (!flat) levelTip(3);
    if (!main.length) return;
    const b = union(main), size = Math.max(b.w, b.h), c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const cut = [b.x < 0.01, b.y < 0.01, b.x + b.w > 0.99, b.y + b.h > 0.99].filter(Boolean).length;
    if (cut >= 3 && !animals.length) add('back', '꽉 찼어요. 조금 뒤로 물러나세요', 'back');
    else if (size < (prev === 'closer' ? 0.48 : 0.4)) add('closer', '더 가까이 다가가세요', 'forward');
    place(c, { x: size < 0.55 && !flat ? nearest(c.x, SPOTS) : 0.5, y: flat ? 0.5 : 0.54 }, 0.07, 0.09);
  }

  function arch() {
    levelTip(1.2);
    if (elev !== null) {
      const n = Math.round(Math.abs(elev));
      if (elev > 25) add('upright', '너무 올려다봐요. 뒤로 물러나서 폰을 세우세요', 'back');
      else if (over('upright', elev, 4)) add('upright', `기둥이 기울어 보여요. 폰을 ${elev > 0 ? '아래' : '위'}로 ${n}° 세우세요`, elev > 0 ? 'down' : 'up');
    }
    if (sym && sym.score > 0.55) {
      out.note = '좌우 대칭';
      place({ x: sym.axis, y: 0.5 }, { x: 0.5, y: 0.5 }, 0.025, 0);
    }
  }

  function land() {
    levelTip(1.5);
    // 지평선 위치는 렌즈 각도로 계산한다. 위를 보면 지평선은 사진 아래로 내려간다.
    if (elev !== null && Math.abs(elev) < 28) {
      const y = 0.5 + Math.tan(rad(elev)) / (2 * Math.tan(rad(vfov / 2)));
      // 하늘이 밋밋하면 땅을, 볼거리가 있으면 하늘을 더 담는다.
      const t = y > 0.42 && y < 0.58 ? (skyDetail > 0.5 ? 2 / 3 : 1 / 3) : nearest(y, THIRDS);
      out.horizon = y; out.horizonTarget = t;
      if (over('horizon', t - y, 0.07)) {
        if (t > y) add('horizon', '하늘을 더 담아요. 폰을 살짝 위로 향하세요', 'up');
        else add('horizon', '땅을 더 담아요. 폰을 살짝 아래로 향하세요', 'down');
      }
    }
    const subj = [...people(objects), ...objects.filter((o) => ANIMAL_OBJ.has(o.name) || o.name === 'boat')]
      .filter((o) => area(o) > 0.004).sort((a, b) => area(b) - area(a))[0];
    if (subj) {
      const c = { x: subj.x + subj.w / 2, y: subj.y + subj.h / 2 };
      place(c, { x: nearest(c.x, THIRDS), y: c.y }, 0.07, 0);
    }
  }
}
