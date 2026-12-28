// 구도 도감. 고르면 coach()의 plan으로 들어가 지시선이 그 구도에 고정된다.
//   scene: 장면, x: 피사체 가로 자리, tall: 전신 높이, headH: 머리~어깨 높이, line: 지평선 높이,
//   angle: 음식 각도(flat/oblique/side), size: 음식 크기, people: tri/row, lead/sym: 유도선/대칭 필수
const L = 1 / 3, R = 2 / 3;
export const PLANS = [
  { group: '인물', list: [
    { id: 'full-center', scene: 'portrait', name: '가운데 전신', how: '발을 아래쪽에 두면 다리가 길어 보여요', x: 0.5, tall: 0.8 },
    { id: 'full-left', scene: 'portrait', name: '왼쪽 전신', how: '오른쪽을 바라볼 때 좋아요', x: L, tall: 0.75 },
    { id: 'full-right', scene: 'portrait', name: '오른쪽 전신', how: '왼쪽을 바라볼 때 좋아요', x: R, tall: 0.75 },
    { id: 'half', scene: 'portrait', name: '상반신', how: '눈을 위쪽 3분할선에 맞춰요', x: 0.5, headH: 0.36 },
    { id: 'face', scene: 'portrait', name: '얼굴 가까이', how: '물러나서 줌으로 당기면 자연스러워요', x: 0.5, headH: 0.58 },
  ] },
  { group: '배경 속 인물', list: [
    { id: 'place-left', scene: 'portrait', name: '넓은 풍경과 왼쪽 인물', how: '배경을 크게 남기고 사람은 작게', x: L, tall: 0.4 },
    { id: 'place-right', scene: 'portrait', name: '넓은 풍경과 오른쪽 인물', how: '배경을 크게 남기고 사람은 작게', x: R, tall: 0.4 },
    { id: 'place-center', scene: 'portrait', name: '길 한가운데', how: '골목이나 가로수길 가운데에 세워요', x: 0.5, tall: 0.5 },
  ] },
  { group: '여럿', list: [
    { id: 'tri', scene: 'portrait', name: '삼각형으로 서기', how: '가운데 사람을 높게, 양옆은 낮게', people: 'tri' },
    { id: 'row', scene: 'portrait', name: '나란히 서기', how: '머리 높이를 비슷하게 맞춰요', people: 'row' },
  ] },
  { group: '음식·소품', list: [
    { id: 'top', scene: 'food', name: '바로 위에서', how: '접시가 여러 개일 때 깔끔해요', angle: 'flat', x: 0.5, size: 0.75 },
    { id: 'oblique', scene: 'food', name: '비스듬히', how: '앉아서 보는 자연스러운 각도', angle: 'oblique', x: 0.5, size: 0.7 },
    { id: 'side', scene: 'food', name: '옆에서', how: '음료, 케이크, 버거처럼 높은 것', angle: 'side', x: 0.5, size: 0.65 },
    { id: 'offset', scene: 'food', name: '한쪽에 두고 여백', how: '남은 자리에 테이블 분위기를 담아요', angle: 'oblique', x: R, size: 0.45 },
  ] },
  { group: '풍경', list: [
    { id: 'sky', scene: 'land', name: '하늘 넓게', how: '노을이나 구름이 예쁠 때', line: R },
    { id: 'ground', scene: 'land', name: '땅·물 넓게', how: '하늘이 밋밋하거나 앞쪽이 예쁠 때', line: L },
    { id: 'mirror', scene: 'land', name: '물에 비친 풍경', how: '수평선을 정확히 가운데로', line: 0.5 },
    { id: 'road', scene: 'land', name: '길 따라 시선', how: '길이 모이는 곳을 가운데로', lead: true, x: 0.5 },
  ] },
  { group: '건축', list: [
    { id: 'facade', scene: 'arch', name: '정면 대칭', how: '건물 정면 한가운데에 서요', sym: true },
    { id: 'corridor', scene: 'arch', name: '복도 소실점', how: '벽이 모이는 점을 가운데로', lead: true, x: 0.5 },
  ] },
];
export const findPlan = (id) => PLANS.flatMap((g) => g.list).find((p) => p.id === id) ?? null;

// 도감 카드 그림 (60x80, 직접 그린 도형)
export function sketch(p) {
  const out = [], box = (x, y, w, h) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" class="g"/>`);
  const man = (cx, top, foot) => {
    const h = foot - top, r = h * 0.075;
    out.push(`<circle cx="${cx}" cy="${top + r}" r="${r}" class="s"/><path d="M${cx - h * 0.11} ${top + h * 0.2}h${h * 0.22}l${-h * 0.03} ${h * 0.34}v${h * 0.46}h${-h * 0.16}v${-h * 0.46}z" class="s"/>`);
    return h;
  };
  const vline = (x) => out.push(`<path d="M${x} 0V80" class="l"/>`), hline = (y) => out.push(`<path d="M0 ${y}H60" class="l"/>`);
  if (p.tall) { const h = 80 * p.tall, x = 60 * p.x; if (p.tall < 0.6) out.push('<path d="M0 52l14-14 12 10 16-18 18 20v30H0z" class="b"/>'); man(x, 75 - h, 75); vline(x); box(x - h * 0.17, 73 - h, h * 0.34, h + 4); }
  else if (p.headH) { const h = 80 * p.headH, r = h * 0.3, y = 26; out.push(`<circle cx="30" cy="${y}" r="${r}" class="s"/><path d="M${30 - r * 2} 80V${y + r * 2}q0-${r * 0.8} ${r * 2}-${r * 0.8}t${r * 2} ${r * 0.8}V80z" class="s"/>`); hline(80 / 3); box(30 - r * 1.6, y - r * 1.4, r * 3.2, h); }
  else if (p.people) { const t = p.people === 'tri' ? [30, 18, 30] : [24, 24, 24]; [15, 30, 45].forEach((x, i) => man(x, t[i], 76)); p.people === 'tri' ? out.push('<path d="M30 12L4 78h52z" class="l"/>') : hline(24); }
  else if (p.angle) { const x = 60 * p.x, w = 60 * p.size; if (p.angle === 'side') { out.push('<path d="M0 60H60V80H0z" class="b"/>'); out.push(`<path d="M${x - 11} 28h22l-3 33h-16z" class="s"/>`); box(x - 16, 24, 32, 41); hline(40); } else { const ry = p.angle === 'flat' ? w / 2 : w / 3.6; out.push(`<ellipse cx="${x}" cy="42" rx="${w / 2}" ry="${ry}" class="b"/><ellipse cx="${x}" cy="42" rx="${w / 3}" ry="${ry * 0.66}" class="s"/>`); if (p.angle === 'flat') out.push('<circle cx="30" cy="42" r="6" class="l"/>'); else hline(42); if (p.x !== 0.5) vline(x); } }
  else if (p.line) { const y = 80 * p.line; out.push(`<path d="M0 ${y}L14 ${y - 13} 24 ${y - 6} 40 ${y - 20} 60 ${y - 4}V${y}z" class="s"/><path d="M0 ${y}H60V80H0z" class="b"/>`); if (p.line === 0.5) out.push(`<path d="M0 ${y}L14 ${y + 13} 24 ${y + 6} 40 ${y + 20} 60 ${y + 4}V${y}z" class="b"/>`); hline(y); }
  else if (p.sym) { out.push('<path d="M8 70V36h12V26l10-12 10 12v10h12v34z" class="s"/>'); vline(30); }
  else if (p.lead) { out.push(p.scene === 'arch' ? '<path d="M0 0L24 28V46L0 80zM60 0L36 28V46L60 80z" class="b"/><path d="M24 28h12v18H24z" class="s"/>' : '<path d="M30 34L4 80h52z" class="b"/>'); out.push('<path d="M30 36L2 80M30 36L58 80" class="l"/>'); vline(30); }
  return `<svg viewBox="0 0 60 80" aria-hidden="true">${out.join('')}</svg>`;
}
