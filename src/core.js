// Gondola face counter core: DXF (parsed by dxf-parser) -> faces with labels and categories
(function (root) {
  const CODE_RE = /^(GE?)-(\d+)-(\d+)$/;
  const NOISE_RE = /\d+\s*\*\s*\d+|벌크|평대|냉장고|계산대|포장대|포스대|창고|>|사다리|경량랙|캐비넷|책상|사무용|^[\d,.\s+-]+$/;

  const DEFAULT_CATS = ["수납","세탁","청소","국민득템","욕실","도자기/유리","밀폐","주방 조리/테이블","주방 위생/일회","홈데코","반려동물","뜨개/수예/신발관리","공구/차량","원예/조화","홈트/스포츠","캠핑","여행","식품","문구","화장품/미용","패션","내추럴","일본상품","인테리어","택배/폴꾸/포장/파티","건강코너","완구/인형/디즈니/캐릭터","디지털","ACC","건전지","시즌"];

  // keyword -> category. Checked in order; first hit wins (put specific/brand words first).
  const DEFAULT_MAP = [
    ["내추럴","내추럴"],["일본상품","일본상품"],["시즌","시즌"],["건전지","건전지"],["ACC","ACC"],
    ["국민득템","국민득템"],
    ["메이크업","화장품/미용"],["MAKEUP","화장품/미용"],["헤어","화장품/미용"],["거울","화장품/미용"],["속눈썹","화장품/미용"],["브러쉬","화장품/미용"],["퍼프","화장품/미용"],
    ["스킨케어","화장품/미용"],["슬로우에이징","화장품/미용"],["SLOWAHING","화장품/미용"],["SLOWAGING","화장품/미용"],["더마","화장품/미용"],["SKIN","화장품/미용"],["샴푸","화장품/미용"],["트리트먼트","화장품/미용"],["바디워시","화장품/미용"],["향수","화장품/미용"],["색조","화장품/미용"],["클렌징","화장품/미용"],["매니큐어","화장품/미용"],["메니큐어","화장품/미용"],["MANICURE","화장품/미용"],["네일","화장품/미용"],["미용","화장품/미용"],["화장","화장품/미용"],["면봉","화장품/미용"],["생리대","화장품/미용"],["팩/패드","화장품/미용"],["남성기초","화장품/미용"],["PROMOTION","화장품/미용"],["프로모션","화장품/미용"],["공병","화장품/미용"],
    ["반려","반려동물"],["어항","반려동물"],["스크래쳐","반려동물"],
    ["신발","뜨개/수예/신발관리"],["뜨개","뜨개/수예/신발관리"],["수예","뜨개/수예/신발관리"],
    ["캠핑","캠핑"],["캠핑용랜턴","캠핑"],["여행","여행"],
    ["홈트","홈트/스포츠"],["스포츠용품","홈트/스포츠"],["건강용품","홈트/스포츠"],["자전거","홈트/스포츠"],["골프","홈트/스포츠"],["런닝","홈트/스포츠"],
    ["화분","원예/조화"],["원예","원예/조화"],["분갈이","원예/조화"],["조화","원예/조화"],["도기화병","원예/조화"],
    ["공구","공구/차량"],["차량","공구/차량"],["전구","공구/차량"],["멀티탭","공구/차량"],["전선","공구/차량"],["테이프","공구/차량"],["접착제","공구/차량"],["보수용품","공구/차량"],
    ["PC","디지털"],["A4","디지털"],["휴대폰","디지털"],["충전기","디지털"],["케이블","디지털"],["케이스","디지털"],["강화","디지털"],["이어폰","디지털"],["맥세","디지털"],["거치대","디지털"],["소형","디지털"],
    ["완구","완구/인형/디즈니/캐릭터"],["인형","완구/인형/디즈니/캐릭터"],["저금통","완구/인형/디즈니/캐릭터"],["소꿉","완구/인형/디즈니/캐릭터"],
    ["포장","택배/폴꾸/포장/파티"],["포장봉투","택배/폴꾸/포장/파티"],["쇼핑백","택배/폴꾸/포장/파티"],["타포린","택배/폴꾸/포장/파티"],["선물상자","택배/폴꾸/포장/파티"],["택배","택배/폴꾸/포장/파티"],["폴꾸","택배/폴꾸/포장/파티"],["풀꾸","택배/폴꾸/포장/파티"],["파티","택배/폴꾸/포장/파티"],
    ["방향제","인테리어"],["캔들","인테리어"],["향초","인테리어"],["액자","인테리어"],["시계","인테리어"],["인테리어장식","인테리어"],["LED","인테리어"],["아로마","인테리어"],
    ["종근당","건강코너"],["대웅","건강코너"],["제약","건강코너"],["약품","건강코너"],["케어","건강코너"],["에너지","건강코너"],["연계식품","건강코너"],["물티슈","건강코너"],["마스크","건강코너"],["상비","건강코너"],
    ["과자","식품"],["식품","식품"],["초코","식품"],["젤리","식품"],["식자재","식품"],["안주","식품"],["커피","식품"],
    ["클레이","문구"],["수정테이프","문구"],["풀테이프","문구"],["미술","문구"],["문구","문구"],["보드","문구"],["수첩","문구"],["다이어리","문구"],["펜","문구"],["필기","문구"],["연필","문구"],["지우개","문구"],["필통","문구"],["가위","문구"],["스탬프","문구"],["스테플러","문구"],["클립","문구"],["고무밴드","문구"],["파일","문구"],
    ["웨어","패션"],["웜","패션"],["양말","패션"],["스타킹","패션"],["패션","패션"],["파우치","패션"],["에코백","패션"],["가방","패션"],["선그라스","패션"],["선글라스","패션"],
    ["도자기","도자기/유리"],["유리식기","도자기/유리"],["와인","도자기/유리"],["머그","도자기/유리"],["티포트","도자기/유리"],["찻잔","도자기/유리"],
    ["밀폐","밀폐"],["냉장고정리","밀폐"],["탁시리즈","밀폐"],["도시락일회","주방 위생/일회"],["도시락","밀폐"],["물병","밀폐"],["텀블러","밀폐"],["전자렌지","밀폐"],["저장용기","밀폐"],["찬통","밀폐"],
    ["일회","주방 위생/일회"],["지퍼백","주방 위생/일회"],["위생","주방 위생/일회"],["호일","주방 위생/일회"],["종이컵","주방 위생/일회"],["다시백","주방 위생/일회"],["믹싱볼","주방 위생/일회"],["주방대야","주방 위생/일회"],["고무장갑","주방 위생/일회"],["씽크","주방 위생/일회"],["행주","주방 위생/일회"],["주방세제","주방 위생/일회"],["수세미","주방 위생/일회"],["스카치","주방 위생/일회"],
    ["쟁반","주방 조리/테이블"],["멜라민","주방 조리/테이블"],["수저","주방 조리/테이블"],["티스푼","주방 조리/테이블"],["양식기","주방 조리/테이블"],["주방패브릭","주방 조리/테이블"],["조리","주방 조리/테이블"],["집게","주방 조리/테이블"],["가위집게","주방 조리/테이블"],["도마","주방 조리/테이블"],["과도","주방 조리/테이블"],["식도","주방 조리/테이블"],["채칼","주방 조리/테이블"],["냄비","주방 조리/테이블"],["후라이팬","주방 조리/테이블"],["뚜껑","주방 조리/테이블"],["스텐","주방 조리/테이블"],["양념","주방 조리/테이블"],["쿠킹","주방 조리/테이블"],["주걱","주방 조리/테이블"],
    ["베개","홈데코"],["방석","홈데코"],["쿠션","홈데코"],["발매트","홈데코"],["거실화","홈데코"],["EVA매트","홈데코"],["문닫힘","홈데코"],["문풍지","홈데코"],["시트지","홈데코"],
    ["욕실","욕실"],["목욕","욕실"],["샤워","욕실"],["변기","욕실"],["슬리퍼","욕실"],["바스","욕실"],["치실","욕실"],["칫솔","욕실"],["가글","욕실"],["치약","욕실"],["수건","욕실"],["탈취","욕실"],["제습","욕실"],["살충","욕실"],
    ["옷걸이","세탁"],["바지걸이","세탁"],["보관커버","세탁"],["압축팩","세탁"],["섬유","세탁"],["세탁","세탁"],["다리미","세탁"],
    ["청소","청소"],["봉걸레","청소"],["롤클리너","청소"],
    ["편지","문구"],["카드","문구"],["노트","문구"],["독서대","문구"],["북홀더","문구"],
    ["김치통","밀폐"],["채반","주방 조리/테이블"],["주방와이어","주방 조리/테이블"],["빨대","주방 위생/일회"],
    ["바베큐","캠핑"],["식물재배","원예/조화"],["씨앗","원예/조화"],["분무기","원예/조화"],["물조루","원예/조화"],
    ["캐리어","여행"],["여행압축팩","여행"],["요가","홈트/스포츠"],["커튼","홈데코"],["샤워커튼","욕실"],
    ["모자","패션"],["스카프","패션"],["핸드워시","화장품/미용"],["바디","화장품/미용"],["BODY","화장품/미용"],["핸드","화장품/미용"],["HAND","화장품/미용"],["SKINCARE","화장품/미용"],["DERMA","화장품/미용"],["마스크팩","화장품/미용"],["MASKPACK","화장품/미용"],["헤어케어","화장품/미용"],["HAIRCARE","화장품/미용"],["MENSCARE","화장품/미용"],["MENCARE","화장품/미용"],["맨즈케어","화장품/미용"],["MAKE-UP","화장품/미용"],["에센스","화장품/미용"],["스타일링","화장품/미용"],["토니모리","화장품/미용"],
    ["바구니","수납"],["수납","수납"],["템파보드","수납"],["네트망","수납"],["행거","수납"],["정리","수납"],["커버","홈데코"]
  ];

  // special fixtures counted in their own column (26년 특화 집기 평면 정리 블록 10.31 면수환산)
  // 특화집기: 중앙형 평대 = 6면, 앤드(엔드)형 평대 = 3면 · 기타집기: 1면 / 2면짜리
  // match: normalized block name contains key (spaces and leading numbers removed). Longer keys first.
  // cat null = taken from the nearest category label (or 미분류)
  const C6 = 6, E3 = 3;
  const SPECIAL_RULES = [
    // 앤드형 평대 (3면)
    { key: "식품엔드평대", name: "식품 엔드 평대", cat: "식품", n: E3 },
    { key: "인형엔드평대", name: "인형 엔드 평대", cat: "완구/인형/디즈니/캐릭터", n: E3 },
    { key: "디즈니엔드평대", name: "디즈니 엔드 평대", cat: "완구/인형/디즈니/캐릭터", n: E3 },
    { key: "문구엔드평대", name: "문구 엔드 평대", cat: "문구", n: E3 },
    { key: "원예엔드평대", name: "원예 엔드 평대", cat: "원예/조화", n: E3 },
    { key: "파티엔드평대", name: "파티 엔드 평대", cat: "택배/폴꾸/포장/파티", n: E3 },
    { key: "여행엔드평대", name: "여행 엔드 평대", cat: "여행", n: E3 },
    { key: "내추럴앤드형평대", name: "내추럴 엔드 평대", cat: "내추럴", n: E3 },
    { key: "내추럴엔드평대", name: "내추럴 엔드 평대", cat: "내추럴", n: E3 },
    { key: "건강기능식품엔드", name: "건강기능식품 엔드", cat: "건강코너", n: E3 },
    { key: "건기식엔드", name: "건강기능식품 엔드", cat: "건강코너", n: E3 },
    { key: "반려엔드평대", name: "반려 엔드 평대", cat: "반려동물", n: E3 },
    { key: "평대151", name: "반려 엔드 평대", cat: "반려동물", n: E3, exact: true },
    { key: "유리엔드평대", name: "유리 엔드 평대", cat: "도자기/유리", n: E3 },
    { key: "sahdfksaf", name: "유리 엔드 평대", cat: "도자기/유리", n: E3, exact: true },
    { key: "계단식평대", name: "계단식 평대", cat: null, n: E3 },
    { key: "ACC엔드", name: "ACC 엔드", cat: "ACC", n: 1 },
    { key: "일본상품엔드", name: "일본상품 엔드", cat: "일본상품", n: 1 },
    // 중앙형 평대 (6면)
    { key: "식품평대", name: "식품 평대", cat: "식품", n: C6 },
    { key: "도자기평대", name: "도자기 평대", cat: "도자기/유리", n: C6 },
    { key: "유리평대", name: "유리 평대", cat: "도자기/유리", n: C6 },
    { key: "미용평대", name: "화장품 평대", cat: "화장품/미용", n: C6 },
    { key: "화장품평대", name: "화장품 평대", cat: "화장품/미용", n: C6 },
    { key: "zw$3177", name: "화장품 평대(중소형)", cat: "화장품/미용", n: C6, exact: true },
    { key: "반려평대", name: "반려 평대", cat: "반려동물", n: C6 },
    { key: "내추럴평대", name: "내추럴 평대", cat: "내추럴", n: C6 },
    { key: "패션게이트", name: "패션 게이트", cat: "패션", n: C6 },
    { key: "홈카페평대", name: "홈카페 평대", cat: null, n: C6 },
    { key: "원예평대", name: "원예 평대", cat: "원예/조화", n: C6 },
    { key: "캠핑평대", name: "캠핑 평대", cat: "캠핑", n: C6 },
    { key: "문구평대", name: "문구 평대", cat: "문구", n: C6 },
    { key: "중앙형평대", name: "중앙형 평대", cat: null, n: C6 },
    // 기타집기 (blocks)
    { key: "문구회전매대", name: "문구 회전매대", cat: "문구", n: 1, group: "기타집기", round: true },
    { key: "agsgshfh", name: "계산대 연계집기", cat: null, n: 1, group: "기타집기", exact: true },
    // any other 엔드/앤드 평대 block follows the 앤드형 rule
    { key: "엔드평대", name: "엔드 평대", cat: null, n: E3 },
    { key: "앤드평대", name: "엔드 평대", cat: null, n: E3 },
  ];
  // 기타집기 drawn as lines with a label on a fixture layer (not on the category layer)
  const OTHER_TEXT_RULES = [
    { re: /2단\s*벌크/, name: "2단벌크", n: 2 },
    { re: /회전\s*매대/, name: "문구 회전매대", cat: "문구", n: 1, round: true },
    { re: /키링\s*\|?\s*집기/, name: "키링 집기", n: 1, round: true },
    { re: /더미\s*매대/, name: "더미매대", n: 1 },
    { re: /행사\s*집기/, name: "4단행사집기", n: 1 },
    { re: /훌라\s*후프/, name: "훌라후프집기", cat: "홈트/스포츠", n: 1 },
    { re: /연계\s*집기/, name: "계산대 연계집기", n: 1 },
  ];
  // 특화집기 written only as a label (no block)
  const SPECIAL_TEXT_RULES = [
    { re: /계단식\s*평대/, name: "계단식 평대", n: E3 },
    { re: /[앤엔]드\s*평대/, name: "엔드 평대", n: E3 },
  ];
  const SPECIAL_TOP = { name: "화장품 TOP 집기", cat: "화장품/미용", n: 6 };      // block holding '화장품 TOP'
  const SPECIAL_FASHION_STAND = { name: "패션 특화집기", cat: "패션", n: 2 };   // zw$5DD7-type stand
  const SPECIAL_FASHION_ROUND = { name: "패션 엔드형 게이트", cat: "패션", n: 1 };  // 패션 엔드형 게이트: two round displays (circles on 곤도라 layer) under a bar
  const normName = (n) => String(n || "").replace(/^[\d.\-\s]+/, "").replace(/\s/g, "");
  function specialRule(name, blk, wb) {
    const k = normName(name), raw = String(name || "").replace(/\s/g, "");
    const r = SPECIAL_RULES.find((x) => (x.exact ? raw === x.key : k.includes(x.key)));
    if (r) return r;
    const subs = (blk.entities || []).filter((e) => e.type === "INSERT").map((e) => e.name);
    if (subs.includes("화장품 TOP")) return SPECIAL_TOP;
    const w = wb.x1 - wb.x0, h = wb.y1 - wb.y0;
    const circles = (blk.entities || []).filter((e) => e.type === "CIRCLE").length;
    const polys = (blk.entities || []).filter((e) => e.type === "LWPOLYLINE").length;
    if (circles === 4 && polys >= 30 && Math.abs(Math.min(w, h) - 920) < 40 && Math.abs(Math.max(w, h) - 1200) < 40) return SPECIAL_FASHION_STAND;
    return null;
  }

  function cleanMText(s) {
    return s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\P/g, "\n").replace(/\\[A-Za-z][^;\\{}]*;/g, "").replace(/\\[~]/g, " ")
      .replace(/[{}]/g, "").replace(/\\\\/g, "\\").replace(/^[ \t]+|[ \t]+$/g, "");
  }

  function bboxOf(ents) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (p) => { if (!p) return; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); };
    for (const e of ents) {
      if (e.vertices) e.vertices.forEach(add);
      if (e.type === "LINE") { add(e.vertices ? null : e.start); add(e.end); }
    }
    return isFinite(x0) ? { x0, y0, x1, y1 } : null;
  }

  // a block made only of other blocks (e.g. 패션게이트_좌): its box from the nested blocks, in its own coordinates
  function nestedBBox(blk, blocks, depth) {
    if (depth > 3) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const e of blk.entities || []) {
      if (e.type !== "INSERT" || !blocks[e.name]) continue;
      const sub = blocks[e.name], lb = bboxOf(sub.entities || []) || nestedBBox(sub, blocks, depth + 1); if (!lb) continue;
      const base = sub.position || { x: 0, y: 0 };
      for (const p of [{ x: lb.x0, y: lb.y0 }, { x: lb.x1, y: lb.y0 }, { x: lb.x1, y: lb.y1 }, { x: lb.x0, y: lb.y1 }]) { const q = xf(e, base, p); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    }
    return isFinite(x0) ? { x0, y0, x1, y1 } : null;
  }

  function xf(ins, base, p) {
    const sx = ins.xScale || 1, sy = ins.yScale || 1, r = (ins.rotation || 0) * Math.PI / 180;
    const lx = (p.x - base.x) * sx, ly = (p.y - base.y) * sy;
    return { x: ins.position.x + lx * Math.cos(r) - ly * Math.sin(r), y: ins.position.y + lx * Math.sin(r) + ly * Math.cos(r) };
  }

  function blockCode(blk) {
    if (CODE_RE.test(blk.name)) return blk.name;
    for (const e of blk.entities || []) {
      if (e.type === "MTEXT" || e.type === "TEXT") {
        const t = cleanMText(e.text || "").replace(/\s/g, "");
        if (CODE_RE.test(t)) return t;
      }
    }
    return null;
  }

  // Merge single-character TEXT runs into words, then return label points
  function collectLabels(entities) {
    const items = [];
    for (const e of entities) {
      if (e.type === "TEXT") {
        const t = cleanMText(e.text || "").trim(); if (!t) continue;
        const h = e.textHeight || 100, p = e.startPoint || e.position;
        items.push({ t, x: p.x, y: p.y, h, single: true });
      } else if (e.type === "MTEXT") {
        const t = cleanMText(e.text || "").replace(/^\s+|\s+$/g, (m) => m.replace(/[^\n]/g, ""));
        if (!t.trim()) continue;
        const h = e.height || 100, all = t.split("\n"), lines = all.map((l) => l.trim()).filter(Boolean);
        if (!lines.length) continue;
        const len = Math.max(...lines.map((l) => l.length), 1);
        const tw = len * h * 0.95, H = all.length * h * 1.667;
        let dx = { x: 1, y: 0 };
        if (e.directionVector) dx = { x: e.directionVector.x, y: e.directionVector.y };
        const dy = { x: -dx.y, y: dx.x };
        const ap = e.attachmentPoint || 1, col = (ap - 1) % 3, row = Math.floor((ap - 1) / 3);
        const bw = e.width || 0;
        // paragraph alignment: explicit \pxq? code, otherwise AutoCAD follows the attachment column
        const qm = (e.text || "").match(/\\p[^;]*?q([lcr])/);
        const align = qm ? "lcr".indexOf(qm[1]) : col;
        const boxW = bw > 0 ? bw : tw;
        const boxLeft = -boxW * [0, 0.5, 1][col];
        const ox = align === 0 ? boxLeft + tw / 2 : align === 1 ? boxLeft + boxW / 2 : boxLeft + boxW - tw / 2;
        const oy = [-H / 2, 0, H / 2][row];
        items.push({ t: lines.join(" "), x: e.position.x + dx.x * ox + dy.x * oy, y: e.position.y + dx.y * ox + dy.y * oy, h, ax: e.position.x, ay: e.position.y });
      }
    }
    // merge TEXT singles on same baseline
    const singles = items.filter((i) => i.single);
    const par = singles.map((_, i) => i);
    const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
    for (let i = 0; i < singles.length; i++) for (let j = i + 1; j < singles.length; j++) {
      const p = singles[i], q = singles[j];
      if (Math.abs(p.y - q.y) < p.h * 0.4 && Math.abs(p.x - q.x) < p.h * 2.3) par[find(i)] = find(j);
    }
    const groups = {};
    singles.forEach((s, i) => { (groups[find(i)] = groups[find(i)] || []).push(s); });
    const merged = Object.values(groups).map((grp) => {
      grp.sort((a, b) => a.x - b.x);
      const t = grp.map((g) => g.t).join(""), h = grp[0].h;
      const x0 = grp[0].x, x1 = grp[grp.length - 1].x + h * 0.9 * grp[grp.length - 1].t.length;
      return { t, x: (x0 + x1) / 2, y: grp[0].y + h / 2, h, ax: grp[0].x, ay: grp[0].y };
    });
    const seen = new Set();
    return items.filter((i) => !i.single).concat(merged)
      .filter((l) => { const k = l.t + "|" + Math.round(l.x / 20) + "|" + Math.round(l.y / 20); if (seen.has(k)) return false; seen.add(k); return true; })
      .filter((l) => !CODE_RE.test(l.t.replace(/\s/g, "")) && !NOISE_RE.test(l.t));
  }

  function analyze(dxf) {
    const blocks = dxf.blocks || {};
    const inserts = (dxf.entities || []).filter((e) => e.type === "INSERT");
    const specials = [], fixtures = [], others = [], countedSpecials = [];
    for (const ins of inserts) {
      const blk = blocks[ins.name]; if (!blk) continue;
      const lb = bboxOf(blk.entities || []) || nestedBBox(blk, blocks, 0); if (!lb) continue;
      const base = blk.position || { x: 0, y: 0 };
      const corners = [{ x: lb.x0, y: lb.y0 }, { x: lb.x1, y: lb.y0 }, { x: lb.x1, y: lb.y1 }, { x: lb.x0, y: lb.y1 }].map((p) => xf(ins, base, p));
      const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
      const wb = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      const sr = specialRule(ins.name, blk, wb);
      if (sr) { countedSpecials.push({ block: ins.name, name: sr.name, cat: sr.cat, n: sr.n, group: sr.group || "특화집기", round: !!sr.round, wb }); specials.push({ name: ins.name, wb, counted: true }); continue; }
      if (/엔드/.test(ins.name)) { specials.push({ name: ins.name, wb }); continue; }
      const code = blockCode(blk);
      if (!code) {
        const w = wb.x1 - wb.x0, h = wb.y1 - wb.y0;
        if (w >= 300 && h >= 300 && w <= 8000 && h <= 8000) others.push({ name: ins.name, wb, corners });
        continue;
      }
      const m = code.match(CODE_RE);
      fixtures.push({ code, ge: m[1] === "GE", height: +m[3] * 100, corners, wb, ins: ins.name });
    }
    {
      const cs = (dxf.entities || []).filter((e) => e.type === "CIRCLE" && /곤도라/.test(e.layer || "") && e.radius > 170 && e.radius < 210);
      const used = new Set();
      cs.forEach((c, i) => {
        if (used.has(i)) return;
        const j = cs.findIndex((o, k) => k !== i && !used.has(k) && Math.hypot(o.center.x - c.center.x, o.center.y - c.center.y) < 650);
        if (j < 0) return;
        used.add(i); used.add(j);
        const o = cs[j], r = c.radius;
        const wb = { x0: Math.min(c.center.x, o.center.x) - r, y0: Math.min(c.center.y, o.center.y) - r, x1: Math.max(c.center.x, o.center.x) + r, y1: Math.max(c.center.y, o.center.y) + r };
        countedSpecials.push({ block: "패션 엔드형 게이트", ...SPECIAL_FASHION_ROUND, group: "특화집기", wb });
        specials.push({ name: SPECIAL_FASHION_ROUND.name, wb, counted: true });
      });
    }
    {
      // 기타집기 / label-only 특화집기: one fixture per label on a fixture layer; its outline is the nearest small
      // closed shape (or a box round the label). A label next to a counted block describes that block.
      const boxes = (dxf.entities || []).filter((e) => (e.type === "LWPOLYLINE" || e.type === "POLYLINE") && e.vertices && e.vertices.length >= 4).map((e) => {
        const xs = e.vertices.map((v) => v.x), ys = e.vertices.map((v) => v.y);
        return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      }).filter((b) => { const w = b.x1 - b.x0, h = b.y1 - b.y0; return w >= 200 && h >= 200 && w <= 2500 && h <= 2500; });
      const circles = (dxf.entities || []).filter((e) => e.type === "CIRCLE" && e.radius >= 150 && e.radius <= 600).map((e) => ({ x0: e.center.x - e.radius, y0: e.center.y - e.radius, x1: e.center.x + e.radius, y1: e.center.y + e.radius }));
      const shapes = boxes.concat(circles);
      const dBox = (p, b) => Math.hypot(Math.max(0, b.x0 - p.x, p.x - b.x1), Math.max(0, b.y0 - p.y, p.y - b.y1));
      const nearCounted = (p, r) => countedSpecials.some((c) => !c.fromText && dBox(p, c.wb) < r); // a label beside a counted block names that block
      for (const e of dxf.entities || []) {
        if (e.type !== "MTEXT" && e.type !== "TEXT") continue;
        if (/카테고리|category|글씨|text|txt|dim|치수/i.test(e.layer || "")) continue; // category / note labels
        const t = cleanMText(e.text || "").replace(/\s+/g, " ").trim(); if (!t) continue;
        const ot = OTHER_TEXT_RULES.find((r) => r.re.test(t)), st = ot ? null : SPECIAL_TEXT_RULES.find((r) => r.re.test(t));
        const rule = ot || st; if (!rule) continue;
        const p0 = e.position || e.startPoint; if (!p0) continue;
        if (nearCounted(p0, 200)) continue; // the label sits on a counted block
        let best = null, bd = 900;
        for (const b of rule.round ? circles : shapes) { if (b.used) continue; const d = dBox(p0, b); if (d < bd) { bd = d; best = b; } }
        if (best) best.used = true;
        const wb = best ? { ...best } : { x0: p0.x - 300, y0: p0.y - 300, x1: p0.x + 300, y1: p0.y + 300 };
        countedSpecials.push({ block: t, name: rule.name, cat: rule.cat || null, n: rule.n, group: ot ? "기타집기" : "특화집기", round: !!rule.round, wb, fromText: true, text: t });
      }
      // an exploded 화장품 평대 (block broken into lines): its 화장품 POSM labels (W700*D310) sit in two rows of 3
      const posm = (dxf.entities || []).filter((e) => (e.type === "MTEXT" || e.type === "TEXT") && /화장품\s*POSM/i.test(cleanMText(e.text || ""))).map((e) => e.position || e.startPoint).filter(Boolean);
      const seen = new Set();
      posm.forEach((p, i) => {
        if (seen.has(i)) return;
        const grp = [i]; seen.add(i);
        for (let k = 0; k < grp.length; k++) posm.forEach((q, j) => { if (!seen.has(j) && Math.hypot(q.x - posm[grp[k]].x, q.y - posm[grp[k]].y) < 1200) { seen.add(j); grp.push(j); } });
        if (grp.length < 3) return;
        const xs = grp.map((j) => posm[j].x), ys = grp.map((j) => posm[j].y);
        const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
        if (nearCounted(c, 200)) return; // still a block (the labels are inside it)
        const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), wide = w >= h;
        const hx = (wide ? w + 1150 : h + 500) / 2, hy = (wide ? h + 500 : w + 1150) / 2; // about 2550 x 880
        countedSpecials.push({ block: `화장품 POSM ${grp.length}개 (분해된 평대)`, name: "화장품 평대", cat: "화장품/미용", n: 6, group: "특화집기", wb: { x0: c.x - hx, y0: c.y - hy, x1: c.x + hx, y1: c.y + hy }, fromText: true });
      });
    }
    const inside = (a, b) => { const cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2; return cx > b.x0 && cx < b.x1 && cy > b.y0 && cy < b.y1; };
    const excluded = [];
    const kept = fixtures.filter((f) => { const s = specials.find((s) => inside(f.wb, s.wb)); if (s) { excluded.push({ code: f.code, reason: s.name }); return false; } return true; });

    // faces: corners order = local (x0,y0),(x1,y0),(x1,y1),(x0,y1); bottom edge c0-c1 faces local -y, top edge c3-c2 faces +y
    const faces = [];
    kept.forEach((f, fi) => {
      const [c0, c1, c2, c3] = f.corners;
      const mk = (A, B, Opp, side) => {
        const ex = B.x - A.x, ey = B.y - A.y, w = Math.hypot(ex, ey), ux = ex / w, uy = ey / w;
        let nx = -uy, ny = ux; // outward: away from opposite edge
        if ((Opp.x - A.x) * nx + (Opp.y - A.y) * ny > 0) { nx = -nx; ny = -ny; }
        return { fi, side, A, ux, uy, nx, ny, w };
      };
      const sides = [mk(c0, c1, c3, "a"), mk(c3, c2, c0, "b")];
      const single = f.ge || f.height >= 2100;
      f.single = single;
      f.sides = sides;
    });

    // a side is blocked when another fixture sits right in front of it (back-to-back, wall backs)
    const inRect = (p, f) => {
      const [c0, c1, , c3] = f.corners;
      const ax = c1.x - c0.x, ay = c1.y - c0.y, bx = c3.x - c0.x, by = c3.y - c0.y;
      const u = ((p.x - c0.x) * ax + (p.y - c0.y) * ay) / (ax * ax + ay * ay);
      const v = ((p.x - c0.x) * bx + (p.y - c0.y) * by) / (bx * bx + by * by);
      return u > 0 && u < 1 && v > 0 && v < 1;
    };
    kept.forEach((f) => f.sides.forEach((s) => {
      const p = { x: s.A.x + s.ux * s.w / 2 + s.nx * 60, y: s.A.y + s.uy * s.w / 2 + s.ny * 60 };
      s.blocked = kept.some((o) => o !== f && inRect(p, o));
    }));
    const labels = collectLabels(dxf.entities || []).filter((L) => !kept.some((o) => inRect(L, o)));
    // a fixture with no fixed category takes the nearest label (the page maps it with its mapping table)
    for (const sp of countedSpecials) {
      if (sp.cat) continue;
      const b = sp.wb; let bd = 2500;
      for (const L of labels) { const d = Math.hypot(Math.max(0, b.x0 - L.x, L.x - b.x1), Math.max(0, b.y0 - L.y, L.y - b.y1)); if (d < bd) { bd = d; sp.near = L.t; } }
    }
    // assign each label to the closest face side in front of it
    const DMAX = 1150, TOL = 60;
    const hits = new Map();
    for (const L of labels) {
      if (L.h >= 300) continue; // large zone lettering is not an item label
      let best = null;
      kept.forEach((f) => f.sides.forEach((s) => {
        if (s.blocked) return;
        const px = L.x - s.A.x, py = L.y - s.A.y;
        const u = px * s.ux + py * s.uy, d = px * s.nx + py * s.ny;
        if (u < -TOL || u > s.w + TOL || d < -40 || d > DMAX) return;
        if (!best || d < best.d) best = { f, s, d, u };
      }));
      if (!best) continue;
      // a label sitting closer to another fixture (special fixture, table) describes that fixture, not the gondola
      const dOther = Math.min(Infinity, ...others.map((o) => {
        const dx = Math.max(o.wb.x0 - L.x, 0, L.x - o.wb.x1), dy = Math.max(o.wb.y0 - L.y, 0, L.y - o.wb.y1);
        return Math.hypot(dx, dy);
      }));
      if (dOther < best.d) continue;
      const key = kept.indexOf(best.f) + best.s.side;
      if (!hits.has(key)) hits.set(key, []);
      hits.get(key).push({ t: L.t, d: best.d });
    }
    // build face list
    kept.forEach((f, i) => {
      const la = hits.get(i + "a") || [], lb = hits.get(i + "b") || [];
      const txt = (arr) => arr.sort((x, y) => x.d - y.d).map((x) => x.t).join(" / ");

      if (f.single) {
        const open = f.sides.find((s) => !s.blocked) || f.sides[0];
        const pick = la.length >= lb.length && la.length ? ["a", la] : lb.length ? ["b", lb] : [open.side, []];
        faces.push({ fi: i, side: pick[0], f, label: txt(pick[1]) });
      } else {
        faces.push({ fi: i, side: "a", f, label: txt(la) });
        faces.push({ fi: i, side: "b", f, label: txt(lb) });
      }
    });
    // gondola runs (touching fixtures) with no item label at all are season fixtures
    const touchB = (a, b) => a.x0 <= b.x1 + 30 && b.x0 <= a.x1 + 30 && a.y0 <= b.y1 + 30 && b.y0 <= a.y1 + 30;
    const grp = kept.map((_, i) => i);
    const gf = (i) => (grp[i] === i ? i : (grp[i] = gf(grp[i])));
    for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) if (touchB(kept[i].wb, kept[j].wb)) grp[gf(i)] = gf(j);
    const labeled = new Set();
    faces.forEach((fc) => { if (fc.label) labeled.add(gf(fc.fi)); });
    faces.forEach((fc) => { if (!labeled.has(gf(fc.fi))) { fc.forceCat = "시즌"; fc.src = "빈 곤돌라"; } });
    // inherit labels from adjacent collinear faces
    const sideOf = (fc) => fc.f.sides.find((s) => s.side === fc.side);
    for (let pass = 0; pass < 6; pass++) {
      for (const fc of faces) {
        if (fc.label || fc.forceCat) continue;
        const s = sideOf(fc);
        let best = null;
        for (const o of faces) {
          if (o === fc || !o.label || o.inherited === pass + 1) continue;
          const t = sideOf(o);
          if (s.nx * t.nx + s.ny * t.ny < 0.99) continue;
          const dx = t.A.x - s.A.x, dy = t.A.y - s.A.y;
          if (Math.abs(dx * s.nx + dy * s.ny) > 80) continue;
          const u = dx * s.ux + dy * s.uy;
          const gap = u >= 0 ? u - s.w : -u - t.w;
          if (gap > 120) continue;
          const dist = Math.abs(u);
          if (!best || dist < best.dist) best = { o, dist };
        }
        if (best) { fc.label = best.o.label; fc.inherited = pass + 1; }
      }
    }
    faces.forEach((fc) => { if (fc.label) fc.src = fc.inherited ? "옆 칸" : "도면"; });
    // ends / short pieces: take label from a touching fixture
    const touch = (a, b) => a.x0 <= b.x1 + 30 && b.x0 <= a.x1 + 30 && a.y0 <= b.y1 + 30 && b.y0 <= a.y1 + 30;
    const mid = (fc) => { const s = sideOf(fc); return { x: s.A.x + s.ux * s.w / 2, y: s.A.y + s.uy * s.w / 2 }; };
    for (const fc of faces) {
      if (fc.label || fc.forceCat) continue;
      const m = mid(fc); let best = null;
      for (const o of faces) {
        if (!o.label || o.src === "붙은 집기" || o.f === fc.f || !touch(fc.f.wb, o.f.wb)) continue;
        const n = mid(o), dist = Math.hypot(n.x - m.x, n.y - m.y);
        if (!best || dist < best.dist) best = { o, dist };
      }
      if (best) { fc.label = best.o.label; fc.src = "붙은 집기"; }
    }
    faces.forEach((fc) => {
      const s = sideOf(fc); fc.cx = s.A.x + s.ux * s.w / 2 + s.nx * 300; fc.cy = s.A.y + s.uy * s.w / 2 + s.ny * 300;
      fc.code = fc.f.code; fc.height = fc.f.height; fc.wall = fc.f.height >= 2100;
    });
    // face lines: faces on the same side line of touching bays, ordered along the line,
    // with the end cap (a perpendicular face touching the line end) where there is one
    const chains = [];
    {
      const S = faces.map(sideOf), seen = new Set();
      const along = (i, j) => { const s = S[i], t = S[j]; return (t.A.x - s.A.x) * s.ux + (t.A.y - s.A.y) * s.uy; };
      const sameLine = (i, j) => {
        const s = S[i], t = S[j];
        if (s.nx * t.nx + s.ny * t.ny < 0.99) return false;
        return Math.abs((t.A.x - s.A.x) * s.nx + (t.A.y - s.A.y) * s.ny) <= 80;
      };
      for (let i = 0; i < faces.length; i++) {
        if (seen.has(i)) continue;
        // collect connected same-line faces
        const comp = [i]; seen.add(i);
        for (let k = 0; k < comp.length; k++) {
          const a = comp[k];
          for (let j = 0; j < faces.length; j++) {
            if (seen.has(j) || !sameLine(a, j)) continue;
            const u = along(a, j), gap = u >= 0 ? u - S[a].w : -u - S[j].w;
            if (gap <= 120) { seen.add(j); comp.push(j); }
          }
        }
        comp.sort((p, q) => along(i, p) - along(i, q));
        const cap = (idx, dir) => {
          const s = S[idx];
          const ex = s.A.x + s.ux * (dir > 0 ? s.w : 0) + s.nx * 300, ey = s.A.y + s.uy * (dir > 0 ? s.w : 0) + s.ny * 300;
          let best = null;
          faces.forEach((o, j) => {
            const t = S[j];
            if (Math.abs(s.nx * t.nx + s.ny * t.ny) > 0.2) return;
            if (!touch(faces[idx].f.wb, o.f.wb)) return;
            const mx = t.A.x + t.ux * t.w / 2, my = t.A.y + t.uy * t.w / 2, dist = Math.hypot(mx - ex, my - ey);
            if (dist < 900 && (!best || dist < best.dist)) best = { j, dist };
          });
          return best ? best.j : null;
        };
        chains.push({ ids: comp, start: cap(comp[0], -1), end: cap(comp[comp.length - 1], 1) });
      }
    }
    return { faces, excluded, specials, labels, chains, countedSpecials };
  }

  // words that usually mean cosmetics but also show up elsewhere (hand tools, car body …):
  // far from the cosmetics zone they are sent to 확인 필요
  const COSMETIC_WORDS = ["바디", "핸드", "스킨케어", "슬로우에이징", "더마", "마스크팩", "헤어케어", "BODY", "HAND", "SKINCARE", "SLOWAGING", "SLOWAHING", "DERMA", "MASKPACK", "HAIRCARE"];
  const hasCosmeticWord = (label) => { const s = (label || "").replace(/\s/g, "").toUpperCase(); return COSMETIC_WORDS.some((w) => s.includes(w)); };

  function categorize(label, map) {
    const s = (label || "").replace(/[\s'’‘`]/g, "").toUpperCase(); // any case, spaces and apostrophes ignored (MEN'S CARE = MENSCARE)
    if (!s) return "";
    let best = null;
    for (const [k, c] of map) {
      const kk = k.replace(/[\s'’‘`]/g, "").toUpperCase();
      if (kk && s.includes(kk) && (!best || kk.length > best[0].length)) best = [kk, c];
    }
    return best ? best[1] : "";
  }

  // category + whether a merged label points to more than one category
  function judge(label, map) {
    const cat = categorize(label, map);
    const parts = (label || "").split(" / ");
    const alts = [...new Set(parts.map((p) => categorize(p, map)).filter(Boolean))];
    return { cat, mixed: parts.length > 1 && alts.length > 1, alts };
  }

  // a short run (1-2 faces) of one category sandwiched by the same other category on both ends
  // is almost always a misread: give it the surrounding category. Returns {faceIndex: category}.
  function smooth(chains, catOf, locked) {
    const out = {};
    for (const ch of chains) {
      const seq = ch.ids.map((i) => ({ i, c: catOf(i) }));
      const before = ch.start !== null ? catOf(ch.start) : null, after = ch.end !== null ? catOf(ch.end) : null;
      let k = 0;
      while (k < seq.length) {
        let m = k; while (m + 1 < seq.length && seq[m + 1].c === seq[k].c) m++;
        const len = m - k + 1;
        const L = k > 0 ? seq[k - 1].c : before, R = m < seq.length - 1 ? seq[m + 1].c : after;
        const lenOk = len <= 2 && seq.length >= len + 2 - (L === before ? 1 : 0) - (R === after ? 1 : 0);
        if (len <= 2 && L && R && L === R && L !== seq[k].c && lenOk && L !== "시즌" && seq[k].c !== "시즌") {
          for (let x = k; x <= m; x++) if (!locked(seq[x].i)) out[seq[x].i] = L;
        }
        k = m + 1;
      }
    }
    return out;
  }

  // ---------- floors: one DXF holding several floor plans (1층, 2층, 3층 …) side by side ----------
  // plans are split where the fixtures leave a wide empty band; each plan takes the nearest "N층 / NF" text as its name
  function floorWord(t) {
    const s = cleanMText(String(t || "")).trim();
    if (s.length > 30) return null;
    let m = s.match(/(?:^|[^0-9A-Za-z])(?:지하\s*(\d{1,2})\s*층|B(\d{1,2})\s*(?:층|F)?(?![0-9A-Za-z]))/i);
    if (m) { const n = +(m[1] || m[2]); return { name: `지하${n}층`, num: -n }; }
    m = s.match(/(?:^|[^0-9A-Za-z\-])(\d{1,2})\s*(?:층|F(?![0-9A-Za-z]))/i);
    if (m) return { name: `${+m[1]}층`, num: +m[1] };
    return null;
  }
  function detectFloors(res, dxf) {
    const boxes = [];
    const fx = new Map(); res.faces.forEach((f) => fx.set(f.fi, f.f.wb));
    fx.forEach((wb) => boxes.push(wb));
    (res.countedSpecials || []).forEach((s) => boxes.push(s.wb));
    if (boxes.length < 2) return [];
    const ext = (bs) => bs.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    const split = (bs, depth) => {
      if (bs.length < 6 || depth > 4) return [bs];
      const e = ext(bs);
      let best = null;
      for (const ax of ["x", "y"]) {
        const lo = ax + "0", hi = ax + "1", span = e[hi] - e[lo];
        const iv = bs.map((b) => [b[lo], b[hi]]).sort((p, q) => p[0] - q[0]);
        let end = iv[0][1];
        for (let k = 1; k < iv.length; k++) {
          const gap = iv[k][0] - end;
          if (gap > Math.max(8000, span * 0.12) && (!best || gap > best.gap)) best = { ax, at: (end + iv[k][0]) / 2, gap };
          end = Math.max(end, iv[k][1]);
        }
      }
      if (!best) return [bs];
      const a = bs.filter((b) => (b[best.ax + "0"] + b[best.ax + "1"]) / 2 < best.at), c = bs.filter((b) => (b[best.ax + "0"] + b[best.ax + "1"]) / 2 >= best.at);
      // a handful of stray fixtures far away is not a floor
      if (Math.min(a.length, c.length) < 6) return [bs];
      return split(a, depth + 1).concat(split(c, depth + 1));
    };
    const groups = split(boxes, 0);
    if (groups.length < 2) return [];
    // floor-name texts (top level only)
    const words = [];
    for (const e of dxf.entities || []) {
      if (e.type !== "TEXT" && e.type !== "MTEXT") continue;
      const w = floorWord(e.text); if (!w) continue;
      const p = e.startPoint || e.position; if (!p) continue;
      words.push({ ...w, x: p.x, y: p.y, h: e.textHeight || e.height || 0 });
    }
    const fl = groups.map((g, k) => {
      const box = ext(g), w = box.x1 - box.x0, h = box.y1 - box.y0, m = Math.max(w, h) * 0.35;
      const near = words.filter((t) => t.x > box.x0 - m && t.x < box.x1 + m && t.y > box.y0 - m && t.y < box.y1 + m);
      // the biggest, then nearest floor word decides the name
      const dist = (t) => Math.max(0, box.x0 - t.x, t.x - box.x1) + Math.max(0, box.y0 - t.y, t.y - box.y1);
      near.sort((p, q) => (q.h - p.h) || (dist(p) - dist(q)));
      return { box, name: near.length ? near[0].name : null, num: near.length ? near[0].num : null, ord: k };
    });
    const names = fl.map((f) => f.name).filter(Boolean);
    const named = names.length === fl.length && new Set(names).size === names.length;
    if (named) fl.sort((a, b) => a.num - b.num);
    else {
      // reading order: left to right, then top to bottom
      fl.sort((a, b) => (Math.abs(a.box.y1 - b.box.y1) > Math.max(a.box.y1 - a.box.y0, b.box.y1 - b.box.y0) / 2 ? b.box.y1 - a.box.y1 : a.box.x0 - b.box.x0));
      fl.forEach((f, k) => { f.name = `${k + 1}층`; f.guessed = true; });
    }
    return fl.map((f, k) => ({ id: k, name: f.name, guessed: !!f.guessed, box: f.box }));
  }
  function floorOf(wb, floors) {
    if (!floors || !floors.length) return null;
    const cx = (wb.x0 + wb.x1) / 2, cy = (wb.y0 + wb.y1) / 2;
    let best = null, bd = Infinity;
    for (const f of floors) {
      const b = f.box, d = Math.max(0, b.x0 - cx, cx - b.x1) + Math.max(0, b.y0 - cy, cy - b.y1);
      if (d < bd) { bd = d; best = f.id; }
    }
    return best;
  }

  const api = { analyze, categorize, judge, smooth, detectFloors, floorOf, floorWord, hasCosmeticWord, COSMETIC_WORDS, SPECIAL_RULES, OTHER_TEXT_RULES, SPECIAL_TEXT_RULES, DEFAULT_MAP, DEFAULT_CATS, cleanMText };
  if (typeof module !== "undefined") module.exports = api; else root.GFC = api;
})(this);
