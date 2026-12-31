// Auto layout engine: walls + doors DXF -> checkout + gondolas
(function (root) {
  const POST = 25;
  const DEF = {
    grid: 50,
    wallH: 26, centerH: 15, highH: 17,
    aisle: 950, aisleMax: 1300,   // between center runs: packed at the low end, spread up to the high end
    perim: 1000, perimMax: 1500,   // wall (gondola front) to island
    cross: 1200, crossMax: 1500,   // cross aisle between runs in one row
    colInRun: true,     // a column may stand inside a run of gondolas (the run stops flush on each side)
    spread: true,       // spread rows and stretch run ends so no aisle is left wider than its range
    wallSideMax: 1500,  // a wall (gondola front) to the side of a center run never wider than this when it can be helped
    main: 1500,         // 주동선 width; 0 = none
    maxGap: 1600,       // no aisle wider than this
    mainH: 0,           // 12-21: 주동선 옆 높이 규칙 삭제 (0 = 쓰지 않음). 벽면집기 옆 = highH, 나머지 = centerH
    mukt: false,        // draw leftover wall length as 먹통 (off: just leave the margin)
    head: true,         // a run on the 주동선 axis where it ends, GE facing the aisle
    headUnits: "auto",  // run length in the band at the 주동선's end (auto = 한 줄 최대 칸수 - 1)
    attach: true,       // the end of a center run that faces a wall gondola gets no GE (aisle kept)
    mainAxis: "auto",   // auto | x | y
    mainPoint: null,    // {x,y} override
    mains: "auto",      // number of 주동선: auto (500평 이상 2, 900평 이상 3) or 1–4
    mainsDir: "par",    // extra 주동선: par (parallel to the first) | cross (across it)
    mainPoints: null,   // [{x,y}] positions for the extra 주동선 (manual)
    maxUnits: 8,        // modules per center run (finished layouts: 7 at most; 7 scored less like them than 8)
    geSize: "auto",     // GE end width: "auto" (500평 이상 GE-9, 미만 GE-7) | 9 (GE-9, 900) | 7 (GE-7, 700)
    colAlign: true,     // line the rows and the 주동선 up with the column grid
    ge: true,
    orient: "mix",      // mix (zones may differ) | auto (one direction) | h | v
    checkout: true, kiosks: 4, pos: 1,
    entranceClear: 2500, doorClear: 1200,
    entrance: null,     // {x,y} override
    floorPoint: null,   // {x,y} pick sales floor
    gapClose: 2000,     // close wall gaps up to this width when finding the floor
  };
  const WALL_D = 470, CEN_D = 890, GE_D = 470, WALL_END = 30;
  // 한 줄 최대 칸수 counts the GE ends too (user 12-18: '엔드 포함된 개수')
  // 엔드에 가까운 쪽은 좁은 폭, 멀수록 넓은 폭 (user 12-18): GE at the start → narrow first; at the end → narrow
  // last; at both → narrow at both ends, wide in the middle; no GE → as laid
  // (12-29: 양쪽 엔드인 줄이 벽면 집기와 마주보면, 그 엔드 쪽이 넓고 먼 쪽부터 좁게 — 아래 놓는 곳에서 wideAt으로)
  const ordMods = (mods, gS, gE) => {
    if (!gS && !gE) return mods;
    const a = mods.slice().sort((x, y) => x - y);
    if (gS && !gE) return a;
    if (gE && !gS) return a.reverse();
    const head = [], tail = []; a.forEach((m, i) => (i % 2 ? tail : head).push(m));
    return head.concat(tail.reverse());
  };
  const nU = (r) => r.mods.length + (r.geS ? 1 : 0) + (r.geE ? 1 : 0); // wall runs: 0~30 left at each end

  // ---------- geometry extraction ----------
  const DOOR_RE = /door|도어|출입문|방화문|자동문|^문$/i;
  const WIN_RE = /window|윈도우|유리|glass|창호|샷시|섀시|커튼월|^wid$|_win\b|fl_win/i;
  const WALL_RE = /벽|wall|기둥|column|col$/i;
  const FLOOR_RE = /바닥|tile|타일/i;
  const COL_RE = /^col|[$_ -]col$|기둥|column|stel|steel/i;
  const ENTRY_RE = /자동문|입구|entrance|entry|main.?door/i;
  const DIM_LAYER_RE = /dim|치수/i;
  const SKIP_LAYER_RE = /dim|치수|text|글씨|해치|hatch|카테고리|^defpoints$|중앙선|조경|수목|히든|hidden|^hid$/i;
  const HAT_RE = /(^|[-_ $])hat([-_ (]|$)/i; // A-HAT(타일·점자블럭 등 해치 레이어)에 직접 그린 선은 빼요 (12-30). 블록째 이 레이어에 넣은 것(기둥 등)은 그대로 // hidden lines (overhead bars, beams) are not on the floor
  // grid / centre lines (기준선): they may close the building outline when the floor is found, but are never walls inside it
  const GRID_RE = /중심선|^cen$|[-_$ ]cen$|^cen[-_(]|axis|grid|그리드/i;
  function extract(dxf, opt0 = {}) {
    const segs = [], labels = [], evLabels = [], slideDoors = [], autoLeaves = [];
    // 도면에 그려 둔 계산대(블록 이름이나 블록 안 글자로 알아봐요) — 12-30 울주삼남교동점
    const coBoxes = [], insBoxes = [], coCache = {};
    const CO_NAME_RE = /계산대|포스대|카운터|counter|checkout|cashier|키오스크|kiosk|셀프\s*계산|(^|[^a-z])pos([^a-z]|$)/i, CO_TEXT_RE = /계산대|포스대|키오스크|(^|[^a-z])POS([^a-z]|$)/i;
    const isCoBlock = (name) => {
      if (name in coCache) return coCache[name];
      const b = blocks[name]; let v = CO_NAME_RE.test(name);
      if (!v && b) v = (b.entities || []).some((x) => (x.type === "TEXT" || x.type === "MTEXT") && CO_TEXT_RE.test(String(x.text || "")));
      return (coCache[name] = v);
    };
    const layers = (dxf.tables && dxf.tables.layer && dxf.tables.layer.layers) || {};
    const hidden = (l) => { const L = layers[l]; return L && (L.visible === false || L.frozen); };
    const blocks = dxf.blocks || {};
    const id = (p) => p;
    function arcPts(c, r, a0, a1, xf) {
      let da = a1 - a0; while (da <= 0) da += Math.PI * 2;
      const n = Math.max(4, Math.ceil(da / (Math.PI / 12)));
      const pts = []; for (let i = 0; i <= n; i++) { const a = a0 + da * i / n; pts.push(xf({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) })); }
      return pts;
    }
    let curEntry = false;
    function poly(pts, closed, layer, kind) {
      const x = curEntry ? { entry: true } : null;
      for (let i = 0; i + 1 < pts.length; i++) segs.push(Object.assign({ x1: pts[i].x, y1: pts[i].y, x2: pts[i + 1].x, y2: pts[i + 1].y, layer, kind }, x));
      if (closed && pts.length > 2) segs.push(Object.assign({ x1: pts[pts.length - 1].x, y1: pts[pts.length - 1].y, x2: pts[0].x, y2: pts[0].y, layer, kind }, x));
    }
    function bulgePts(vs, closed) {
      const out = [];
      const n = vs.length;
      for (let i = 0; i < n; i++) {
        const a = vs[i]; out.push({ x: a.x, y: a.y });
        const b = vs[(i + 1) % n];
        if (a.bulge && (i + 1 < n || closed)) {
          const th = 4 * Math.atan(a.bulge), dx = b.x - a.x, dy = b.y - a.y, ch = Math.hypot(dx, dy);
          if (ch > 0) {
            const r = ch / (2 * Math.sin(th / 2)), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            const h = r * Math.cos(th / 2), cx = mx - dy / ch * h, cy = my + dx / ch * h;
            const a0 = Math.atan2(a.y - cy, a.x - cx), steps = Math.max(2, Math.ceil(Math.abs(th) / (Math.PI / 12)));
            for (let k = 1; k < steps; k++) { const t = a0 + th * k / steps; out.push({ x: cx + Math.abs(r) * Math.cos(t), y: cy + Math.abs(r) * Math.sin(t) }); }
          }
        }
      }
      return out;
    }
    function walk(ents, xf, inhLayer, inhKind, depth, inhEntry) {
      for (const e of ents || []) {
        let layer = e.layer === "0" && inhLayer ? inhLayer : e.layer;
        if ((e.type === "TEXT" || e.type === "MTEXT")) { const t = e.type;
        if ((t === "TEXT" || t === "MTEXT") && /E\s*\/\s*V|엘리베이터|승강기|ELEV|LIFT/i.test(String(e.text || "").replace(/\\[A-Za-z][^;]*;|[{}]/g, ""))) {
          const p0 = e.startPoint || e.position; if (p0) evLabels.push(xf(p0));
        }
        if ((t === "TEXT" || t === "MTEXT") && /입\s*구|entrance/i.test(String(e.text || "").replace(/\\[A-Za-z][^;]*;|[{}]/g, "")) && !/출\s*입\s*금지/.test(e.text || "")) {
          const p0 = e.startPoint || e.position; if (p0) labels.push(xf(p0));
        }
        }
        if (hidden(e.layer)) continue;
        // the entity's own layer wins: glass and wall lines inside a door block stay glass / wall
        const own = e.layer || "";
        // floor-finish outlines (바닥타일) bound areas like a rest zone but are not walls to stand gondolas on
        // free-standing columns block fixtures but don't take wall gondolas
        let kind = COL_RE.test(own) || COL_RE.test(inhLayer || "") ? "column" : FLOOR_RE.test(own) ? "floor" : DOOR_RE.test(own) ? "door" : WIN_RE.test(own) ? "window" : WALL_RE.test(own) ? "wall" : (inhKind || (DOOR_RE.test(layer || "") ? "door" : WIN_RE.test(layer || "") ? "window" : "wall"));
        if (inhKind === "checkout" && kind !== "door") kind = "checkout"; // 그려 둔 계산대: 막는 것이지만 벽은 아니에요
        // 치수 레이어에 그린 가벽선 (user 12-31 부천내동점: 가벽을 '치수선' 레이어에 그림): 선·폴리선만 후보로 두고,
        // 벽처럼 두 줄로 나란히 그려진 것만 끝에서 벽으로 살려요 (치수 개체·글씨·외톨이 선은 그대로 빼요)
        if (SKIP_LAYER_RE.test(layer || "") && kind === "wall") {
          if (!(DIM_LAYER_RE.test(layer || "") && (e.type === "LINE" || e.type === "LWPOLYLINE" || e.type === "POLYLINE") && opt0.dimWalls !== false)) continue;
          kind = "dimcand";
        }
        if (HAT_RE.test(own) && kind === "wall" && e.type !== "INSERT") continue;
        if (kind === "wall" && GRID_RE.test(layer || "")) kind = "grid";
        const entry = inhEntry || false;
        const t = e.type;
        curEntry = entry;
        if (t === "LINE") { const v = e.vertices; if (v && v.length >= 2) poly([xf(v[0]), xf(v[1])], false, layer, kind); }
        else if (t === "LWPOLYLINE" || t === "POLYLINE") {
          if (e.is3dPolygonMesh || e.isPolyfaceMesh) continue;
          const vs = (e.vertices || []).filter((v) => isFinite(v.x) && isFinite(v.y));
          if (vs.length < 2) continue;
          let k2 = kind;
          // 자동문 문짝 (user 12-31 강서): 유리·창·문 레이어의 닫힌 얇은 사각형(두께 35 이하, 길이 600~1500)
          if (e.shape && kind === "window" && vs.length >= 4 && vs.length <= 5) { // 문 레이어 문짝은 원래 문으로 알아봐요
            const pp = vs.map(xf); const xs = pp.map((q) => q.x), ys = pp.map((q) => q.y);
            const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
            if (Math.min(w, h) <= 35 && Math.min(w, h) > 3 && Math.max(w, h) >= 600 && Math.max(w, h) <= 1500) autoLeaves.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
          }
          if (e.shape && kind === "wall" && vs.length <= 8) {
            const pp = vs.map(xf); const xs = pp.map((q) => q.x), ys = pp.map((q) => q.y);
            // 얇은 사각형(한 변 250 미만)은 기둥이 아니라 벽 조각이에요 (user 12-31 부천내동점: 기둥 옆 내벽 762x200을 기둥으로 읽어 벽면 곤돌라가 빠졌음)
            if (Math.max(...xs) - Math.min(...xs) < 1300 && Math.max(...ys) - Math.min(...ys) < 1300 && Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= 250) k2 = "column";
          }
          poly(bulgePts(vs, e.shape).map(xf), e.shape, layer, k2);
        }
        else if (t === "ARC") { // 원호는 중심·반지름을 기억해요 (작은 수납장 문 열림선을 알아보려고, 12-31 울주 사다리 보관함)
          const ap = arcPts(e.center, e.radius, e.startAngle, e.endAngle, xf), c = xf(e.center), n0 = segs.length;
          poly(ap, false, layer, kind);
          const R = ap.length ? Math.hypot(ap[0].x - c.x, ap[0].y - c.y) : 0;
          for (let k = n0; k < segs.length; k++) { segs[k].arcC = c; segs[k].arcR = R; }
        }
        else if (t === "CIRCLE") poly(arcPts(e.center, e.radius, 0, Math.PI * 2, xf), true, layer, kind);
        else if (t === "SOLID" && e.points) { const p = e.points.filter(Boolean); if (p.length >= 3) poly([p[0], p[1], p[3] || p[2], p[2]].map(xf), true, layer, kind); }
        else if (t === "INSERT" && depth < 8) {
          const b = blocks[e.name]; if (!b) continue;
          if (/^\*/.test(e.name) && !/^\*U/i.test(e.name)) continue; // dimension blocks etc.
          const bk = COL_RE.test(e.name) ? "column" : DOOR_RE.test(e.name) ? "door" : WIN_RE.test(e.name) ? "window" : kind;
          const ent2 = entry || ENTRY_RE.test(e.name);
          const base = b.position || { x: 0, y: 0 };
          const sx = e.xScale || 1, sy = e.yScale || 1, r = (e.rotation || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
          const pos = e.position || { x: 0, y: 0 };
          const cols = Math.max(1, e.columnCount || 1), rows = Math.max(1, e.rowCount || 1);
          const isCo = inhKind !== "checkout" && isCoBlock(e.name);
          for (let ci = 0; ci < cols; ci++) for (let ri = 0; ri < rows; ri++) {
            const ox = ci * (e.columnSpacing || 0), oy = ri * (e.rowSpacing || 0);
            const lx = (p) => { const x = (p.x - base.x) * sx + ox, y = (p.y - base.y) * sy + oy; return xf({ x: pos.x + x * c - y * s, y: pos.y + x * s + y * c }); };
            const n0 = segs.length, lb0 = labels.length, eb0 = evLabels.length;
            walk(b.entities, lx, layer, isCo ? "checkout" : bk === "wall" ? inhKind : bk, depth + 1, ent2);
            // 미닫이문 (user 12-31 스퀘어원 '오른쪽문'): 블록 안에 'OPEN' 글자(화살표와 함께)가 있으면 문 자리와 글자 위치를 기억해요
            if (segs.length > n0) {
              const ot = (b.entities || []).find((x) => (x.type === "TEXT" || x.type === "MTEXT") && /^\s*open\s*$/i.test(String(x.text || "").replace(/\\[A-Za-z][^;]*;|[{}]/g, "")));
              if (ot && (ot.startPoint || ot.position)) {
                let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
                for (let k = n0; k < segs.length; k++) { const q = segs[k]; x0 = Math.min(x0, q.x1, q.x2); x1 = Math.max(x1, q.x1, q.x2); y0 = Math.min(y0, q.y1, q.y2); y1 = Math.max(y1, q.y1, q.y2); }
                const tp = lx(ot.startPoint || ot.position);
                if (Math.max(x1 - x0, y1 - y0) <= 6000) slideDoors.push({ x0, y0, x1, y1, tx: tp.x, ty: tp.y, name: e.name });
              }
            }
            if (segs.length > n0) {
              let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
              for (let k = n0; k < segs.length; k++) { const q = segs[k]; x0 = Math.min(x0, q.x1, q.x2); x1 = Math.max(x1, q.x1, q.x2); y0 = Math.min(y0, q.y1, q.y2); y1 = Math.max(y1, q.y1, q.y2); }
              if (isCo && Math.max(x1 - x0, y1 - y0) > 8000) {
                // 계산대 글자가 든 큰 블록(평면도 전체 등)은 계산대가 아니에요: 원래대로 다시 읽어요
                segs.length = n0; labels.length = lb0; evLabels.length = eb0;
                walk(b.entities, lx, layer, bk === "wall" ? inhKind : bk, depth + 1, ent2);
              } else if (isCo) coBoxes.push({ x0, y0, x1, y1, name: e.name });
              else if (Math.max(x1 - x0, y1 - y0) <= 3500) insBoxes.push({ x0, y0, x1, y1, name: e.name, layer: e.layer || "" });
            }
          }
        }
      }
    }
    walk(dxf.entities, id, null, null, 0);
    {
      // 치수 레이어 선 중 벽(가벽)인 것: 축에 나란하고, 60~260 떨어진 나란한 짝(후보끼리 또는 벽선)이 길이의 절반 이상 겹치면 벽.
      // 짝이 있는 선 끝을 막는 짧은 마구리 선(260 이하, 양 끝이 살린 선에 닿음)도 벽
      const cand = segs.filter((q) => q.kind === "dimcand"), walls0 = segs.filter((q) => q.kind === "wall");
      const ax = (q) => Math.abs(q.x1 - q.x2) < 1 ? "v" : Math.abs(q.y1 - q.y2) < 1 ? "h" : null;
      const keep = new Set();
      const pool = cand.concat(walls0.filter((q) => ax(q)));
      for (const q of cand) {
        const a = ax(q); if (!a) continue; const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1); if (L < 300) continue;
        const lo = a === "h" ? Math.min(q.x1, q.x2) : Math.min(q.y1, q.y2), hi = a === "h" ? Math.max(q.x1, q.x2) : Math.max(q.y1, q.y2), c = a === "h" ? q.y1 : q.x1;
        if (pool.some((o) => o !== q && ax(o) === a && (() => { const oc = a === "h" ? o.y1 : o.x1, d = Math.abs(oc - c); if (d < 60 || d > 260) return false; const olo = a === "h" ? Math.min(o.x1, o.x2) : Math.min(o.y1, o.y2), ohi = a === "h" ? Math.max(o.x1, o.x2) : Math.max(o.y1, o.y2); return Math.min(hi, ohi) - Math.max(lo, olo) >= 0.5 * Math.min(L, ohi - olo); })())) keep.add(q);
      }
      const touches = (x, y) => [...keep].some((o) => { const L2 = (o.x2 - o.x1) ** 2 + (o.y2 - o.y1) ** 2; const t = L2 ? Math.max(0, Math.min(1, ((x - o.x1) * (o.x2 - o.x1) + (y - o.y1) * (o.y2 - o.y1)) / L2)) : 0; return Math.hypot(o.x1 + (o.x2 - o.x1) * t - x, o.y1 + (o.y2 - o.y1) * t - y) < 5; });
      for (const q of cand) if (!keep.has(q) && Math.hypot(q.x2 - q.x1, q.y2 - q.y1) <= 260 && touches(q.x1, q.y1) && touches(q.x2, q.y2)) keep.add(q);
      for (let k = segs.length - 1; k >= 0; k--) if (segs[k].kind === "dimcand") { if (keep.has(segs[k])) segs[k].kind = "wall"; else segs.splice(k, 1); }
    }
    const out = segs.filter((s) => isFinite(s.x1 + s.y1 + s.x2 + s.y2));
    out.entryLabels = labels.filter((p) => isFinite(p.x + p.y));
    out.evLabels = evLabels.filter((p) => isFinite(p.x + p.y));
    out.autoLeaves = autoLeaves.filter((q) => isFinite(q.x0 + q.y0 + q.x1 + q.y1));
    out.slideDoors = slideDoors.filter((q) => isFinite(q.x0 + q.y0 + q.x1 + q.y1 + q.tx + q.ty));
    out.coBoxes = coBoxes.filter((q) => isFinite(q.x0 + q.y0 + q.x1 + q.y1)); out.insBoxes = insBoxes.filter((q) => isFinite(q.x0 + q.y0 + q.x1 + q.y1));
    return out;
  }

  function dropFrame(segs) {
    // remove drawing frames: long segments lying on the overall bbox
    for (let it = 0; it < 3; it++) {
      const b = bboxSegs(segs); if (!b) return segs;
      const W = b.x1 - b.x0, H = b.y1 - b.y0, tol = Math.max(W, H) * 0.002 + 1;
      const onEdge = (s) => {
        const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
        if (Math.abs(s.y1 - s.y2) < tol && L > W * 0.5 && (Math.abs(s.y1 - b.y0) < tol || Math.abs(s.y1 - b.y1) < tol)) return true;
        if (Math.abs(s.x1 - s.x2) < tol && L > H * 0.5 && (Math.abs(s.x1 - b.x0) < tol || Math.abs(s.x1 - b.x1) < tol)) return true;
        return false;
      };
      // only a real drawing frame (long lines on at least three sides of the bbox) is dropped;
      // a store wall that happens to be the outermost line stays
      const sides = new Set();
      segs.forEach((s) => { if (!onEdge(s)) return; if (Math.abs(s.y1 - s.y2) < tol) sides.add(Math.abs(s.y1 - b.y0) < tol ? "b" : "t"); else sides.add(Math.abs(s.x1 - b.x0) < tol ? "l" : "r"); });
      if (sides.size < 3) return segs;
      const n = segs.filter((s) => !onEdge(s));
      if (n.length === segs.length) return segs;
      segs = n;
    }
    return segs;
  }
  // lines far away from the drawing (a door block inserted kilometres off, a stray copy) would blow the grid
  // up: keep what lies within 5 drawing-sizes of the middle of the drawing
  function dropStrays(segs) {
    if (segs.length < 50) return segs;
    const xs = [], ys = [];
    segs.forEach((s) => { xs.push((s.x1 + s.x2) / 2); ys.push((s.y1 + s.y2) / 2); });
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    const q = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
    const mx = q(xs, 0.5), my = q(ys, 0.5);
    const D = Math.max(q(xs, 0.9) - q(xs, 0.1), q(ys, 0.9) - q(ys, 0.1), 1e-6) * 5;
    const keep = segs.filter((s) => Math.max(Math.abs(s.x1 - mx), Math.abs(s.x2 - mx)) <= D && Math.max(Math.abs(s.y1 - my), Math.abs(s.y2 - my)) <= D);
    return keep.length > segs.length * 0.8 ? keep : segs;
  }
  function bboxSegs(segs) {
    if (!segs.length) return null;
    // robust bbox: ignore far outliers (2nd/98th percentile then pad)
    const xs = [], ys = [];
    segs.forEach((s) => { xs.push(s.x1, s.x2); ys.push(s.y1, s.y2); });
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    return { x0: xs[0], x1: xs[xs.length - 1], y0: ys[0], y1: ys[ys.length - 1] };
  }

  // ---------- raster helpers ----------
  function Grid(b, g) {
    const pad = 3000;
    const x0 = Math.floor((b.x0 - pad) / g) * g, y0 = Math.floor((b.y0 - pad) / g) * g;
    const W = Math.ceil((b.x1 + pad - x0) / g) + 1, H = Math.ceil((b.y1 + pad - y0) / g) + 1;
    return { x0, y0, W, H, g, N: W * H,
      ix: (x) => Math.floor((x - x0) / g), iy: (y) => Math.floor((y - y0) / g),
      cx: (i) => x0 + (i + 0.5) * g, cy: (j) => y0 + (j + 0.5) * g };
  }
  function rasterSegs(G, segs, filter) {
    const m = new Uint8Array(G.N);
    for (const s of segs) {
      if (filter && !filter(s)) continue;
      const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1), n = Math.max(1, Math.ceil(L / (G.g * 0.5)));
      for (let k = 0; k <= n; k++) {
        const x = s.x1 + (s.x2 - s.x1) * k / n, y = s.y1 + (s.y2 - s.y1) * k / n;
        const i = G.ix(x), j = G.iy(y);
        if (i >= 0 && j >= 0 && i < G.W && j < G.H) m[j * G.W + i] = 1;
      }
    }
    return m;
  }
  // exact Euclidean distance transform (cells) to nearest set cell
  function edt(G, mask) {
    const { W, H } = G, INF = 1e12;
    const f = new Float64Array(Math.max(W, H)), d = new Float64Array(Math.max(W, H)), v = new Int32Array(Math.max(W, H)), z = new Float64Array(Math.max(W, H) + 1);
    const out = new Float64Array(W * H);
    for (let i = 0; i < W * H; i++) out[i] = mask[i] ? 0 : INF;
    const pass = (n, get, set) => {
      for (let q = 0; q < n; q++) f[q] = get(q);
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < n; q++) {
        let s;
        while (true) { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break; }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; }
      for (let q = 0; q < n; q++) set(q, d[q]);
    };
    for (let x = 0; x < W; x++) pass(H, (y) => out[y * W + x], (y, val) => { out[y * W + x] = val; });
    for (let y = 0; y < H; y++) pass(W, (x) => out[y * W + x], (x, val) => { out[y * W + x] = val; });
    for (let i = 0; i < W * H; i++) out[i] = Math.sqrt(out[i]);
    return out;
  }
  function flood(G, pass, seeds) {
    const m = new Uint8Array(G.N), st = [];
    for (const s of seeds) if (pass[s] && !m[s]) { m[s] = 1; st.push(s); }
    while (st.length) {
      const c = st.pop(), x = c % G.W, y = (c / G.W) | 0;
      const nb = [x > 0 ? c - 1 : -1, x < G.W - 1 ? c + 1 : -1, y > 0 ? c - G.W : -1, y < G.H - 1 ? c + G.W : -1];
      for (const n of nb) if (n >= 0 && pass[n] && !m[n]) { m[n] = 1; st.push(n); }
    }
    return m;
  }
  function components(G, mask) {
    const lab = new Int32Array(G.N).fill(-1), comps = [];
    for (let s = 0; s < G.N; s++) {
      if (!mask[s] || lab[s] >= 0) continue;
      const id = comps.length, st = [s]; lab[s] = id; let n = 0, border = false;
      while (st.length) {
        const c = st.pop(), x = c % G.W, y = (c / G.W) | 0; n++;
        if (x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1) border = true;
        const nb = [x > 0 ? c - 1 : -1, x < G.W - 1 ? c + 1 : -1, y > 0 ? c - G.W : -1, y < G.H - 1 ? c + G.W : -1];
        for (const q of nb) if (q >= 0 && mask[q] && lab[q] < 0) { lab[q] = id; st.push(q); }
      }
      comps.push({ id, n, border });
    }
    return { lab, comps };
  }

  // ---------- wall fit (rules from 따미) ----------
  // user 12-31: 곤돌라는 전부 연립 설치 — 5칸마다 끊거나 남는 길이를 기둥(포스트)으로 채우지 않아요
  function fitWall(L, mods, independent, margin = 50, maxrun = Infinity, padPosts = false) {
    let best = null;
    const mm = mods.slice().sort((a, b) => b - a);
    for (let n = 1; n < 60; n++) {
      if (Math.min(...mm) * n + POST > L) break;
      // combos with replacement
      const rec = (start, left, acc) => {
        if (left === 0) { consider(acc.slice()); return; }
        for (let i = start; i < mm.length; i++) { acc.push(mm[i]); rec(i, left - 1, acc); acc.pop(); }
      };
      const consider = (combo) => {
        const sum = combo.reduce((a, b) => a + b, 0);
        let length, extra = 0;
        if (independent) length = sum + POST * n;
        else {
          const runs = Math.max(1, Math.ceil(n / maxrun)); // 끝 기둥 25는 늘 있어요 (maxrun이 무한이면 0이 되던 버그, 12-31)
          length = sum + POST * runs;
          const left = L - length; if (left < margin) return;
          extra = padPosts ? Math.min(Math.floor((left - margin) / POST), (n - 1) - (runs - 1)) : 0;
          length += extra * POST;
        }
        const left = L - length; if (left < margin) return;
        const key = [left, -sum, n];
        if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2])))) best = { key, combo, extra, length };
      };
      if (n > 14 && mm.length > 1) {
        // large n: greedy family (mostly 900) to keep it fast
        for (let a = 0; a <= Math.min(n, 3); a++) for (let b2 = 0; b2 + a <= Math.min(n, 3); b2++) {
          const combo = []; for (let i = 0; i < n - a - b2; i++) combo.push(mm[0]); for (let i = 0; i < a; i++) combo.push(mm[1]); if (mm[2]) for (let i = 0; i < b2; i++) combo.push(mm[2]);
          consider(combo);
        }
      } else rec(0, n, []);
    }
    if (!best) return null;
    const combo = best.combo.slice().sort((a, b) => b - a), n = combo.length;
    const joints = new Array(Math.max(0, n - 1)).fill(independent);
    if (!independent) {
      for (let i = 0; i < n - 1; i++) if ((i + 1) % maxrun === 0) joints[i] = true;
      const free = []; for (let i = 0; i < n - 1; i++) if (!joints[i]) free.push(i);
      for (let k = 0; k < best.extra; k++) joints[free[Math.floor((k + 0.5) * free.length / best.extra)]] = true;
    }
    return { mods: combo, joints, length: best.length };
  }

  // best module combination for a center run with available length A (sum of modules + POST <= A)
  // the same lengths come up thousands of times while searching, so answers are remembered
  const fillMemo = new Map();
  let ONLY9 = false; // 500평 이상: 와이드 900 곤돌라만 (set per layout in plan0)
  function fillCenter(A, maxUnits) {
    const mk = Math.floor(A) + "|" + maxUnits + (ONLY9 ? "|9" : "");
    if (fillMemo.has(mk)) { const m = fillMemo.get(mk); return m ? m.slice() : null; }
    const r = fillCenter0(Math.floor(A), maxUnits);
    if (fillMemo.size > 200000) fillMemo.clear();
    fillMemo.set(mk, r); return r ? r.slice() : null;
  }
  function fillCenter0(A, maxUnits) {
    let best = null;
    for (let n = 1; n <= maxUnits; n++) for (let a = 0; a <= n; a++) for (let b = 0; a + b <= n; b++) {
      const c = n - a - b, sum = 900 * a + 700 * b + 600 * c;
      if (ONLY9 && a !== n) continue;
      if (sum + POST > A) continue;
      const key = [sum, -n];
      if (!best || key[0] > best.key[0] || (key[0] === best.key[0] && key[1] > best.key[1])) best = { key, mods: [].concat(Array(a).fill(900), Array(b).fill(700), Array(c).fill(600)) };
    }
    return best ? best.mods : null;
  }

  // ---------- main ----------
  // columns drawn as plain lines: (1) a small closed outline standing alone, (2) a small box with the column
  // symbol (+ or X) inside — also when the box is built into a wall (pilaster). Columns block fixtures but never
  // take wall gondolas.
  // stairs: a flight is drawn as 5+ parallel treads of equal reach, 200~360 apart (or on a STAIR/계단 layer).
  // Returns the flights' rectangles; nothing is placed on or next to them
  function detectStairs(segs) {
    const out = [];
    const ax = segs.filter((s) => s.kind === "wall" && (Math.abs(s.x1 - s.x2) < 20 || Math.abs(s.y1 - s.y2) < 20)).map((s) => {
      const vert = Math.abs(s.x1 - s.x2) < 20, p = vert ? (s.x1 + s.x2) / 2 : (s.y1 + s.y2) / 2;
      const a0 = vert ? Math.min(s.y1, s.y2) : Math.min(s.x1, s.x2), a1 = vert ? Math.max(s.y1, s.y2) : Math.max(s.x1, s.x2);
      return { vert, p, a0, a1, len: a1 - a0 };
    }).filter((t) => t.len >= 600 && t.len <= 4000);
    for (const end of ["a0", "a1"]) {
      const groups = new Map();
      for (const t of ax) { const k = (t.vert ? "v" : "h") + Math.round(t[end] / 60); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
      for (const g0 of groups.values()) {
        if (g0.length < 5) continue;
        g0.sort((a, b) => a.p - b.p);
        const g1 = []; for (const t of g0) { if (g1.length && t.p - g1[g1.length - 1].p < 60) continue; g1.push(t); }
        let st = 0;
        for (let i = 1; i <= g1.length; i++) {
          const gap = i < g1.length ? g1[i].p - g1[i - 1].p : 0;
          const ok = i < g1.length && gap >= 200 && gap <= 360 && (i - st < 2 || Math.abs(gap - (g1[st + 1].p - g1[st].p)) < 40);
          if (ok) continue;
          const n = i - st;
          if (n >= 5 && n <= 25) {
            const run = g1.slice(st, i), p0 = run[0].p, p1 = run[n - 1].p, a0 = Math.min(...run.map((t) => t.a0)), a1 = Math.max(...run.map((t) => t.a1));
            out.push(run[0].vert ? { x0: p0, x1: p1, y0: a0, y1: a1 } : { x0: a0, x1: a1, y0: p0, y1: p1 });
          }
          st = i;
        }
      }
    }
    const named = segs.filter((s) => /stair|계단|^str$|-str|str-/i.test(s.layer || ""));
    for (const s of named) out.push({ x0: Math.min(s.x1, s.x2), x1: Math.max(s.x1, s.x2), y0: Math.min(s.y1, s.y2), y1: Math.max(s.y1, s.y2) });
    // merge flights that touch or overlap (two flights and a landing are one stair)
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < out.length && !merged; i++) for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        if (a.x0 - 800 <= b.x1 && b.x0 - 800 <= a.x1 && a.y0 - 800 <= b.y1 && b.y0 - 800 <= a.y1) {
          out[i] = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }; out.splice(j, 1); merged = true; break;
        }
      }
    }
    return out.filter((r) => (r.x1 - r.x0) < 12000 && (r.y1 - r.y0) < 12000);
  }
  function markColumns(segs) {
    const isW = (q) => q.kind === "wall" || q.kind === "window";
    const len = (q) => Math.hypot(q.x2 - q.x1, q.y2 - q.y1);
    const out = segs.slice();
    // (2) column symbols
    const cand = [];
    out.forEach((q, i) => { const L = len(q); if (L >= 200 && L <= 1900 && q.kind !== "door") cand.push(i); });
    const cell = 2000, hash = new Map();
    cand.forEach((i) => { const q = out[i], k = `${Math.floor((q.x1 + q.x2) / 2 / cell)},${Math.floor((q.y1 + q.y2) / 2 / cell)}`; if (!hash.has(k)) hash.set(k, []); hash.get(k).push(i); });
    const boxes = [];
    for (const i of cand) {
      const a = out[i], am = { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 }, La = len(a);
      const cx = Math.floor(am.x / cell), cy = Math.floor(am.y / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of hash.get(`${cx + dx},${cy + dy}`) || []) {
        if (j <= i) continue;
        const c = out[j], Lc = len(c), cm = { x: (c.x1 + c.x2) / 2, y: (c.y1 + c.y2) / 2 };
        // two strokes crossing at both middles, roughly at right angles, about the same length
        if (Math.hypot(am.x - cm.x, am.y - cm.y) > 0.12 * Math.min(La, Lc)) continue;
        if (Math.max(La, Lc) > 1.6 * Math.min(La, Lc)) continue;
        const cos = Math.abs(((a.x2 - a.x1) * (c.x2 - c.x1) + (a.y2 - a.y1) * (c.y2 - c.y1)) / (La * Lc));
        if (cos > 0.5) continue;
        boxes.push({ x0: Math.min(a.x1, a.x2, c.x1, c.x2) - 60, x1: Math.max(a.x1, a.x2, c.x1, c.x2) + 60, y0: Math.min(a.y1, a.y2, c.y1, c.y2) - 60, y1: Math.max(a.y1, a.y2, c.y1, c.y2) + 60, i, j });
      }
    }
    const inBox = (q, bx) => [q.x1, q.x2].every((x) => x >= bx.x0 && x <= bx.x1) && [q.y1, q.y2].every((y) => y >= bx.y0 && y <= bx.y1);
    let nSym = 0, nIso = 0;
    // wall strokes by the cell of their first end, so each box looks only at strokes nearby (a big drawing has
    // thousands of crosses x thousands of strokes)
    const wHash = new Map();
    out.forEach((q, k) => { if (!isW(q)) return; const key = `${Math.floor(q.x1 / cell)},${Math.floor(q.y1 / cell)}`; if (!wHash.has(key)) wHash.set(key, []); wHash.get(key).push(k); });
    for (const bx of boxes) {
      const inside = [];
      for (let gx = Math.floor(bx.x0 / cell); gx <= Math.floor(bx.x1 / cell); gx++) for (let gy = Math.floor(bx.y0 / cell); gy <= Math.floor(bx.y1 / cell); gy++)
        for (const k of wHash.get(`${gx},${gy}`) || []) if (k !== bx.i && k !== bx.j && inBox(out[k], bx)) inside.push(k);
      inside.sort((a, b) => a - b);
      if (inside.length < 2) continue; // a cross with no outline around it is not a column
      nSym++;
      for (const k of inside.concat([bx.i, bx.j])) out[k] = Object.assign({}, out[k], { kind: "column" });
    }
    // (1) small stand-alone outlines
    const FURN = /fur|가구|집기|desk|chair|table|의자|테이블|equip|기기/i;
    const ws = []; out.forEach((q, i) => { if (q.kind === "wall" && !FURN.test(q.layer || "")) ws.push(i); });
    const par = new Map(ws.map((i) => [i, i]));
    const root = (i) => { while (par.get(i) !== i) { par.set(i, par.get(par.get(i))); i = par.get(i); } return i; };
    const ends = new Map(), ek = (x, y) => `${Math.round(x / 40)},${Math.round(y / 40)}`;
    for (const i of ws) { const q = out[i]; for (const [x, y] of [[q.x1, q.y1], [q.x2, q.y2]]) { const k = ek(x, y); if (ends.has(k)) par.set(root(i), root(ends.get(k))); else ends.set(k, i); } }
    const comp = new Map();
    for (const i of ws) { const r = root(i); if (!comp.has(r)) comp.set(r, []); comp.get(r).push(i); }
    const big = [];
    for (const list of comp.values()) {
      if (list.length < 3) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const i of list) { const q = out[i]; x0 = Math.min(x0, q.x1, q.x2); x1 = Math.max(x1, q.x1, q.x2); y0 = Math.min(y0, q.y1, q.y2); y1 = Math.max(y1, q.y1, q.y2); }
      const w = x1 - x0, h = y1 - y0;
      // 350보다 작은 따로 떨어진 도형은 기둥이 아니라 전열(콘센트) 같은 표기예요: 무시하고 곤돌라를 세워요 (user 12-29)
      if (Math.max(w, h) < 350) { for (const i of list) out[i] = Object.assign({}, out[i], { kind: "ignore" }); continue; }
      if (Math.max(w, h) <= 1300 && Math.min(w, h) >= 200 && Math.max(w, h) <= 1.5 * Math.min(w, h)) { nIso++; for (const i of list) out[i] = Object.assign({}, out[i], { kind: "column" }); continue; }
      // bigger free-standing columns (up to 4 m, not a thin wall strip) standing clear of every other wall line:
      // a column in the sales floor never takes wall gondolas
      if (Math.max(w, h) <= 4000 && Math.min(w, h) >= 400 && Math.max(w, h) <= 3 * Math.min(w, h) && w * h <= 6e6) big.push({ list, x0, y0, x1, y1 });
    }
    for (const b of big) {
      const mine = new Set(b.list), pad = 300;
      const near = ws.some((i) => { if (mine.has(i)) return false; const q = out[i]; if (q.kind !== "wall") return false; const qx0 = Math.min(q.x1, q.x2), qx1 = Math.max(q.x1, q.x2), qy0 = Math.min(q.y1, q.y2), qy1 = Math.max(q.y1, q.y2); return qx1 > b.x0 - pad && qx0 < b.x1 + pad && qy1 > b.y0 - pad && qy0 < b.y1 + pad; });
      if (near) continue;
      nIso++; for (const i of b.list) out[i] = Object.assign({}, out[i], { kind: "column" });
    }
    // a column drawn on its own layer is often wrapped in a finish outline (wall or door layer) a little bigger
    // than it: that outline is the column too, not a wall to stand gondolas on
    const cb = [];
    out.forEach((q) => { if (q.kind !== "column") return; const b = { x0: Math.min(q.x1, q.x2), x1: Math.max(q.x1, q.x2), y0: Math.min(q.y1, q.y2), y1: Math.max(q.y1, q.y2) }; const c = cb.find((k) => b.x0 <= k.x1 + 300 && b.x1 >= k.x0 - 300 && b.y0 <= k.y1 + 300 && b.y1 >= k.y0 - 300); if (c) { c.x0 = Math.min(c.x0, b.x0); c.x1 = Math.max(c.x1, b.x1); c.y0 = Math.min(c.y0, b.y0); c.y1 = Math.max(c.y1, b.y1); } else cb.push(b); });
    const colBoxes = cb.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 4500 && Math.min(c.x1 - c.x0, c.y1 - c.y0) >= 150);
    if (colBoxes.length) {
      const inB = (c, x, y, pad) => x >= c.x0 - pad && x <= c.x1 + pad && y >= c.y0 - pad && y <= c.y1 + pad;
      for (const c of colBoxes) {
        const mine = [], pad = 250;
        let tied = false;
        out.forEach((q, k) => {
          if (q.kind !== "wall" && q.kind !== "door") return;
          const a1 = inB(c, q.x1, q.y1, pad), a2 = inB(c, q.x2, q.y2, pad);
          if (a1 && a2) mine.push(k);
          else if (q.kind === "wall") {
            // a wall line reaching into the box, or running through it: the column is built into a wall (pilaster)
            const bx0 = Math.min(q.x1, q.x2), bx1 = Math.max(q.x1, q.x2), by0 = Math.min(q.y1, q.y2), by1 = Math.max(q.y1, q.y2);
            if (a1 || a2 || (bx1 >= c.x0 - pad && bx0 <= c.x1 + pad && by1 >= c.y0 - pad && by0 <= c.y1 + pad)) tied = true;
          }
        });
        if (tied) continue;
        for (const k of mine) out[k] = Object.assign({}, out[k], { kind: "column" });
      }
    }
    out.entryLabels = segs.entryLabels; out.evLabels = segs.evLabels;
    out.colStats = { symbols: nSym, outlines: nIso };
    return out;
  }

  // a band at the 주동선's end is only kept when it doesn't cost faces: where the end has no room (a wall or
  // stairs right there) the band is squeezed in and leaves empty floor round it — then the layout goes without it
  // a drawn 주동선 a little short or long can leave a hole of empty floor at its end: when the layout has one
  // (over 8㎡ farther than 1m from anything), the ends of the drawn 주동선 are tried up to 1.5m longer/shorter and
  // the layout with the least empty floor (then the most faces) is kept
  // 곤돌라 사이 자동 조정: when the layout has a lone wide aisle or rows that start/end out of line, the aisle
  // between center rows is tried 50/100 narrower (not below 900); the more even layout is kept
  function plan(dxf, opt) {
    const o = opt || {};
    const t0 = Date.now(), r0 = planT(dxf, o), dt = Date.now() - t0;
    // a big floor (one layout over 2s) isn't tried again: it would take several times as long
    // only floors up to 1500㎡ (a bigger one would take several times as long; decided by size, not by speed)
    let area = 0; if (r0.S) { for (let i = 0; i < r0.S.length; i++) if (r0.S[i]) area++; area *= (r0.grid.g * r0.grid.g) / 1e6; }
    // ...and only when one layout is quick: a slow floor (one layout over 4s) would keep the user waiting several times as long
    if (true || o.autoAisle === false || area > (o.autoAisleArea || 1500) || dt > (o.retryMs || 4000) || !(r0.oddAisles > 0 || r0.ragged > 2)) return r0;
    const a0 = r0.opt.aisle, sc = (r) => r.totals.total - 4 * (r.emptyArea || 0) - 6 * (r.oddAisles || 0) - 3 * (r.ragged || 0);
    let best = r0;
    for (const a of [a0 - 50, a0 - 100]) {
      if (a < 900) break;
      let r = null; try { r = planT(dxf, Object.assign({}, o, { aisle: a, autoAisle: false })); } catch (e) { continue; }
      const even = (r.oddAisles || 0) + (r.ragged || 0) < (best.oddAisles || 0) + (best.ragged || 0);
      if (even && sc(r) > sc(best)) best = r; else break; // 100 narrower only when 50 already helped
    }
    if (best !== r0) { best.notes.unshift(`곤돌라 사이를 ${a0}에서 ${best.opt.aisle}(으)로 줄이면 더 고르게 들어가서 자동으로 맞췄어요(넓은 통로 ${r0.oddAisles}→${best.oddAisles}, 끝 어긋남 ${r0.ragged}→${best.ragged}, ${r0.totals.total}→${best.totals.total}면).`); best.aisleAuto = { from: a0, to: best.opt.aisle }; }
    return best;
  }
  function planT(dxf, opt) {
    const o = opt || {};
    const tB = Date.now(), base = planB(dxf, o), dtB = Date.now() - tB;
    let areaB = 0; if (base.S) { for (let i = 0; i < base.S.length; i++) if (base.S[i]) areaB++; areaB *= (base.grid.g * base.grid.g) / 1e6; }
    // big floors (over 1500㎡) are not tried again: each try is a whole layout (스퀘어원 took 35s)
    // 주동선 끝 길이 조정은 끔(12-17, 그린 주동선은 그린 대로): opt.pathTune === true 일 때만
    if (!o.paths || !o.paths.length || o.pathTune !== true || areaB > (o.pathTuneArea || 1500) || dtB > (o.retryMs || 3000) || !(base.emptyArea > (o.emptyMax || 8))) return base;
    const score = (r) => r.totals.total - 4 * r.emptyArea;
    let best = base, bestDesc = null;
    o.paths.forEach((p, k) => {
      if (best !== base && best.emptyArea <= (o.emptyMax || 8)) return; // good enough: stop trying
      const q = (p.pts || p); if (q.length < 2) return;
      const a = q[q.length - 2], b = q[q.length - 1], L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 3000) return;
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      for (const d of [1000, -1000, 1500, -1500]) {
        const nq = q.slice(0, -1).concat([{ x: b.x + ux * d, y: b.y + uy * d }]);
        const paths = o.paths.map((p2, k2) => (k2 === k ? Object.assign({}, p2.pts ? p2 : { pts: p2 }, { pts: nq }) : p2));
        if (best !== base && best.emptyArea <= (o.emptyMax || 8)) break;
        let r = null; try { r = planB(dxf, Object.assign({}, o, { paths })); } catch (e) { continue; }
        if (r.emptyArea < base.emptyArea - 3 && score(r) > score(best)) { best = r; bestDesc = { k, d }; }
      }
    });
    if (best !== base) best.notes.unshift(`그린 대로면 주동선 ${bestDesc.k + 1}번 끝에 빈 공간이 ${base.emptyArea}㎡ 생겨서, 끝을 ${Math.abs(bestDesc.d)} ${bestDesc.d > 0 ? "늘려" : "줄여"} 배치했어요(빈 공간 ${best.emptyArea}㎡, ${base.totals.total}→${best.totals.total}면).`);
    if (best !== base) best.pathTuned = bestDesc;
    return best;
  }
  function planB(dxf, opt) {
    const o = opt || {};
    const bandOn = (p, k) => { const q = p.pts || p; return p.band != null ? !!p.band : k === 0 && q.length === 2; };
    if (!o.paths || !o.paths.length || o.keepBand || !o.paths.some(bandOn)) return plan0(dxf, opt);
    const withB = plan0(dxf, Object.assign({}, o));
    if (!withB.notes.some((n) => n.includes("띠가 들어갈 자리가 없어서"))) return withB; // the band fits: as asked
    let noB = null;
    try { noB = plan0(dxf, Object.assign({}, o, { paths: o.paths.map((p) => Object.assign({}, p.pts ? p : { pts: p }, { band: false })) })); } catch (e) { return withB; }
    if (noB.totals.total > withB.totals.total) {
      noB.notes.unshift(`주동선 끝에 띠를 넣으면 면수가 ${withB.totals.total}면으로 줄어서(띠 없이 ${noB.totals.total}면), 띠 없이 배치했어요. 주동선 끝에 띠가 들어갈 여유가 없어 주변에 빈 공간이 생기기 때문이에요.`);
      noB.bandDropped = true;
      return noB;
    }
    return withB;
  }
  function plan0(dxf, opt) {
    const given = Object.assign({}, opt || {}); for (const k of Object.keys(given)) if (given[k] === undefined) delete given[k]; // unset = default
    opt = Object.assign({}, DEF, given);
    // every aisle width stays between 1000 and the maximum gap (default 1600)
    const MAXG = Math.max(1000, opt.maxGap || 1600), clampG = (v) => Math.min(MAXG, Math.max(1000, v));
    opt.aisle = Math.min(MAXG, Math.max(900, opt.aisle)); opt.wallAuto = false; // 벽면~아일랜드·곤돌라 사이는 입력한 범위 안에서만 (user 12-18) // 곤돌라 사이 may go down to 900 opt.cross = clampG(opt.cross); opt.perim = clampG(opt.perim);
    // each aisle is a range: the low end packs the floor, the high end is how far it may open up
    opt.aisleMax = Math.max(opt.aisle, clampG(opt.aisleMax || opt.aisle)); opt.perimMax = Math.max(opt.perim, clampG(opt.perimMax || opt.perim)); opt.crossMax = Math.max(opt.cross, clampG(opt.crossMax || opt.cross));
    if (opt.main) opt.main = Math.min(2000, Math.max(1500, opt.main)); // 주동선 1500~2000
    let GE_W = opt.geSize === 7 ? 725 : 925, GE_N = opt.geSize === 7 ? 7 : 9;
    let g = opt.grid;
    let segs = opt.segs || extract(dxf, opt);
    let entryLabels = segs.entryLabels || [], evLabels = segs.evLabels || [];
    let coBoxes0 = segs.coBoxes || [], insBoxes0 = segs.insBoxes || [];
    let slide0 = segs.slideDoors || [];
    let leaves0 = segs.autoLeaves || [];
    if (opt.layerKind) segs = segs.filter((x) => opt.layerKind[x.layer] !== "ignore").map((x) => opt.layerKind[x.layer] && opt.layerKind[x.layer] !== x.kind ? Object.assign({}, x, { kind: opt.layerKind[x.layer] }) : x);
    if (!segs.length) throw new Error("도면에서 선을 찾지 못했어요.");
    segs = dropFrame(segs);
    segs = dropStrays(segs);
    let b = bboxSegs(segs);
    let unit = 1;
    if (Math.max(b.x1 - b.x0, b.y1 - b.y0) < 500) { // drawn in meters
      unit = 1000; { const sc = (q) => Object.assign({}, q, { x0: q.x0 * 1000, y0: q.y0 * 1000, x1: q.x1 * 1000, y1: q.y1 * 1000 }); coBoxes0 = coBoxes0.map(sc); insBoxes0 = insBoxes0.map(sc); slide0 = slide0.map((q) => Object.assign(sc(q), { tx: q.tx * 1000, ty: q.ty * 1000 })); leaves0 = leaves0.map(sc); } entryLabels = entryLabels.map((p) => ({ x: p.x * 1000, y: p.y * 1000 })); evLabels = evLabels.map((p) => ({ x: p.x * 1000, y: p.y * 1000 })); segs = segs.map((s) => Object.assign({}, s, { x1: s.x1 * 1000, y1: s.y1 * 1000, x2: s.x2 * 1000, y2: s.y2 * 1000 }, s.arcC ? { arcC: { x: s.arcC.x * 1000, y: s.arcC.y * 1000 }, arcR: s.arcR * 1000 } : {})); b = bboxSegs(segs);
    }
    // 작은 수납장 문 (사다리 보관함 등, user 12-31 울주): 반지름 450 이하 원호와 그 원 안에 다 들어가는 문짝 선은 빼요.
    // 문 열림선이 곤돌라 앞 통로를 막는 것으로 읽혀 벽면 곤돌라가 보관함에서 떨어져 끝났음. 보관함 몸체 선은 남아 곤돌라가 딱 붙어요
    var smallHinges = [];
    if (opt.smallSwing !== false) {
      const sw = segs.filter((q) => q.arcR && q.arcR >= 150 && q.arcR <= (opt.smallSwingR || 450));
      if (sw.length) {
        const hinges = smallHinges; for (const q of sw) if (!hinges.some((h) => Math.hypot(h.x - q.arcC.x, h.y - q.arcC.y) < 5 && Math.abs(h.r - q.arcR) < 5)) hinges.push({ x: q.arcC.x, y: q.arcC.y, r: q.arcR });
        const inside = (q, h) => Math.hypot(q.x1 - h.x, q.y1 - h.y) <= h.r + 40 && Math.hypot(q.x2 - h.x, q.y2 - h.y) <= h.r + 40;
        segs = segs.filter((q) => !(q.arcR && q.arcR >= 150 && q.arcR <= (opt.smallSwingR || 450)) && !(q.kind !== "door" ? hinges.some((h) => inside(q, h)) && Math.hypot(q.x2 - q.x1, q.y2 - q.y1) <= hinges.find((h) => inside(q, h)).r + 50 : false));
      }
    }
    segs = markColumns(segs).filter((q) => q.kind !== "ignore" && !/등기구|조명|LED/i.test(q.layer || ""));
    // 기둥 마감 네모 밖으로 삐져나온 기둥 선은 빼요 (user 12-31 강서: H형강 동적 블록의 안 보이는 모양까지 읽혀 기둥이 200 넓게 잡혔음 —
    // 치수·줄 붙이기·엔드 판정이 모두 그 넓은 범위를 썼음). 마감 네모 = 기둥 묶음의 긴 세로선 둘·가로선 둘로 된 바깥 네모
    if (opt.colTrim !== false) {
      const cs = segs.filter((q) => q.kind === "column"), groups = [];
      for (const q of cs) {
        const bx0 = Math.min(q.x1, q.x2), bx1 = Math.max(q.x1, q.x2), by0 = Math.min(q.y1, q.y2), by1 = Math.max(q.y1, q.y2);
        let c = groups.find((k) => bx0 <= k.x1 + 300 && bx1 >= k.x0 - 300 && by0 <= k.y1 + 300 && by1 >= k.y0 - 300 && Math.max(k.x1, bx1) - Math.min(k.x0, bx0) <= 4500 && Math.max(k.y1, by1) - Math.min(k.y0, by0) <= 4500);
        if (!c) groups.push(c = { x0: bx0, x1: bx1, y0: by0, y1: by1, sg: [] });
        c.x0 = Math.min(c.x0, bx0); c.x1 = Math.max(c.x1, bx1); c.y0 = Math.min(c.y0, by0); c.y1 = Math.max(c.y1, by1); c.sg.push(q);
      }
      const drop = new Set();
      for (const c of groups) {
        if (c.sg.length < 4) continue;
        // 가장 긴 세로선·가로선들로 바깥 네모를 찾아요 (변 길이 400 이상, 서로 마주보는 같은 길이)
        const vs = c.sg.filter((q) => Math.abs(q.x1 - q.x2) < 5 && Math.abs(q.y1 - q.y2) >= 400), hs = c.sg.filter((q) => Math.abs(q.y1 - q.y2) < 5 && Math.abs(q.x1 - q.x2) >= 400);
        if (vs.length < 2 || hs.length < 2) continue;
        // 가장 긴 세로선 둘(바깥 세로 변) → 양 끝이 그 두 세로 변에 맞는 가로선(바깥 가로 변). 안쪽 철골 선이 조금 길어도 헷갈리지 않게
        const Lv = Math.max(...vs.map((q) => Math.abs(q.y1 - q.y2)));
        const v2 = vs.filter((q) => Math.abs(q.y1 - q.y2) >= Lv - 5); if (v2.length < 2) continue;
        const x0 = Math.min(...v2.map((q) => q.x1)), x1 = Math.max(...v2.map((q) => q.x1));
        const h2 = hs.filter((q) => Math.abs(Math.min(q.x1, q.x2) - x0) <= 15 && Math.abs(Math.max(q.x1, q.x2) - x1) <= 15); if (h2.length < 2) continue;
        const y0 = Math.min(...h2.map((q) => q.y1)), y1 = Math.max(...h2.map((q) => q.y1));
        if (Math.abs((y1 - y0) - Lv) > 30 || x1 - x0 < 300) continue; // 닫힌 네모가 아니면 그대로
        if (c.x0 < x0 - 400 || c.x1 > x1 + 400 || c.y0 < y0 - 400 || c.y1 > y1 + 400) continue; // 크게 벗어나면 다른 것과 붙은 거라 그대로
        for (const q of c.sg) { const out = Math.max(x0 - Math.min(q.x1, q.x2), Math.max(q.x1, q.x2) - x1, y0 - Math.min(q.y1, q.y2), Math.max(q.y1, q.y2) - y1); if (out > 5) drop.add(q); }
      }
      if (drop.size) segs = segs.filter((q) => !drop.has(q));
    } // 천장 등기구도 무시 (user 12-29) // 전열 같은 작은 표기는 막는 것으로 보지 않아요
    // an area-calculation layer may hold the floor outline (keep) and the diagonals splitting it into triangles (drop)
    segs = segs.filter((q) => { if (!/^area$|면적/i.test(q.layer || "") || q.kind !== "wall") return true; const a = Math.abs(Math.atan2(q.y2 - q.y1, q.x2 - q.x1) * 180 / Math.PI) % 90; return a < 8 || a > 82; });
    const gridSegs = segs.filter((q) => q.kind === "grid"); segs = segs.filter((q) => q.kind !== "grid");
    if (!opt.gridFixed && (b.x1 - b.x0) * (b.y1 - b.y0) > 2.5e9) { g = 100; opt.grid = 100; } // big stores: coarser grid keeps it quick
    const G = Grid(b, g);
    const O = rasterSegs(G, segs);
    const r = Math.round((opt.gapClose || 2000) / 2 / g);
    const Oenv = gridSegs.length ? rasterSegs(G, gridSegs) : null; if (Oenv) for (let i = 0; i < G.N; i++) Oenv[i] = Oenv[i] || O[i];
    const dO = edt(G, Oenv || O);
    const passE = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) passE[i] = dO[i] > r ? 1 : 0;
    const seeds = []; for (let x = 0; x < G.W; x++) { seeds.push(x, (G.H - 1) * G.W + x); } for (let y = 0; y < G.H; y++) { seeds.push(y * G.W, y * G.W + G.W - 1); }
    const E = flood(G, passE, seeds);
    const dE = edt(G, E);
    const F = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) F[i] = (dE[i] > r && !O[i]) ? 1 : 0;
    // separate rooms: erode 600
    const notF = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) notF[i] = F[i] ? 0 : 1;
    const dNF = edt(G, notF);
    const er = Math.round(500 / g);
    const Fe = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) Fe[i] = dNF[i] > er ? 1 : 0;
    const { lab, comps } = components(G, Fe);
    const cand = comps.filter((c) => !c.border).sort((a, b2) => b2.n - a.n);
    if (!cand.length) throw new Error("닫힌 매장 공간을 찾지 못했어요. 벽 선이 끊겨 있는지 확인해주세요.");
    let main = cand[0];
    if (opt.floorPoint) {
      const i0 = G.ix(opt.floorPoint.x), j0 = G.iy(opt.floorPoint.y);
      let bd = Infinity;
      for (let j = Math.max(0, j0 - 60); j < Math.min(G.H, j0 + 60); j++) for (let i = Math.max(0, i0 - 60); i < Math.min(G.W, i0 + 60); i++) {
        const l = lab[j * G.W + i]; if (l < 0 || comps[l].border) continue; const d = (i - i0) ** 2 + (j - j0) ** 2; if (d < bd) { bd = d; main = comps[l]; }
      }
    }
    const C = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) C[i] = lab[i] === main.id ? 1 : 0;
    const dC = edt(G, C);
    const S = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) S[i] = (F[i] && dC[i] <= er + 1) ? 1 : 0;
    // eroding and growing back rounds the floor off in every corner (wall meets a column or a jog) by ~300 along the
    // wall: for wall gondolas only, the floor is grown once more, a little, so they reach the corner
    const SW = (() => { const d = edt(G, S), back = Math.round(300 / g), o = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) o[i] = S[i] || (F[i] && d[i] <= back) ? 1 : 0; return o; })();
    const inSW = (x, y) => { const i = G.ix(x), j = G.iy(y); return i >= 0 && j >= 0 && i < G.W && j < G.H && SW[j * G.W + i] === 1; };
    const area = S.reduce((a, v) => a + v, 0) * g * g / 1e6;
    // 500평(1,653㎡) 이상 매장은 와이드 900 곤돌라만 쓴다 (벽면·중앙·GE 모두 900)
    const WIDE9 = opt.wideOnly === true || (opt.wideOnly !== false && area >= (opt.wideArea || 1653));
    ONLY9 = WIDE9;
    // GE 엔드: 500평 이상은 와이드 900(GE-9), 미만은 와이드 700(GE-7)만 (geSize 9 / 7 이면 그 크기로 고정)
    const GE7 = !WIDE9 && opt.geSize !== 9;
    if (WIDE9) { GE_W = 925; GE_N = 9; } else if (GE7) { GE_W = 725; GE_N = 7; }

    const inS = (x, y) => { const i = G.ix(x), j = G.iy(y); return i >= 0 && j >= 0 && i < G.W && j < G.H && S[j * G.W + i] === 1; };
    const dE_mm = (x, y) => { const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return 0; return dE[j * G.W + i] * g; };

    // ---------- doors ----------
    const dsegs = segs.filter((s) => s.kind === "door");
    const par = dsegs.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
    const near = (a, b2) => Math.min(Math.hypot(a.x1 - b2.x1, a.y1 - b2.y1), Math.hypot(a.x1 - b2.x2, a.y1 - b2.y2), Math.hypot(a.x2 - b2.x1, a.y2 - b2.y1), Math.hypot(a.x2 - b2.x2, a.y2 - b2.y2)) < 150;
    // bucket by coarse grid to keep O(n)
    const bucket = new Map(), key = (x, y) => Math.floor(x / 500) + "," + Math.floor(y / 500);
    dsegs.forEach((s, i) => [[s.x1, s.y1], [s.x2, s.y2]].forEach(([x, y]) => { const k = key(x, y); if (!bucket.has(k)) bucket.set(k, []); bucket.get(k).push(i); }));
    dsegs.forEach((s, i) => [[s.x1, s.y1], [s.x2, s.y2]].forEach(([x, y]) => {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const k = (Math.floor(x / 500) + dx) + "," + (Math.floor(y / 500) + dy);
        for (const j of bucket.get(k) || []) if (j !== i && near(s, dsegs[j])) par[find(i)] = find(j);
      }
    }));
    const groups = new Map();
    dsegs.forEach((s, i) => { const r0 = find(i); if (!groups.has(r0)) groups.set(r0, []); groups.get(r0).push(s); });
    const winSegs = segs.filter((s) => s.kind === "window");
    let doors = [];
    for (const gs of groups.values()) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      gs.forEach((s) => { x0 = Math.min(x0, s.x1, s.x2); x1 = Math.max(x1, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2); y1 = Math.max(y1, s.y1, s.y2); });
      const w = Math.max(x1 - x0, y1 - y0);
      if (w < 500 || w > 8000) continue;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      doors.push({ x0, y0, x1, y1, cx, cy, w, entry: gs.some((q) => q.entry) });
    }
    // automatic-door / entrance blocks become an entrance candidate whatever layers they use
    {
      const es = segs.filter((q) => q.entry);
      if (es.length) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        es.forEach((q) => { x0 = Math.min(x0, q.x1, q.x2); x1 = Math.max(x1, q.x1, q.x2); y0 = Math.min(y0, q.y1, q.y2); y1 = Math.max(y1, q.y1, q.y2); });
        if (Math.max(x1 - x0, y1 - y0) < 12000) doors.push({ x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: Math.max(x1 - x0, y1 - y0), entry: true });
      }
    }
    // nearest S point and exterior proximity
    function nearestS(x, y, maxR) {
      const i0 = G.ix(x), j0 = G.iy(y), R = Math.ceil(maxR / g);
      let best = null, bd = Infinity;
      for (let j = Math.max(0, j0 - R); j <= Math.min(G.H - 1, j0 + R); j++) for (let i = Math.max(0, i0 - R); i <= Math.min(G.W - 1, i0 + R); i++) {
        if (!S[j * G.W + i]) continue; const d = (i - i0) ** 2 + (j - j0) ** 2; if (d < bd) { bd = d; best = { x: G.cx(i), y: G.cy(j) }; }
      }
      return best ? Object.assign(best, { d: Math.sqrt(bd) * g }) : null;
    }
    doors.forEach((d) => {
      const p = nearestS(d.cx, d.cy, d.entry ? 4000 : 2500); d.sp = p; d.toS = p ? p.d : Infinity;
      d.ext = Math.min(dE_mm(d.x0, d.y0), dE_mm(d.x1, d.y1), dE_mm(d.cx, d.cy), dE_mm(d.x0, d.y1), dE_mm(d.x1, d.y0));
      d.win = winSegs.some((s) => Math.hypot((s.x1 + s.x2) / 2 - d.cx, (s.y1 + s.y2) / 2 - d.cy) < 3500);
    });
    doors = doors.filter((d) => d.toS < (d.entry ? 4000 : 700));
    let entrance = null, entranceAuto = false;
    if (opt.entrance) {
      const p = nearestS(opt.entrance.x, opt.entrance.y, 6000);
      if (p) entrance = { x: p.x, y: p.y, door: null };
    }
    if (!entrance && entryLabels.length) {
      // a "입구" label drawn on the plan decides the entrance
      for (const l of entryLabels) { const p = nearestS(l.x, l.y, 6000); if (p && (!entrance || p.d < entrance.d0)) entrance = { x: p.x, y: p.y, door: doors.find((d) => Math.hypot(d.cx - p.x, d.cy - p.y) < 3000) || null, d0: p.d, label: true }; }
      if (entrance) entranceAuto = true;
    }
    if (!entrance) {
      const ent = doors.filter((d) => d.entry), ext = doors.filter((d) => d.ext < 2500);
      const pool = ent.length ? ent : ext.length ? ext : doors;
      const sc = (d) => d.w + (d.win ? 1500 : 0) + (d.entry ? 20000 : 0) - d.ext * 0.3;
      pool.sort((a, b2) => sc(b2) - sc(a));
      if (pool.length) { entrance = { x: pool[0].sp.x, y: pool[0].sp.y, door: pool[0] }; entranceAuto = true; }
    }
    if (!entrance && evLabels.length) {
      // upper floors: no street door, customers come up by the elevator — its front is the entrance
      let best = null; for (const l of evLabels) { const p = nearestS(l.x, l.y, 8000); if (p && (!best || p.d < best.d)) best = p; }
      if (best) { entrance = { x: best.x, y: best.y, door: null, ev: true }; entranceAuto = true; }
    }
    if (!entrance) {
      // fallback: S cell closest to window segments, else lowest S cell
      let best = null;
      for (let j = 0; j < G.H && !best; j++) for (let i = 0; i < G.W; i++) if (S[j * G.W + i]) { best = { x: G.cx(i), y: G.cy(j) }; break; }
      entrance = { x: best.x, y: best.y, door: null, guessed: true };
    }
    // inward normal at entrance
    {
      let sx = 0, sy = 0, n = 0; const R = Math.round(2500 / g), i0 = G.ix(entrance.x), j0 = G.iy(entrance.y);
      for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) {
        if (i < 0 || j < 0 || i >= G.W || j >= G.H || !S[j * G.W + i]) continue;
        if ((i - i0) ** 2 + (j - j0) ** 2 > R * R) continue; sx += i - i0; sy += j - j0; n++;
      }
      let nx = sx, ny = sy; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
      if (Math.abs(nx) > Math.cos(25 * Math.PI / 180)) { nx = Math.sign(nx); ny = 0; } else if (Math.abs(ny) > Math.cos(25 * Math.PI / 180)) { ny = Math.sign(ny); nx = 0; }
      entrance.nx = nx; entrance.ny = ny;
    }

    // ---------- occupancy ----------
    const occ = new Uint8Array(G.N); // 1 = fixture, 2 = reserved (clearance)
    const wallCell = new Uint8Array(G.N);
    const markPoly = (pts, val) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      pts.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
      for (let j = Math.max(0, G.iy(y0)); j <= Math.min(G.H - 1, G.iy(y1)); j++) for (let i = Math.max(0, G.ix(x0)); i <= Math.min(G.W - 1, G.ix(x1)); i++) {
        if (inPoly(G.cx(i), G.cy(j), pts)) { const k = j * G.W + i; if (val === 1 || !occ[k]) occ[k] = val; }
      }
    };
    const markCircle = (x, y, R, val) => {
      for (let j = Math.max(0, G.iy(y - R)); j <= Math.min(G.H - 1, G.iy(y + R)); j++) for (let i = Math.max(0, G.ix(x - R)); i <= Math.min(G.W - 1, G.ix(x + R)); i++) {
        if ((G.cx(i) - x) ** 2 + (G.cy(j) - y) ** 2 <= R * R) { const k = j * G.W + i; if (!occ[k]) occ[k] = val; }
      }
    };
    // standing columns (any stroke box group): a checkout's queue area may have one in it (user 12-18, NC강서:
    // columns ~2.5m off the wall left no checkout spot at an entrance between wall gondolas)
    const colMask0 = new Uint8Array(G.N);
    {
      const cl = [];
      for (const q of segs) {
        if (q.kind !== "column") continue;
        const bx0 = Math.min(q.x1, q.x2), bx1 = Math.max(q.x1, q.x2), by0 = Math.min(q.y1, q.y2), by1 = Math.max(q.y1, q.y2);
        let c = cl.find((k) => bx0 <= k.x1 + 300 && bx1 >= k.x0 - 300 && by0 <= k.y1 + 300 && by1 >= k.y0 - 300 && Math.max(k.x1, bx1) - Math.min(k.x0, bx0) <= 4500 && Math.max(k.y1, by1) - Math.min(k.y0, by0) <= 4500);
        if (!c) cl.push(c = { x0: bx0, x1: bx1, y0: by0, y1: by1 });
        c.x0 = Math.min(c.x0, bx0); c.x1 = Math.max(c.x1, bx1); c.y0 = Math.min(c.y0, by0); c.y1 = Math.max(c.y1, by1);
      }
      for (const c of cl) { if (Math.max(c.x1 - c.x0, c.y1 - c.y0) > 2500) continue; for (let j = Math.max(0, G.iy(c.y0 - 50)); j <= Math.min(G.H - 1, G.iy(c.y1 + 50)); j++) for (let i = Math.max(0, G.ix(c.x0 - 50)); i <= Math.min(G.W - 1, G.ix(c.x1 + 50)); i++) colMask0[j * G.W + i] = 1; }
    }
    const polyFree = (pts, allowReserved) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      pts.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
      for (let j = Math.max(0, G.iy(y0)); j <= Math.min(G.H - 1, G.iy(y1)); j++) for (let i = Math.max(0, G.ix(x0)); i <= Math.min(G.W - 1, G.ix(x1)); i++) {
        if (!inPoly(G.cx(i), G.cy(j), pts)) continue; const k = j * G.W + i;
        if (allowReserved && !S[k] && colMask0[k]) continue; // a column standing in the queue area is fine
        if (!S[k] || O[k] || occ[k] === 1 || (!allowReserved && occ[k] === 2)) return false;
      }
      return true;
    };
    // entrance + doors clearance
    // an entrance at an elevator (upper floors) keeps only up to 1600 clear in front, like a stair
    const evEntrance = evLabels.some((p) => Math.hypot(p.x - entrance.x, p.y - entrance.y) < 5000);
    const FRONT = opt.frontClearMax || 1600;
    // 입구 넣기 off: no clearance in front of the entrance (it is still used to find the sales floor)
    if (opt.useEntrance !== false) markCircle(entrance.x, entrance.y, evEntrance ? Math.max(0, FRONT - opt.perim) : opt.entranceClear, 2);
    // other doors: keep only the door's own swing area clear (its leaf and arc), so the wall beside it stays usable
    const markRect = (x0, y0, x1, y1, val) => { for (let j = Math.max(0, G.iy(y0)); j <= Math.min(G.H - 1, G.iy(y1)); j++) for (let i = Math.max(0, G.ix(x0)); i <= Math.min(G.W - 1, G.ix(x1)); i++) { const k = j * G.W + i; if (!occ[k]) occ[k] = val; } };
    // 문틀 양끝(문 폭 방향)은 여유 없이 문틀까지만 막아, 문 옆 벽에 곤돌라가 문틀에 붙어 들어가요 (user 12-29 부천: 900 하나 더)
    doors.forEach((d) => {
      if (entrance.door === d) return;
      const wx = d.x1 - d.x0, wy = d.y1 - d.y0;
      const mx = wx > wy && wy < 0.8 * wx ? 0 : 100, my = wy > wx && wx < 0.8 * wy ? 0 : 100;
      markRect(d.x0 - mx, d.y0 - my, d.x1 + mx, d.y1 + my, 2);
    });
    // stairs: no gondola on a flight or within stairClear of it (wall runs beside it included)
    const stairs = detectStairs(segs);
    const sc = opt.stairClear == null ? Math.max(0, FRONT - opt.perim) : opt.stairClear; // stair + clearance + aisle ≤ 1600
    stairs.forEach((r) => markRect(r.x0 - sc, r.y0 - sc, r.x1 + sc, r.y1 + sc, 2));
    if (opt.debug) console.log("stairs", JSON.stringify(stairs.map((r) => [r.x0, r.y0, r.x1, r.y1].map(Math.round))));

    const units = [], mukt = [], notes = [];
    if (GE7 && opt.geSize !== 7) notes.push(`500평 미만이라 GE 엔드는 모두 와이드 700(GE-7)으로 넣었어요.`);
    if (WIDE9) notes.push(`매장 면적이 ${Math.round(area).toLocaleString()}㎡(약 ${Math.round(area / 3.3058)}평)라 500평 이상 규칙대로 와이드 900 곤돌라만 썼어요.`);
    const rect = (cx, cy, ux, uy, w, d) => { const vx = -uy, vy = ux; return [
      { x: cx - ux * w / 2 - vx * d / 2, y: cy - uy * w / 2 - vy * d / 2 }, { x: cx + ux * w / 2 - vx * d / 2, y: cy + uy * w / 2 - vy * d / 2 },
      { x: cx + ux * w / 2 + vx * d / 2, y: cy + uy * w / 2 + vy * d / 2 }, { x: cx - ux * w / 2 + vx * d / 2, y: cy - uy * w / 2 + vy * d / 2 }]; };

    // ---------- checkout ----------
    let checkout = null;
    // 도면에 계산대가 그려져 있으면(매장 안) 계산대 자동 넣기를 끄고, 그 주변(바로 붙은 계산대 집기까지 이어서)에는
    // 벽면 집기를 세우지 않아요 (user 12-30 울주삼남교동점)
    let drawnCo = [];
    {
      // 매장 안: 가운데나 둘레 바로 바깥(300) 중 한 곳이라도 매장 바닥이면 (계산대 안쪽은 막혀 바닥으로 안 잡힐 수 있어요)
      const inS = (q) => { const cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2; return [[cx, cy], [q.x0 - 300, cy], [q.x1 + 300, cy], [cx, q.y0 - 300], [cx, q.y1 + 300]].some(([x, y]) => { const i = G.ix(x), j = G.iy(y); return i >= 0 && j >= 0 && i < G.W && j < G.H && S[j * G.W + i]; }); };
      drawnCo = coBoxes0.filter((q) => inS(q) && Math.max(q.x1 - q.x0, q.y1 - q.y0) <= 8000);
      if (drawnCo.length) {
        const near = (a, b2, d) => Math.max(0, b2.x0 - a.x1, a.x0 - b2.x1) <= d && Math.max(0, b2.y0 - a.y1, a.y0 - b2.y1) <= d;
        const pool = insBoxes0.filter((q) => inS(q) && !/hat|해치/i.test(q.layer) && Math.max(q.x1 - q.x0, q.y1 - q.y0) >= 400 && !drawnCo.includes(q));
        const used = new Set(); let grew = true;
        const ext = () => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; drawnCo.forEach((q) => { x0 = Math.min(x0, q.x0); y0 = Math.min(y0, q.y0); x1 = Math.max(x1, q.x1); y1 = Math.max(y1, q.y1); }); return Math.max(x1 - x0, y1 - y0); };
        while (grew && drawnCo.length < 40) {
          grew = false;
          for (const q of pool) { if (used.has(q)) continue; if (drawnCo.some((c) => near(c, q, 1500))) { used.add(q); drawnCo.push(Object.assign({}, q, { chained: true })); if (ext() > 20000) { drawnCo.pop(); continue; } grew = true; } }
        }
        if (opt.checkout && opt.checkoutForce !== true) { opt.checkout = false; notes.push("도면에 계산대가 그려져 있어서 계산대 자동 넣기는 껐어요. 그려 둔 계산대 주변에는 벽면 집기를 세우지 않았어요."); }
      }
    }
    if (opt.checkout && opt.useEntrance === false) notes.push("입구 넣기를 꺼서 계산대는 넣지 않았어요(계산대는 입구 옆에 놓여요).");
    if (opt.checkout && opt.useEntrance !== false) {
      // self checkouts: 300평대 4, 500평대 6, 800평대 8 (auto), in pairs; staffed counters (pos700) 800 after them
      const py = area / 3.3058;
      let K = opt.kiosks === "auto" || opt.kiosks == null ? (py < 400 ? 4 : py < 650 ? 6 : 8) : Math.max(0, opt.kiosks | 0);
      let Pn = Math.max(0, opt.pos | 0); if (!K && !Pn) Pn = 1;
      const KW = 1200, KD = 1100, PAIRGAP = 400, POSW = 1600, POSD = 1500, PGAP = 300, POSGAP = 800;
      const wOf = (k) => k * KW + Math.max(0, Math.ceil(k / 2) - 1) * PAIRGAP + (k && Pn ? POSGAP : 0) + Pn * POSW + Math.max(0, Pn - 1) * PGAP;
      let W = wOf(K); const D = Math.max(K ? KD : 0, Pn ? POSD : 0), Q = 1500, K0 = K;
      // candidates: box with its back against a wall, as close to the entrance as possible
      // the 주동선 runs straight in from the entrance: the checkout and its queue stay off that corridor
      const onSpine = (poly) => {
        if (!opt.main) return false;
        if (opt.paths && opt.paths.length) {
          // drawn 주동선: keep off every piece as drawn
          for (const p of opt.paths) { const q = p.pts || p; for (let i = 1; i < q.length; i++) {
            const a = q[i - 1], b = q[i], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, half = opt.main / 2 + 150;
            for (let t = 0; t <= L; t += 250) for (let o = -half; o <= half; o += 250) if (inPoly(a.x + ux * t - uy * o, a.y + uy * t + ux * o, poly)) return true;
          } }
          return false;
        }
        if (entrance.nx == null) return false;
        const half = opt.main / 2 + 150;
        for (let t = 0; t <= 10000; t += 250) for (let o = -half; o <= half; o += 250) {
          const px = entrance.x + entrance.nx * t - entrance.ny * o, py = entrance.y + entrance.ny * t + entrance.nx * o;
          if (inPoly(px, py, poly)) return true;
        }
        return false;
      };
      const findSpot = () => {
      const cands = [];
      const R = 16000;
      // real layouts put the checkout on the store side of the entrance (toward the middle), not into the corner
      let scx = 0, scy = 0, sn = 0; for (let j = 0; j < G.H; j += 2) for (let i = 0; i < G.W; i += 2) if (S[j * G.W + i]) { scx += G.cx(i); scy += G.cy(j); sn++; }
      scx /= sn || 1; scy /= sn || 1;
      for (let y = entrance.y - R; y <= entrance.y + R; y += 200) for (let x = entrance.x - R; x <= entrance.x + R; x += 200) {
        const dist = Math.hypot(x - entrance.x, y - entrance.y);
        if (dist > R || dist < opt.entranceClear + D / 2 || !inS(x, y)) continue;
        for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const fx = -uy, fy = ux; // front normal
          let wall = 0, n = 0;
          for (let t = -W / 2 + 100; t <= W / 2 - 100; t += 300) { n++; const px = x + ux * t - fx * (D / 2 + 200), py = y + uy * t - fy * (D / 2 + 200); if (!inS(px, py)) wall++; }
          if (wall / n < 0.8) continue;
          cands.push({ x, y, ux, uy, fx, fy, dist: dist + 0.3 * Math.hypot(x - scx, y - scy) });
        }
      }
      cands.sort((p1, p2) => p1.dist - p2.dist);
      let best = null;
      for (const c of cands.slice(0, 4000)) {
        // slide toward the wall so the back sits ~150mm off it
        let cx = c.x, cy = c.y, k = 0;
        while (k < 10 && inS(cx - c.fx * (D / 2 + 150), cy - c.fy * (D / 2 + 150))) { cx -= c.fx * 50; cy -= c.fy * 50; k++; }
        for (let off = 0; off <= 1200 && !best; off += 100) {
          const bx = cx + c.fx * off, by = cy + c.fy * off;
          const box = rect(bx, by, c.ux, c.uy, W, D);
          const qbox = rect(bx + c.fx * (D / 2 + Q / 2), by + c.fy * (D / 2 + Q / 2), c.ux, c.uy, W, Q);
          if (polyFree(box, false) && polyFree(qbox, true) && !onSpine(box) && !onSpine(qbox)) best = { cx: bx, cy: by, ux: c.ux, uy: c.uy, fx: c.fx, fy: c.fy, W, D, box, qbox, back: rect(bx - c.fx * (D / 2 + (off + 250) / 2), by - c.fy * (D / 2 + (off + 250) / 2), c.ux, c.uy, W, off + 250) };
        }
        if (best) break;
      }
      // 계산대 등을 벽에 딱 붙여요 (user 12-31 하나로마트): 뒤쪽으로 처음 막히는 곳(벽·창·마감선 등)까지 더 옮겨요
      if (best && opt.coFlush !== false) {
        const bx0 = best.cx - best.fx * best.D / 2, by0 = best.cy - best.fy * best.D / 2; // 뒷면 가운데
        // 셀프계산대는 뒷면(0)이, 유인계산대는 직원 통로 800 뒤 계산대 몸체가 막히지 않으면 돼요 (통로 끝에 기둥 모서리가 살짝 걸리는 건 괜찮아요)
        const wSelf = K * KW + Math.max(0, Math.ceil(K / 2) - 1) * PAIRGAP;
        const blocked = (d) => {
          for (let t = -best.W / 2 + 150; t <= best.W / 2 - 150; t += 50) { // 양 끝 150은 문틀·기둥 모서리가 걸려도 괜찮아요
            const uu = t + best.W / 2; let dd = d;
            if (uu > wSelf + (K ? POSGAP : 0)) { dd = d - 800; if (dd <= 0) continue; } else if (uu > wSelf) continue;
            const x = bx0 + best.ux * t - best.fx * dd, y = by0 + best.uy * t - best.fy * dd, i = G.ix(x), j = G.iy(y);
            if (i < 0 || j < 0 || i >= G.W || j >= G.H) return true;
            const k = j * G.W + i; if (!S[k] || O[k] || occ[k] === 1) return true;
            if (occ[k] === 2 && uu > 600 && uu < best.W - 600) return true; // 입구 앞 비워 둔 자리(2)는 계산대 양 끝이 살짝 걸리는 것만 괜찮아요
          }
          return false;
        };
        let dHit = 0; while (dHit < 2500 && !blocked(dHit + 25)) dHit += 25;
        // 막힌 자리 근처에 나란한 선이 있으면 그 선에 정확히 맞춰요
        let dSnap = dHit > 0 ? dHit - 25 : 0;
        let best2 = Infinity;
        for (const q of segs) {
          const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1); if (L < 300) continue;
          if (Math.abs(((q.x2 - q.x1) * best.fx + (q.y2 - q.y1) * best.fy) / L) > 0.05) continue;
          const d = -((q.x1 - bx0) * best.fx + (q.y1 - by0) * best.fy);
          if (d < -5 || d > dHit + 120 || d < dHit - 120 || d >= best2) continue;
          const t1 = (q.x1 - bx0) * best.ux + (q.y1 - by0) * best.uy, t2 = (q.x2 - bx0) * best.ux + (q.y2 - by0) * best.uy;
          if (Math.min(Math.max(t1, t2), best.W / 2) - Math.max(Math.min(t1, t2), -best.W / 2) < 0.3 * best.W) continue;
          best2 = d;
        }
        if (isFinite(best2)) dSnap = Math.max(0, best2);
        // 계산대 몸체(셀프 0~550, 유인 800~1500)가 기둥·막힌 곳에 닿으면 닿지 않을 때까지 덜 옮겨요
        const bodyFree = (sh, us) => {
          us = us || 0;
          const ox = best.cx - best.ux * (best.W / 2 - us) - best.fx * best.D / 2 - best.fx * sh, oy = best.cy - best.uy * (best.W / 2 - us) - best.fy * best.D / 2 - best.fy * sh;
          const chk = (u0, u1, f0, f1) => { for (let uu = u0 + 10; uu <= u1 - 10; uu += 25) for (let ff = f0 + 60; ff <= f1 - 10; ff += 25) { const x = ox + best.ux * uu + best.fx * ff, y = oy + best.uy * uu + best.fy * ff, i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; if (O[k] || occ[k] === 1 || colMask0[k] || !S[k] && !colMask0[k] && false) return false; } return true; };
          if (K && !chk(0, wSelf, 0, 550)) return false;
          if (Pn && !chk(best.W - (Pn * POSW + Math.max(0, Pn - 1) * PGAP), best.W, 800, 1500)) return false;
          return true;
        };
        // 벽에 딱 붙이려다 끝의 기둥에 닿으면 줄 방향으로 400까지 비켜서 붙여요
        let uShift = 0;
        if (dSnap > 1 && !bodyFree(dSnap)) {
          for (let us = 25; us <= 400 && !uShift; us += 25) for (const sg of [1, -1]) if (!uShift && bodyFree(dSnap, us * sg)) uShift = us * sg;
          if (!uShift) while (dSnap > 1 && !bodyFree(dSnap)) dSnap -= 25;
        }
        if (dSnap > 1 || uShift) {
          const bx = best.cx - best.fx * dSnap + best.ux * uShift, by = best.cy - best.fy * dSnap + best.uy * uShift, off = 0;
          best = Object.assign({}, best, { cx: bx, cy: by, box: rect(bx, by, best.ux, best.uy, best.W, best.D),
            qbox: rect(bx + best.fx * (best.D / 2 + Q / 2), by + best.fy * (best.D / 2 + Q / 2), best.ux, best.uy, best.W, Q),
            back: rect(bx - best.fx * (best.D / 2 + (off + 250) / 2), by - best.fy * (best.D / 2 + (off + 250) / 2), best.ux, best.uy, best.W, off + 250) });
          best.flushed = Math.round(dSnap);
        }
      }
      return best;
      };
      // no spot for the full checkout: fewer self checkouts (2 at a time) rather than none at all
      let best = findSpot();
      while (!best && K > 2) { K -= 2; W = wOf(K); best = findSpot(); }
      if (best && K < K0) notes.push(`입구 옆에 셀프계산대 ${K0}대가 들어갈 자리가 없어 ${K}대로 줄여 넣었어요.`);
      if (best) {
        const parts = [];
        // row frame: u along the row, f toward customers, origin at the back-left corner
        const ox = best.cx - best.ux * best.W / 2 - best.fx * D / 2, oy = best.cy - best.uy * best.W / 2 - best.fy * D / 2;
        const P = (u, f) => ({ x: ox + best.ux * u + best.fx * f, y: oy + best.uy * u + best.fy * f });
        const R4 = (u0, f0, u1, f1) => [P(u0, f0), P(u1, f0), P(u1, f1), P(u0, f1)];
        const rot = Math.atan2(best.uy, best.ux) * 180 / Math.PI;
        let t = 0;
        for (let i = 0; i < K; i++) {
          // 셀프계산대1200 (from 계산대_학습.dxf): counter 1200x550 at the back, basket holder 400x550 on the customer side
          parts.push({ name: "셀프계산대", pts: R4(t, 0, t + KW, 550), extra: [R4(t + 800, 550, t + KW, 1100)], block: "셀프계산대1200", ins: Object.assign(P(t, 0), { rot }) });
          t += KW;
          if (i % 2 === 1 && i < K - 1) t += PAIRGAP;
        }
        if (K && Pn) t += POSGAP;
        for (let i = 0; i < Pn; i++) {
          // staffed counter (계산대_학습.dwg, 2026-12): no lower cabinets; 800 cashier aisle off the wall,
          // then POS-700-대 as drawn (포장대 | 포스대 | 바구니 거치대, 1540 x 700, base at its left-middle)
          parts.push({ name: "유인계산대", pts: R4(t, 800, t + 1540, 1500), block: "POS-700-대", ins: Object.assign(P(t, 1150), { rot }) });
          t += POSW + PGAP;
        }
        checkout = { flushed: best.flushed, kiosks: K, pos: Pn, box: best.box, queue: best.qbox, parts, cx: best.cx, cy: best.cy, rot: Math.atan2(best.uy, best.ux) * 180 / Math.PI, W: best.W, D: best.D };
        markPoly(best.box, 1); markPoly(best.back, 1); markPoly(best.qbox, 2);
      } else notes.push("계산대 놓을 자리를 입구 옆에서 찾지 못했어요.");
    }

    // ---------- columns standing against a wall (user 12-18) ----------
    // a column whose box is within 300 of the store's edge counts as part of the wall: no wall gondolas on its faces,
    // and center runs keep the wall gap (벽면~아일랜드) from it instead of the free-column rules (flush / 900)
    const colBoxes = (() => {
      const cl = [];
      for (const q of segs) {
        if (q.kind !== "column") continue;
        const bx0 = Math.min(q.x1, q.x2), bx1 = Math.max(q.x1, q.x2), by0 = Math.min(q.y1, q.y2), by1 = Math.max(q.y1, q.y2);
        let c = cl.find((k) => bx0 <= k.x1 + 300 && bx1 >= k.x0 - 300 && by0 <= k.y1 + 300 && by1 >= k.y0 - 300 && Math.max(k.x1, bx1) - Math.min(k.x0, bx0) <= 4500 && Math.max(k.y1, by1) - Math.min(k.y0, by0) <= 4500);
        if (!c) cl.push(c = { x0: bx0, x1: bx1, y0: by0, y1: by1 });
        c.x0 = Math.min(c.x0, bx0); c.x1 = Math.max(c.x1, bx1); c.y0 = Math.min(c.y0, by0); c.y1 = Math.max(c.y1, by1);
      }
      return cl.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 4500 && Math.min(c.x1 - c.x0, c.y1 - c.y0) > 150);
    })();
    const isWallCol = (c) => {
      if (opt.wallCols === false) return false;
      const inOther = (x, y) => colBoxes.some((k) => k !== c && x > k.x0 - 50 && x < k.x1 + 50 && y > k.y0 - 50 && y < k.y1 + 50);
      // any floor next to it? (a column off the floor altogether is not ours)
      let floor = 0, out = 0;
      for (const d of [300]) {
        // off the floor right beside it AND still off the floor 1.2m out: a wall (a fire hydrant box or the like on
        // the column's face is not — 스퀘어원 소화전)
        for (let x = c.x0; x <= c.x1; x += 200) for (const [y, y2] of [[c.y0 - d, c.y0 - 1200], [c.y1 + d, c.y1 + 1200]]) { if (inOther(x, y)) continue; if (inS(x, y)) floor++; else if (!inS(x, y2)) out++; else floor++; }
        for (let y = c.y0; y <= c.y1; y += 200) for (const [x, x2] of [[c.x0 - d, c.x0 - 1200], [c.x1 + d, c.x1 + 1200]]) { if (inOther(x, y)) continue; if (inS(x, y)) floor++; else if (!inS(x2, y)) out++; else floor++; }
      }
      if (floor > 0 && out > 0) return true;
      if (!floor) return false;
      // a wall / glass line running past the column along one of its faces (the column is built into that wall)
      return segs.some((q) => {
        if (q.kind !== "wall" && q.kind !== "window") return false;
        const L2 = Math.hypot(q.x2 - q.x1, q.y2 - q.y1); if (L2 < 1500) return false;
        const vert = Math.abs(q.x2 - q.x1) < 30, hor = Math.abs(q.y2 - q.y1) < 30; if (!vert && !hor) return false;
        if (vert) { const x = q.x1, a = Math.min(q.y1, q.y2), b = Math.max(q.y1, q.y2); return (Math.abs(x - c.x0) < 150 || Math.abs(x - c.x1) < 150) && a < c.y1 && b > c.y0 && (a < c.y0 - 300 || b > c.y1 + 300); }
        const y = q.y1, a = Math.min(q.x1, q.x2), b = Math.max(q.x1, q.x2); return (Math.abs(y - c.y0) < 150 || Math.abs(y - c.y1) < 150) && a < c.x1 && b > c.x0 && (a < c.x0 - 300 || b > c.x1 + 300);
      });
    };
    const wallColBoxes = colBoxes.filter(isWallCol);
    // a wall line along a face of such a column (most of the line lies on the face)
    const onWallCol = (s2) => wallColBoxes.some((c) => {
      const L2 = Math.hypot(s2.x2 - s2.x1, s2.y2 - s2.y1); if (L2 < 1) return false;
      const vert = Math.abs(s2.x2 - s2.x1) < 30, hor = Math.abs(s2.y2 - s2.y1) < 30;
      if (vert) { const x = s2.x1; if (!(Math.abs(x - c.x0) < 150 || Math.abs(x - c.x1) < 150)) return false; const a = Math.min(s2.y1, s2.y2), b = Math.max(s2.y1, s2.y2); return Math.min(b, c.y1) - Math.max(a, c.y0) >= 0.6 * L2; }
      if (hor) { const y = s2.y1; if (!(Math.abs(y - c.y0) < 150 || Math.abs(y - c.y1) < 150)) return false; const a = Math.min(s2.x1, s2.x2), b = Math.max(s2.x1, s2.x2); return Math.min(b, c.x1) - Math.max(a, c.x0) >= 0.6 * L2; }
      return [[s2.x1, s2.y1], [s2.x2, s2.y2]].every(([x, y]) => x >= c.x0 - 150 && x <= c.x1 + 150 && y >= c.y0 - 150 && y <= c.y1 + 150);
    });
    // ---------- wall gondolas ----------
    const cand2 = [];
    // 한 직선 위에서 끝이 맞닿거나 겹치는 벽 선은 하나로 이어 봐요 (user 12-29 부천심곡본동점): 벽 뒤에서 수직으로 붙은
    // 선 때문에 앞 벽선이 둘로 나뉘어 있어도, 곤돌라는 맨 앞 벽선 하나를 기준으로 끊김 없이 이어 세워요
    const wallLines = [];
    {
      // 빠르게: 같은 직선(방향·위치)끼리 먼저 묶은 뒤 그 안에서만 이어요 (12-30 울주삼남교동점: 선이 많은 도면에서 아주 느려지던 문제)
      const pool = segs.filter((s) => (s.kind === "wall" || s.kind === "window") && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) >= 1 && !onWallCol(s));
      const rank = new Map(pool.slice().sort((p, q) => Math.hypot(q.x2 - q.x1, q.y2 - q.y1) - Math.hypot(p.x2 - p.x1, p.y2 - p.y1)).map((s, i) => [s, i]));
      const buckets = new Map();
      for (const s of pool) {
        const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
        let ux = (s.x2 - s.x1) / L, uy = (s.y2 - s.y1) / L;
        if (Math.abs(ux) >= Math.abs(uy) ? ux < 0 : uy < 0) { ux = -ux; uy = -uy; } // 방향을 한쪽으로 (가로에 가까우면 →, 세로에 가까우면 ↑)
        const ang = Math.atan2(uy, ux); // (-45°, 135°]
        const ai = Math.round(ang / 0.004), aq = ai * 0.004; // 방향 칸(대표 방향으로 위치를 재서, 아주 조금 기운 선도 같은 칸에)
        const off = -Math.sin(aq) * s.x1 + Math.cos(aq) * s.y1;
        const key = s.kind + "|" + ai + "|" + Math.round(off / 300);
        let b = buckets.get(key); if (!b) buckets.set(key, (b = []));
        b.push({ s, L, ux, uy, off, ang });
      }
      // 이웃 칸(각도·위치 반올림 경계)에 걸친 선도 같은 줄로 합쳐요
      const keys = [...buckets.keys()], parent = new Map(keys.map((k) => [k, k]));
      const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
      for (const k of keys) {
        const [kind, ai, oi] = k.split("|"); const a = +ai, o = +oi;
        const WR = Math.round(Math.PI / 0.004);
        for (const da of [-1, 0, 1]) for (const dof of [-1, 0, 1]) {
          for (const k2 of [kind + "|" + (a + da) + "|" + (o + dof), kind + "|" + (a + da + WR) + "|" + (-o + dof), kind + "|" + (a + da - WR) + "|" + (-o + dof)]) if (k2 !== k && buckets.has(k2)) parent.set(find(k2), find(k));
        }
      }
      const groups = new Map();
      for (const k of keys) { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(...buckets.get(k)); }
      // 묶음 안에서는 이전과 같은 방식(가장 긴 선부터, 맞닿거나 겹치는 같은 직선 선을 이어 붙임) — 묶음이 작아서 빨라요
      for (const items of groups.values()) {
        const gp = items.map((it) => it.s).sort((p, q) => rank.get(p) - rank.get(q));
        const used = new Array(gp.length).fill(false);
        for (let i = 0; i < gp.length; i++) {
          if (used[i]) continue; used[i] = true;
          const s = gp[i], L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1), ux = (s.x2 - s.x1) / L, uy = (s.y2 - s.y1) / L;
          let lo = 0, hi = L, grew = true, n = 1; const ends = [0, L];
          while (grew) {
            grew = false;
            for (let j = 0; j < gp.length; j++) {
              if (used[j]) continue; const o = gp[j];
              const L2 = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
              if (Math.abs((o.x2 - o.x1) / L2 * uy - (o.y2 - o.y1) / L2 * ux) > 0.002) continue;
              const d1 = (o.x1 - s.x1) * -uy + (o.y1 - s.y1) * ux, d2 = (o.x2 - s.x1) * -uy + (o.y2 - s.y1) * ux;
              if (Math.abs(d1) > 3 || Math.abs(d2) > 3) continue;
              const t1 = (o.x1 - s.x1) * ux + (o.y1 - s.y1) * uy, t2 = (o.x2 - s.x1) * ux + (o.y2 - s.y1) * uy;
              const a0 = Math.min(t1, t2), a1 = Math.max(t1, t2);
              if (a0 > hi + 5 || a1 < lo - 5) continue;
              lo = Math.min(lo, a0); hi = Math.max(hi, a1); used[j] = true; grew = true; n++; ends.push(a0, a1);
            }
          }
          const wl = n === 1 ? s : Object.assign({}, s, { x1: s.x1 + ux * lo, y1: s.y1 + uy * lo, x2: s.x1 + ux * hi, y2: s.y1 + uy * hi, merged: n, pieceEnds: ends.map((e2) => e2 - lo) });
          wl.__rk = rank.get(s); wallLines.push(wl);
        }
      }
    }
    wallLines.sort((p, q) => (p.__rk ?? 0) - (q.__rk ?? 0)); // 이전과 같은 순서(가장 긴 선부터)
    for (const s of wallLines) {
      const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1); if (L < 650) continue;
      if (/점선|dash|insul|단열|메지/i.test(s.layer || "")) continue; // 점선·단열·메지 선은 (히든 레이어는 울주처럼 실제 마감선인 경우가 있어 둬요) 곤돌라를 붙이는 벽면이 아니에요 (12-31 ns 옹벽-점선)
      const ux = (s.x2 - s.x1) / L, uy = (s.y2 - s.y1) / L;
      // only near-orthogonal or any angle: allow any
      for (const sd of [1, -1]) {
        const nx = -uy * sd, ny = ux * sd;
        let hit = 0, tot = 0;
        for (let t = 100; t < L - 100; t += 200) { tot++; if (inSW(s.x1 + ux * t + nx * 200, s.y1 + uy * t + ny * 200)) hit++; }
        if (!(tot && hit / tot > 0.3)) continue;
        // a wall drawn as two lines (finish / boundary line 50~250 inside the outer one): the gondola backs onto the
        // inner line, so the outer one is dropped where an inner line runs along it (스퀘어원: AREA 100 apart)
        // 안쪽 마감선이 덮는 구간 (user 12-31 부천내동점: 바깥선이 더 길게 이어지면 80%가 안 돼 바깥선에 곤돌라가 붙었음):
        // 많이 덮으면(80% 이상) 이 선은 버리고, 일부만 덮으면 덮인 구간에서는 이 선에 곤돌라를 세우지 않아요(안쪽 선이 맡아요)
        const covered = [];
        for (const o of segs) {
          if (o === s || (o.kind !== "wall" && o.kind !== "window")) continue;
          const L2 = Math.hypot(o.x2 - o.x1, o.y2 - o.y1); if (L2 < 650) continue;
          if (Math.abs((o.x2 - o.x1) / L2 * uy - (o.y2 - o.y1) / L2 * ux) > 0.02) continue; // parallel
          const off = (o.x1 - s.x1) * nx + (o.y1 - s.y1) * ny; if (off < 30 || off > 250) continue;
          const t1 = (o.x1 - s.x1) * ux + (o.y1 - s.y1) * uy, t2 = (o.x2 - s.x1) * ux + (o.y2 - s.y1) * uy;
          const c0 = Math.max(0, Math.min(t1, t2)), c1 = Math.min(L, Math.max(t1, t2)); if (c1 - c0 > 1) covered.push([c0, c1, o]);
        }
        // 일부만 덮는 안쪽 선은 점선·단열·메지 선은 빼고 쳐요 (마감면이 아니에요: ns 옹벽-점선)
        const solid = covered.filter((c) => !/점선|dash|insul|단열|메지/i.test(c[2].layer || ""));
        solid.sort((p, q) => p[0] - q[0]); const cov = []; for (const c of solid) { if (cov.length && c[0] <= cov[cov.length - 1][1] + 1) cov[cov.length - 1][1] = Math.max(cov[cov.length - 1][1], c[1]); else cov.push(c.slice()); }
        if (covered.some((c) => c[1] - c[0] >= 0.8 * L)) continue; // the inner line runs along most of this one (한 줄이 80% 이상)
        cand2.push({ s, L, ux, uy, nx, ny, cov });
      }
    }
    cand2.sort((a, b2) => b2.L - a.L);
    // 미닫이문 앞 (user 12-31 스퀘어원): 화살표(OPEN) 쪽 끝부터 문 방향으로 1100 구간에는 벽면 곤돌라를 세우지 않아요.
    // 문이 안쪽 벽선보다 바깥에 있어도 그 구간을 벽면 곤돌라 자리까지 막아요 (양옆 여유는 없음)
    const doorStops = [];
    if (opt.slideDoor !== false) for (const q of slide0) {
      const alongX = q.x1 - q.x0 >= q.y1 - q.y0, a0 = alongX ? q.x0 : q.y0, a1 = alongX ? q.x1 : q.y1, c = alongX ? (q.y0 + q.y1) / 2 : (q.x0 + q.x1) / 2;
      const t = alongX ? q.tx : q.ty, OPENW = opt.slideOpen || 1100;
      const [s0, s1] = t - a0 <= a1 - t ? [a0, Math.min(a1, a0 + OPENW)] : [Math.max(a0, a1 - OPENW), a1];
      // 매장 쪽: 문 가운데선에서 600 떨어진 곳이 바닥인 쪽
      const P = (u, v) => (alongX ? { x: u, y: v } : { x: v, y: u });
      const fl = (sg) => { let n = 0; for (let u = s0 + 100; u < s1; u += 200) { const p = P(u, c + sg * 700); if (inSW(p.x, p.y)) n++; } return n; };
      const sg = fl(1) >= fl(-1) ? 1 : -1;
      const d0 = c - sg * 200, d1 = c + sg * (WALL_D + 600);
      const pts = [P(s0, d0), P(s1, d0), P(s1, d1), P(s0, d1)];
      doorStops.push({ pts, slide: true }); markPoly(pts, 2);
    }
    // 자동문 (user 12-31 강서): 얇은 문짝들을 같은 줄에서 1000 안쪽 간격이면 한 문으로 묶고, 그 구간 앞에는 벽면 곤돌라를 세우지 않고 통로를 비워요
    let nAuto = 0;
    if (opt.autoDoor !== false && leaves0.length) {
      const L = leaves0.map((q) => { const ax = q.x1 - q.x0 >= q.y1 - q.y0; return { ax, a0: ax ? q.x0 : q.y0, a1: ax ? q.x1 : q.y1, c: ax ? (q.y0 + q.y1) / 2 : (q.x0 + q.x1) / 2 }; }).sort((p, q) => p.a0 - q.a0);
      const groups = [];
      for (const q of L) { const g2 = groups.find((g) => g.ax === q.ax && Math.abs(g.c - q.c) <= 200 && q.a0 <= g.a1 + 1000 && q.a1 >= g.a0 - 1000); if (g2) { g2.a0 = Math.min(g2.a0, q.a0); g2.a1 = Math.max(g2.a1, q.a1); } else groups.push(Object.assign({}, q)); }
      for (const g2 of groups) {
        // 문짝 옆 고정 유리·문틀까지 자동문 범위 (user 12-31 강서: 문틀 바깥 ~ 문짝 끝 1690씩): 같은 줄(가운데선에서 120 안)의
        // 짧은(1500 이하) 유리·창 선이 범위에 겹치거나 50 안에 붙어 있으면 그 끝까지 넓혀요 (긴 창 선은 안 넓혀요)
        for (let it = 0; it < 4; it++) {
          let grew = false;
          for (const q of segs) {
            if (q.kind !== "window" && q.kind !== "door") continue;
            const qa = g2.ax ? Math.abs(q.y1 - q.y2) < 1 : Math.abs(q.x1 - q.x2) < 1; if (!qa) continue;
            const qc = g2.ax ? q.y1 : q.x1; if (Math.abs(qc - g2.c) > 120) continue;
            const q0 = g2.ax ? Math.min(q.x1, q.x2) : Math.min(q.y1, q.y2), q1 = g2.ax ? Math.max(q.x1, q.x2) : Math.max(q.y1, q.y2);
            if (q1 - q0 > 1500 || q1 < g2.a0 - 50 || q0 > g2.a1 + 50) continue;
            if (q0 < g2.a0 - 0.5) { g2.a0 = q0; grew = true; } if (q1 > g2.a1 + 0.5) { g2.a1 = q1; grew = true; }
          }
          if (!grew) break;
        }
        const P = (u, v) => (g2.ax ? { x: u, y: v } : { x: v, y: u });
        const fl = (sg) => { let n = 0; for (let u = g2.a0 + 100; u < g2.a1; u += 200) { const p = P(u, g2.c + sg * 900); if (inSW(p.x, p.y)) n++; } return n; };
        const nP = fl(1), nM = fl(-1); if (!nP && !nM) continue; // 매장에 닿지 않는 문짝은 빼요
        if (slide0.some((q) => { const b0 = g2.ax ? q.x0 : q.y0, b1 = g2.ax ? q.x1 : q.y1, c0 = g2.ax ? q.y0 : q.x0, c1 = g2.ax ? q.y1 : q.x1; return Math.min(b1, g2.a1) - Math.max(b0, g2.a0) > 100 && g2.c > c0 - 100 && g2.c < c1 + 100; })) continue; // OPEN 미닫이문은 1100 규칙대로
        const sg = nP >= nM ? 1 : -1, d0 = g2.c - sg * 200, d1 = g2.c + sg * (WALL_D + 300);
        // 창(미서기 창짝)과 구분: 문짝 바로 매장 쪽(5~300)에 벽·창 선이 문짝 구간을 절반 넘게 막고 있으면 창이에요 (자동문은 앞이 열려 있어요)
        const span = g2.a1 - g2.a0; let blockLen = 0;
        for (const q of segs) {
          if (q.kind !== "wall" && q.kind !== "window") continue;
          const qa = g2.ax ? Math.abs(q.y1 - q.y2) < 1 : Math.abs(q.x1 - q.x2) < 1; if (!qa) continue;
          const qc = g2.ax ? q.y1 : q.x1, off = (qc - g2.c) * sg; if (off < 25 || off > 300) continue; // 문짝 자기 테두리(두께 35 이하)는 빼요
          const q0 = g2.ax ? Math.min(q.x1, q.x2) : Math.min(q.y1, q.y2), q1 = g2.ax ? Math.max(q.x1, q.x2) : Math.max(q.y1, q.y2);
          blockLen += Math.max(0, Math.min(q1, g2.a1) - Math.max(q0, g2.a0));
        }
        if (blockLen > 0.5 * span) continue;
        const pts = [P(g2.a0, d0), P(g2.a1, d0), P(g2.a1, d1), P(g2.a0, d1)];
        doorStops.push({ pts, auto: true }); markPoly(pts, 2); nAuto++;
      }
      if (nAuto) notes.push(`자동문 ${nAuto}곳(유리 문짝) 앞에는 벽면 곤돌라를 세우지 않고 통로를 비웠어요.`);
    }
    if (doorStops.filter((q) => q.slide).length) notes.push(`미닫이문 ${doorStops.filter((q) => q.slide).length}곳은 화살표(OPEN) 쪽부터 ${opt.slideOpen || 1100} 구간에 벽면 곤돌라를 세우지 않았어요.`);
    // 안쪽 코너 먹통 (user 12-31): 벽이 직각으로 만나는 안쪽 코너에는 500x500 먹통(방 쪽 두 면 두께 100)을 먼저 그리고,
    // 벽면 곤돌라는 그 옆부터 세워요. 코너에 이미 기둥이나 다른 것이 있으면 그리지 않아요.
    const cornerBoxes = [];
    if (opt.cornerMukt !== false) {
      const CB = 500, CT = 100;
      // 벽면 곤돌라가 실제로 붙는 벽선(cand2: 겹줄 벽이면 안쪽 마감선)과 그 앞쪽 방향만 써요
      const freeAt = (x, y, nearWall) => { const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; if (occ[k]) return false; return nearWall ? !!(SW[k] || O[k]) : !!(SW[k] && !O[k]); };
      for (let p1 = 0; p1 < cand2.length; p1++) for (let p2 = p1 + 1; p2 < cand2.length; p2++) {
        const A = cand2[p1], B = cand2[p2];
        if (A.s === B.s || Math.abs(A.ux * B.ux + A.uy * B.uy) > 0.02) continue; // 직각만
        const den = A.ux * B.uy - A.uy * B.ux; if (Math.abs(den) < 0.5) continue;
        const tA = ((B.s.x1 - A.s.x1) * B.uy - (B.s.y1 - A.s.y1) * B.ux) / den;
        const P = { x: A.s.x1 + A.ux * tA, y: A.s.y1 + A.uy * tA };
        const tB = (P.x - B.s.x1) * B.ux + (P.y - B.s.y1) * B.uy;
        if (tA < -15 || tA > A.L + 15 || tB < -15 || tB > B.L + 15) continue;
        // 진짜 코너만: 두 선 중 하나는 이 점에서 끝나야 해요 (두 선이 서로 지나가는 십자, 바닥 마감선이 벽을 가로지르는 곳은 아님)
        if (Math.min(Math.abs(tA), Math.abs(tA - A.L)) > 30 && Math.min(Math.abs(tB), Math.abs(tB - B.L)) > 30) continue;
        // 상자는 A를 따라 B의 앞쪽(nB)으로, B를 따라 A의 앞쪽(nA)으로
        const dax = B.nx, day = B.ny, dbx = A.nx, dby = A.ny;
        const eA = tA + (dax * A.ux + day * A.uy) * CB, eB = tB + (dbx * B.ux + dby * B.uy) * CB;
        if (eA < -15 || eA > A.L + 15 || eB < -15 || eB > B.L + 15) continue;
        // 코너에 기둥이 붙어 있으면(기둥 마감 테두리가 벽선으로 읽힌 곳 포함) 그리지 않아요
        const dSeg = (o) => { const L2 = (o.x2 - o.x1) ** 2 + (o.y2 - o.y1) ** 2; const t = L2 ? Math.max(0, Math.min(1, ((P.x - o.x1) * (o.x2 - o.x1) + (P.y - o.y1) * (o.y2 - o.y1)) / L2)) : 0; return Math.hypot(o.x1 + (o.x2 - o.x1) * t - P.x, o.y1 + (o.y2 - o.y1) * t - P.y); };
        // (벽 바깥에 선 기둥은 괜찮아요: user 12-31 스퀘어원 오른쪽 위 — 기둥이 매장 안 먹통 자리에 들어와 있을 때만 제외)
        if (segs.some((o) => o.kind === "column" && dSeg(o) < 300 && [[o.x1, o.y1], [o.x2, o.y2], [(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2]].some(([x, y]) => (x - P.x) * dax + (y - P.y) * day > 20 && (x - P.x) * dbx + (y - P.y) * dby > 20))) continue;
        {
          // 기둥이 코너 안쪽(먹통 자리 근처)에 있거나, 코너를 이루는 벽선이 기둥 마감 테두리(짧은 선, 600 안에 기둥)면 제외
          const toBox = (x, y) => [(x - P.x) * dax + (y - P.y) * day, (x - P.x) * dbx + (y - P.y) * dby];
          const near = colBoxes.some((c) => {
            const q = [toBox(c.x0, c.y0), toBox(c.x1, c.y0), toBox(c.x1, c.y1), toBox(c.x0, c.y1)];
            const u0 = Math.min(...q.map((v) => v[0])), u1 = Math.max(...q.map((v) => v[0])), v0 = Math.min(...q.map((v) => v[1])), v1 = Math.max(...q.map((v) => v[1]));
            return u1 > 20 && u0 < CB + 200 && v1 > 20 && v0 < CB + 200; // 매장 안쪽(먹통 자리 쪽)으로 들어온 기둥만
          });
          const frame = (W) => W.L < 2500 && colBoxes.some((c) => { const o = W.s; const xs = [o.x1, o.x2], ys = [o.y1, o.y2]; return Math.min(...xs) < c.x1 + 600 && Math.max(...xs) > c.x0 - 600 && Math.min(...ys) < c.y1 + 600 && Math.max(...ys) > c.y0 - 600; });
          if (near || frame(A) || frame(B)) continue;
        }
        if (A.s.kind !== "wall" || B.s.kind !== "wall") continue; // 창·문 선과 만나는 곳(문틀 등)은 코너로 보지 않아요
        {
          if (cornerBoxes.some((c) => Math.hypot(c.P.x - P.x, c.P.y - P.y) < 50 && c.da.x * dax + c.da.y * day + c.db.x * dbx + c.db.y * dby > 1.5)) continue;
          let ok = true;
          for (let ua = 30; ua <= CB + 60 && ok; ua += 25) for (let vb = 30; vb <= CB + 60 && ok; vb += 25) {
            if (!freeAt(P.x + dax * ua + dbx * vb, P.y + day * ua + dby * vb, Math.min(ua, vb) < 200)) ok = false;
          }
          if (!ok) continue;
          const at = (ua, vb) => ({ x: P.x + dax * ua + dbx * vb, y: P.y + day * ua + dby * vb });
          const pts = [at(0, 0), at(CB, 0), at(CB, CB), at(0, CB)], inner = [at(0, 0), at(CB - CT, 0), at(CB - CT, CB - CT), at(0, CB - CT)];
          cornerBoxes.push({ P, da: { x: dax, y: day }, db: { x: dbx, y: dby }, pts });
          mukt.push({ pts, inner, w: CB, corner: true }); markPoly(pts, 1);
        }
      }
      if (cornerBoxes.length) { cornerBoxes.noteAt = notes.length; notes.push(`안쪽 코너 ${cornerBoxes.length}곳에 500x500 먹통을 먼저 그리고 그 옆부터 벽면 곤돌라를 세웠어요(기둥 등이 있는 코너는 제외).`); }
    }
    const wallRuns = [];
    for (const c of cand2) {
      const { s, L, ux, uy, nx, ny } = c;
      const step = 25, okAt = [];
      for (let t = 0; t + step <= L + 0.1; t += step) {
        let ok = true;
        for (let dd = 80; dd <= WALL_D + 15 && ok; dd += g / 2) {
          for (const tt of [t + 3, t + step - 3]) {
            const x = s.x1 + ux * tt + nx * dd, y = s.y1 + uy * tt + ny * dd;
            const i = G.ix(x), j = G.iy(y), k = j * G.W + i;
            if (i < 0 || j < 0 || i >= G.W || j >= G.H || occ[k]) { ok = false; break; }
            // short marks drawn on the wall face (window frame ticks, sills) up to 200 deep don't block a gondola;
            // anything deeper (a column) does
            if (dd < 200) { if (!SW[k] && !O[k]) { ok = false; break; } }
            else if (!SW[k] || O[k]) { ok = false; break; }
          }
        }
        // 치수 레이어에서 살린 가벽선은 안쪽에 진짜 벽선이 나란히 있으면 그 구간을 안쪽 선에 맡겨요 (부천내동점 19278/19428)
        // (다른 도면에선 안쪽의 점선·창틀 조각이 바깥 벽을 막아 버려 치수 레이어 선에만 적용)
        if (ok && c.cov && (opt.innerAll !== false || DIM_LAYER_RE.test(c.s.layer || "")) && c.cov.some(([c0, c1]) => t + step > c0 + 1 && t < c1 - 1)) ok = false;
        if (ok) { // need aisle in front
          let a = 0, n = 0;
          for (let dd = WALL_D + 100; dd <= WALL_D + 900; dd += 200) { n++; if (inSW(s.x1 + ux * (t + step / 2) + nx * dd, s.y1 + uy * (t + step / 2) + ny * dd)) a++; }
          ok = a === n;
        }
        okAt.push(ok);
      }
      // intervals
      let i = 0;
      while (i < okAt.length) {
        if (!okAt[i]) { i++; continue; }
        let j = i; while (j < okAt.length && okAt[j]) j++;
        let a = i * step, len = (j - i) * step;
        i = j;
        // exact ends: the 50mm grid loses up to ~75mm beside a column, which can cost a whole 900 (스퀘어원: gap 8150
        // read as 8075 → 8 독립 instead of 9). Measure the real gap to the column / wall in the gondola strip at each end.
        {
          let lo = -Infinity, hi = Infinity;
          for (const o of segs) {
            if (o === s || !(o.kind === "column" || o.kind === "wall" || o.kind === "window" || o.kind === "door")) continue; // 문틀 선에도 딱 맞춰요 (12-31 강서)
            const t1 = (o.x1 - s.x1) * ux + (o.y1 - s.y1) * uy, t2 = (o.x2 - s.x1) * ux + (o.y2 - s.y1) * uy;
            const d1 = (o.x1 - s.x1) * nx + (o.y1 - s.y1) * ny, d2 = (o.x2 - s.x1) * nx + (o.y2 - s.y1) * ny;
            if (Math.max(d1, d2) < 10 || Math.min(d1, d2) > WALL_D) continue; // not in the strip the gondola stands in
            const tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
            if (tmax <= a + 1 && tmax >= a - 150) lo = Math.max(lo, tmax);
            if (tmin >= a + len - 1 && tmin <= a + len + 150) hi = Math.min(hi, tmin);
            if (tmin < a - 1 && tmax > a + 1 && tmax < a + len) lo = Infinity; // something runs across the start: leave it
          }
          // 코너 먹통 옆면도 정확한 끝 (user 12-31)
          for (const cb of cornerBoxes.concat(doorStops)) {
            const ts = cb.pts.map((q) => (q.x - s.x1) * ux + (q.y - s.y1) * uy), ds = cb.pts.map((q) => (q.x - s.x1) * nx + (q.y - s.y1) * ny);
            if (Math.max(...ds) < 10 || Math.min(...ds) > WALL_D) continue;
            const tmin = Math.min(...ts), tmax = Math.max(...ts);
            // 격자 때문에 줄 시작·끝이 먹통 안으로 조금 들어올 수 있어요: 먹통 옆면에서 정확히 끊어요
            if (tmin < a + 1 && tmax > a - 150 && tmax < a + len) { if (tmax > a) { len -= tmax - a; a = tmax; } else lo = Math.max(lo, tmax); }
            if (tmax > a + len - 1 && tmin < a + len + 150 && tmin > a) { if (tmin < a + len) len = tmin - a; else hi = Math.min(hi, tmin); }
          }
          // 이어 붙인 벽선은 원래 선의 끝도 정확한 끝으로 봐요 (선이 기둥 면에서 끝나던 곳 — 이어 붙이기 전과 같게)
          for (const te of (s.pieceEnds || []).concat([0, L])) { // 벽선 자기 끝(문틀·벽 끝)도 정확한 끝 (12-31 강서: 문 앞 136 떴음)
            if (te <= a + 1 && te >= a - 150 && te > lo) lo = lo === Infinity ? lo : Math.max(isFinite(lo) ? lo : -Infinity, te);
            if (te >= a + len - 1 && te <= a + len + 150) hi = Math.min(hi, te);
          }
          if (isFinite(lo) && lo < a) { len += a - lo; a = lo; }
          if (isFinite(hi) && hi > a + len) len = hi - a;
        }
        // 벽면 곤돌라끼리는 절대 겹치지 않아요 (user 12-21): 이미 놓인 직각 벽면 곤돌라가 이 줄의 띠 안에 있으면 그 앞에서 끊어요
        for (const w of units) {
          if (w.kind !== "wall" || Math.abs(w.ux * ux + w.uy * uy) > 0.5) continue;
          const ts = w.pts.map((q) => (q.x - s.x1) * ux + (q.y - s.y1) * uy), ds = w.pts.map((q) => (q.x - s.x1) * nx + (q.y - s.y1) * ny);
          if (Math.max(...ds) < 10 || Math.min(...ds) > WALL_D - 10) continue;
          const t0 = Math.min(...ts), t1 = Math.max(...ts);
          if (t1 <= a || t0 >= a + len) continue;
          if (t0 <= a + 1 && t1 < a + len) { len -= t1 - a; a = t1; } else if (t1 >= a + len - 1 && t0 > a) len = t0 - a;
        }
        if (len < 650 + 50) continue;
        // the run fills the stretch leaving 0~30 at each end (WALL_END); what can't be filled goes to the far end
        const fit = fitWall(len, WIDE9 ? [900] : [900, 700, 600], false, 0);
        if (!fit) continue;
        wallRuns.push(makeWallRun({ s, ux, uy, nx, ny }, a, len, fit));
      }
    }
    function makeWallRun(geo, a, len, fit, anchor) {
        const { s, ux, uy, nx, ny } = geo;
        // 코너 먹통(user 12-31) 안으로는 절대 들어가지 않아요: 어느 단계에서 줄을 다시 만들어도 먹통 옆면에서 끊어요
        {
          let a2 = a, e2 = a + len;
          for (const cb of cornerBoxes.concat(doorStops)) {
            const ts = cb.pts.map((q) => (q.x - s.x1) * ux + (q.y - s.y1) * uy), ds = cb.pts.map((q) => (q.x - s.x1) * nx + (q.y - s.y1) * ny);
            if (Math.max(...ds) < 10 || Math.min(...ds) > WALL_D) continue;
            const tmin = Math.min(...ts), tmax = Math.max(...ts);
            if (tmax <= a2 || tmin >= e2) continue;
            if (tmin <= a2 + 1) a2 = tmax; else if (tmax >= e2 - 1) e2 = tmin; else if (tmin - a2 > e2 - tmax) e2 = tmin; else a2 = tmax;
          }
          if (a2 > a + 0.5 || e2 < a + len - 0.5) {
            a = a2; len = Math.max(0, e2 - a2);
            const nf = len >= 650 ? fitWall(len, WIDE9 ? [900] : [900, 700, 600], false, 0) : null;
            if (!nf) return { units: [], len: 0, geo, a, modSum: 0 };
            fit = nf;
          }
        }
        // 실제로 차지하는 길이(칸 합 + 기둥 25, 독립 이음마다 25 더)가 줄 길이를 넘으면 다시 채워요 (user 12-31: 줄 끝이 코너 먹통에 17 들어갔음)
        {
          const realLen = (f2) => f2.mods.reduce((x, y) => x + y, 0) + POST * (1 + (f2.joints || []).filter(Boolean).length);
          if (realLen(fit) > len + 0.5) {
            const nf = len >= 650 ? fitWall(len, WIDE9 ? [900] : [900, 700, 600], false, 0) : null;
            if (!nf || realLen(nf) > len + 0.5) return { units: [], len: 0, geo, a, modSum: 0 };
            fit = nf;
          }
          fit = Object.assign({}, fit, { length: realLen(fit) });
        }
        const run = { units: [], len, geo, a, modSum: fit.mods.reduce((x, y) => x + y, 0) };
        const spare = len - fit.length;
        let lead = Math.min(WALL_END, Math.max(0, spare / 2));
        // 코너를 넘어 늘린 줄은 반대쪽 끝(문·벽 끝)에 딱 붙이고, 코너로 튀어나오는 길이는 필요한 만큼만 (user 12-31 강서: 남는 길이가 문 쪽으로 가 181 떴음)
        if (anchor === "start") lead = 0; else if (anchor === "end") lead = Math.max(0, spare);
        else if (opt.doorFlush !== false) {
          // 줄 끝이 문(문틀)에 닿아 있으면 그 끝에 딱 붙이고 남는 길이는 반대쪽으로 (user 12-31 강서: 문 앞이 181 떴음)
          for (const d of doors) {
            const cs = [[d.x0, d.y0], [d.x1, d.y0], [d.x1, d.y1], [d.x0, d.y1]].map(([x, y]) => [(x - s.x1) * ux + (y - s.y1) * uy, (x - s.x1) * nx + (y - s.y1) * ny]);
            const t0 = Math.min(...cs.map((q) => q[0])), t1 = Math.max(...cs.map((q) => q[0])), d0 = Math.min(...cs.map((q) => q[1])), d1 = Math.max(...cs.map((q) => q[1]));
            if (d1 < -300 || d0 > WALL_D + 300) continue;
            if (t0 >= a + len - 300 && t0 <= a + len + 300) { lead = Math.max(0, spare); break; }
            if (t1 <= a + 300 && t1 >= a - 300) { lead = 0; break; }
          }
        }
        // 사다리 보관함 같은 작은 수납장(작은 문 경첩이 가까이 있는 끝)에는 여유 없이 딱 붙여요 (user 12-31 울주)
        for (const h of smallHinges) {
          const th = (h.x - s.x1) * ux + (h.y - s.y1) * uy, dh = (h.x - s.x1) * nx + (h.y - s.y1) * ny;
          if (dh < -50 || dh > WALL_D + 600) continue;
          if (Math.abs(th - (a + len)) <= 700) { lead = Math.max(0, spare); break; }
          if (Math.abs(th - a) <= 700) { lead = 0; break; }
        }
        let t = a + lead;
        // 와이드가 작은 곤돌라는 입구에 가까운 끝부터 (user 12-31): 줄 시작이 입구에 더 가까우면 작은 것부터 세워요
        if (entrance && fit.mods.length > 1 && fit.mods[0] !== fit.mods[fit.mods.length - 1]) {
          const t0 = a + lead, t1 = a + lead + fit.length;
          const d0 = Math.hypot(s.x1 + ux * t0 - entrance.x, s.y1 + uy * t0 - entrance.y), d1 = Math.hypot(s.x1 + ux * t1 - entrance.x, s.y1 + uy * t1 - entrance.y);
          const smallFirst = d0 < d1, isAsc = fit.mods[0] < fit.mods[fit.mods.length - 1];
          if (smallFirst !== isAsc) fit = Object.assign({}, fit, { mods: fit.mods.slice().reverse(), joints: fit.joints.slice().reverse() });
        }
        fit.mods.forEach((m, k) => {
          if (k) t += fit.joints[k - 1] ? POST : 0;
          const cc = t + POST / 2 + m / 2, dep = WALL_D / 2;
          const x = s.x1 + ux * cc + nx * dep, y = s.y1 + uy * cc + ny * dep;
          const w = m + POST;
          const u = { code: `G-${m / 100}-${opt.wallH}`, kind: "wall", cx: x, cy: y, ux, uy, nx, ny, w, d: WALL_D, faces: 1, pts: rect(x, y, ux, uy, w, WALL_D), indep: k ? fit.joints[k - 1] : false };
          u.ins = { x: s.x1 + ux * cc, y: s.y1 + uy * cc, rot: Math.atan2(ny, nx) * 180 / Math.PI + 90 };
          // keep local +y (front) = (nx,ny): rect vx=-uy,vy=ux may be opposite of n; normalize
          u.rot = Math.atan2(ny, nx) * 180 / Math.PI - 90;
          units.push(u); run.units.push(u); markPoly(u.pts, 1);
          { const q = u.pts; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; q.forEach((pt) => { x0 = Math.min(x0, pt.x); x1 = Math.max(x1, pt.x); y0 = Math.min(y0, pt.y); y1 = Math.max(y1, pt.y); });
            for (let j = Math.max(0, G.iy(y0)); j <= Math.min(G.H - 1, G.iy(y1)); j++) for (let i = Math.max(0, G.ix(x0)); i <= Math.min(G.W - 1, G.ix(x1)); i++) if (inPoly(G.cx(i), G.cy(j), q)) wallCell[j * G.W + i] = 1; }
          t += m;
        });
        const end = t + POST, left = a + len - end;
        if (opt.mukt && left > WALL_END + 1) {
          const m0 = end, m1 = a + len - WALL_END;
          const pts = [[m0, 10], [m1, 10], [m1, 10 + WALL_D], [m0, 10 + WALL_D]].map(([tt, dd]) => ({ x: s.x1 + ux * tt + nx * dd, y: s.y1 + uy * tt + ny * dd }));
          mukt.push({ pts, w: m1 - m0 }); markPoly(pts, 1); run.mukt = mukt[mukt.length - 1];
        }
        return run;
    }
    // 조금 꺾인 벽은 한 벽면 (user 12-31 부천: 방 외곽선이 75 어긋나 줄이 둘로 나뉘고 사이가 60 벌어졌음):
    // 같은 쪽을 보는 벽면 줄 둘이 끝끼리 이어지고(사이 200 이하) 등선 차이가 150 이하이면, 가장 안쪽(매장 쪽) 선에 맞춰 한 줄로 다시 세워요
    if (opt.wallJogMerge !== false) {
      const JOG = opt.wallJog != null ? opt.wallJog : 150;
      let merged = 0; const badPair = new Set(), badPairs = [];
      for (let guard = 0; guard < 50; guard++) {
        let found = null;
        for (let i = 0; i < wallRuns.length && !found; i++) for (let j = 0; j < wallRuns.length && !found; j++) {
          const A = wallRuns[i], B = wallRuns[j];
          if (i === j || !A.geo || !B.geo || !A.units.length || !B.units.length) continue;
          if (badPairs.some(([p, q]) => (p === A && q === B) || (p === B && q === A))) continue;
          const ga = A.geo, gb = B.geo;
          if (ga.ux * gb.ux + ga.uy * gb.uy < 0.999 && ga.ux * gb.ux + ga.uy * gb.uy > -0.999) continue; // 나란한 줄만
          if (ga.nx * gb.nx + ga.ny * gb.ny < 0.999) continue; // 같은 쪽을 봐요
          // A의 좌표계(u: A 방향, n: 매장 쪽)로 B를 재요
          const pr = (x, y) => [(x - ga.s.x1) * ga.ux + (y - ga.s.y1) * ga.uy, (x - ga.s.x1) * ga.nx + (y - ga.s.y1) * ga.ny];
          const sgn = ga.ux * gb.ux + ga.uy * gb.uy > 0 ? 1 : -1;
          const bp0 = pr(gb.s.x1 + gb.ux * B.a, gb.s.y1 + gb.uy * B.a), bp1 = pr(gb.s.x1 + gb.ux * (B.a + B.len), gb.s.y1 + gb.uy * (B.a + B.len));
          const off = bp0[1]; if (Math.abs(off) < 5 || Math.abs(off) > JOG + 0.5) continue;
          const b0 = Math.min(bp0[0], bp1[0]), b1 = Math.max(bp0[0], bp1[0]), a0 = A.a, a1 = A.a + A.len;
          const gap = b0 >= a1 - 1 ? b0 - a1 : a0 >= b1 - 1 ? a0 - b1 : -1;
          if (gap < -50 || gap > 200) continue;
          found = { i, j, A, B, off, lo: Math.min(a0, b0), hi: Math.max(a1, b1) };
        }
        if (!found) break;
        const { A, B, off, lo, hi } = found;
        // 안쪽 선: n이 더 큰 쪽 (off > 0 이면 B가 더 안쪽)
        const inner = off > 0 ? B : A, gi = inner.geo;
        const prI = (x, y) => (x - gi.s.x1) * gi.ux + (y - gi.s.y1) * gi.uy;
        const ga = A.geo, P0 = { x: ga.s.x1 + ga.ux * lo, y: ga.s.y1 + ga.uy * lo }, P1 = { x: ga.s.x1 + ga.ux * hi, y: ga.s.y1 + ga.uy * hi };
        const t0 = Math.min(prI(P0.x, P0.y), prI(P1.x, P1.y)), t1 = Math.max(prI(P0.x, P0.y), prI(P1.x, P1.y));
        // 옮겨 세울 자리가 비어 있는지(안쪽 선 기준 곤돌라 띠, 기둥·다른 선 없음)
        let ok = true;
        for (let t = t0 + 40; t < t1 - 40 && ok; t += 50) for (let dd = 60; dd <= WALL_D - 20 && ok; dd += 50) {
          const x = gi.s.x1 + gi.ux * t + gi.nx * dd, y = gi.s.y1 + gi.uy * t + gi.ny * dd, ii = G.ix(x), jj = G.iy(y);
          if (ii < 0 || jj < 0 || ii >= G.W || jj >= G.H) { ok = false; break; }
          const k = jj * G.W + ii; if (!SW[k] || (O[k] && dd > 200)) ok = false;
        }
        const fit = ok ? fitWall(t1 - t0, WIDE9 ? [900] : [900, 700, 600], false, 0) : null;
        if (!ok || !fit) { badPair.add(A); badPair.add(B); badPairs.push([A, B]); continue; } // 합칠 수 없는 짝은 다시 고르지 않아요
        for (const R of [A, B]) { for (const u of R.units) { const k = units.indexOf(u); if (k >= 0) units.splice(k, 1); } if (R.mukt) { const k = mukt.indexOf(R.mukt); if (k >= 0) mukt.splice(k, 1); } }
        const nr = makeWallRun(gi, t0, t1 - t0, fit);
        const ia = wallRuns.indexOf(A), ib = wallRuns.indexOf(B);
        wallRuns.splice(Math.max(ia, ib), 1); wallRuns.splice(Math.min(ia, ib), 1, nr);
        merged++;
      }
      if (merged) notes.push(`조금(${JOG} 이하) 꺾인 벽 ${merged}곳은 한 벽면으로 보고 가장 안쪽 선에 맞춰 이어서 세웠어요.`);
    }
    // 코너: 직각 벽면 곤돌라에 가려지는 앞면 (user 12-21 그림). 우선순위: ① 줄에 남는 공간이 있으면 줄을 그쪽으로 밀어
    // 가리지 않게(곤돌라 수·폭은 그대로), ② 그래도 안 되면 가려지는 폭을 최대 150까지만 두고 줄을 줄여 다시 채워요.
    {
      const COVER = 150, mods0 = WIDE9 ? [900] : [900, 700, 600];
      const sumOf = (f) => (f ? f.mods.reduce((x, y) => x + y, 0) : 0);
      for (let pass = 0; pass < 2; pass++) for (let ti = 0; ti < wallRuns.length; ti++) {
        const T = wallRuns[ti]; if (!T.geo || !T.units.length) continue;
        const { s, ux, uy, nx, ny } = T.geo;
        let a = T.a, len = T.len, changed = false;
        for (const R of wallRuns) {
          if (R === T || !R.units.length || Math.abs(R.geo.ux * ux + R.geo.uy * uy) > 0.5) continue;
          for (const w of R.units) {
            const ts = w.pts.map((q) => (q.x - s.x1) * ux + (q.y - s.y1) * uy), ds = w.pts.map((q) => (q.x - s.x1) * nx + (q.y - s.y1) * ny);
            const d0 = Math.min(...ds), d1 = Math.max(...ds), t0 = Math.min(...ts), t1 = Math.max(...ts);
            if (d0 > WALL_D + 300 || d1 < WALL_D - 10) continue; // not standing right in front of T
            const c0 = Math.max(t0, a), c1 = Math.min(t1, a + len); if (c1 - c0 <= 1) continue; // covers T's front by c1-c0
            const atStart = t0 <= a + 300, atEnd = !atStart && t1 >= a + len - 300; if (!atStart && !atEnd) continue;
            // ① no cover at all if the same gondolas still fit in what is left
            const na0 = atStart ? t1 : a, nl0 = atStart ? a + len - t1 : t0 - a;
            const f0 = nl0 >= 650 ? fitWall(nl0, mods0, false, 0) : null;
            if (f0 && sumOf(f0) >= T.modSum - 1) { a = na0; len = nl0; changed = true; continue; }
            // ② otherwise up to 150 of the front may be covered
            if (c1 - c0 <= COVER + 1) continue;
            if (atStart) { const na = t1 - COVER; if (na > a) { len -= na - a; a = na; changed = true; } }
            else { const ne = t0 + COVER; if (ne < a + len) { len = ne - a; changed = true; } }
          }
        }
        if (!changed) continue;
        // take T's units out and fill the shorter stretch again
        for (const u of T.units) { const k = units.indexOf(u); if (k >= 0) units.splice(k, 1); }
        if (T.mukt) { const k = mukt.indexOf(T.mukt); if (k >= 0) mukt.splice(k, 1); }
        const fit = len >= 650 + 50 ? fitWall(len, WIDE9 ? [900] : [900, 700, 600], false, 0) : null;
        const nr = fit ? makeWallRun(T.geo, a, len, fit) : { units: [], len: 0, geo: T.geo, a };
        wallRuns[ti] = nr;
      }
    }
    // 그려 둔 계산대 주변 1500 안의 벽면 집기는 빼요 (user 12-30)
    if (drawnCo.length) {
      const M2 = 1500, hitCo = (u) => { const xs = u.pts.map((q) => q.x), ys = u.pts.map((q) => q.y); const a = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; return drawnCo.some((c) => a[0] < c.x1 + M2 && a[2] > c.x0 - M2 && a[1] < c.y1 + M2 && a[3] > c.y0 - M2); };
      let nCo = 0;
      for (const T of wallRuns) { if (!T.units) continue; const keep = T.units.filter((u) => !hitCo(u)); nCo += T.units.length - keep.length; T.units = keep; }
      for (let k = units.length - 1; k >= 0; k--) if (units[k].kind === "wall" && hitCo(units[k])) units.splice(k, 1);
      if (nCo) notes.push(`그려 둔 계산대 주변(1500 안)의 벽면 집기 ${nCo}칸은 넣지 않았어요.`);
    }
    // 바깥 코너 (user 12-29 부천 그림, 12-31 수정): 벽선이 끝나고 뒤로 꺾이는 코너에서, 꺾인 벽에 선 직각 벽면 곤돌라와
    // 200까지는 겹쳐 이 줄을 더 이어 세워도 돼요(전에는 직각 곤돌라 앞선까지).
    {
      const mods0 = WIDE9 ? [900] : [900, 700, 600];
      // 벽선 바로 옆 칸(격자에 벽선이 걸린 칸)은 벽선이 있어도 괜찮아요
      const cellFree = (x, y, nearLine) => { const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; if (occ[k]) return false; return nearLine ? !!(SW[k] || O[k]) : !!(SW[k] && !O[k]); };
      // 한 코너에서 두 줄이 다 늘릴 수 있으면 입구에 더 가까운 줄을 먼저 늘려요 (user 12-31 강서)
      const tryExt = (ti, apply) => {
        const T = wallRuns[ti]; if (!T.geo || !T.units.length) return null;
        const { s, ux, uy, nx, ny } = T.geo, L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
        if (Math.max(Math.abs(ux), Math.abs(uy)) < 0.999) return null; // 가로·세로 벽만
        let a = T.a, len = T.len, changed = false, extSide = 0, endPt = null;
        for (const side of [1, -1]) { // 1: 줄 끝 (t = L), -1: 줄 시작 (t = 0)
          const tEnd = side > 0 ? L : 0;
          if (side > 0 ? a + len < L - 60 : a > 60) continue; // 줄이 벽선 끝까지 와 있을 때만
          const P = { x: s.x1 + ux * tEnd, y: s.y1 + uy * tEnd };
          // 벽선 끝에서 벽이 뒤(가게 바깥쪽)로 꺾여요?
          const back = segs.some((o) => {
            if (o.kind !== "wall" && o.kind !== "window") return false;
            for (const [p, q] of [[{ x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }], [{ x: o.x2, y: o.y2 }, { x: o.x1, y: o.y1 }]]) {
              if (Math.hypot(p.x - P.x, p.y - P.y) > 15) continue; // 유리 모서리처럼 꼭짓점에서 떨어져 시작하는 벽은 예전처럼 (user 12-31)
              const l = Math.hypot(q.x - p.x, q.y - p.y); if (l < 300) continue;
              if (((q.x - p.x) * -nx + (q.y - p.y) * -ny) / l > 0.95) return true;
            }
            return false;
          });
          if (!back) continue;
          // 꺾인 벽에 선 직각 벽면 곤돌라: 코너 바로 뒤에 붙어 있고, 앞선이 이 줄 방향으로 나와 있어요
          let ext = 0, tNear = Infinity;
          for (const R of wallRuns) {
            if (R === T || !R.units.length || Math.abs(R.geo.ux * ux + R.geo.uy * uy) > 0.2) continue;
            if ((R.geo.nx * ux + R.geo.ny * uy) * side < 0.9) continue; // 앞면이 이 줄이 이어지는 쪽을 봐요
            for (const w of R.units) {
              const ts = w.pts.map((q) => ((q.x - P.x) * ux + (q.y - P.y) * uy) * side), ds = w.pts.map((q) => (q.x - P.x) * nx + (q.y - P.y) * ny);
              if (Math.max(...ds) > 10 || Math.max(...ds) < -150 || Math.min(...ts) < -15 || Math.min(...ts) > 15) continue;
              ext = Math.max(ext, Math.max(...ts)); tNear = Math.min(tNear, Math.min(...ts));
            }
          }
          // user 12-31: 앞선까지가 아니라 직각 곤돌라와 200까지만 겹쳐도 돼요. 겹침은 직각 곤돌라 옆면부터 재요
          // (하나로마트: 직각 곤돌라가 벽 끝보다 11 앞에 있어 211 겹쳤음)
          if (isFinite(tNear)) ext = Math.min(ext, tNear + (opt.cornerOver != null ? opt.cornerOver : 200));
          if (ext < 100) continue;
          // 늘어나는 자리가 비어 있어야 해요 (곤돌라 자리 + 앞 통로)
          let ok = true;
          for (let tt = 60; tt < ext && ok; tt += 25) for (let dd = 80; dd <= WALL_D + 600 && ok; dd += 25) {
            const t0 = tEnd + side * tt; if (!cellFree(s.x1 + ux * t0 + nx * dd, s.y1 + uy * t0 + ny * dd, tt < g * 1.5 || dd < 200)) ok = false;
          }
          if (!ok) continue;
          if (side > 0) len = L + ext - a; else { len += a + ext; a = -ext; }
          changed = true; extSide = extSide ? 2 : side; endPt = { x: s.x1 + ux * (tEnd + side * ext), y: s.y1 + uy * (tEnd + side * ext) };
        }
        if (!changed) return null;
        const fit = fitWall(len, mods0, false, 0);
        if (!fit || fit.mods.reduce((x, y) => x + y, 0) <= T.modSum + 1) return null; // 더 들어갈 때만
        if (!apply) { const us = T.units; const mid = { x: us.reduce((q, u) => q + u.cx, 0) / us.length, y: us.reduce((q, u) => q + u.cy, 0) / us.length }; return { ti, endPt, mid }; }
        for (const u of T.units) { const k = units.indexOf(u); if (k >= 0) units.splice(k, 1); }
        if (T.mukt) { const k = mukt.indexOf(T.mukt); if (k >= 0) mukt.splice(k, 1); }
        wallRuns[ti] = makeWallRun(T.geo, a, len, fit, extSide === 1 ? "start" : extSide === -1 ? "end" : undefined);
        return { ti };
      };
      const cands = []; for (let ti = 0; ti < wallRuns.length; ti++) { const c = tryExt(ti, false); if (c) cands.push(c); }
      const ent = entrance;
      // 입구에 더 가까운 줄이 코너를 넘어 늘어나요: 그 줄의 진열면이 더 보이고, 먼 쪽 줄은 옆면이 가려져요 (user 12-31 강서 그림)
      cands.sort((p, q) => (ent ? Math.hypot(p.mid.x - ent.x, p.mid.y - ent.y) - Math.hypot(q.mid.x - ent.x, q.mid.y - ent.y) : 0));
      for (const c of cands) tryExt(c.ti, true); // 먼저 늘린 줄이 코너 자리를 차지하면 다른 줄은 빈자리 확인에서 걸러져요
    }

    // 직각으로 맞닿는 벽면 곤돌라는 서로 200까지만 가려요 (user 12-31 하나로마트 211): 한 줄 끝이 직각 곤돌라에
    // 닿아 그 면을 200보다 길게 가리면, 그 길이 방향으로 선 줄을 넘친 만큼 줄여요 (칸이 빠질 수 있어요)
    {
      const LIM = opt.cornerOver != null ? opt.cornerOver : 200;
      const mods0 = WIDE9 ? [900] : [900, 700, 600];
      const proj = (u, ax, ay, ox, oy) => { const v = u.pts.map((q) => (q.x - ox) * ax + (q.y - oy) * ay); return [Math.min(...v), Math.max(...v)]; };
      let trimmed = 0;
      for (let ti = 0; ti < wallRuns.length; ti++) {
        let T = wallRuns[ti]; if (!T.geo || !T.units.length) continue;
        for (let iter = 0; iter < 4; iter++) {
          const { s, ux, uy, nx, ny } = T.geo; let need = 0, side = 0;
          for (const R of wallRuns) {
            if (R === T || !R.units || !R.units.length || !R.geo || Math.abs(R.geo.ux * ux + R.geo.uy * uy) > 0.2) continue;
            for (const a of T.units) for (const b of R.units) {
              const an = proj(a, nx, ny, s.x1, s.y1), bn = proj(b, nx, ny, s.x1, s.y1);
              const gapN = Math.max(bn[0] - an[1], an[0] - bn[1]); if (gapN > 5 || gapN < -5) continue; // 옆으로 맞닿음
              const au = proj(a, ux, uy, s.x1, s.y1), bu = proj(b, ux, uy, s.x1, s.y1);
              const cov = Math.min(au[1], bu[1]) - Math.max(au[0], bu[0]); if (cov <= LIM + 0.5) continue;
              // a의 줄 끝 쪽이 b에 걸쳐 있어야 해요
              const tAll = T.units.flatMap((w) => proj(w, ux, uy, s.x1, s.y1)), tMin = Math.min(...tAll), tMax = Math.max(...tAll);
              if (au[1] >= tMax - 1 && bu[0] > au[0]) { if (cov - LIM > need) { need = cov - LIM; side = 1; } }
              else if (au[0] <= tMin + 1 && bu[1] < au[1]) { if (cov - LIM > need) { need = cov - LIM; side = -1; } }
            }
          }
          if (!need) break;
          // 남는 길이의 절반은 줄 앞쪽 여유로 가서, 끝이 줄인 길이의 절반만큼만 물러날 수 있어요: 두 배로 줄여요
          let a = T.a, len = T.len; const cut = Math.ceil(2 * need) + 1;
          if (side > 0) len -= cut; else { a += cut; len -= cut; }
          const fit = len > 0 ? fitWall(len, mods0, false, 0) : null;
          for (const u of T.units) { const k = units.indexOf(u); if (k >= 0) units.splice(k, 1); }
          if (T.mukt) { const k = mukt.indexOf(T.mukt); if (k >= 0) mukt.splice(k, 1); }
          T = wallRuns[ti] = fit && fit.mods.length ? makeWallRun(T.geo, a, len, fit) : Object.assign({}, T, { units: [], a, len });
          trimmed++;
        }
      }
      if (trimmed) notes.push(`직각으로 맞닿는 벽면 곤돌라가 서로 ${LIM}보다 길게 가리던 곳 ${trimmed}곳은 줄을 줄였어요.`);
    }

    // 코너 먹통은 직각으로 만나는 두 벽에 다 벽면 곤돌라가 설 때만 (user 12-31: 먹통은 진열면끼리 안 겹치게 하려는 것):
    // 한쪽 벽에만 곤돌라가 서면 먹통을 지우고, 먹통 앞에서 멈췄던 그 줄을 코너까지 다시 채워요
    if (cornerBoxes.length && opt.cornerNeedBoth !== false) {
      const CB = 500, mods0 = WIDE9 ? [900] : [900, 700, 600]; let dropped = 0;
      for (let ci = cornerBoxes.length - 1; ci >= 0; ci--) {
        const cb = cornerBoxes[ci], P = cb.P, da = cb.da, db = cb.db;
        const uv = (q) => [(q.x - P.x) * da.x + (q.y - P.y) * da.y, (q.x - P.x) * db.x + (q.y - P.y) * db.y];
        let onA = false, onB = false;
        for (const u of units) {
          if (u.kind !== "wall") continue;
          const c = u.pts.map(uv), u0 = Math.min(...c.map((v) => v[0])), u1 = Math.max(...c.map((v) => v[0])), v0 = Math.min(...c.map((v) => v[1])), v1 = Math.max(...c.map((v) => v[1]));
          if (v0 > -30 && v1 < WALL_D + 60 && u0 < CB + 300 && u1 > CB - 30) onA = true;
          if (u0 > -30 && u1 < WALL_D + 60 && v0 < CB + 300 && v1 > CB - 30) onB = true;
        }
        if (onA && onB) continue;
        cornerBoxes.splice(ci, 1); dropped++;
        { const k = mukt.findIndex((m) => m.corner && m.pts === cb.pts); if (k >= 0) mukt.splice(k, 1); }
        { const q = cb.pts; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; q.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
          for (let j = Math.max(0, G.iy(y0)); j <= Math.min(G.H - 1, G.iy(y1)); j++) for (let i = Math.max(0, G.ix(x0)); i <= Math.min(G.W - 1, G.ix(x1)); i++) { const k = j * G.W + i; if (inPoly(G.cx(i), G.cy(j), q) && !wallCell[k] && occ[k] === 1) occ[k] = 0; } }
        for (let ti = 0; ti < wallRuns.length; ti++) {
          const T = wallRuns[ti]; if (!T.geo || !T.units.length) continue;
          const { s, ux, uy, nx, ny } = T.geo;
          const ts = cb.pts.map((q) => (q.x - s.x1) * ux + (q.y - s.y1) * uy), ds = cb.pts.map((q) => (q.x - s.x1) * nx + (q.y - s.y1) * ny);
          if (Math.max(...ds) < 10 || Math.abs(Math.min(...ds)) > 30) continue; // 먹통이 이 줄 벽선에 붙어 있어요
          const tmin = Math.min(...ts), tmax = Math.max(...ts);
          let a = T.a, len = T.len;
          if (Math.abs(a + len - tmin) < 80) len = tmax - a; else if (Math.abs(a - tmax) < 80) { len += a - tmin; a = tmin; } else continue;
          { // 새로 쓰는 자리가 비어 있어요?
            const n0 = Math.min(a, T.a), n1 = Math.max(a + len, T.a + T.len); let ok = true;
            for (let t = n0 + 15; t < n1 - 15 && ok; t += 25) { if (t > T.a + 15 && t < T.a + T.len - 15) continue;
              for (let dd = 60; dd <= WALL_D - 20 && ok; dd += 50) { const x = s.x1 + ux * t + nx * dd, y = s.y1 + uy * t + ny * dd, ii = G.ix(x), jj = G.iy(y);
                if (ii < 0 || jj < 0 || ii >= G.W || jj >= G.H) { ok = false; break; } const k = jj * G.W + ii; if (occ[k] === 1 || wallCell[k] || !(SW[k] || O[k])) ok = false; } }
            if (ok) for (const o of segs) { if (o.kind !== "column") continue; // 기둥 선이 새 자리에 들어오면 안 돼요
              for (let f = 0; f <= 1.0001 && ok; f += 0.1) { const x = o.x1 + (o.x2 - o.x1) * f, y = o.y1 + (o.y2 - o.y1) * f, t = (x - s.x1) * ux + (y - s.y1) * uy, dd = (x - s.x1) * nx + (y - s.y1) * ny;
                if (dd > 5 && dd < WALL_D && t > n0 + 5 && t < n1 - 5 && !(t > T.a && t < T.a + T.len)) ok = false; } if (!ok) break; }
            if (!ok) continue;
          }
          const fit = fitWall(len, mods0, false, 0);
          if (!fit || fit.mods.reduce((x, y) => x + y, 0) <= T.modSum + 1) continue;
          for (const u of T.units) { const k = units.indexOf(u); if (k >= 0) units.splice(k, 1); }
          if (T.mukt) { const k = mukt.indexOf(T.mukt); if (k >= 0) mukt.splice(k, 1); }
          wallRuns[ti] = makeWallRun(T.geo, a, len, fit);
        }
      }
      if (cornerBoxes.noteAt != null) notes[cornerBoxes.noteAt] = cornerBoxes.length ? `안쪽 코너 ${cornerBoxes.length}곳에 500x500 먹통을 먼저 그리고 그 옆부터 벽면 곤돌라를 세웠어요(두 벽에 곤돌라가 직각으로 만나는 코너만, 기둥 등이 있는 코너는 제외).` : "";
      if (dropped) notes.push(`한쪽 벽에만 벽면 곤돌라가 서는 안쪽 코너 ${dropped}곳은 먹통 없이 그 줄을 코너까지 세웠어요(먹통은 두 벽 곤돌라가 직각으로 만날 때만).`);
    }
    // 코너 먹통은 벽면 곤돌라 자리만 막아요: 중앙 곤돌라는 어차피 벽에서 통로만큼 떨어지니, 중앙 배치 계산에는 넣지 않아요
    // (부천: 먹통 칸이 중앙 줄 위치 찾기 점수를 바꿔 다른 줄 간격이 골라지며 중앙 곤돌라가 31칸 줄었음)
    if (cornerBoxes.length && opt.cornerMuktCenter !== true) {
      const onWall = new Set(); // 벽면 곤돌라가 차지한 칸은 그대로
      for (const cb of cornerBoxes) { const q = cb.pts; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; q.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
        for (let j = Math.max(0, G.iy(y0)); j <= Math.min(G.H - 1, G.iy(y1)); j++) for (let i = Math.max(0, G.ix(x0)); i <= Math.min(G.W - 1, G.ix(x1)); i++) { const k = j * G.W + i; if (inPoly(G.cx(i), G.cy(j), q) && !wallCell[k] && occ[k] === 1) occ[k] = 0; } }
    }
    // ---------- center gondolas ----------
    // ---- column grid (기둥): rows and 주동선 are lined up with it, as in real layouts ----
    const colGrid = (() => {
      const cl = [];
      for (const q of segs) {
        if (q.kind !== "column") continue;
        const x = (q.x1 + q.x2) / 2, y = (q.y1 + q.y2) / 2;
        if (!inS(x, y) && !inS(x + 600, y) && !inS(x - 600, y) && !inS(x, y + 600) && !inS(x, y - 600)) continue;
        // one column = the strokes whose boxes touch (a long column's far edges are more than 1.2 m apart)
        const bx0 = Math.min(q.x1, q.x2), bx1 = Math.max(q.x1, q.x2), by0 = Math.min(q.y1, q.y2), by1 = Math.max(q.y1, q.y2);
        let c = cl.find((k) => bx0 <= k.x1 + 300 && bx1 >= k.x0 - 300 && by0 <= k.y1 + 300 && by1 >= k.y0 - 300 && Math.max(k.x1, bx1) - Math.min(k.x0, bx0) <= 4500 && Math.max(k.y1, by1) - Math.min(k.y0, by0) <= 4500);
        if (!c) cl.push(c = { cx: x, cy: y, x0: x, x1: x, y0: y, y1: y, n: 0 });
        c.n++; c.x0 = Math.min(c.x0, q.x1, q.x2); c.x1 = Math.max(c.x1, q.x1, q.x2); c.y0 = Math.min(c.y0, q.y1, q.y2); c.y1 = Math.max(c.y1, q.y1, q.y2);
        c.cx = (c.x0 + c.x1) / 2; c.cy = (c.y0 + c.y1) / 2; (c.sg || (c.sg = [])).push(q);
      }
      // 기둥과 줄 사이 간격 규칙은 바깥 외곽선(긴 변)으로 재요: 안의 철골(H형강) 표시가 외곽선 밖으로 조금 삐져나와도
      // (user 12-29 nc강서: 기둥선 29200인데 철골선 때문에 29344까지 기둥으로 봐서 옆 줄을 줄임)
      for (const c of cl) {
        if (!c.sg || c.sg.length < 4) continue;
        const W = c.x1 - c.x0, H = c.y1 - c.y0;
        const vs = c.sg.filter((q) => Math.abs(q.x1 - q.x2) < 5 && Math.abs(q.y1 - q.y2) >= 0.7 * H), hs = c.sg.filter((q) => Math.abs(q.y1 - q.y2) < 5 && Math.abs(q.x1 - q.x2) >= 0.7 * W);
        if (vs.length < 2 || hs.length < 2) continue;
        const nx0 = Math.min(...vs.map((q) => q.x1)), nx1 = Math.max(...vs.map((q) => q.x1)), ny0 = Math.min(...hs.map((q) => q.y1)), ny1 = Math.max(...hs.map((q) => q.y1));
        if (nx1 - nx0 < 0.6 * W || ny1 - ny0 < 0.6 * H || W - (nx1 - nx0) > 400 || H - (ny1 - ny0) > 400) continue;
        c.tb = { x0: nx0, x1: nx1, y0: ny0, y1: ny1 }; // 간격 규칙(붙이거나 900 이상)은 이 외곽선으로 재요
      }
      const cols = cl.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 4500 && Math.min(c.x1 - c.x0, c.y1 - c.y0) > 150);
      const lines = (key, half) => {
        const vs = cols.map((c) => ({ v: c[key], h: half(c) })).sort((a, b) => a.v - b.v), out = [];
        for (const q of vs) { const l = out[out.length - 1]; if (l && q.v - l.v < 500) { l.n++; l.sum += q.v; l.v = l.sum / l.n; l.h = Math.max(l.h, q.h); } else out.push({ v: q.v, sum: q.v, n: 1, h: q.h }); }
        const L = out.filter((l) => l.n >= 2);
        const d = []; for (let i = 1; i < L.length; i++) { const x = L[i].v - L[i - 1].v; if (x > 5000 && x < 13000) d.push(x); }
        d.sort((a, b) => a - b);
        const bay = d.length ? d[d.length >> 1] : 0;
        // a real grid repeats: most spacings match the bay
        const regular = bay && d.filter((x) => Math.abs(x - bay) < bay * 0.06).length >= Math.max(2, Math.ceil((L.length - 1) * 0.6));
        return { lines: regular ? L : [], bay: regular ? bay : 0, half: L.length ? L.map((l) => l.h).sort((a, b) => a - b)[L.length >> 1] : 0 };
      };
      return { n: cols.length, cols, x: lines("cx", (c) => (c.x1 - c.x0) / 2), y: lines("cy", (c) => (c.y1 - c.y0) / 2) };
    })();
    // columns against a wall leave the free-column rules: they take the wall gap like the wall itself
    const isWallColG = (c) => wallColBoxes.some((k) => c.x0 < k.x1 + 50 && k.x0 < c.x1 + 50 && c.y0 < k.y1 + 50 && k.y0 < c.y1 + 50);
    colGrid.wallCols = colGrid.cols.filter(isWallColG); colGrid.cols = colGrid.cols.filter((c) => !isWallColG(c));
    // a small box drawn against a free column (a fire hydrant cabinet, 소화전 — 스퀘어원) goes with the column: runs stop
    // flush to it like to the column, and it does not count as a wall needing the wall gap
    for (const c of colGrid.cols) {
      for (let pass = 0; pass < 2; pass++) for (const q of segs) {
        if (q.kind !== "wall" || Math.hypot(q.x2 - q.x1, q.y2 - q.y1) > 1500) continue;
        const qx0 = Math.min(q.x1, q.x2), qx1 = Math.max(q.x1, q.x2), qy0 = Math.min(q.y1, q.y2), qy1 = Math.max(q.y1, q.y2);
        if (qx0 > c.x1 + 60 || qx1 < c.x0 - 60 || qy0 > c.y1 + 60 || qy1 < c.y0 - 60) continue;
        if (Math.max(c.x1, qx1) - Math.min(c.x0, qx0) > 2000 || Math.max(c.y1, qy1) - Math.min(c.y0, qy0) > 2000) continue;
        c.x0 = Math.min(c.x0, qx0); c.x1 = Math.max(c.x1, qx1); c.y0 = Math.min(c.y0, qy0); c.y1 = Math.max(c.y1, qy1);
      }
      c.cx = (c.x0 + c.x1) / 2; c.cy = (c.y0 + c.y1) / 2;
    }
    // a cell inside any column box (whatever size filter a pass uses) never takes a gondola (user 12-18: 기둥 안에 곤도라)
    const inAnyCol = (x, y) => colGrid.cols.some((c) => x > c.x0 + 1 && x < c.x1 - 1 && y > c.y0 + 1 && y < c.y1 - 1) || colGrid.wallCols.some((c) => x > c.x0 + 1 && x < c.x1 - 1 && y > c.y0 + 1 && y < c.y1 - 1);
    const useCols = opt.colAlign !== false && colGrid.n >= 4;
    if (opt.debug) console.log("colGrid", colGrid.n, "x", colGrid.x.bay, colGrid.x.lines.map((l) => Math.round(l.v) + "/" + l.n).join(" "), "y", colGrid.y.bay, colGrid.y.lines.map((l) => Math.round(l.v) + "/" + l.n).join(" "));
    // columns on a grid don't need an aisle around them: a run may stop right at a column, as in real layouts
    const colM = new Uint8Array(G.N);
    // 기둥 간격 지키기를 끄면(12-22) 기둥 줄 맞추기와 상관없이 기둥 둘레에 통로 간격을 두지 않아요: 기둥 안만 피해요
    if ((opt.colAlign !== false || opt.colRules === false) && !opt._noColM) for (const c of colGrid.cols) {
      const i0 = Math.max(0, G.ix(c.x0 - 100)), i1 = Math.min(G.W - 1, G.ix(c.x1 + 100)), j0 = Math.max(0, G.iy(c.y0 - 100)), j1 = Math.min(G.H - 1, G.iy(c.y1 + 100));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) colM[j * G.W + i] = 1;
    }
    const B = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) B[i] = (!colM[i] && (!S[i] || O[i] || occ[i])) ? 1 : 0;
    // 입구 앞 비움 is the clear radius itself (user 12-18, 부천내동점): the center runs' wall gap is not added on top of it —
    // only the inner circle (radius − 벽면~아일랜드) counts as boundary for them, so runs stop at the set radius
    if (opt.useEntrance !== false && !evEntrance && opt.entranceClear > 0) {
      const R = opt.entranceClear, Rin = Math.max(0, R - opt.perim);
      for (let j = Math.max(0, G.iy(entrance.y - R)); j <= Math.min(G.H - 1, G.iy(entrance.y + R)); j++) for (let i = Math.max(0, G.ix(entrance.x - R)); i <= Math.min(G.W - 1, G.ix(entrance.x + R)); i++) {
        const k = j * G.W + i; if (occ[k] !== 2 || !S[k] || O[k] || colM[k]) continue;
        const dd = Math.hypot(G.cx(i) - entrance.x, G.cy(j) - entrance.y);
        if (dd > Rin && dd <= R + 1 && !doors.some((d) => G.cx(i) >= d.x0 - 100 && G.cx(i) <= d.x1 + 100 && G.cy(j) >= d.y0 - 100 && G.cy(j) <= d.y1 + 100)) B[k] = 0;
      }
    }
    for (const c of colGrid.wallCols) { // a column against the wall is wall: the wall gap is kept from it
      const i0 = Math.max(0, G.ix(c.x0)), i1 = Math.min(G.W - 1, G.ix(c.x1)), j0 = Math.max(0, G.iy(c.y0)), j1 = Math.min(G.H - 1, G.iy(c.y1));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) B[j * G.W + i] = 1;
    }
    const dB = edt(G, B);
    const A = new Uint8Array(G.N); const pr = opt.perim / g;
    for (let i = 0; i < G.N; i++) A[i] = dB[i] >= pr && !colM[i] ? 1 : 0;
    // 벽면 곤돌라와의 간격은 격자 칸이 아니라 실제 모서리로 재요 (user 12-29 부천: 최소 1100인데 칸 오차로 957).
    // 칸(곤돌라가 놓이는 단위) 어느 한 점이라도 벽면 곤돌라에서 최소값보다 가까우면 쓰지 않아요
    for (const u of units) {
      if (u.kind !== "wall") continue;
      const xs = u.pts.map((q) => q.x), ys = u.pts.map((q) => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const R = opt.perim;
      for (let j = Math.max(0, G.iy(y0 - R)); j <= Math.min(G.H - 1, G.iy(y1 + R)); j++) for (let i = Math.max(0, G.ix(x0 - R)); i <= Math.min(G.W - 1, G.ix(x1 + R)); i++) {
        const k = j * G.W + i; if (!A[k]) continue;
        const cx = G.cx(i), cy = G.cy(j);
        const dx = Math.max(0, x0 - (cx + g / 2), (cx - g / 2) - x1), dy = Math.max(0, y0 - (cy + g / 2), (cy - g / 2) - y1);
        if (Math.hypot(dx, dy) < R - 1) A[k] = 0;
      }
    }
    // cells taken away for a 주동선 / band; the relaxed mask (wall gap down to 1000) keeps them away too
    const Kill = new Uint8Array(G.N); const kill = (k) => { A[k] = 0; Kill[k] = 1; };
    let HEAD_A = null; // the floor the band at the 주동선's end was laid on (before the band area was set aside)
    // band columns: each keeps the band's front line (hd.start) and runs back toward the wall
    const fillHead = (hd, alongX, c, A0) => {
        const fitsR = (x, lo2, hi2) => {
          for (let tt = x - CEN_D / 2 + g / 2; tt < x + CEN_D / 2; tt += g) for (let al = lo2 + g / 2; al < hi2; al += g) {
            const q = alongX ? { x: al, y: tt } : { x: tt, y: al };
            const i = G.ix(q.x), j = G.iy(q.y); if (i < 0 || j < 0 || i >= G.W || j >= G.H || !A0[j * G.W + i]) return false;
          }
          return true;
        };
        // a column under a wall bump keeps the band's front line and gets fewer modules (at least 3)
        // each band column keeps the band's front line and runs back toward the wall as far as it fits
        // (up to 한 줄 최대 칸수 + 1), so no band column stops short of the back wall; under a wall bump it gets
        // fewer modules (at least 3)
        const capB = opt.maxUnits - 1; // + its GE // 띠도 한 줄 최대 칸수를 넘지 않음 (user 12-17: 8이면 8)
        const fitN = (x) => {
          const maxLen = GE_D + capB * 900 + POST;
          let ok = 0;
          for (let len = GE_D + 3 * 600 + POST; len <= maxLen; len += g) {
            const near = hd.start, far = near + hd.dir * len;
            if (fitsR(x, Math.min(near, far), Math.max(near, far))) ok = len; else break;
          }
          if (!ok) return null;
          const mods = fillCenter(ok - GE_D, capB);
          return mods && mods.length >= 3 ? mods : null;
        };
        // columns at the run pitch from the head run outward; where a column or wall bump is in the way,
        // slide the next column along until it fits
        const pitchC = CEN_D + opt.aisle;
        // the columns are laid from the 주동선's line; if starting half a pitch (or a quarter) off it fits one
        // more column between the walls, that start is used (평택팽성점: 6 → 7 band rows)
        const layFrom = (c0) => {
          const colN = {}, cols = [];
          const n0 = hd.xr && (c0 - CEN_D / 2 < hd.xr[0] || c0 + CEN_D / 2 > hd.xr[1]) ? null : fitN(c0);
          if (n0) { cols.push(c0); colN[c0] = n0; }
          for (const sgn of [1, -1]) {
            let x = c0 + sgn * pitchC, misses = 0;
            while (misses < 200) {
              if (hd.xr && (x - CEN_D / 2 < hd.xr[0] || x + CEN_D / 2 > hd.xr[1])) break; // a drawn band spans its cross aisle only
              const n = fitN(x);
              if (n) { cols.push(x); colN[x] = n; x += sgn * pitchC; misses = 0; }
              else { x += sgn * 100; misses++; }
            }
          }
          return { cols, colN, m: cols.reduce((a2, x) => a2 + colN[x].length, 0) };
        };
        let bestL = layFrom(c);
        if (opt.headShift !== false) for (const off of [pitchC / 2, pitchC / 4, -pitchC / 4]) { const L2 = layFrom(c + off); if (L2.cols.length > bestL.cols.length) bestL = L2; }
        hd.cols = bestL.cols; hd.colN = bestL.colN;
    };
    // 주동선: straight aisle from the entrance into the store, kept free of center gondolas
    let spine = null;
    const headN0 = Math.max(3, Math.min(opt.maxUnits - 1, opt.headUnits === "auto" || opt.headUnits == null ? opt.maxUnits - 1 : opt.headUnits | 0));
    if (opt.main > 0 && opt.paths && opt.paths.length) {
      // 주동선 drawn by hand (pen tool): each straight piece is an aisle of the 주동선 width, exactly as long as
      // drawn. The first piece of the first path is the trunk; a band stands at the end of a path whose end is
      // marked (default: the trunk, when it is drawn as one straight piece), fronted by the pieces drawn across it
      const h = opt.main / 2, P2 = [];
      opt.paths.forEach((p, k) => {
        const q = p.pts || p;
        for (let i = 1; i < q.length; i++) {
          const a = q[i - 1], b = q[i], ax = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
          const ta = ax ? a.x : a.y, tb = ax ? b.x : b.y, cc = ax ? (a.y + b.y) / 2 : (a.x + b.x) / 2;
          if (Math.abs(tb - ta) < 100) continue;
          P2.push({ alongX: ax, c: cc, w: opt.main, lo: cc - h, hi: cc + h, a0: Math.min(ta, tb), a1: Math.max(ta, tb), dir: Math.sign(tb - ta), end: tb, path: k, last: i === q.length - 1 });
        }
      });
      if (P2.length) {
        spine = Object.assign({}, P2[0], { drawn: true, extras: P2.slice(1) });
        const headLen = GE_D + headN0 * 900 + POST;
        let head = null;
        opt.paths.forEach((p, k) => {
          if (head) return;
          const q = p.pts || p, band = p.band != null ? !!p.band : k === 0 && q.length === 2;
          const sg = P2.filter((o) => o.path === k && o.last)[0];
          if (!band || !sg) return;
          const br = P2.filter((o) => o !== sg && o.alongX !== sg.alongX && Math.abs(o.c - sg.end) <= h + 400 && sg.c >= o.a0 - h && sg.c <= o.a1 + h);
          let front = br.length ? (sg.dir > 0 ? Math.max(...br.map((o) => o.c)) : Math.min(...br.map((o) => o.c))) + sg.dir * h : sg.end + sg.dir * opt.main;
          if (!br.length) {
            // a 주동선 ending close to the back wall leaves no room for the band: then the band takes the last
            // stretch of the 주동선 instead (the 주동선 stops one aisle short of it), so a marked band is always made
            const tryAt = (st) => { const t = { start: st, dir: sg.dir, n: headN0, xr: null }; fillHead(t, sg.alongX, sg.c, A); return (t.cols || []).length; };
            if (!tryAt(front)) {
              const okAt = (t) => { const q = sg.alongX ? { x: t, y: sg.c } : { x: sg.c, y: t }; const i = G.ix(q.x), j = G.iy(q.y); return i >= 0 && j >= 0 && i < G.W && j < G.H && S[j * G.W + i] && !B[j * G.W + i]; };
              let lim = sg.end;
              if (okAt(lim)) { while (okAt(lim + sg.dir * g)) lim += sg.dir * g; }
              else { let n = 0; while (!okAt(lim) && n++ < 400) lim -= sg.dir * g; }
              lim -= sg.dir * opt.perim;
              const need = GE_D + 3 * 600 + POST + g, trunkLen = sg.a1 - sg.a0;
              const nf = lim - sg.dir * Math.min(GE_D + headN0 * 900 + POST, Math.max(need, trunkLen - opt.main - 1000));
              if (sg.dir * (nf - (sg.dir > 0 ? sg.a0 : sg.a1)) > opt.main + 1000 && tryAt(nf)) {
                front = nf; const newEnd = front - sg.dir * opt.main;
                if (sg.dir > 0) sg.a1 = newEnd; else sg.a0 = newEnd;
                sg.end = newEnd; sg.cut = true;
              }
            }
          }
          // the band's front may sit up to 400 further on: a few cm of the drawn end decide whether the band's
          // rows clear a wall corner or a column, so the front where the band holds the most modules is used
          if (!br.length && !sg.cut && opt.bandSlide !== false) {
            const fh = (st) => { const t = { start: st, dir: sg.dir, n: headN0, xr: null }; fillHead(t, sg.alongX, sg.c, A); const cols = t.cols || []; return { m: cols.reduce((a2, x) => a2 + ((t.colN && t.colN[x]) ? t.colN[x].length : headN0), 0), full: cols.length * headN0 }; };
            const f0 = fh(front); let bestF = front, bestM = f0.m;
            if (bestM < f0.full) for (const k of [-1, 1, -2, 2]) { const f2 = front + sg.dir * k * 50, m2 = fh(f2).m; if (m2 > bestM) { bestM = m2; bestF = f2; } if (bestM >= f0.full) break; }
            if (sg.dir * (bestF - front) < 0) { // the 주동선 stops that much earlier too (its aisle in front of the band stays)
              const d2 = bestF - front; sg.end += d2; if (sg.dir > 0) sg.a1 += d2; else sg.a0 += d2;
            }
            front = bestF;
          }
          head = { start: front, end: front + sg.dir * headLen, dir: sg.dir, n: headN0, len: headLen, alongX: sg.alongX, c: sg.c,
            xr: br.length ? [Math.min(...br.map((o) => o.a0)) - h, Math.max(...br.map((o) => o.a1)) + h] : null, aisle: br.length ? null : [sg.end, front] };
          if (sg.cut) notes.push("주동선 끝이 벽에 가까워 띠가 들어갈 자리가 없어서, 주동선 끝부분에 띠를 넣었어요.");
        });
        const inSeg = (x, y, o, pad) => { const t = o.alongX ? x : y, tt = o.alongX ? y : x; return tt > o.lo - g / 2 && tt < o.hi + g / 2 && t > o.a0 - pad && t < o.a1 + pad; };
        for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) {
          const x = G.cx(i), y = G.cy(j);
          if (P2.some((o) => inSeg(x, y, o, h))) kill(j * G.W + i);
        }
        const A0 = A.slice(); HEAD_A = A0;
        if (head) {
          // place the band columns first, then take only the floor they cover (and the aisle in front of them):
          // where no band column fits (a wall right after the 주동선 end), the floor stays for normal rows
          fillHead(head, head.alongX, head.c, A0);
          const hc = head.cols || [];
          if (!hc.length) head = null;
          else {
            const lens = hc.map((x) => GE_D + ((head.colN && head.colN[x]) || Array(head.n).fill(900)).reduce((a, b) => a + b, 0) + POST);
            const c0 = Math.min(...hc) - CEN_D / 2 - opt.aisle, c1 = Math.max(...hc) + CEN_D / 2 + opt.aisle, reach = Math.max(...lens) + opt.perim;
            const ac0 = head.xr ? Math.min(head.xr[0], c0) : c0, ac1 = head.xr ? Math.max(head.xr[1], c1) : c1;
            for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) {
              const x = G.cx(i), y = G.cy(j), al = head.alongX ? x : y, ac = head.alongX ? y : x;
              if (ac <= ac0 || ac >= ac1) continue;
              const t = head.dir * (al - head.start);
              if (t > 0 && t <= reach) kill(j * G.W + i);
              if (head.aisle && al >= Math.min(...head.aisle) - g / 2 && al <= Math.max(...head.aisle) + g / 2) kill(j * G.W + i);
            }
            spine.head = head;
          }
        }
        if (opt.debug) console.log("drawn 주동선", P2.length, "pieces", head ? "band at " + Math.round(head.start) : "no band");
      }
    } else if (opt.main > 0 && opt.useEntrance !== false) { // the automatic 주동선 starts at the entrance
      let alongX = opt.mainAxis === "x" ? true : opt.mainAxis === "y" ? false : Math.abs(entrance.nx) >= Math.abs(entrance.ny);
      const h = opt.main / 2;
      let c;
      if (opt.mainPoint) c = alongX ? opt.mainPoint.y : opt.mainPoint.x;
      else {
        // from the entrance, pick the nearby line that runs furthest through the store
        const e0 = alongX ? entrance.y : entrance.x;
        let best = -Infinity;
        for (let cc = e0 - 8000; cc <= e0 + 8000; cc += 100) {
          let n = 0;
          if (alongX) { const j = G.iy(cc); if (j < 0 || j >= G.H) continue; for (let i = 0; i < G.W; i++) n += A[j * G.W + i]; }
          else { const i = G.ix(cc); if (i < 0 || i >= G.W) continue; for (let j = 0; j < G.H; j++) n += A[j * G.W + i]; }
          const sc = n * g - 0.5 * Math.abs(cc - e0);
          if (sc > best) { best = sc; c = cc; }
        }
        if (c === undefined) c = e0;
        // with a column grid, the 주동선 runs right beside a column line (the column sits at its edge,
        // where the runs end) — pick the column-side position nearest the entrance
        const cg = alongX ? colGrid.y : colGrid.x;
        if (useCols && cg.lines.length && !opt._noSnap) {
          let bc = null, bs = -Infinity;
          for (const l of cg.lines) for (const sg of [1, -1]) {
            const cc = l.v + sg * (cg.half + h);
            let n = 0;
            if (alongX) { const j = G.iy(cc); if (j < 0 || j >= G.H) continue; for (let i = 0; i < G.W; i++) n += A[j * G.W + i]; }
            else { const i = G.ix(cc); if (i < 0 || i >= G.W) continue; for (let j = 0; j < G.H; j++) n += A[j * G.W + i]; }
            const sc = n * g - 2 * Math.abs(cc - e0); // beside the entrance matters more than a slightly longer line
            if (opt.debug && Math.abs(cc - e0) <= 8000) console.log("spine cand", Math.round(cc), n * g, Math.round(sc));
            if (Math.abs(cc - e0) <= 8000 && sc > bs) { bs = sc; bc = { cc, sg }; }
          }
          if (bc) { c = bc.cc; opt._colSide = bc.sg; }
        }
      }
      spine = { alongX, c, w: opt.main, lo: c - h, hi: c + h };
      // where the 주동선 ends inside the store, a run stands on its axis with its GE facing back down the aisle
      const dir = Math.sign(alongX ? entrance.nx : entrance.ny) || 1;
      const ptAt = (t) => (alongX ? { x: t, y: c } : { x: c, y: t });
      const Aat = (q) => { const i = G.ix(q.x), j = G.iy(q.y); return i >= 0 && j >= 0 && i < G.W && j < G.H && A[j * G.W + i] === 1; };
      const e0 = alongX ? entrance.x : entrance.y;
      const headN = Math.max(3, Math.min(opt.maxUnits - 1, opt.headUnits === "auto" || opt.headUnits == null ? opt.maxUnits - 1 : opt.headUnits | 0));
      let headLen = GE_D + headN * 900 + POST;
      // far end: the end of the last stretch along the axis where a whole run width is free and long enough
      // a column standing on the 주동선 line doesn't end the band: its columns slide past it
      const colAt = (q) => { const i = G.ix(q.x), j = G.iy(q.y); return i >= 0 && j >= 0 && i < G.W && j < G.H && colM[j * G.W + i] === 1; };
      // the band's far end is read on several lines across it, not only on the 주동선 axis: a small obstacle
      // on the axis (a pillar, a fixture) must not pull the whole band away from the back wall
      const farOf = (cc) => {
        const allA = (t) => { for (let o = -CEN_D / 2 + 25; o <= CEN_D / 2 - 25; o += 100) { const q = alongX ? { x: t, y: cc + o } : { x: cc + o, y: t }; if (!Aat(q) && !colAt(q)) return false; } return true; };
        let far = null, t = e0, seenS = false, segStart = null;
        for (let n = 0; n < 4000; n++, t += dir * g) {
          const q = alongX ? { x: t, y: cc } : { x: cc, y: t };
          if (!inS(q.x, q.y)) { if (seenS && n > 40) break; }
          else seenS = true;
          if (allA(t)) { if (segStart == null) segStart = t; if (Math.abs(t - segStart) >= headLen) far = t; }
          else segStart = null;
        }
        return far;
      };
      let farA = farOf(c);
      {
        // the band's far end follows most of the band, not just the axis: when the lines beside the axis mostly
        // reach farther toward the back wall (by up to 9 m), the band moves back with them
        const pc = CEN_D + opt.aisle;
        if (farA != null && Math.abs(farA - e0) > headLen + 6000) {
          const vals = [];
          for (let k = -8; k <= 8; k++) { if (!k) continue; const f = farOf(c + k * pc); if (f != null && dir * (f - farA) > -500) vals.push(f); }
          const farther = vals.filter((f) => dir * (f - farA) > 2 * g && dir * (f - farA) <= 9000);
          if (farther.length >= 3 && farther.length * 2 > vals.length + 1) {
            farther.sort((p, q) => dir * (p - q));
            const med = farther[Math.floor(farther.length / 2)];
            if (opt.debug) console.log("band far end: axis", farA, "-> most lines", med, farther.length, "/", vals.length + 1);
            farA = med;
          }
        }
      }
      let headStart = null;
      if (opt.debug) console.log("farA", farA, e0, headLen);
      if (opt.head !== false && farA != null && Math.abs(farA - e0) > headLen + 6000) {
        headStart = farA - dir * headLen;
        // 12-22 (스퀘어원): 기둥이 띠 앞줄에 걸려 있으면 띠 곤돌라가 기둥 자리를 건너뛰어 덩어리가 줄어요.
        // 띠 앞줄을 기둥 뒤로 물려서(띠가 3칸 이상 남을 때) 그린 주동선처럼 띠 전체에 고르게 세워요.
        {
          const hit = colGrid.cols.filter((cc) => {
            const [a0, a1] = alongX ? [cc.x0, cc.x1] : [cc.y0, cc.y1];
            return Math.max(cc.x1 - cc.x0, cc.y1 - cc.y0) <= 1500 && a1 > Math.min(headStart, headStart + dir * 900) && a0 < Math.max(headStart, headStart + dir * 900);
          });
          if (hit.length >= 2) {
            const edge = dir > 0 ? Math.max(...hit.map((cc) => alongX ? cc.x1 : cc.y1)) : Math.min(...hit.map((cc) => alongX ? cc.x0 : cc.y0));
            const st2 = edge + dir * 20;
            if (Math.abs(farA - st2) >= GE_D + 3 * 900 + POST) { headStart = st2; }
          }
        }
        spine.head = { start: headStart, end: farA, dir, n: headN, len: headLen };
      }
      const along = (i, j) => (alongX ? G.cx(i) : G.cy(j)), across = (i, j) => (alongX ? G.cy(j) : G.cx(i));
      // ---- extra 주동선 (big stores): parallel to the first one, or across it ----
      const py = area / 3.3058;
      const nMain = opt.mains === "auto" || opt.mains == null ? (py >= 900 ? 3 : py >= 500 ? 2 : 1) : Math.max(1, Math.min(4, opt.mains | 0));
      spine.extras = [];
      if (nMain > 1) {
        const exAlongX = opt.mainsDir === "cross" ? !alongX : alongX;
        // free floor along a line (to snap each 주동선 onto a long open line)
        const lineN = (cc) => {
          let n = 0;
          if (exAlongX) { const j = G.iy(cc); if (j < 0 || j >= G.H) return 0; for (let i = 0; i < G.W; i++) n += A[j * G.W + i]; }
          else { const i = G.ix(cc); if (i < 0 || i >= G.W) return 0; for (let j = 0; j < G.H; j++) n += A[j * G.W + i]; }
          return n;
        };
        let lo = Infinity, hi = -Infinity; // extent of usable floor across the extra 주동선
        for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) if (A[j * G.W + i]) { const v = exAlongX ? G.cy(j) : G.cx(i); if (v < lo) lo = v; if (v > hi) hi = v; }
        let want = [];
        const manual = (opt.mainPoints || []).slice(0, nMain - 1);
        if (manual.length) want = manual.map((q) => ({ c: exAlongX ? q.y : q.x, fixed: true }));
        if (want.length < nMain - 1) {
          if (exAlongX === alongX) {
            // parallel 주동선 are two runs and a cross aisle apart (two column bays where there is a grid),
            // added on the side with more room first
            const cg = alongX ? colGrid.y : colGrid.x;
            const D = useCols && cg.bay ? 2 * cg.bay : 2 * (2 * GE_D + (opt.maxUnits - 3) * 900 + POST) + opt.cross + opt.main;
            const taken = [c];
            while (want.length < nMain - 1) {
              const lo1 = Math.min(...taken), hi1 = Math.max(...taken);
              const roomL = lo1 - lo, roomR = hi - hi1;
              if (Math.max(roomL, roomR) < D * 0.7) break;
              let v = roomR >= roomL ? hi1 + D : lo1 - D;
              if (useCols && cg.lines.length && opt._colSide) {
                // keep it on the same side of a column line as the first one
                let bl = null; for (const l of cg.lines) { const cc = l.v + opt._colSide * (cg.half + opt.main / 2); if (!bl || Math.abs(cc - v) < Math.abs(bl - v)) bl = cc; }
                if (bl != null && Math.abs(bl - v) < (cg.bay || 9000) / 2) v = bl;
              }
              want.push({ c: v, fixed: !!(useCols && cg.lines.length) }); taken.push(v);
            }
          } else {
            // across the first 주동선: split its depth (entrance → the band at its end) evenly
            const endA = headStart != null ? headStart - dir * opt.cross : (dir > 0 ? hi : lo);
            for (let k = 1; k < nMain; k++) want.push({ c: e0 + dir * (Math.abs(endA - e0) * k / nMain) });
          }
          want = want.slice(0, nMain - 1);
        }
        const hw = opt.main / 2;
        for (const w of want) {
          let cc = w.c;
          if (!w.fixed || w.c < lo || w.c > hi) { if (w.c < lo || w.c > hi) continue; let bs = -Infinity; for (let x = w.c - 2000; x <= w.c + 2000; x += 100) { const sc = lineN(x) * g - 0.5 * Math.abs(x - w.c); if (sc > bs) { bs = sc; cc = x; } } }
          if (exAlongX === alongX && Math.abs(cc - c) < opt.main + 2 * CEN_D + 2 * opt.aisle) continue; // too close to the first one
          if (spine.extras.some((x) => Math.abs(x.c - cc) < opt.main + 2 * CEN_D + 2 * opt.aisle)) continue;
          spine.extras.push({ alongX: exAlongX, c: cc, w: opt.main, lo: cc - hw, hi: cc + hw });
        }
        const bandE = headStart != null ? headStart - dir * opt.main : null;
        for (const x of spine.extras) for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) {
          const tt = x.alongX ? G.cy(j) : G.cx(i);
          // parallel 주동선 end at the band too: the band runs straight across
          if (bandE != null && x.alongX === alongX && dir * (along(i, j) - bandE) > 0) continue;
          if (tt > x.lo - g / 2 && tt < x.hi + g / 2) kill(j * G.W + i);
        }
      }
      const A0 = A.slice(); HEAD_A = A0;
      // head band: the whole stretch where the 주동선 ends gets runs of the same length and direction as the
      // head run (along the 주동선 axis, GE facing back toward the entrance); a cross aisle separates it
      const bandEdge = headStart != null ? headStart - dir * opt.main : null; // the band is fronted by an aisle as wide as the 주동선
      for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) {
        const tt = across(i, j), al = along(i, j);
        const beyond = headStart != null && dir * (al - headStart) >= 0;
        if (!beyond && tt > spine.lo - g / 2 && tt < spine.hi + g / 2) kill(j * G.W + i);
        if (bandEdge != null && dir * (al - bandEdge) > 0) kill(j * G.W + i);
      }
      if (spine.head) fillHead(spine.head, alongX, c, A0);
    }
    const allSpines = spine ? [spine, ...(spine.extras || [])] : [];
    // 줄 끝 앞(줄 방향으로 lim 안)을 주동선이 가로질러 지나가요? (user 12-31 강서: 주동선이 지나가면 엔드를 세워요)
    const spineAhead = (r2, atEnd, lim) => {
      const e = atEnd ? r2.st + r2.runLen : r2.st, v0 = r2.v, v1 = r2.v + CEN_D;
      return allSpines.some((sp) => {
        const across = r2.hz ? !sp.alongX : sp.alongX; if (!across) return false;
        const hw = (sp.w || opt.main) / 2;
        if (sp.a0 != null && !(v0 < sp.a1 + hw && v1 > sp.a0 - hw)) return false; // 그린 주동선은 그린 데까지만
        const d = atEnd ? sp.lo - e : e - sp.hi;
        return d >= -300 && d <= lim;
      });
    };
    // row pitch: aisle as set, or — with a column grid — so that whole rows fit a column bay and every
    // few rows one passes through the columns (the run stops at the column)
    const rowGrid = (hz) => {
      const cg = hz ? colGrid.y : colGrid.x;
      if (!useCols || !cg.bay || !cg.lines.length || opt._noPitch) return null;
      // the aisle this gives must sit inside the 곤돌라 사이 range; otherwise rows ignore the columns
      for (let k = 2; k <= 8; k++) { const a = cg.bay / k - CEN_D; if (a >= opt.aisle - 1 && a <= opt.aisleMax + 1) return { pitch: cg.bay / k, anchor: cg.lines[0].v }; }
      if (!rowGrid.noted) { rowGrid.noted = true; let best = null; for (let k = 2; k <= 8; k++) { const a = cg.bay / k - CEN_D; if (a >= 1000 && a <= MAXG && (best == null || Math.abs(a - opt.aisleMax) < Math.abs(best - opt.aisleMax))) best = a; }
        if (best != null) notes.push(`기둥이 ${(cg.bay / 1000).toFixed(1)}m 간격으로 서 있지만, 줄을 기둥에 맞추려면 곤돌라 사이가 ${Math.round(best)}이 되어야 해서 기둥 줄 맞추기를 쓰지 않았어요. 곤돌라 사이 범위에 ${Math.round(best)}을 넣으면 기둥에 맞춰요.`); }
      return null;
    };
    const RG = { true: rowGrid(true), false: rowGrid(false) };
    // 벽면~아일랜드 자동 줄이기: where a row more fits when the wall gap goes down to WALL_LO, use it
    const WALL_LO = 1000; const A0m = A;
    const relaxOn = opt.wallAuto !== false && opt.perim > WALL_LO;
    let A_lo = null;
    const getAlo = () => {
      if (!A_lo) { A_lo = new Uint8Array(G.N); const p2 = WALL_LO / g; for (let i = 0; i < G.N; i++) A_lo[i] = A[i] || (dB[i] >= p2 && !colM[i] && !Kill[i]) ? 1 : 0; }
      return A_lo;
    };
    let gridOff = false; // set while trying rows that ignore the column grid
    const pitchOf = (hz) => (RG[hz] && !gridOff ? RG[hz].pitch : CEN_D + opt.aisle);
    const pitch = CEN_D + opt.aisle;
    const geLen = opt.ge ? GE_D : 0;
    const maxRun = 2 * geLen + (opt.maxUnits - (geLen ? 2 : 0)) * 900 + POST, period = maxRun + opt.cross;
    function rowsFor(horizontal, phase, lo) {
      const rows = []; const A = lo ? getAlo() : A0m;
      const U0 = horizontal ? G.x0 : G.y0, V0 = horizontal ? G.y0 : G.x0;
      const NU = horizontal ? G.W : G.H, NV = horizontal ? G.H : G.W;
      const at = (iu, iv) => horizontal ? A[iv * G.W + iu] : A[iu * G.W + iv];
      const vmax = V0 + NV * g;
      const pitchH = pitchOf(horizontal);
      for (let v = V0 + phase; v + CEN_D <= vmax; v += pitchH) {
        const iv0 = Math.floor((v - V0) / g), iv1 = Math.ceil((v + CEN_D - V0) / g) - 1;
        const ints = [];
        let run = -1;
        // walk from the end of a free stretch toward the wall: free cells, then a wall gondola → the run may butt onto it
        // walk from the end of a free stretch outward: if a wall (bare wall, glass, a door's wall or a wall
        // gondola) comes before open floor runs out, that end faces the wall and gets no GE
        const lim = Math.ceil((opt.perim + 1000) / g);
        const colState = (iu) => {
          let free = true, wall = false;
          for (let iv = iv0; iv <= iv1; iv++) {
            if (iu < 0 || iu >= NU || iv < 0 || iv >= NV) return "w";
            const k = horizontal ? iv * G.W + iu : iu * G.W + iv;
            if (!S[k] || O[k] || wallCell[k]) wall = true;
            else if (occ[k] === 1) free = false;
          }
          return wall ? "w" : free ? "f" : "x";
        };
        const attachAt = (iu, dir) => {
          for (let n = 0; n <= lim; n++, iu += dir) { const st = colState(iu); if (st === "w") return U0 + (dir > 0 ? iu : iu + 1) * g; if (st === "x") return null; }
          return null;
        };
        // a column standing in the row: the run may pass it — it stops flush against the column, no GE and no
        // aisle there, and goes on flush on its far side (the two pieces can differ in length from the next row)
        const colEnd = (iu) => {
          if (iu < 0 || iu >= NU) return false;
          let col = false;
          for (let iv = iv0; iv <= iv1; iv++) {
            if (iv < 0 || iv >= NV) return false;
            const k = horizontal ? iv * G.W + iu : iu * G.W + iv;
            if (colM[k]) col = true; else if (!A[k]) return false;
          }
          return col;
        };
        for (let iu = 0; iu <= NU; iu++) {
          let ok = iu < NU;
          if (ok) for (let iv = iv0; iv <= iv1; iv++) if (iv < 0 || iv >= NV || !at(iu, iv)) { ok = false; break; }
          if (ok && run < 0) run = iu;
          if (!ok && run >= 0) {
            let attB = opt.attach ? attachAt(iu, 1) : null, attA = opt.attach ? attachAt(run - 1, -1) : null;
            let colB = false, colA = false;
            if (opt.colInRun !== false) { colB = colEnd(iu); colA = colEnd(run - 1); if (colB && attB == null) attB = U0 + iu * g; if (colA && attA == null) attA = U0 + run * g; }
            ints.push([U0 + run * g, U0 + iu * g, attB, attA, colB, colA]); run = -1;
          }
        }
        if (ints.length) rows.push({ v, ints });
      }
      return rows;
    }
    // su: the 주동선 crossing this row direction, as [lo, hi] each
    function placeRow(row, pu, U0, su, Ls) {
      const out = [];
      const tol = g * 1.5;
      for (const [a0, b0, attB, attA, colB, colA] of row.ints) {
        // attA / attB: that end of the stretch faces a wall gondola (the aisle in between is kept)
        const a = a0, b = b0;
        // slots: a regular lattice, or — when the 주동선 crosses the runs — a short slot right at the
        // 주동선 on each side and long slots from there out to the walls
        const slots = [];
        // nearest 주동선 on each side of the stretch: slots are laid out from it
        let spL = null, spR = null;
        if (su) for (const q of su) { if (q[1] <= a + tol && (!spL || q[1] > spL[1])) spL = q; if (q[0] >= b - tol && (!spR || q[0] < spR[0])) spR = q; }
        const adjL = !!spL && Math.abs(a - spL[1]) < tol, adjR = !!spR && Math.abs(b - spR[0]) < tol; // the stretch actually reaches it
        // 반대쪽 끝이 벽면 곤돌라에 막힌 구간은 그 너머 주동선을 기준으로 나누지 않아요 (user 12-29 부천 주동선 4개:
        // 벽 너머 주동선 기준으로 칸을 나눠서 벽 쪽에 빈 공간이 남던 문제). 닿는 주동선에서 벽까지 한 줄로 채워요
        if (spL && !adjL && attA != null && adjR) spL = null;
        if (spR && !adjR && attB != null && adjL) spR = null;
        if (su && Ls && (spL || spR)) {
          // if nothing worthwhile fits beyond the short slot, the stretch is one run from the 주동선 to the wall
          const minRun = 2 * GE_D + 2 * 600 + POST;
          if (spL && spR) {
            // between two 주동선: a short run at each, longer runs in the middle
            // between two 주동선: equal runs split by cross aisles, each with a GE at both ends
            const L0 = spL[1], R0 = spR[0];
            // as few pieces as 한 줄 최대 칸수 allows — but every piece keeps a GE at its 주동선 and 3 modules; when the
            // pieces would come out shorter than that, one piece fewer: the run keeps 한 줄 최대 칸수 and the 주동선
            // beside it just comes out a little wider (user 12-18: 지워 버리지 말고 칸을 줄이거나 둘로 나눌 것)
            const minPiece = GE_D + 3 * (ONLY9 ? 900 : 600) + POST;
            let n = Math.max(1, Math.ceil((R0 - L0 + opt.cross) / (maxRun + opt.cross)));
            while (n > 1 && (R0 - L0 - (n - 1) * opt.cross) / n < minPiece + (ONLY9 ? 100 : 300)) n--;
            const len = (R0 - L0 - (n - 1) * opt.cross) / n;
            for (let k = 0; k < n; k++) { const x = L0 + k * (len + opt.cross); slots.push([x, x + len]); }
          } else if (spL) {
            const s1 = spL[1];
            if (b - s1 <= maxRun || b - (s1 + Ls + opt.cross) < minRun) slots.push([s1, Math.max(b, s1 + Ls)]);
            else { slots.push([s1, s1 + Ls]); for (let x = s1 + Ls + opt.cross; x < b + period; x += period) slots.push([x, x + maxRun]); }
          } else {
            const s0 = spR[0];
            if (s0 - a <= maxRun || (s0 - Ls - opt.cross) - a < minRun) slots.push([Math.min(a, s0 - Ls), s0]);
            else { slots.push([s0 - Ls, s0]); for (let x = s0 - Ls - opt.cross; x > a - period; x -= period) slots.push([x - maxRun, x]); }
          }
        } else if (su && Ls) {
          {
            const k0 = Math.floor((a - U0) / period) - 1, k1 = Math.ceil((b - U0) / period) + 1;
            for (let k = k0; k <= k1; k++) slots.push([U0 + k * period, U0 + k * period + maxRun]);
          }
        } else {
          const k0 = Math.floor((a - U0 - pu) / period) - 1, k1 = Math.ceil((b - U0 - pu) / period) + 1;
          for (let k = k0; k <= k1; k++) slots.push([U0 + pu + k * period, U0 + pu + k * period + maxRun]);
        }
        // 벽·기둥에 막힌 끝: 그 끝 칸 조각이 너무 짧아 못 쓰면, 바로 옆 칸이 그 끝까지 이어 받아요 (user 12-29 부천:
        // 다른 곳 주동선 기준 칸 나누기 때문에 벽 쪽에 빈 공간이 남던 문제). 한 줄 최대 칸수는 그대로 지켜요
        {
          const MINP = 2 * 900 + POST + GE_D;
          const inS = (q) => Math.min(q[1], b) - Math.max(q[0], a);
          slots.sort((p, q) => p[0] - q[0]);
          if (attA != null) {
            const k = slots.findIndex((q) => inS(q) > 0);
            if (k >= 0 && inS(slots[k]) < MINP && k + 1 < slots.length && inS(slots[k + 1]) > 0 && inS(slots[k + 1]) < maxRun - 450) { slots.splice(k, 1); slots[k] = [Math.min(slots[k][0], a), slots[k][1]]; }
          }
          if (attB != null) {
            let k = -1; for (let i = slots.length - 1; i >= 0; i--) if (inS(slots[i]) > 0) { k = i; break; }
            if (k > 0 && inS(slots[k]) < MINP && inS(slots[k - 1]) > 0 && inS(slots[k - 1]) < maxRun - 450) { slots.splice(k, 1); slots[k - 1] = [slots[k - 1][0], Math.max(slots[k - 1][1], b)]; }
          }
        }
        for (const [s0, s1] of slots) {
          // the run nearest a wall gondola runs up to the aisle edge and ends without a GE on that side
          // a run reaching the 주동선 always ends with a GE there and has at least 3 modules
          const spB = adjR && b > s0 && b <= s1 + opt.cross;
          const spA = adjL && a < s1 && a >= s0 - opt.cross;
          const endB = !spB && attB != null && b > s0 && b <= s1 + opt.cross, endA = !spA && attA != null && a < s1 && a >= s0 - opt.cross;
          const lo = endA || spA ? a : Math.max(a0, s0), hi = endB || spB ? b : Math.min(b0, s1), Lp = hi - lo;
          if (Lp < ((endA && colA) || (endB && colB) ? 600 + POST : 1200)) continue;
          let geS = spA || (opt.ge && !endA), geE = spB || (opt.ge && !endB);
          let mods = fillCenter(Lp - (geS + geE) * GE_D, opt.maxUnits - geS - geE); // 한 줄 최대 칸수 is kept (user: 8 means 8)
          // a piece held by a column (between the column and the 주동선 or a wall) may be as short as one module
          const byCol = (endA && colA) || (endB && colB), minM = byCol ? 1 : 0;
          if (spA || spB) {
            if (!mods || mods.length < Math.max(minM, byCol ? 1 : 3)) { geS = spA; geE = spB; mods = fillCenter(Lp - (geS + geE) * GE_D, opt.maxUnits - geS - geE); }
            if (!mods || mods.length < (byCol ? 1 : 3)) continue;
          } else {
            if (!mods || mods.length < (byCol ? 1 : 2)) { geS = geE = false; mods = fillCenter(Lp, opt.maxUnits); }
            if (!mods || mods.length < (byCol ? 1 : 2)) continue;
          }
          const useGE = geS || geE;
          const runLen = mods.reduce((x, y) => x + y, 0) + POST + (geS + geE) * GE_D;
          // flush to the slot edge that lies inside the interval, so cross aisles line up
          // ...but a run that reaches the 주동선 sits right on its edge
          let st = lo === s0 ? s0 : hi === s1 ? s1 - runLen : lo + (Lp - runLen) / 2;
          if (spA && spB) st = a + (b - a - runLen) / 2; // between two 주동선 and capped: the spare goes to both sides
          else if (endB || spB) st = b - runLen; else if (endA || spA) st = a;
          else if (adjR && s1 + opt.cross > b && b - runLen >= lo) st = b - runLen;
          else if (adjL && s0 - opt.cross < a && a + runLen <= hi) st = a;
          out.push({ v: row.v, st, mods, useGE, geS, geE, runLen, attached: endA || endB });
        }
      }
      return out;
    }
    function scoreRuns(rs) { return rs.reduce((s, r2) => s + r2.mods.length * 2 + (r2.geS ? 1 : 0) + (r2.geE ? 1 : 0), 0); }
    // ---- choose directions: one direction for the whole floor, or two zones split by a cross aisle ----
    const rowsCache = new Map();
    const getRows = (hz, ph, lo) => { const k = (hz ? "h" : "v") + ph + (lo ? "L" : "") + (gridOff ? "F" : ""); if (!rowsCache.has(k)) rowsCache.set(k, rowsFor(hz, ph, lo)); return rowsCache.get(k); };
    const zoneRows = (hz, rows, zone) => {
      if (!zone) return rows;
      const stackAxis = hz ? "y" : "x"; // rows are stacked along this world axis
      if (zone.axis === stackAxis) return rows.filter((r) => r.v >= zone.lo && r.v + CEN_D <= zone.hi);
      const out = [];
      for (const r of rows) {
        const ints = [];
        for (const it of r.ints) {
          const a = Math.max(it[0], zone.lo), b = Math.min(it[1], zone.hi);
          if (b - a < 1200) continue;
          ints.push([a, b, b === it[1] ? it[2] : null, a === it[0] ? it[3] : null, b === it[1] && it[4], a === it[0] && it[5]]);
        }
        if (ints.length) out.push({ v: r.v, ints });
      }
      return out;
    };
    // rows lined up with the column grid are one candidate, not a must: the free layout is tried too and wins
    // when it gives more faces (both keep every aisle in its range)
    const zoneBest = (hz, zone, phStep, puStep) => {
      const withGrid = zoneBest0(hz, zone, phStep, puStep);
      if (!RG[hz]) return withGrid;
      gridOff = true;
      let free; try { free = zoneBest0(hz, zone, phStep, puStep); } finally { gridOff = false; }
      if (free && (!withGrid || free.sc > withGrid.sc)) { free.rs.forEach((r) => (r.noGrid = true)); return free; }
      return withGrid;
    };
    const zoneBest0 = (hz, zone, phStep, puStep) => {
      // the coarse pass (used to pick where to split the floor) skips the two extra searches below;
      // the final pass on the chosen layout runs them
      const coarse = phStep >= 250;
      const U0 = hz ? G.x0 : G.y0;
      const crossing = allSpines.filter((sp) => (hz ? !sp.alongX : sp.alongX)).map((sp) => [sp.lo, sp.hi]);
      const su = crossing.length ? crossing : null;
      let best = null;
      // runs at the 주동선 are kept shorter than the ones toward the walls
      const lsList = []; if (su) for (let n = 3; n <= Math.max(3, opt.maxUnits - 2); n++) lsList.push(2 * GE_D + n * 900 + POST);
      const pz = pitchOf(hz), rg = gridOff ? null : RG[hz];
      const phs = []; if (rg) phs.push((((rg.anchor - CEN_D / 2 - (hz ? G.y0 : G.x0)) % pz) + pz) % pz); else for (let ph = 0; ph < pz; ph += phStep) phs.push(ph);
      // also try a row straight through each standing column (the run then passes it, flush on both sides)
      if (!rg && !coarse && opt.colInRun !== false) {
        let added = 0;
        for (const cc of colGrid.cols) {
          if (added >= 8) break;
          if (zone) { const c = zone.axis === "x" ? cc.cx : cc.cy; if (c < zone.lo || c > zone.hi) continue; }
          // only columns standing free in the floor (not built into a wall)
          const r = Math.max(cc.x1 - cc.x0, cc.y1 - cc.y0) / 2 + 700;
          if (![[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dy]) => { const i = G.ix(cc.cx + dx), j = G.iy(cc.cy + dy); return i >= 0 && j >= 0 && i < G.W && j < G.H && S[j * G.W + i] && !B[j * G.W + i]; })) continue;
          const ph = Math.round(((((hz ? cc.cy : cc.cx) - CEN_D / 2 - (hz ? G.y0 : G.x0)) % pz) + pz) % pz / 50) * 50;
          if (!phs.some((p) => Math.abs(p - ph) < 1)) { phs.push(ph); added++; }
        }
      }
      const search = (lo) => {
        let bst = null;
        for (const ph of phs) {
          const rows = zoneRows(hz, getRows(hz, ph, lo), zone);
          if (su) {
            for (const Ls of lsList) {
              const rs = []; rows.forEach((row) => rs.push(...placeRow(row, 0, U0, su, Ls)));
              const sc = scoreRuns(rs);
              if (!bst || sc > bst.sc) bst = { hz, ph, pu: 0, Ls, rs, sc };
            }
            continue;
          }
          for (let pu = 0; pu < period; pu += puStep) {
            const rs = []; rows.forEach((row) => rs.push(...placeRow(row, pu, U0, su)));
            const sc = scoreRuns(rs);
            if (!bst || sc > bst.sc) bst = { hz, ph, pu, rs, sc };
          }
        }
        return bst;
      };
      best = search(false);
      // a row more when the wall gap may shrink to 1000 → take that layout (only then)
      if (relaxOn && !coarse) {
        // rows counted per stretch: the same row line on the two sides of a 주동선 counts twice
        const nRows = (b) => (b ? new Set(b.rs.map((r) => { const m = r.st + r.runLen / 2; return Math.round(r.v / 10) + "|" + (su ? su.map(([l, h2]) => (m < l ? 0 : m > h2 ? 2 : 1)).join("") : ""); })).size : 0);
        const bl = search(true);
        if (bl && nRows(bl) > nRows(best) && bl.sc > (best ? best.sc : 0)) { bl.lowWall = true; bl.rs.forEach((r) => (r.lowWall = true)); best = bl; }
      }
      if (best) best.rs.forEach((r) => (r.hz = hz));
      return best || { hz, rs: [], sc: 0 };
    };
    let dirs = opt.orient === "h" ? [true] : opt.orient === "v" ? [false] : [true, false];
    // several 주동선 running the same way: the runs cross them so every run meets a 주동선 with its GE
    const parAll = allSpines.length > 1 && allSpines.every((sp) => sp.alongX === allSpines[0].alongX);
    if (parAll) dirs = [!allSpines[0].alongX];
    let bestC = null;
    // S extent
    let sx0 = Infinity, sx1 = -Infinity, sy0 = Infinity, sy1 = -Infinity;
    for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) if (A[j * G.W + i]) { const x = G.cx(i), y = G.cy(j); if (x < sx0) sx0 = x; if (x > sx1) sx1 = x; if (y < sy0) sy0 = y; if (y > sy1) sy1 = y; }
    // finished layouts run the center rows across the short side of a long floor (aisles open onto the long
    // 주동선): that direction wins unless the other one holds clearly more
    const aspect = (sx1 - sx0) / Math.max(1, sy1 - sy0), shortBias = opt.shortBias == null ? 0.05 : opt.shortBias;
    const prefHz = aspect >= 1.2 ? false : aspect <= 1 / 1.2 ? true : null;
    const biased = (hz, sc) => (prefHz === hz ? sc * (1 + shortBias) : sc);
    for (const hz of dirs) { const b = zoneBest(hz, null, 100, 150); const sc = biased(hz, b.sc); if (opt.debug) console.log("dir", hz, Math.round(b.sc), "aspect", aspect.toFixed(2), "pref", prefHz); if (!bestC || sc > bestC.sc) bestC = { sc, rs: b.rs, horizontal: hz, mixed: false }; }
    if (opt.orient === "mix" && !parAll) {
      const m = Math.max(1000, opt.main || 1500) / 2;
      let bestMix = null;
      for (const axis of ["x", "y"]) {
        const lo = axis === "x" ? sx0 : sy0, hi = axis === "x" ? sx1 : sy1;
        for (let c = lo + 4000; c <= hi - 4000; c += 1000) {
          const z1 = { axis, lo: -Infinity, hi: c - m }, z2 = { axis, lo: c + m, hi: Infinity };
          for (const [o1, o2] of [[true, false], [false, true]]) {
            const b1 = zoneBest(o1, z1, 250, 450), b2 = zoneBest(o2, z2, 250, 450);
            const sc = b1.sc + b2.sc;
            if (!bestMix || sc > bestMix.sc) bestMix = { sc, axis, c, o1, o2, z1, z2 };
          }
        }
      }
      // coarse scores leave out the extra searches, so a split that comes close is refined and compared in full
      if (bestMix && bestMix.sc > bestC.sc * 0.97) {
        // refine the two zones with the full search
        const b1 = zoneBest(bestMix.o1, bestMix.z1, 100, 150), b2 = zoneBest(bestMix.o2, bestMix.z2, 100, 150);
        if (b1.sc + b2.sc > bestC.sc) bestC = { sc: b1.sc + b2.sc, rs: b1.rs.concat(b2.rs), horizontal: bestMix.o1, mixed: true, split: bestMix };
      }
    }
    if (bestC && bestC.rs.some((r) => r.lowWall)) notes.push(`줄이 하나 더 들어가는 곳은 벽면~아일랜드 간격을 최소 ${WALL_LO}까지 줄여 한 줄 더 넣었어요. 원래 최소값을 지키려면 아래 '벽 쪽 간격 자동 줄이기'를 끄세요.`);
    const centerRuns = [];
    if (spine && spine.head) {
      const hd = spine.head, lo = Math.min(hd.start, hd.end);
      if (!bestC) bestC = { sc: 0, rs: [] };
      for (const x of hd.cols || []) {
        const mods = (hd.colN && hd.colN[x]) || Array(hd.n).fill(900), len = GE_D + mods.reduce((a, b) => a + b, 0) + POST;
        const st = hd.dir > 0 ? hd.start : hd.start - len;
        bestC.rs.push({ hz: hd.alongX != null ? hd.alongX : spine.alongX, v: x - CEN_D / 2, st, mods, geS: hd.dir > 0, geE: hd.dir < 0, useGE: true, runLen: len, band: true });
      }
    }

    // ---- spread: aisles are ranges. Packing used the low end; now rows slide toward walls that are too far
    // away (opening the aisles between rows up to their high end), and run ends facing a wall stretch toward it,
    // so no wall-to-island gap is left much wider than its range ----
    if (bestC && opt.spread !== false && bestC.rs.length) {
      const prC = opt.perim / g;
      const SP = new Uint8Array(G.N); for (let i = 0; i < G.N; i++) SP[i] = !A[i] && !B[i] && !colM[i] && dB[i] >= prC - 0.01 ? 1 : 0;
      const rs = bestC.rs;
      const rectOf = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      // the straight clearances are checked by the casts below; diagonally (round a wall corner) a run may
      // come as close as 1000
      const A2 = new Uint8Array(G.N); const pr2 = Math.max(1000 / g, prC - 3);
      for (let i = 0; i < G.N; i++) A2[i] = A[i] || (!SP[i] && !B[i] && !colM[i] && dB[i] >= pr2) ? 1 : 0;
      const fitsA = (r2) => {
        const [x0, y0, x1, y1] = rectOf(r2);
        for (let y = y0 + g / 2; y < y1; y += g) for (let x = x0 + g / 2; x < x1; x += g) { const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H || !A2[j * G.W + i]) return false; }
        return true;
      };
      const overlapsRun = (r2, self) => { const a = rectOf(r2); for (const o of rs) { if (o === r2 || self.includes(o)) continue; const b = rectOf(o); if (a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1) return true; } return false; };
      // free distance from a point on a run's edge, along world direction (dx,dy): to a wall/fixture, the 주동선
      // (or a column / band), another run, or open floor beyond 8 m
      const cast = (x, y, dx, dy, self, cands) => {
        let best = { d: 8000, t: "open" };
        for (const [o, rc] of cands || rs.map((o2) => [o2, rectOf(o2)])) {
          if (self.includes(o)) continue;
          const [x0, y0, x1, y1] = rc;
          if (dx) { if (y > y0 && y < y1) { const d = dx > 0 ? x0 - x : x - x1; if (d >= -1 && d < best.d) best = { d: Math.max(0, d), t: "run", o }; } }
          else { if (x > x0 && x < x1) { const d = dy > 0 ? y0 - y : y - y1; if (d >= -1 && d < best.d) best = { d: Math.max(0, d), t: "run", o }; } }
        }
        for (let s2 = g / 2; s2 < best.d; s2 += g / 2) {
          const i = G.ix(x + dx * s2), j = G.iy(y + dy * s2);
          if (i < 0 || j < 0 || i >= G.W || j >= G.H) return { d: s2, t: "open" };
          const k = j * G.W + i;
          if (B[k]) return { d: s2, t: occ[k] === 2 ? "res" : "wall" }; // a door swing / entrance / stair clearance does not pull rows
          if (SP[k]) return { d: s2, t: "spine" };
        }
        return best;
      };
      // a run that just misses at one end (a wall corner) may swap a module for a shorter one, keeping its
      // module count (and faces)
      const trimFit = (r2) => {
        const n0 = r2.mods.length, ge = (r2.geS ? GE_D : 0) + (r2.geE ? GE_D : 0), st0 = r2.st, len0 = r2.runLen, mods0 = r2.mods;
        // first keep the module count; failing that, give up one module (a run of 3 or more) so the row can move
        for (const keep of [n0, n0 - 1]) for (let cut = 50; cut <= (keep === n0 ? 600 : 1200); cut += 50) for (const side of [1, -1]) {
          if (keep < 3 && keep < n0) continue;
          const mods = fillCenter(len0 - cut - ge - POST, keep);
          if (!mods || mods.length < keep) continue;
          const len = mods.reduce((a, b) => a + b, 0) + POST + ge;
          r2.mods = mods; r2.runLen = len; r2.st = side > 0 ? st0 : st0 + len0 - len;
          if (fitsA(r2)) return true;
        }
        r2.st = st0; r2.runLen = len0; r2.mods = mods0; return false;
      };
      // ---- across: rows (runs sharing a line) slide as one ----
      const groups = new Map();
      // rows are tied to the column bay only between free-standing column lines; columns built into a wall
      // (pilasters) don't hold the rows next to that wall, which may then spread toward it
      const freeCol = (c) => { const r = Math.max(c.x1 - c.x0, c.y1 - c.y0) / 2 + 700; return [[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dy]) => { const i = G.ix(c.cx + dx), j = G.iy(c.cy + dy); return i >= 0 && j >= 0 && i < G.W && j < G.H && S[j * G.W + i] && !B[j * G.W + i]; }); };
      const gridSpan = (hz, minFree = 1) => {
        const cg = hz ? colGrid.y : colGrid.x; if (!RG[hz] || !cg.lines.length) return null;
        const key = hz ? "cy" : "cx";
        const vs = cg.lines.filter((l) => colGrid.cols.filter((c) => Math.abs(c[key] - l.v) < 500 && freeCol(c)).length >= minFree).map((l) => l.v);
        if (!vs.length) return [Infinity, -Infinity];
        return [Math.min(...vs) - CEN_D, Math.max(...vs) + CEN_D];
      };
      const GS = { true: gridSpan(true), false: gridSpan(false) };
      for (const r2 of rs) { const gs = r2.noGrid ? null : GS[r2.hz]; if (gs && r2.v + CEN_D > gs[0] && r2.v < gs[1])  continue; /* rows set by the column bay stay */ const k = (r2.hz ? "h" : "v") + Math.round(r2.v); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r2); }
      const lim = { wall: [opt.perim, Math.max(opt.perim, Math.min(opt.perimMax, opt.wallSideMax || 1500))], run: [opt.aisle, opt.aisleMax], open: [0, Infinity], spine: [0, 0], res: [opt.perim, Infinity] };
      const sideGap = (grp, sg) => {
        let best = null;
        // only runs inside the strip this side of the row can be hit (speed: big stores have hundreds of runs)
        let u0 = Infinity, u1 = -Infinity; const hz = grp[0].hz, v0 = Math.min(...grp.map((r2) => r2.v)), v1 = Math.max(...grp.map((r2) => r2.v)) + CEN_D;
        for (const r2 of grp) { u0 = Math.min(u0, r2.st); u1 = Math.max(u1, r2.st + r2.runLen); }
        const w0 = sg < 0 ? v0 - 8100 : v1 - 1, w1 = sg < 0 ? v0 + 1 : v1 + 8100;
        const cands = [];
        for (const o of rs) { if (grp.includes(o)) continue; const rc = rectOf(o); const [a0, a1, b0, b1] = hz ? [rc[0], rc[2], rc[1], rc[3]] : [rc[1], rc[3], rc[0], rc[2]]; if (a1 > u0 && a0 < u1 && b1 > w0 && b0 < w1) cands.push([o, rc]); }
        for (const r2 of grp) {
          const ve = sg < 0 ? r2.v : r2.v + CEN_D;
          for (let u = r2.st + 150; u <= r2.st + r2.runLen - 150; u += 300) {
            const q = r2.hz ? cast(u, ve, 0, sg, grp, cands) : cast(ve, u, sg, 0, grp, cands);
            if (!best || q.d < best.d) best = q;
          }
        }
        return best || { d: 8000, t: "open" };
      };
      const G2 = [...groups.values()];
      const MAXG = Math.max(opt.aisleMax, opt.maxGap || 1600);
      const pulled = new Set(), pulledE = new Map();
      const spreadPass = (GR, hard) => {
      const seenPos = new Set(); // rows going back and forth between the same places: stop (it only repeats)
      for (let pass = 0; pass < (hard ? 120 : 300); pass++) {
        let moved = 0; const pulledBefore = pulled.size;
        for (const grp of GR) {
          const lo = sideGap(grp, -1), hi = sideGap(grp, 1);
          if ((lo.t === "spine" && lo.d < 2 * g) || (hi.t === "spine" && hi.d < 2 * g)) continue; // rows lining the 주동선 stay
          // hard round: a row blocked by a far wall passes how much it is still short (its excess) to the row
          // behind it, so the whole stack shares the extra width instead of leaving it at one wall
          const ex = (q, side) => (q.t === "open" || q.t === "spine" || q.t === "res" ? -Infinity : q.t === "run" && hard && q.o && pulledE.has(q.o) && pulledE.get(q.o).dir === side ? Math.max(q.d - lim.run[1], pulledE.get(q.o).e - 1) : q.d - lim[q.t][1]);
          const eLo = ex(lo, -1), eHi = ex(hi, 1);
          // balance the two sides' excess over their range (a negative excess is room left in the range):
          // a far wall pulls the row toward it, and the opened aisle behind passes the pull on to the next row
          let d = 0; // + moves toward hi
          // second round (hard): a wall gap still over its range may open the aisles past their range, up to 최대 간격
          // hard round: a run moves when a wall beside it is too far, or when the run it would move toward has
          // just moved away (the pull passes down the stack); runs with nothing to fix stay where they are
          if (hard && !(Math.max(eLo, eHi) > 5) && !((hi.o && pulled.has(hi.o) && eHi > eLo + 10) || (lo.o && pulled.has(lo.o) && eLo > eHi + 10))) continue;
          const capOf = (q) => (q.t === "run" ? lim.run[1] : q.t === "wall" ? (hard ? Infinity : lim.wall[1]) : Infinity); // 곤돌라 사이 최대값은 넘지 않음
          const capHi = capOf(hi) - hi.d, capLo = capOf(lo) - lo.d;
          if (eHi > eLo + 10 && eHi > -Infinity) d = eLo === -Infinity ? (eHi > 0 ? Math.min(eHi, hi.d - lim[hi.t][0]) : 0) : Math.min((eHi - eLo) / 2, hi.d - lim[hi.t][0], Math.max(0, capLo));
          else if (eLo > eHi + 10 && eLo > -Infinity) d = eHi === -Infinity ? (eLo > 0 ? -Math.min(eLo, lo.d - lim[lo.t][0]) : 0) : -Math.min((eLo - eHi) / 2, lo.d - lim[lo.t][0], Math.max(0, capHi));
          if (hard) {
            const want = eHi > eLo ? (eLo === -Infinity ? eHi : (eHi - eLo) / 2) : (eHi === -Infinity ? eLo : (eLo - eHi) / 2);
            if (Math.max(eLo, eHi) > 5 && Math.abs(d) < want - 5) grp.forEach((r2) => { pulled.add(r2); pulledE.set(r2, { e: Math.max(eLo, eHi), dir: eHi > eLo ? 1 : -1 }); }); // held back by the aisle behind
            else grp.forEach((r2) => pulledE.delete(r2));
          }
          if (Math.abs(d) < 5) continue; // blocked by the aisle behind it: ask that row to move first
          d = Math.round(d / 5) * 5;
          for (let tries = 0; tries < 6 && Math.abs(d) >= 5; tries++, d = Math.round(d / 10) * 5) {
            grp.forEach((r2) => (r2.v += d));
            const saved = grp.map((r2) => ({ st: r2.st, runLen: r2.runLen, mods: r2.mods }));
            if (grp.every((r2) => (fitsA(r2) || trimFit(r2)) && !overlapsRun(r2, grp))) { moved += Math.abs(d); if (hard) grp.forEach((r2) => pulled.add(r2)); break; }
            grp.forEach((r2, k) => { r2.v -= d; Object.assign(r2, saved[k]); });
          }
        }
        if (moved < 1 && pulled.size === pulledBefore) { if (opt.debug) console.log("spread passes", hard ? "hard" : "", pass); break; }
        const key = GR.map((grp) => Math.round(grp[0].v)).join(",") + "|" + pulled.size;
        if (seenPos.has(key)) { if (opt.debug) console.log("spread passes (repeat)", hard ? "hard" : "", pass); break; }
        seenPos.add(key);
      }
      };
      spreadPass(G2, false);
      // rows tied to the column bay also move when a wall gap is left over its range (the row through the
      // columns may then stand beside them); all rows may open their aisles up to 최대 간격 for it
      const v0 = new Map(rs.map((r2) => [r2, r2.v]));
      // a real column grid (3+ free-standing columns on a line, e.g. 스퀘어원) keeps its rows; a lone column does not
      const GS3 = { true: gridSpan(true, 3), false: gridSpan(false, 3) };
      { const all = new Map(); for (const r2 of rs) { const gs = GS3[r2.hz]; if (gs && r2.v + CEN_D > gs[0] && r2.v < gs[1]) continue; all.set(all.size, [r2]); /* each run on its own: one part of a row may face a far wall while another part sits under a wall bump */ } spreadPass([...all.values()], true); }
      {
        let over = 0; for (const r2 of rs) { if (r2.band) continue; for (const sg of [-1, 1]) { const q = sideGap([r2], sg); if (q.t === "wall" && q.d > (opt.wallSideMax || 1500) + 50) { over++; break; } } }
        if (over) notes.push(`벽면과 중앙 곤돌라 옆면 사이가 ${opt.wallSideMax || 1500}을 넘는 곳이 ${over}곳 남았어요. 곤돌라 사이 최대값 안에서는 더 나눌 공간이 없어요. 곤돌라 사이 최대값을 올리거나, 최소값을 낮춰 줄을 하나 더 넣으면 줄어들어요.`);
      }
      // ---- along: a run end facing a wall too far away grows toward it (more modules), then slides by
      // widening the cross aisle behind it (up to its high end) ----
      const capU = opt.maxUnits;
      for (const r2 of rs) {
        if (r2.band) continue;
        for (const sg of [1, -1]) {
          const end = () => (sg > 0 ? r2.st + r2.runLen : r2.st);
          const castEnd = (sgn, pos) => { let best = null; for (let v = r2.v + 100; v <= r2.v + CEN_D - 100; v += (CEN_D - 200) / 2) { const q = r2.hz ? cast(pos, v, sgn, 0, [r2]) : cast(v, pos, 0, sgn, [r2]); if (!best || q.d < best.d) best = q; } return best; };
          const q = castEnd(sg, end());
          if (q.t !== "wall" || q.d <= opt.perimMax) continue;
          const save = { st: r2.st, runLen: r2.runLen, mods: r2.mods };
          const geLenR = (r2.geS ? GE_D : 0) + (r2.geE ? GE_D : 0);
          const avail = r2.runLen + q.d - opt.perim;
          const mods = fillCenter(avail - geLenR - POST, capU - (r2.geS ? 1 : 0) - (r2.geE ? 1 : 0));
          if (mods && mods.reduce((a, b) => a + b, 0) > r2.mods.reduce((a, b) => a + b, 0)) {
            const len = mods.reduce((a, b) => a + b, 0) + POST + geLenR;
            r2.mods = mods; if (sg < 0) r2.st = r2.st + r2.runLen - len; r2.runLen = len;
            if (!fitsA(r2) || overlapsRun(r2, [r2])) Object.assign(r2, save);
          }
          // still too far: slide toward the wall if the aisle behind it may open up
          const q2 = castEnd(sg, end());
          if (q2.t === "wall" && q2.d > opt.perimMax) {
            const back = castEnd(-sg, sg > 0 ? r2.st : r2.st + r2.runLen);
            const room = back.t === "run" ? opt.crossMax - back.d : back.t === "open" ? Infinity : 0;
            let s2 = Math.min(q2.d - opt.perim, room); s2 = Math.floor(s2 / 5) * 5;
            if (s2 >= 5) { const st0 = r2.st; r2.st += sg * s2; if (!fitsA(r2) || overlapsRun(r2, [r2])) r2.st = st0; }
          }
        }
      }
    }
    // ---- columns standing in the floor (measured on finished layouts: a run either touches a column, ≤200,
    // or keeps an aisle, ≥1000 — nothing in between) and a column inside a run counts toward the run's length ----
    if (bestC && opt.colRules !== false && bestC.rs.length) {
      const CG = opt.colGap || 900, FLUSH = 200; // finished layouts: flush, or 840+ (a run beside a column ~900 off leaves the aisle usable)
      const freeCol = (c) => { // not standing against a wall (a pilaster is part of the wall)
        const i0 = Math.max(0, G.ix(c.x0 - 350)), i1 = Math.min(G.W - 1, G.ix(c.x1 + 350)), j0 = Math.max(0, G.iy(c.y0 - 350)), j1 = Math.min(G.H - 1, G.iy(c.y1 + 350));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * G.W + i; if (!colM[k] && (!S[k] || O[k])) return false; }
        return true;
      };
      const C = colGrid.cols.filter(freeCol);
      const rs = bestC.rs;
      const R = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      const dist = (a, c0) => { const c = c0.tb || c0; const dx = Math.max(0, c.x0 - a[2], a[0] - c.x1), dy = Math.max(0, c.y0 - a[3], a[1] - c.y1); return Math.hypot(dx, dy); };
      const cu = (c, hz) => (hz ? [c.x0, c.x1] : [c.y0, c.y1]);
      const trim = (r2, fromStart) => { // take one module off one end (a GE stays at the end)
        if (r2.mods.length <= 1) return false; const m = fromStart ? r2.mods.shift() : r2.mods.pop();
        if (fromStart) r2.st += m; r2.runLen -= m;
        (r2.colCut || (r2.colCut = [])).push({ m, fromStart }); // 나중에 줄이 옮겨져 기둥과 멀어지면 되돌려요
        return true;
      };
      const minMods = (r2) => (r2.band ? 3 : 2);
      let fixed = 0;
      const bad = (r2) => { const a = R(r2); for (const c of C) { const d = dist(a, c); if (d > FLUSH && d < CG - 1) return c; } return null; };
      for (const r2 of rs.slice()) {
        let c, guard = 0;
        while ((c = bad(r2)) && guard++ < 20) {
          // take modules off the end nearer the column
          const [c0, c1] = cu(c, r2.hz), mid = r2.st + r2.runLen / 2;
          const fromStart = (c0 + c1) / 2 < mid;
          const save = { st: r2.st, runLen: r2.runLen, mods: r2.mods.slice() };
          if (!trim(r2, fromStart) || r2.mods.length < minMods(r2)) { Object.assign(r2, save); r2.dead = true; break; }
        }
        if (guard) fixed++;
      }
      // a column inside a row: the pieces on both sides plus the column must stay within one run's length
      const maxLen = 2 * GE_D + (opt.maxUnits - 2) * 900 + POST;
      const live = rs.filter((r2) => !r2.dead);
      for (const c of C) {
        for (const hz of [true, false]) {
          const [c0, c1] = cu(c, hz), [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1];
          const lineOf = (r2) => r2.hz === hz && r2.v < w1 && r2.v + CEN_D > w0;
          const A_ = live.find((r2) => lineOf(r2) && Math.abs(r2.st + r2.runLen - c0) <= FLUSH);
          const B_ = live.find((r2) => lineOf(r2) && Math.abs(r2.st - c1) <= FLUSH && A_ && Math.abs(r2.v - A_.v) < 30); // the same line only
          if (opt.colChain !== true || !A_ || !B_ || A_.dead || B_.dead) continue; // 12-18: never one run across a column (see the final pass)
          let guard = 0;
          while ((B_.st + B_.runLen - A_.st > maxLen || nU(A_) + nU(B_) > opt.maxUnits) && guard++ < 30) {
            // shorten the longer piece at its outer end; a piece too short for a run goes
            const L = A_.runLen >= B_.runLen ? A_ : B_;
            if (!trim(L, L === A_) || L.mods.length < 1) { L.dead = true; break; }
          }
          if (guard) fixed++;
        }
      }
      const n0 = rs.length; bestC.rs = rs.filter((r2) => !r2.dead);
      if (fixed && opt.debug) console.log("colRules fixed", fixed, "dropped", n0 - bestC.rs.length);
    }
    // ---- a stack of equal rows with room left at both ends: lay it out again with one row more ----
    // (rows share one spacing across a zone; set by another part of the floor, a stack can be left with ~2 m spare at
    // each end where one more row fits at the minimum aisle / wall gap)
    let stackAdded = 0;
    if (bestC && opt.restack !== false && bestC.rs.length) {
      const M = relaxOn ? getAlo() : A;
      const rs = bestC.rs;
      const R = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      let MM = M;
      const cellOK = (hz, u, v) => { const x = hz ? u : v, y = hz ? v : u, i = G.ix(x), j = G.iy(y); return i >= 0 && j >= 0 && i < G.W && j < G.H && MM[j * G.W + i] === 1; };
      // the v-band [v, v + CEN_D] is free over the stack's u range (mask + no other run within an aisle)
      const bandFree = (hz, u0, u1, v, others) => {
        for (let u = u0 + 25; u < u1; u += 50) for (let w = v + 25; w < v + CEN_D; w += 50) if (!cellOK(hz, u, w)) return false;
        const a = hz ? [u0, v - opt.aisle + 1, u1, v + CEN_D + opt.aisle - 1] : [v - opt.aisle + 1, u0, v + CEN_D + opt.aisle - 1, u1];
        return !others.some((o) => { const b = R(o); return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; });
      };
      const used = new Set();
      for (const seed of rs) {
        if (used.has(seed)) continue;
        // the stack: same direction, same start and length (±50), one aisle apart
        // the stack: same direction, lying mostly over the same stretch (a row nudged by a column still counts)
        const ov = (a2, b2) => Math.min(a2.st + a2.runLen, b2.st + b2.runLen) - Math.max(a2.st, b2.st);
        const same = (o) => o.hz === seed.hz && !!o.band === !!seed.band && Math.abs(o.runLen - seed.runLen) <= 1000 && ov(o, seed) >= 0.8 * Math.min(o.runLen, seed.runLen);
        const st = [seed]; let grew = true;
        while (grew) { grew = false; for (const o of rs) if (!st.includes(o) && same(o) && st.some((q) => Math.abs(q.v - o.v) <= CEN_D + opt.aisleMax + 60)) { st.push(o); grew = true; } }
        st.forEach((o) => used.add(o));
        if (st.length < 2) continue;
        MM = seed.band && HEAD_A ? HEAD_A : M;
        st.sort((a, b) => a.v - b.v);
        const hz = seed.hz, u0 = Math.min(...st.map((o) => o.st)), u1 = Math.max(...st.map((o) => o.st + o.runLen));
        const others = rs.filter((o) => !st.includes(o));
        // free room below the lowest and above the highest row
        let lo = st[0].v, hi = st[st.length - 1].v + CEN_D;
        while (lo - 50 >= 0 && bandFree(hz, u0, u1, lo - 50 - CEN_D + CEN_D, others) && (() => { for (let u = u0 + 25; u < u1; u += 50) if (!cellOK(hz, u, lo - 25)) return false; return true; })()) lo -= 50;
        while ((() => { for (let u = u0 + 25; u < u1; u += 50) if (!cellOK(hz, u, hi + 25)) return false; return true; })() && !others.some((o) => { const b = R(o), a = hz ? [u0, hi, u1, hi + 50 + opt.aisle] : [hi, u0, hi + 50 + opt.aisle, u1]; return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; })) hi += 50;
        lo += 25; hi -= 25; // stay off the cell edges
        const n = st.length, span = hi - lo;
        if (opt.debug) console.log('stack', hz ? 'h' : 'v', n, 'u', Math.round(u0), Math.round(u1), 'v', Math.round(st[0].v), Math.round(st[n - 1].v), 'lo/hi', Math.round(lo), Math.round(hi), 'need', (n + 1) * CEN_D + n * opt.aisle, 'span', Math.round(span));
        if (span < (n + 1) * CEN_D + n * opt.aisle) {
          // 12-23 (2001): 줄 묶음 바깥에 한 줄이 통째로는 안 들어가도(끝 쪽 기둥·집기), 끝을 몇 칸 줄이면 들어가는 자리면 세워요
          if (opt.edgeRow === false) continue;
          let add = null;
          for (const side of [1, -1]) {
            const edgeV = side > 0 ? st[n - 1].v : st[0].v;
            for (let gap = opt.aisleMax; gap >= opt.aisle && !add; gap -= 25) { // 넓게(최대값)부터: 남는 공간을 통로 쪽에 나눔
              const v = Math.round((side > 0 ? edgeV + CEN_D + gap : edgeV - gap - CEN_D) / 5) * 5;
              let best = null;
              for (const q of st) for (let i = 0; i <= 3; i++) for (let j = 0; i + j <= 3; j++) {
                const k = q.mods.length - i - j; if (k < Math.max(3, Math.ceil(q.mods.length / 2))) continue;
                const mods = q.mods.slice(i, q.mods.length - j);
                const geS = !!q.geS, geE = !!q.geE; // 엔드는 그대로 끝에 (안쪽 칸을 뺌)
                const cut0 = q.mods.slice(0, i).reduce((x, y) => x + y, 0), cut1 = q.mods.slice(q.mods.length - j).reduce((x, y) => x + y, 0);
                const runLen = q.runLen - cut0 - cut1, st0 = q.st + cut0;
                if (best && mods.length <= best.mods.length) continue;
                if (bandFree(hz, st0, st0 + runLen, v, others) && bandFree(hz, st0, st0 + runLen, v, st)) best = { st: st0, runLen, mods, geS, geE, useGE: geS || geE, src: q };
              }
              if (best) add = { v, best };
            }
            if (add) break;
          }
          if (opt.debug) console.log('  edgeRow', add ? add.v + ' ' + add.best.mods.length : 'none');
          if (!add) continue;
          rs.push(Object.assign({}, add.best.src, { v: add.v, st: add.best.st, runLen: add.best.runLen, mods: add.best.mods, geS: add.best.geS, geE: add.best.geE, useGE: add.best.useGE }));
          delete rs[rs.length - 1].src; stackAdded++;
          continue;
        }
        // n+1 rows spread evenly over the span (aisle no wider than its maximum; leftover stays at the ends)
        const aisle = Math.min(opt.aisleMax, (span - (n + 1) * CEN_D) / n), total = (n + 1) * CEN_D + n * aisle, v0 = lo + (span - total) / 2;
        // even spacing; each row takes a shape from the stack (most common first) that is free at its place — a row
        // next to a column keeps the shifted shape it had — and the stack may slide a little within the spare
        const key = (o) => Math.round(o.st / 50) + "|" + Math.round(o.runLen / 50);
        const cnt = {}; st.forEach((o) => { cnt[key(o)] = (cnt[key(o)] || 0) + 1; });
        const shapes = []; st.slice().sort((a2, b2) => cnt[key(b2)] - cnt[key(a2)]).forEach((o) => { if (!shapes.some((q) => key(q) === key(o))) shapes.push(o); });
        const slack = (span - total) / 2;
        let plan2 = null;
        for (const sh of [0, -25, 25, -50, 50, -75, 75, -100, 100, -150, 150, -200, 200]) {
          if (Math.abs(sh) > slack + 0.1) continue;
          const pp = []; for (let k = 0; k <= n; k++) pp.push(Math.round((v0 + sh + k * (CEN_D + aisle)) / 5) * 5);
          const pick = pp.map((v) => shapes.find((q) => bandFree(hz, q.st, q.st + q.runLen, v, others)) || null);
          if (pick.every(Boolean)) { plan2 = { pp, pick }; break; }
        }
        if (opt.debug) console.log('  restack', plan2 ? 'ok ' + plan2.pp.join(',') : 'no fit');
        if (!plan2) continue;
        const fields = (q) => ({ st: q.st, runLen: q.runLen, mods: q.mods.slice(), geS: q.geS, geE: q.geE, useGE: q.useGE });
        st.forEach((o, k) => Object.assign(o, fields(plan2.pick[k]), { v: plan2.pp[k] }));
        rs.push(Object.assign({}, plan2.pick[n], fields(plan2.pick[n]), { v: plan2.pp[n] })); stackAdded++;
      }
    }
    // ---- a column right beside a row: the stack shifts so the column stands inside the row's line, and the row
    // runs flush up to the column from both sides (module widths picked to meet it) — no end unit at the column
    // (원주단계2 수정 도면: column 560 beside a row → stack moved, G-6→G-7 / G-7→G-9 to touch the column) ----
    // ---- column-first pitch: a stack of parallel rows is laid out again from the columns standing in it —
    // the rows step at one pitch (aisle 1050~1200) placed so the columns fall inside rows (pieces flush to the
    // column), instead of a column in an aisle pushing rows apart and leaving one wide aisle
    // (원주단계2: column 9500 apart in the aisle → one 3000 aisle; 7 rows at 1940 hold both columns) ----
    let colPitched = 0, evened = 0;
    // also: any stack with an odd aisle (over 1500, or far wider than the others) is spaced evenly again, even at
    // a few faces less (원주: '곤도라 사이 간격이 1500 이상, 혼자만 간격이 다른 경우' looks wrong)
    if (bestC && opt.colPitch !== false && opt.colSnap !== false && bestC.rs.length) {
      const M = relaxOn ? getAlo() : A;
      const rs = bestC.rs;
      const R = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      const cols = colGrid.cols.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1500);
      const faces = (pcs) => pcs.reduce((a2, pc) => a2 + 2 * pc.mods.length + (pc.geS ? 1 : 0) + (pc.geE ? 1 : 0), 0);
      const lines = [];
      // a line: pieces on one v whose gaps are a column or a short cross aisle (a 주동선 between them splits it)
      for (const r2 of rs.filter((q) => !q.band).sort((a2, b2) => a2.st - b2.st)) {
        let L = lines.find((l) => l.hz === r2.hz && Math.abs(l.v - r2.v) < 30 && r2.st - l.u1 <= 1500 && r2.st + r2.runLen >= l.u0 - 1500);
        if (!L) lines.push(L = { hz: r2.hz, v: r2.v, rs: [], u0: r2.st, u1: r2.st + r2.runLen });
        L.rs.push(r2); L.u0 = Math.min(L.u0, r2.st); L.u1 = Math.max(L.u1, r2.st + r2.runLen);
      }
      const done = new Set(), T0 = Date.now();
      for (const seed of lines.slice().sort((a2, b2) => (b2.u1 - b2.u0) - (a2.u1 - a2.u0))) {
        if (done.has(seed)) continue;
        if (Date.now() - T0 > (opt.pitchMs || 800)) break; // time budget
        const hz = seed.hz;
        const ovl = (L, K) => Math.max(0, Math.min(L.u1, K.u1) - Math.max(L.u0, K.u0)) >= 0.5 * Math.min(L.u1 - L.u0, K.u1 - K.u0);
        const grp = [seed]; let grew = true, g0 = seed.u0, g1 = seed.u1;
        while (grew) { grew = false; for (const L of lines) if (!done.has(L) && !grp.includes(L) && L.hz === hz && grp.some((K) => ovl(L, K) && Math.abs(K.v - L.v) <= 2 * (CEN_D + opt.aisleMax))) {
          const n0 = Math.max(g0, L.u0), n1 = Math.min(g1, L.u1);
          if (n1 - n0 < Math.max(2000, 0.6 * (L.u1 - L.u0)) && n1 - n0 < 0.6 * (g1 - g0)) continue; // another block along the rows
          grp.push(L); g0 = n0; g1 = n1; grew = true; } }
        grp.sort((a2, b2) => a2.v - b2.v); grp.forEach((L) => done.add(L));
        if (grp.length < 3) continue;
        const U0 = seed.u0, U1 = seed.u1; // the main rows' stretch (a short piece in the stack doesn't narrow it)
        const vmin = grp[0].v, vmax = grp[grp.length - 1].v;
        // the columns standing in the stack (across its width, along inside the rows' common stretch)
        const cs = cols.map((c) => { const [ca, cb] = hz ? [c.y0, c.y1] : [c.x0, c.x1], [cp, cq] = hz ? [c.x0, c.x1] : [c.y0, c.y1]; return { c, ca, cb, cp, cq }; })
          .filter((k) => k.ca > vmin - opt.aisleMax - 2 * (CEN_D + opt.aisle) && k.cb < vmax + CEN_D + opt.aisleMax + 2 * (CEN_D + opt.aisle) && k.cp > U0 + 600 && k.cq < U1 - 600 && k.cb - k.ca <= 1500);
        // a column 'in' a row: its middle near the row's middle (user 12-18: 기둥 중앙이 곤도라 중앙에 가깝게) — a column
        // narrower than the row sits wholly inside it, a wider one sticks out evenly on both sides
        const inside = (k, v) => Math.abs((k.ca + k.cb) / 2 - (v + CEN_D / 2)) <= Math.max((CEN_D - (k.cb - k.ca)) / 2, 150) + 1;
        const offIn = (k, v) => Math.abs((k.ca + k.cb) / 2 - (v + CEN_D / 2));
        const oldIn = cs.filter((k) => grp.some((L) => inside(k, L.v))).length;
        // aisles between neighbouring lines (a column standing in one counts as part of the row)
        const gaps = []; for (let i = 1; i < grp.length; i++) gaps.push(grp[i].v - grp[i - 1].v - CEN_D);
        const med = gaps.slice().sort((a2, b2) => a2 - b2)[gaps.length >> 1];
        const odd = gaps.some((g2) => g2 > 1500 || g2 > med + 400);
        const grpRs = grp.flatMap((L) => L.rs);
        const others = rs.filter((r2) => !grpRs.includes(r2));
        const oldFaces = faces(grpRs);
        const cellOK = (u, w) => { const x = hz ? u : w, y = hz ? w : u, i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; if (!(M[k] === 1 || colM[k] === 1)) return false; return !inAnyCol(x, y); };
        const clear = (u0, u1, v) => {
          for (let u = u0 + 25; u < u1; u += 50) for (let w = v + 25; w < v + CEN_D; w += 50) if (!cellOK(u, w)) return false;
          const a3 = hz ? [u0, v - opt.aisle + 1, u1, v + CEN_D + opt.aisle - 1] : [v - opt.aisle + 1, u0, v + CEN_D + opt.aisle - 1, u1];
          return !others.some((o) => { const b3 = R(o); return a3[0] < b3[2] && b3[0] < a3[2] && a3[1] < b3[3] && b3[1] < a3[3]; });
        };
        const build = (a2, b2, outerLo, ge, v) => {
          let best = null;
          for (const extra of [0, 50, 100, 150]) {
            const mods = fillCenter(b2 - a2 + extra - (ge ? GE_D : 0) - POST, opt.maxUnits - (ge ? 1 : 0));
            if (!mods || !mods.length) continue;
            const runLen = mods.reduce((x, y) => x + y, 0) + POST + (ge ? GE_D : 0), s0 = outerLo ? b2 - runLen : a2;
            if (!clear(s0, s0 + runLen, v)) continue;
            if (!best || runLen > best.runLen) best = { st: s0, runLen, mods, geS: outerLo && ge, geE: !outerLo && ge };
          }
          return best;
        };
        // the pieces of one new row at v, from the template line nearest to it
        const rowMemo = new Map();
        const rowAt = (v) => { if (!rowMemo.has(v)) rowMemo.set(v, rowAt0(v)); return rowMemo.get(v); };
        const rowAt0 = (v) => {
          const near = grp.slice().sort((a2, b2) => Math.abs(a2.v - v) - Math.abs(b2.v - v));
          // a template split only where a column stood beside it is joined again
          const tpl = near[0];
          let pcs = tpl.rs.map((r2) => ({ st: r2.st, runLen: r2.runLen, mods: r2.mods.slice(), geS: r2.geS, geE: r2.geE }));
          const joined = [];
          for (const pc of pcs) {
            const pv = joined[joined.length - 1];
            if (pv) { const g0 = pv.st + pv.runLen, g1 = pc.st;
              const byCol = cs.some((k) => k.cp < g1 + 60 && k.cq > g0 - 60 && g1 - g0 <= k.cq - k.cp + 400);
              if (byCol) { pv.runLen = pc.st + pc.runLen - pv.st; pv.geE = pc.geE; pv.join = true; continue; } }
            joined.push(Object.assign({}, pc));
          }
          const out = [];
          for (const pc of joined) {
            const a2 = pc.st, b2 = pc.st + pc.runLen;
            // a column inside the row: pieces flush to it; a column pinching the aisle beside the row (200~900 off
            // its side): the row opens a cross gap there so the aisle goes round the column
            const pinch = (k) => { if (inside(k, v)) return false; const d = Math.max(k.ca - (v + CEN_D), v - k.cb); return d > 200 && d < 900; };
            const graze = (k) => { if (inside(k, v)) return false; const d = Math.max(k.ca - (v + CEN_D), v - k.cb); return d < 0 && d > -350; };
            const ks = cs.filter((k) => (inside(k, v) || pinch(k) || graze(k)) && k.cp > a2 + 300 && k.cq < b2 - 300).sort((x, y) => x.cp - y.cp);
            if (!ks.length && !pc.join) {
              // a piece that no longer fits gives up modules at either end and may slide up to 200
              let q = null;
              for (let i = 0; i <= 3 && !q; i++) for (let j = 0; i + j <= 3 && !q; j++) {
                const n2 = pc.mods.length - i - j; if (n2 < 1 || (n2 < 2 && pc.mods.length >= 2)) continue;
                const mods = pc.mods.slice(i, pc.mods.length - j), cut0 = pc.mods.slice(0, i).reduce((x, y) => x + y, 0);
                const runLen = pc.runLen - cut0 - pc.mods.slice(pc.mods.length - j).reduce((x, y) => x + y, 0);
                for (const sh of [0, 50, -50, 100, -100, 150, -150, 200, -200]) { const st0 = pc.st + cut0 + sh; if (clear(st0, st0 + runLen, v)) { q = { st: st0, runLen, mods, geS: pc.geS, geE: pc.geE }; break; } }
              }
              if (!q) {
                // rebuilt on the longest clear stretch it still has (a wall column or the like in the way)
                const okU = (u) => { for (let w = v + 25; w < v + CEN_D; w += 50) if (!cellOK(u, w)) return false; return true; };
                let bs = null, c0 = null;
                for (let u = a2 - 200 + 25; u < b2 + 200; u += 50) { if (okU(u)) { if (c0 == null) c0 = u - 25; const c1 = u + 25; if (!bs || c1 - c0 > bs[1] - bs[0]) bs = [c0, c1]; } else c0 = null; }
                if (!bs || bs[1] - bs[0] < 1500) continue;
                const keepS = pc.geS && bs[0] <= a2 + 50, keepE = pc.geE && bs[1] >= b2 - 50;
                for (let cut = 0; cut <= 600 && !q; cut += 50) {
                  const L2 = bs[1] - bs[0] - cut, mods = fillCenter(L2 - (keepS ? GE_D : 0) - (keepE ? GE_D : 0) - POST, opt.maxUnits - (keepS ? 1 : 0) - (keepE ? 1 : 0));
                  if (!mods || mods.length < 2) continue;
                  const runLen = mods.reduce((x, y) => x + y, 0) + POST + (keepS ? GE_D : 0) + (keepE ? GE_D : 0);
                  for (const st0 of [bs[0], bs[1] - runLen, bs[0] + (bs[1] - bs[0] - runLen) / 2]) if (!q && clear(st0, st0 + runLen, v)) q = { st: st0, runLen, mods, geS: keepS, geE: keepE };
                }
              }
              if (q) out.push(q); // a piece with no room left is dropped (the faces count decides)
              continue;
            }
            // cut at each column (or rebuilt whole where a column split is joined back)
            const cuts = [a2]; ks.forEach((k) => { const cl = inside(k, v) || graze(k) ? 20 : Math.max(320, (opt.cross - (k.cq - k.cp)) / 2); cuts.push(k.cp - cl, k.cq + cl); }); cuts.push(b2);
            for (let i = 0; i < cuts.length; i += 2) {
              const lo = i === 0, hi = i === cuts.length - 2;
              if (cuts[i + 1] - cuts[i] < 900) continue;
              if (lo && hi) { const mods = fillCenter(b2 - a2 - (pc.geS ? GE_D : 0) - (pc.geE ? GE_D : 0) - POST, opt.maxUnits - (pc.geS ? 1 : 0) - (pc.geE ? 1 : 0)); if (!mods) return null; const runLen = mods.reduce((x, y) => x + y, 0) + POST + (pc.geS ? GE_D : 0) + (pc.geE ? GE_D : 0); const q = { st: a2 + (b2 - a2 - runLen) / 2, runLen, mods, geS: pc.geS, geE: pc.geE }; if (!clear(q.st, q.st + runLen, v)) return null; out.push(q); continue; }
              const bp = lo ? build(cuts[i], cuts[i + 1], true, pc.geS, v) : hi ? build(cuts[i], cuts[i + 1], false, pc.geE, v) : build(cuts[i], cuts[i + 1], false, false, v);
              if (!bp) continue; // too short a stretch between the column and the end: left empty
              bp.byColumn = true; out.push(bp);
            }
          }
          // a column beside the row keeps the column rule: flush (≤200) or 900 clear
          for (const k of cs) { if (inside(k, v)) continue; const d = Math.max(k.ca - (v + CEN_D), v - k.cb); if (d < -1) { if (out.some((q) => k.cq > q.st && k.cp < q.st + q.runLen)) return null; } else if (d > 200 && d < 900 && out.some((q) => k.cq > q.st - 200 && k.cp < q.st + q.runLen + 200)) return null; }
          return out.length ? out : null;
        };
        // nothing to fix unless a column stands in or beside the stack, an aisle is odd, or a row fits at its edge
        const PT = CEN_D + opt.aisle;
        // room for one more row: the lowest and highest places a row still fits (sliding the whole stack counts)
        const reach = (dir) => { let last = dir < 0 ? vmin : vmax; for (let k = 1; k <= Math.ceil((PT + opt.aisleMax) / 50); k++) { const v = Math.round(((dir < 0 ? vmin : vmax) + dir * k * 50) / 5) * 5; if (rowAt(v)) last = v; else if (k * 50 > 300) { /* keep looking a little past a blocked spot */ } } return last; };
        const lowV = reach(-1), highV = reach(1);
        const room = highV - lowV >= grp.length * PT - 1;
        if (!cs.length && !odd && !room) continue;
        // candidates: n rows at pitch p from base b, scored first by how many columns fall inside rows
        const cands = [];
        for (let n = grp.length - 1; n <= grp.length + 2; n++) {
          if (n < 2) continue;
          for (let p = CEN_D + opt.aisle; p <= CEN_D + opt.aisleMax; p += 20) {
            for (let b = vmin - p - opt.aisleMax; b <= vmin + p; b += 25) {
              const last = b + (n - 1) * p;
              if (last > vmax + p + opt.aisleMax || last + CEN_D < vmax + CEN_D - opt.aisleMax - p) continue;
              let nin = 0, off = 0; for (const k of cs) for (let i = 0; i < n; i++) if (inside(k, b + i * p)) { nin++; off += offIn(k, b + i * p); break; }
              if (nin < oldIn) continue;
              if (!odd && n <= grp.length && nin === oldIn) continue;
              cands.push({ n, p, b, nin, off });
            }
          }
        }
        cands.sort((x, y) => y.nin - x.nin || y.n - x.n || Math.round(x.off / 50) - Math.round(y.off / 50) || Math.abs(x.b - vmin) - Math.abs(y.b - vmin) || x.p - y.p);
        let best = null, tried = 0, lvl = -1, valid = 0, maxF = 0, fails = {};
        for (const c of cands) {
          if (Date.now() - T0 > (opt.pitchMs || 800)) break; // time budget (also inside one stack)
          if (c.nin * 100 + c.n !== lvl) { lvl = c.nin * 100 + c.n; tried = 0; }
          if (tried++ > 60) continue;
          const rows = []; let ok = true;
          for (let i = 0; i < c.n && ok; i++) { const v = Math.round((c.b + i * c.p) / 5) * 5, pcs = rowAt(v); if (!pcs) { ok = false; fails[i] = (fails[i] || 0) + 1; } else rows.push({ v, pcs }); }
          if (!ok) continue;
          const f = rows.reduce((a2, r3) => a2 + faces(r3.pcs), 0); valid++; maxF = Math.max(maxF, f);
          // an odd aisle may be evened out at up to 8% of the stack's faces; otherwise faces must not drop
          const loss = odd ? Math.floor(oldFaces * (opt.evenLoss != null ? opt.evenLoss : 0.08)) : (opt.pitchLoss || 0);
          if (f < oldFaces - loss || (!odd && c.nin === oldIn && f <= oldFaces)) continue;
          if (!best || f + 4 * c.nin > best.f + 4 * best.c.nin || (f + 4 * c.nin === best.f + 4 * best.c.nin && c.off < best.c.off)) best = { c, rows, f };
        }
        if (opt.debug) console.log('pitch', hz ? 'H' : 'V', Math.round(vmin), grp.length, 'cols', cs.length, 'in', oldIn, '→', best ? best.c.nin + ' n' + best.c.n + ' p' + best.c.p + ' faces ' + oldFaces + '→' + best.f : 'no fit (' + cands.length + ' cands, valid ' + valid + ' maxF ' + maxF + ' old ' + oldFaces + ' fails ' + JSON.stringify(fails) + ')');
        if (!best) continue;
        const tpl = grp[0].rs[0];
        for (const r2 of grpRs) { const i = rs.indexOf(r2); if (i >= 0) rs.splice(i, 1); }
        for (const r3 of best.rows) for (const pc of r3.pcs) rs.push(Object.assign({}, tpl, { v: r3.v, st: pc.st, runLen: pc.runLen, mods: pc.mods, geS: pc.geS, geE: pc.geE, useGE: pc.geS || pc.geE, byColumn: !!pc.byColumn }));
        colPitched += best.c.nin - oldIn; if (odd) evened++;
      }
    }
    let colSnapped = 0;
    if (bestC && opt.colSnap !== false && bestC.rs.length && colGrid.cols.length) {
      const M = relaxOn ? getAlo() : A;
      const rs = bestC.rs;
      const R = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      const cols = colGrid.cols.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1500);
      // lines: the pieces of one row (same direction and v)
      const lines = [];
      for (const r2 of rs) { if (r2.band) continue; let L = lines.find((l) => l.hz === r2.hz && Math.abs(l.v - r2.v) < 30); if (!L) lines.push(L = { hz: r2.hz, v: r2.v, rs: [] }); L.rs.push(r2); }
      for (const L of lines) { L.u0 = Math.min(...L.rs.map((r2) => r2.st)); L.u1 = Math.max(...L.rs.map((r2) => r2.st + r2.runLen)); }
      const usedL = new Set();
      for (const C of cols) {
        // a line the column brushes: beside it or cutting its edge, the column's centre outside the row
        const brush = lines.filter((L) => {
          if (usedL.has(L)) return false;
          const [a, b] = L.hz ? [C.y0, C.y1] : [C.x0, C.x1], [p, q] = L.hz ? [C.x0, C.x1] : [C.y0, C.y1], m = (a + b) / 2;
          if (!(p > L.u0 + 600 && q < L.u1 - 600)) return false;
          return !(m > L.v && m < L.v + CEN_D) && Math.max(0, L.v - b, a - (L.v + CEN_D)) <= 250;
        });
        if (!brush.length) continue;
        const L0 = brush[0], hz = L0.hz;
        const [cp, cq] = hz ? [C.x0, C.x1] : [C.y0, C.y1], [ca, cb] = hz ? [C.y0, C.y1] : [C.x0, C.x1], cc = (ca + cb) / 2;
        // the stack: lines in the same direction an aisle apart, reaching across the column's stretch
        const spans = (L) => L.hz === hz && !usedL.has(L) && L.u0 < cp - 300 && L.u1 > cq + 300;
        const st = [L0]; let grew = true;
        while (grew) { grew = false; for (const L of lines) if (!st.includes(L) && spans(L) && st.some((q) => Math.abs(q.v - L.v) <= CEN_D + opt.aisleMax + 60)) { st.push(L); grew = true; } }
        st.sort((a, b) => a.v - b.v);
        let others = rs.filter((r2) => !st.some((L) => L.rs.includes(r2)));
        const hits = new Set();
        const cellOK = (u, v) => { const x = hz ? u : v, y = hz ? v : u, i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; return (M[k] === 1 || colM[k] === 1) && !inAnyCol(x, y); };
        const clear = (u0, u1, v) => {
          for (let u = u0 + 25; u < u1; u += 50) for (let w = v + 25; w < v + CEN_D; w += 50) {
            if (!cellOK(u, w)) return false;
            const x = hz ? u : w, y = hz ? w : u; if (x > C.x0 && x < C.x1 && y > C.y0 && y < C.y1) return false;
          }
          const a = hz ? [u0, v - opt.aisle + 1, u1, v + CEN_D + opt.aisle - 1] : [v - opt.aisle + 1, u0, v + CEN_D + opt.aisle - 1, u1];
          const h = others.filter((o) => { const b = R(o); return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; });
          h.forEach((o) => hits.add(o));
          return !h.length;
        };
        // every line moved by `want`; the column's line rebuilt as two pieces flush to the column
        const tryShift = (want) => {
          const plan = [];
          for (const L of st) {
            const v = Math.round((L.v + want) / 5) * 5;
            const hasC = !(cb <= v || ca >= v + CEN_D);
            if (!hasC) { if (!clear(L.u0, L.u1, v)) return null; plan.push({ L, v, pieces: null }); continue; }
            // pieces next to the column are rebuilt to meet it; a piece running through it is split; the rest just move
            const pieces = [];
            const lo = L.rs.filter((r2) => r2.st < cp && r2.st + r2.runLen > cp - 1500), hi = L.rs.filter((r2) => r2.st + r2.runLen > cq && r2.st < cq + 1500);
            for (const r2 of L.rs) if (!lo.includes(r2) && !hi.includes(r2)) {
              // a piece further along just moves; if it no longer fits it gives up a module or two at an end
              let pc = { st: r2.st, runLen: r2.runLen, mods: r2.mods.slice(), geS: r2.geS, geE: r2.geE }, tries = 0;
              while (!clear(pc.st, pc.st + pc.runLen, v) && tries++ < 4 && pc.mods.length > 2) {
                const trimLo = { ...pc, mods: pc.mods.slice(1), st: pc.st + pc.mods[0], runLen: pc.runLen - pc.mods[0] };
                const trimHi = { ...pc, mods: pc.mods.slice(0, -1), runLen: pc.runLen - pc.mods[pc.mods.length - 1] };
                pc = clear(trimLo.st, trimLo.st + trimLo.runLen, v) ? trimLo : trimHi;
              }
              if (!clear(pc.st, pc.st + pc.runLen, v)) return null;
              pieces.push(pc);
            }
            const build = (a, b, outerLo, ge) => {
              let best = null;
              for (const extra of [0, 50, 100, 150]) { // the outer end may reach a little past where the piece ended
                const mods = fillCenter(b - a + extra - (ge ? GE_D : 0) - POST, opt.maxUnits - (ge ? 1 : 0));
                if (!mods || !mods.length) continue;
                const runLen = mods.reduce((x, y) => x + y, 0) + POST + (ge ? GE_D : 0);
                const s0 = outerLo ? b - runLen : a;
                if (!clear(s0, s0 + runLen, v)) continue;
                if (!best || runLen > best.runLen) best = { st: s0, runLen, mods, geS: outerLo && ge, geE: !outerLo && ge };
              }
              return best;
            };
            const loP = lo.length ? lo.reduce((a2, b2) => (b2.st < a2.st ? b2 : a2)) : null, hiP = hi.length ? hi.reduce((a2, b2) => (b2.st + b2.runLen > a2.st + a2.runLen ? b2 : a2)) : null;
            if (loP) { const bp = build(loP.st, cp - 20, true, loP.geS); if (bp) pieces.push(bp); else return null; }
            if (hiP) { const bp = build(cq + 20, hiP.st + hiP.runLen, false, hiP.geE); if (bp) pieces.push(bp); else return null; }
            if (!pieces.length) return null;
            plan.push({ L, v, pieces });
          }
          return plan;
        };
        // shifts that put the column inside a line (its centre 15~85% across the row), smallest first
        const cands = [];
        for (const L of st) for (const f of [0.75, 0.25, 0.65, 0.35, 0.85, 0.15, 0.5]) cands.push(cc - (L.v + CEN_D * f));
        cands.sort((a, b) => Math.abs(a) - Math.abs(b));
        let plan = null;
        for (const w of cands) {
          if (Math.abs(w) > CEN_D + opt.aisleMax) break;
          // rows in the way move along with the stack (a few rounds)
          for (let round = 0; round < 4 && !plan; round++) {
            hits.clear(); plan = tryShift(w);
            if (plan) break;
            const add = lines.filter((L) => L.hz === hz && !st.includes(L) && !usedL.has(L) && L.rs.some((r2) => hits.has(r2)));
            if (!add.length) break;
            st.push(...add); st.sort((a, b) => a.v - b.v); others = rs.filter((r2) => !st.some((L) => L.rs.includes(r2)));
          }
          if (plan) break;
        }
        if (opt.debug) console.log('snap', Math.round(C.x0), Math.round(C.y0), 'stack', st.length, plan ? 'ok' : 'no fit');
        if (!plan) continue;
        st.forEach((L) => usedL.add(L));
        for (const p2 of plan) {
          if (!p2.pieces) { p2.L.rs.forEach((r2) => { r2.v = p2.v; }); p2.L.v = p2.v; continue; }
          const tpl = p2.L.rs[0];
          for (const r2 of p2.L.rs) { const i = rs.indexOf(r2); if (i >= 0) rs.splice(i, 1); }
          p2.L.rs = p2.pieces.map((pc) => { const n = Object.assign({}, tpl, { v: p2.v, st: pc.st, runLen: pc.runLen, mods: pc.mods, geS: pc.geS, geE: pc.geE, useGE: pc.geS || pc.geE, byColumn: true }); rs.push(n); return n; });
          p2.L.v = p2.v;
        }
        colSnapped++;
      }
    }
    // ---- column-anchored stack (user 12-18): a column standing inside an island gets a row centred on it (the
    // column's middle near the row's middle; the row runs in two pieces flush to the column), and the rows of the
    // stack are spaced again from there — between two such columns at one pitch that fits 곤돌라 사이 (950~1200),
    // and out to the stack's ends at the widest pitch that keeps as many rows. A column pair no pitch fits keeps
    // only one anchor. Taken when the stack keeps at least 97% of its faces ----
    let colAnch = 0, skipped = 0;
    if (bestC && bestC.rs.length && colGrid.cols.length && opt.colAnchor !== false) {
      const rs = bestC.rs, M = relaxOn ? getAlo() : A, allC = colGrid.cols.concat(colGrid.wallCols);
      const PMIN = CEN_D + opt.aisle, PMAX = CEN_D + opt.aisleMax;
      // rows between two column rows: as many as 곤돌라 사이 (min~max) allows; if none fits, the aisle may open up to
      // 1500 there (user 12-18: '안 맞을 경우 1500까지') — returns the number of pitches, or 0
      const PWIDE = CEN_D + Math.max(opt.aisleMax, opt.colAisleMax || 1500);
      let wideUsed = 0; const pitchFor = (D, mark) => { for (const hi of [PMAX, PWIDE]) for (let m = 12; m >= 1; m--) { const p = D / m; if (p >= PMIN - 1 && p <= hi + 1) { if (mark && hi === PWIDE) wideUsed = Math.max(wideUsed, Math.round(p - CEN_D)); return m; } } return 0; };
      const RR = (r2, v) => { const u0 = r2.st, u1 = r2.st + r2.runLen; return r2.hz ? [u0, v, u1, v + CEN_D] : [v, u0, v + CEN_D, u1]; };
      const fcs = (r2) => 2 * r2.mods.length + (r2.geS ? 1 : 0) + (r2.geE ? 1 : 0);
      const okAt = (r2, v, skip) => {
        const b = RR(r2, v), e0 = r2.hz ? [b[0] + g, b[2] - g] : [b[1] + g, b[3] - g];
        for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) {
          if (inAnyCol(x, y)) return false;
          const al = r2.hz ? x : y; if (al < e0[0] || al > e0[1]) continue;
          const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
          const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k])) return false;
        }
        for (const o of rs) {
          if (o === r2 || o.dead || skip.has(o)) continue;
          const q = RR(o, o.v), pad = o.hz === r2.hz ? opt.aisle - 1 : 0;
          const e = r2.hz ? [b[0], b[1] - pad, b[2], b[3] + pad] : [b[0] - pad, b[1], b[2] + pad, b[3]];
          if (e[0] < q[2] - 1 && q[0] < e[2] - 1 && e[1] < q[3] - 1 && q[1] < e[3] - 1) return false;
        }
        for (const c of allC) { // no column half across the lane, none pinching the side (200~900)
          const [p0, p1] = r2.hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1];
          if (p1 < r2.st - 450 || p0 > r2.st + r2.runLen + 450) continue;
          const ov = Math.min(w1, v + CEN_D) - Math.max(w0, v);
          if (ov > 30 && ov < Math.min(CEN_D, w1 - w0) - 30) return false;
          if (p1 > r2.st && p0 < r2.st + r2.runLen) { const dd = Math.max(w0 - (v + CEN_D), v - w1); if (dd > 200 && dd < 900) return false; }
        }
        return true;
      };
      // clear stretches of floor along the template's span at v (something in the way): up to two runs on them,
      // the GE kept where a stretch reaches the template's end
      const stretches = (tpl, v, skip) => {
        const okU = (u) => { for (let w = v + 25; w < v + CEN_D; w += 50) { const x = tpl.hz ? u : w, y = tpl.hz ? w : u; if (inAnyCol(x, y)) return false; const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k])) return false; } return true; };
        const a2 = tpl.st, b2 = tpl.st + tpl.runLen, segsU = []; let c0 = null;
        for (let u = a2 + 25; u < b2; u += 50) { if (okU(u)) { if (c0 == null) c0 = u - 25; } else if (c0 != null) { segsU.push([c0, u - 25]); c0 = null; } }
        if (c0 != null) segsU.push([c0, b2]);
        const out = [];
        for (const [s0, s1] of segsU.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0])).slice(0, 2)) {
          const gS = tpl.geS && s0 <= a2 + 50, gE = tpl.geE && s1 >= b2 - 50;
          for (let cut = 0; cut <= 300; cut += 50) {
            const mods = fillCenter(s1 - s0 - cut - (gS ? GE_D : 0) - (gE ? GE_D : 0) - POST, opt.maxUnits - (gS ? 1 : 0) - (gE ? 1 : 0));
            if (!mods || mods.length < 2) break;
            const runLen = mods.reduce((x, y) => x + y, 0) + POST + (gS ? GE_D : 0) + (gE ? GE_D : 0);
            const stv = gE && !gS ? s1 - runLen : gS ? s0 : s0 + (s1 - s0 - runLen) / 2;
            const q = Object.assign({}, tpl, { v, st: stv, runLen, mods: ordMods(mods, gS, gE), geS: gS, geE: gE, useGE: gS || gE, dead: false, byColumn: false, loneGE: false });
            if (okAt(q, v, new Set([...skip, ...out]))) { out.push(q); break; }
          }
        }
        return out.length ? out : null;
      };
      // a row shape (from a template) placed at v: whole, or in two pieces round a column in its lane, or shortened
      const place = (tpl, v, skip) => {
        const lane = (c) => { const [w0, w1] = tpl.hz ? [c.y0, c.y1] : [c.x0, c.x1]; return Math.min(w1, v + CEN_D) - Math.max(w0, v) > 30; };
        const cs = allC.filter((c) => lane(c) && (tpl.hz ? c.x1 > tpl.st + 300 && c.x0 < tpl.st + tpl.runLen - 300 : c.y1 > tpl.st + 300 && c.y0 < tpl.st + tpl.runLen - 300));
        const mk = (st, runLen, mods, geS, geE) => Object.assign({}, tpl, { v, st, runLen, mods, geS, geE, useGE: geS || geE, dead: false, byColumn: false, loneGE: false });
        const tryShape = (a0, a1, geS, geE, outerLo) => { // longest run in [a0,a1], kept against the column side
          for (let cut = 0; cut <= 300; cut += 50) {
            const mods = fillCenter(a1 - a0 - cut - (geS ? GE_D : 0) - (geE ? GE_D : 0) - POST, opt.maxUnits - (geS ? 1 : 0) - (geE ? 1 : 0));
            if (!mods || mods.length < 2) return null;
            const runLen = mods.reduce((x, y) => x + y, 0) + POST + (geS ? GE_D : 0) + (geE ? GE_D : 0);
            const st = outerLo == null ? a0 + (a1 - a0 - runLen) / 2 : outerLo ? a1 - runLen : a0;
            const q = mk(st, runLen, ordMods(mods, geS, geE), geS, geE);
            if (okAt(q, v, skip)) return q;
          }
          return null;
        };
        if (!cs.length) {
          const q = mk(tpl.st, tpl.runLen, tpl.mods.slice(), tpl.geS, tpl.geE);
          if (okAt(q, v, skip)) return [q];
          for (let n = 1; n <= 2; n++) for (const fromS of [true, false]) { // a module or two off either end
            const mods = tpl.mods.slice(fromS ? n : 0, tpl.mods.length - (fromS ? 0 : n)); if (mods.length < 2) continue;
            const cutL = tpl.mods.slice(0, n).reduce((x, y) => x + y, 0), cutR = tpl.mods.slice(tpl.mods.length - n).reduce((x, y) => x + y, 0);
            const q2 = fromS ? mk(tpl.st + cutL, tpl.runLen - cutL, mods, tpl.geS, tpl.geE) : mk(tpl.st, tpl.runLen - cutR, mods, tpl.geS, tpl.geE);
            if (okAt(q2, v, skip)) return [q2];
          }
          return stretches(tpl, v, skip);
        }
        if (cs.length > 1) return null;
        const c = cs[0], [p0, p1] = tpl.hz ? [c.x0, c.x1] : [c.y0, c.y1];
        const out = [];
        const sub = (a0, a1, geS, geE) => stretches(Object.assign({}, tpl, { st: a0, runLen: a1 - a0, geS, geE }), v, skip);
        let A1 = tryShape(tpl.st, p0 - 20, tpl.geS, false, true); if (!A1) { const z = sub(tpl.st, p0 - 20, tpl.geS, false); A1 = z && z[0]; } if (A1) out.push(A1);
        let B1 = tryShape(p1 + 20, tpl.st + tpl.runLen, false, tpl.geE, false); if (!B1) { const z = sub(p1 + 20, tpl.st + tpl.runLen, false, tpl.geE); B1 = z && z[0]; } if (B1) out.push(B1);
        return out.length ? out : null;
      };
      const used = new Set();
      for (const hz of [true, false]) {
        const L = rs.filter((r2) => !r2.dead && !r2.band && r2.hz === hz && r2.mods.length).sort((a2, b2) => a2.v - b2.v);
        for (const seed of L) {
          if (used.has(seed)) continue;
          const st = [seed]; used.add(seed);
          // pieces of one line belong together only where a column stands in the gap between them (a cut by the
          // column) — a gap that is just a cross aisle separates two islands
          const colGap = (a2, b2) => { const g0 = Math.min(a2.st + a2.runLen, b2.st + b2.runLen), g1 = Math.max(a2.st, b2.st); if (g1 - g0 > 1600) return false;
            return allC.some((c) => { const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1]; return p0 < g1 + 50 && p1 > g0 - 50 && Math.min(w1, a2.v + CEN_D) - Math.max(w0, a2.v) > 30; }); };
          L.filter((o) => !used.has(o) && Math.abs(o.v - seed.v) < 30 && colGap(o, seed)).forEach((o) => { st.push(o); used.add(o); });
          for (;;) {
            // 마지막 줄: 기둥에 끊긴 조각들을 합친 길이로 봐요 (짧은 조각 하나만 보면 다음 줄과 안 겹쳐 묶음이 끊김, 12-29 nc강서)
            const last = (() => { const l0 = st[st.length - 1], pcs = st.filter((r2) => Math.abs(r2.v - l0.v) < 30), a0 = Math.min(...pcs.map((r2) => r2.st)), a1 = Math.max(...pcs.map((r2) => r2.st + r2.runLen)); return Object.assign({}, l0, { st: a0, runLen: a1 - a0 }); })();
            // the next line over: one aisle away — or a wider gap that has a column standing in it (that is the gap
            // this pass is about)
            const colIn = (vA, vB, o) => allC.some((c) => { const [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1], [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1]; return (w0 + w1) / 2 > vA + CEN_D - 100 && (w0 + w1) / 2 < vB + 100 && p1 > Math.max(o.st, last.st) && p0 < Math.min(o.st + o.runLen, last.st + last.runLen); });
            const nx = L.filter((o) => !used.has(o) && o.v > last.v + 30 && o.v - last.v - CEN_D >= opt.aisle - 60 && (o.v - last.v - CEN_D <= opt.aisleMax + 60 || (o.v - last.v - CEN_D <= 2 * PMAX - CEN_D + 60 && colIn(last.v, o.v, o))) &&
              Math.min(o.st + o.runLen, last.st + last.runLen) - Math.max(o.st, last.st) >= 0.5 * Math.min(o.runLen, last.runLen)).sort((a2, b2) => a2.v - b2.v)[0];
            if (!nx) break;
            // pieces of one line (cut by a column) belong to the stack too
            L.filter((o) => !used.has(o) && o !== nx && Math.abs(o.v - nx.v) < 30 && colGap(o, nx)).forEach((o) => { st.push(o); used.add(o); });
            st.push(nx); used.add(nx);
          }
          // 묶음 안에 따로 떨어져 있던 같은 방향 조각(앞 단계에서 끼워 넣은 줄 등)도 이 묶음으로 봐요 (user 12-29 nc강서:
          // 그 조각이 가운데 기둥 자리를 막아 기둥 맞추기를 통째로 건너뛰어 아래 아일랜드 간격이 2,820처럼 벌어짐)
          if (st.length >= 3) {
            const sv0 = Math.min(...st.map((r2) => r2.v)), sv1 = Math.max(...st.map((r2) => r2.v));
            const mdn = (arr) => arr.slice().sort((x, y) => x - y)[arr.length >> 1];
            const su0 = mdn(st.map((r2) => r2.st)), su1 = mdn(st.map((r2) => r2.st + r2.runLen)); // 묶음의 보통 길이 범위
            L.filter((o) => !used.has(o) && o.v > sv0 - 30 && o.v < sv1 + 30 && Math.min(o.st + o.runLen, su1) - Math.max(o.st, su0) >= 0.8 * o.runLen).forEach((o) => { st.push(o); used.add(o); });
          }
          const lines = []; for (const r2 of st) { let l = lines.find((q) => Math.abs(q.v - r2.v) < 30); if (!l) lines.push(l = { v: r2.v, rs: [] }); l.rs.push(r2); }
          lines.sort((a2, b2) => a2.v - b2.v);
          if (lines.length < 3) continue;
          // the island's stretch along the rows: the usual extent of its lines (a short piece doesn't narrow it)
          const med = (arr) => arr.slice().sort((x, y) => x - y)[arr.length >> 1];
          const u0 = med(lines.map((l) => Math.min(...l.rs.map((r2) => r2.st)))), u1 = med(lines.map((l) => Math.max(...l.rs.map((r2) => r2.st + r2.runLen))));
          const v0 = lines[0].v, vN = lines[lines.length - 1].v;
          // columns inside the island: along within the rows' common stretch, across within the stack
          const anc = allC.filter((c) => { const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1]; return p0 > u0 + 600 && p1 < u1 - 600 && (w0 + w1) / 2 > v0 - PMIN / 2 && (w0 + w1) / 2 < vN + CEN_D + PMIN / 2; })
            .map((c) => ((hz ? c.y0 + c.y1 : c.x0 + c.x1) / 2) - CEN_D / 2).sort((a2, b2) => a2 - b2);
          if (!anc.length) continue;
          // already centred? then nothing to do
          if (anc.every((a2) => lines.some((l) => Math.abs(l.v - a2) <= 150))) continue;
          // anchors whose centred row can actually stand there (not on a band, a 주동선 or the like)
          const tplOf = (v) => { const tl = lines.slice().sort((a2, b2) => Math.abs(a2.v - v) - Math.abs(b2.v - v))[0]; const rs0 = tl.rs.slice().sort((a2, b2) => a2.st - b2.st), t0 = rs0[0], tN = rs0[rs0.length - 1];
            const t = Object.assign({}, t0, { runLen: tN.st + tN.runLen - t0.st, geE: tN.geE }); if (rs0.length > 1) { const mods = fillCenter(t.runLen - (t.geS ? GE_D : 0) - (t.geE ? GE_D : 0) - POST, 99); t.mods = mods || t0.mods.concat(tN.mods); } return t; };
          const skip0 = new Set(st);
          const ancOk = anc.filter((a2, i) => i === 0 || Math.abs(a2 - anc[i - 1]) > 30).filter((a2) => { const pc = place(tplOf(a2), Math.round(a2 / 5) * 5, skip0); return pc && pc.reduce((x, q) => x + q.mods.length, 0) >= 2; });
          if (!ancOk.length) continue;
          anc.length = 0; anc.push(...ancOk);
          // anchors that fit together (a whole number of pitches in range between neighbours)
          const keep = [anc[0]];
          for (const a2 of anc.slice(1)) { const D = a2 - keep[keep.length - 1]; if (D < 30) continue; if (pitchFor(D)) keep.push(a2); }
          // how far the stack may reach at each end (its old end rows, plus whatever floor is free beyond them)
          const lo0 = lines[0].rs[0], hi0 = lines[lines.length - 1].rs[0], skip = new Set(st);
          let slackLo = 0; while (slackLo < 3000 && okAt(lo0, v0 - slackLo - 50, skip)) slackLo += 50;
          let slackHi = 0; while (slackHi < 3000 && okAt(hi0, vN + slackHi + 50, skip)) slackHi += 50;
          const vLow = v0 - slackLo, vHigh = vN + slackHi;
          // positions: anchors, between them at D/m, beyond them out to vLow / vHigh at the widest pitch keeping the count
          const vs = [];
          const first = keep[0], last = keep[keep.length - 1];
          { const n = Math.floor((first - vLow) / PMIN + 1e-6); const p = n ? Math.min(PMAX, (first - vLow) / n) : PMIN; for (let i = n; i >= 1; i--) vs.push(first - i * p); }
          for (let i = 0; i < keep.length; i++) {
            vs.push(keep[i]);
            if (i + 1 < keep.length) { const D = keep[i + 1] - keep[i]; const m = pitchFor(D, true) || 1; /* as many rows as the range allows */ for (let j = 1; j < m; j++) vs.push(keep[i] + j * D / m); }
          }
          { const n = Math.floor((vHigh - last) / PMIN + 1e-6); const p = n ? Math.min(PMAX, (vHigh - last) / n) : PMIN; for (let i = 1; i <= n; i++) vs.push(last + i * p); }
          // every column of the island must end up centred in a row — a column left standing in the middle of an
          // aisle is worse than the old layout, so then the stack stays as it was
          const ancAll = allC.filter((c) => { const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1]; return p0 > u0 + 600 && p1 < u1 - 600 && (w0 + w1) / 2 > vs[0] - 100 && (w0 + w1) / 2 < vs[vs.length - 1] + CEN_D + 100; });
          if (!ancAll.every((c) => { const [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1]; return vs.some((v) => Math.abs((w0 + w1) / 2 - (v + CEN_D / 2)) <= Math.max((CEN_D - (w1 - w0)) / 2, 150) + 1); })) { skipped = (skipped || 0) + 1; continue; }
          // shapes: each new line takes the nearest old line's pieces as its template
          const oldF = st.reduce((x, r2) => x + fcs(r2), 0);
          st.forEach((r2) => { r2.dead = true; });
          const added = []; let ok = true;
          for (const v of vs) {
            const tl = lines.slice().sort((a2, b2) => Math.abs(a2.v - v) - Math.abs(b2.v - v))[0];
            // join the template's pieces into one stretch (a column cut is redone at the new place)
            const rs0 = tl.rs.slice().sort((a2, b2) => a2.st - b2.st), t0 = rs0[0], tN = rs0[rs0.length - 1];
            const tpl = Object.assign({}, t0, { st: t0.st, runLen: tN.st + tN.runLen - t0.st, geS: t0.geS, geE: tN.geE });
            if (rs0.length > 1) { const mods = fillCenter(tpl.runLen - (tpl.geS ? GE_D : 0) - (tpl.geE ? GE_D : 0) - POST, 99); tpl.mods = mods || t0.mods.concat(tN.mods); }
            const pcs = place(tpl, Math.round(v / 5) * 5, skip);
            if (!pcs) continue; // that line stays empty
            pcs.forEach((q) => { rs.push(q); added.push(q); skip.add(q); });
          }
          const newF = added.reduce((x, r2) => x + fcs(r2), 0);
          if (!added.length || newF < (opt.colAnchorKeep != null ? opt.colAnchorKeep : 0.75) * oldF) { added.forEach((q) => { q.dead = true; }); st.forEach((r2) => { r2.dead = false; }); continue; }
          added.forEach((q) => used.add(q));
          colAnch += keep.length;
        }
      }
      // 아일랜드 끝에 선 기둥 줄 (user 12-29 스퀘어원 수정 전후): 기둥이 아일랜드 끝(옆 아일랜드와의 가로 통로 쪽)에 줄지어
      // 서 있으면, 그 아일랜드만 따로 기둥 중앙에 줄을 맞추고(줄은 기둥 면에 딱 붙여 시작) 기둥 사이를 곤돌라 사이 범위
      // 안에서 고르게 나눠요. 옆 아일랜드와 줄 위치를 같이 쓰지 않아요. 면 수가 줄지 않을 때만 바꿔요.
      let endAnch = 0;
      if (opt.colEndAnchor !== false) for (const hz of [true, false]) {
        const live = () => rs.filter((r2) => !r2.dead && !r2.band && r2.hz === hz && r2.mods.length);
        const PU = (c) => (hz ? [c.x0, c.x1] : [c.y0, c.y1]), PW = (c) => (hz ? [c.y0, c.y1] : [c.x0, c.x1]);
        const colsE = allC.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1500);
        const clines = [];
        for (const c of colsE) { const [p0, p1] = PU(c); let l = clines.find((q) => Math.min(q.p1, p1) - Math.max(q.p0, p0) > 0.5 * Math.min(q.p1 - q.p0, p1 - p0)); if (!l) clines.push(l = { p0, p1, cs: [] }); l.p0 = Math.min(l.p0, p0); l.p1 = Math.max(l.p1, p1); l.cs.push(c); }
        for (const cl of clines) {
          if (cl.cs.length < 2) continue;
          for (const side of [1, -1]) {
            const R0 = live().filter((r2) => { const a0 = r2.st, a1 = r2.st + r2.runLen; return side > 0 ? a0 >= cl.p0 - 1200 && a0 <= cl.p1 + 300 && a1 > cl.p1 + 1800 : a1 <= cl.p1 + 1200 && a1 >= cl.p0 - 300 && a0 < cl.p0 - 1800; });
            if (R0.length < 3) continue;
            // 이 아일랜드의 보통 범위 안에 있는 짧은 조각도 이 아일랜드 줄이에요
            const mdn0 = (arr) => arr.slice().sort((x, y) => x - y)[arr.length >> 1];
            const far = side > 0 ? mdn0(R0.map((r2) => r2.st + r2.runLen)) : mdn0(R0.map((r2) => r2.st));
            const R = live().filter((r2) => { const a0 = r2.st, a1 = r2.st + r2.runLen; return side > 0 ? a0 >= cl.p0 - 1200 && (a0 <= far - 1800 || a1 <= far + 300 || a0 < far) && a1 > cl.p1 + 600 : a1 <= cl.p1 + 1200 && (a1 >= far + 1800 || a0 >= far - 300 || a1 > far) && a0 < cl.p0 - 600; }).sort((a2, b2) => a2.v - b2.v);
            // 기둥 반대쪽(옆 아일랜드)에서 기둥 줄까지 뻗어 온 줄: 그 아일랜드 보통 끝까지 되돌려요 (기둥 하나에 두 줄이 닿지 않게)
            const O0 = live().filter((r2) => { const a0 = r2.st, a1 = r2.st + r2.runLen; return side > 0 ? a1 >= cl.p0 - 1200 && a1 <= cl.p1 + 300 && a0 < cl.p0 - 1800 : a0 <= cl.p1 + 1200 && a0 >= cl.p0 - 300 && a1 > cl.p1 + 1800; });
            // 옆 아일랜드의 보통 끝: 기둥 줄 쪽으로 3m 안에서 끝나는 그쪽 줄들의 가운데 값
            const OA = live().filter((r2) => { const a0 = r2.st, a1 = r2.st + r2.runLen; return side > 0 ? a1 >= cl.p0 - 3000 && a1 <= cl.p1 + 300 && a0 < cl.p0 - 1800 : a0 <= cl.p1 + 3000 && a0 >= cl.p0 - 300 && a1 > cl.p1 + 1800; });
            const oEnd = O0.length && OA.length ? (side > 0 ? mdn0(OA.map((r2) => r2.st + r2.runLen)) : mdn0(OA.map((r2) => r2.st))) : null;
            // 줄 묶음(줄 사이가 6m 넘게 벌어지면 다른 묶음)
            const groups = []; for (const r2 of R) { const gq = groups[groups.length - 1]; if (gq && r2.v - gq[gq.length - 1].v <= 6000) gq.push(r2); else groups.push([r2]); }
            for (const grp of groups) {
              const lines = []; for (const r2 of grp) { let l = lines.find((q) => Math.abs(q.v - r2.v) < 30); if (!l) lines.push(l = { v: r2.v, rs: [] }); l.rs.push(r2); }
              if (lines.length < 3) continue;
              const v0 = lines[0].v, vN = lines[lines.length - 1].v;
              const anc = cl.cs.map((c) => { const [w0, w1] = PW(c); return (w0 + w1) / 2 - CEN_D / 2; }).filter((a2) => a2 > v0 - 150 && a2 < vN + 150).sort((x, y) => x - y);
              if (!anc.length) continue;
              if (anc.every((a2) => lines.some((l) => Math.abs(l.v - a2) <= 150))) continue; // 이미 맞아 있음
              const keep = [anc[0]]; for (const a2 of anc.slice(1)) { const D = a2 - keep[keep.length - 1]; if (D < 30) continue; if (!pitchFor(D)) { keep.length = 0; break; } keep.push(a2); }
              if (!keep.length) continue;
              const vs = [], first = keep[0], last = keep[keep.length - 1];
              { const n = Math.floor((first - v0) / PMIN + 1e-6); const p = n ? Math.min(PMAX, (first - v0) / n) : PMIN; for (let i = n; i >= 1; i--) vs.push(first - i * p); }
              for (let i = 0; i < keep.length; i++) { vs.push(keep[i]); if (i + 1 < keep.length) { const D = keep[i + 1] - keep[i]; const m = pitchFor(D, true) || 1; for (let j = 1; j < m; j++) vs.push(keep[i] + j * D / m); } }
              { const n = Math.floor((vN - last) / PMIN + 1e-6); const p = n ? Math.min(PMAX, (vN - last) / n) : PMIN; for (let i = 1; i <= n; i++) vs.push(last + i * p); }
              // 아일랜드의 보통 길이(가운데 값)로 줄 모양을 정해요
              const med = (arr) => arr.slice().sort((x, y) => x - y)[arr.length >> 1];
              const uS = med(grp.map((r2) => r2.st)), uE = med(grp.map((r2) => r2.st + r2.runLen));
              const base = grp.find((r2) => r2.geS && r2.geE) || grp[0];
              const geS = !!base.geS, geE = !!base.geE;
              const mods0 = fillCenter(uE - uS - (geS ? GE_D : 0) - (geE ? GE_D : 0) - POST, opt.maxUnits - (geS ? 1 : 0) - (geE ? 1 : 0));
              if (!mods0 || mods0.length < 2) continue;
              const runLen0 = mods0.reduce((x, y) => x + y, 0) + POST + (geS ? GE_D : 0) + (geE ? GE_D : 0);
              const tpl = Object.assign({}, base, { st: uS + (uE - uS - runLen0) / 2, runLen: runLen0, mods: ordMods(mods0, geS, geE), geS, geE, useGE: geS || geE });
              // 옆 아일랜드에서 기둥까지 뻗은 줄은 그 아일랜드 보통 끝(또는 기둥에서 가로 통로만큼)까지 줄여 둬요
              const gv0 = v0 - PMAX, gv1 = vN + CEN_D + PMAX, opSave = [];
              const lim = oEnd == null ? null : side > 0 ? Math.min(oEnd, cl.p0 - opt.cross) : Math.max(oEnd, cl.p1 + opt.cross);
              if (lim != null) for (const o of O0) {
                if (o.dead || o.v + CEN_D < gv0 || o.v > gv1) continue;
                const save = { o, st: o.st, runLen: o.runLen, mods: o.mods.slice() };
                let cut = false;
                while (o.mods.length > 2 && (side > 0 ? o.st + o.runLen > lim + 1 : o.st < lim - 1)) { const m = side > 0 ? o.mods.pop() : o.mods.shift(); if (side < 0) o.st += m; o.runLen -= m; cut = true; }
                if (cut) opSave.push(save);
              }
              const opF0 = opSave.reduce((x, s) => x + 2 * s.mods.length, 0), opF1 = opSave.reduce((x, s) => x + 2 * s.o.mods.length, 0);
              const restoreOp = () => opSave.forEach((s) => Object.assign(s.o, { st: s.st, runLen: s.runLen, mods: s.mods }));
              const oldF = grp.reduce((x, r2) => x + fcs(r2), 0) + opF0;
              const grpGap = (() => { const uLo0 = side > 0 ? cl.p1 : far, uHi0 = side > 0 ? far : cl.p0; const vv = [...new Set(rs.filter((r2) => !r2.dead && r2.hz === hz && Math.min(r2.st + r2.runLen, uHi0) - Math.max(r2.st, uLo0) > 900).map((r2) => Math.round(r2.v)))].filter((v) => v >= v0 - 30 && v <= vN + 30).sort((x, y) => x - y); let m = 0; for (let i = 1; i < vv.length; i++) m = Math.max(m, vv[i] - vv[i - 1] - CEN_D); return m; })();
              grp.forEach((r2) => { r2.dead = true; });
              const skip = new Set(grp), added = [];
              for (const v of vs) { const pcs = place(tpl, Math.round(v / 5) * 5, skip); if (!pcs) continue; pcs.forEach((q) => { rs.push(q); added.push(q); skip.add(q); }); }
              // 놓은 줄을 양 끝으로 빈 만큼 늘려요 (user 12-30 스퀘어원: 가운데 값 길이로만 놓아 벽 쪽 2,263·주동선 쪽 3,218이 남던 문제)
              // 한 줄 최대 칸수·통로·벽 간격·주동선·기둥 규칙은 그대로 지켜요(okAt)
              {
                const widths = WIDE9 ? [900] : [900, 700, 600];
                const nUq = (q) => q.mods.length + (q.geS ? 1 : 0) + (q.geE ? 1 : 0);
                const others = new Set(skip); // 이 묶음의 새 줄끼리도 서로 통로를 지켜요
                for (const q of added) {
                  others.delete(q);
                  for (const atStart of [side < 0 ? false : true, side < 0 ? true : false]) {
                    for (const w of widths) {
                      for (let guard = 0; guard < 8 && nUq(q) < opt.maxUnits; guard++) {
                        const save = { st: q.st, runLen: q.runLen, mods: q.mods.slice() };
                        if (atStart) { q.mods.unshift(w); q.st -= w; } else q.mods.push(w);
                        q.runLen += w;
                        const exc = new Set([...grp, q]);
                        // 끝 쪽 통로도 지켜요: 같은 줄 선(겹치는 폭) 위의 다른 줄과는 줄 끊는 통로, 직각 줄과는 곤돌라 사이
                        const qa = RR(q, q.v);
                        const okR = okAt(q, q.v, exc) && !rs.some((o) => {
                          if (o === q || o.dead || exc.has(o)) return false;
                          const b2 = RR(o, o.v);
                          const gx = Math.max(b2[0] - qa[2], qa[0] - b2[2]), gy = Math.max(b2[1] - qa[3], qa[1] - b2[3]);
                          if (o.hz === q.hz) { const across = q.hz ? gy : gx, along = q.hz ? gx : gy; return across < 0 && along < opt.cross - 1; }
                          return Math.max(gx, gy) < opt.aisle - 1;
                        });
                        if (!okR) { Object.assign(q, save); break; }
                      }
                    }
                  }
                  // 주동선 쪽으로 붙이기: 줄 끝에서 1.5m 안에 주동선이 있으면 그만큼 밀어 엔드가 주동선에 닿게 해요
                  for (const dir of [1, -1]) {
                    const endU = dir > 0 ? q.st + q.runLen : q.st, mid = q.v + CEN_D / 2;
                    let gap = null;
                    for (let dd = g / 2; dd <= 1500; dd += g / 2) { const u = endU + dir * dd, P = q.hz ? { x: u, y: mid } : { x: mid, y: u }; const i = G.ix(P.x), j = G.iy(P.y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) break; if (Kill[j * G.W + i]) { gap = dd - g / 2; break; } }
                    if (gap == null || gap < 50) continue;
                    for (let sh = Math.floor(gap / 50) * 50; sh >= 50; sh -= 50) {
                      const st0 = q.st; q.st += dir * sh;
                      const qa = RR(q, q.v), exc = new Set([...grp, q]);
                      const ok2 = okAt(q, q.v, exc) && !rs.some((o) => { if (o === q || o.dead || exc.has(o)) return false; const b2 = RR(o, o.v); const gx = Math.max(b2[0] - qa[2], qa[0] - b2[2]), gy = Math.max(b2[1] - qa[3], qa[1] - b2[3]); if (o.hz === q.hz) { const across = q.hz ? gy : gx, along = q.hz ? gx : gy; return across < 0 && along < opt.cross - 1; } return Math.max(gx, gy) < opt.aisle - 1; });
                      if (ok2) break; q.st = st0;
                    }
                    break;
                  }
                  q.mods = ordMods(q.mods, q.geS, q.geE);
                  others.add(q);
                }
              }
              const newF = added.reduce((x, r2) => x + fcs(r2), 0) + opF1;
              const allCentred = keep.every((a2) => added.some((q) => Math.abs(q.v - Math.round(a2 / 5) * 5) <= 5));
              // 모든 줄 자리가 채워질 때만(빈 줄이 생겨 넓은 간격이 남지 않게) — 기둥 사이를 곤돌라 사이 범위로 고르게 나누면
              // 줄 수가 조금 줄 수 있어서 면 수는 원래의 70% 이상이면 받아요
              // 줄 사이 가장 넓은 간격: 이 아일랜드 범위에 걸친 같은 방향 줄(남아 있는 다른 줄 포함)로 재요
              const uLo = side > 0 ? cl.p1 : far, uHi = side > 0 ? far : cl.p0;
              const gapMax = (rows) => { const vv = [...new Set(rows.filter((r2) => !r2.dead && r2.hz === hz && Math.min(r2.st + r2.runLen, uHi) - Math.max(r2.st, uLo) > 900).map((r2) => Math.round(r2.v)))].filter((v) => v >= v0 - 30 && v <= vN + 30).sort((x, y) => x - y); let m = 0; for (let i = 1; i < vv.length; i++) m = Math.max(m, vv[i] - vv[i - 1] - CEN_D); return m; };
              const WIDE = opt.aisleMax + 300, newGap = gapMax(rs);
              // 바꾸는 건 원래 배치에 넓은 빈 간격이 있었을 때만(기둥 때문에 줄이 빠져 벌어진 곳), 새 배치엔 그런 간격이 없어야 해요
              // 원래 줄 중 기둥에 반쯤 걸치거나 기둥과 200~900 사이인 줄(뒤에서 빠지거나 잘려 넓은 빈 간격이 생겨요)
              const oldBad = grp.filter((r2) => cl.cs.some((c) => { const [w0, w1] = PW(c), [p0, p1] = PU(c); const ov = Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v); if (p1 < r2.st - 900 || p0 > r2.st + r2.runLen + 900) return false; if (ov > 30 && ov < Math.min(CEN_D, w1 - w0) - 30) return true; const dd = ov > 0 ? Math.max(p0 - (r2.st + r2.runLen), r2.st - p1) : Math.hypot(Math.max(0, w0 - (r2.v + CEN_D), r2.v - w1), Math.max(0, p0 - (r2.st + r2.runLen), r2.st - p1)); return dd > 200 && dd < 900; })).length;
              // (12-30 사용자 선택 B) 면 수가 줄어도 기둥 간격으로 고르게 나눠요. 다만 줄 자리가 빈 곳이 생기면(소화전 앞 등
              // 세울 수 없는 기둥 줄 제외) 원래대로 둬요
              const missing = vs.filter((v) => !added.some((q) => Math.abs(q.v - Math.round(v / 5) * 5) <= 5));
              const missOk = missing.every((v) => keep.some((a2) => Math.abs(a2 - v) < 5));
              if (!added.length || !missOk) { added.forEach((q) => { q.dead = true; }); grp.forEach((r2) => { r2.dead = false; }); restoreOp(); continue; }
              endAnch += keep.length;
            }
          }
        }
      }
      // (12-30 사용자 선택 B) 기둥에 맞추느라 곤돌라 사이를 최대값보다 넓힌 곳이 있으면 그렇게 안내해요(처음 단계의 "안 맞췄어요" 안내는 지워요)
      if ((colAnch || endAnch) && wideUsed > opt.aisleMax + 1) {
        for (let k = notes.length - 1; k >= 0; k--) if (/간격으로 서 있지만, 줄을 기둥에 맞추려면/.test(notes[k])) notes.splice(k, 1);
        notes.push(`기둥에 맞추느라 곤돌라 사이를 ${wideUsed}까지 넓힌 곳이 있어요(곤돌라 사이 최대 ${opt.aisleMax}). 기둥에 맞출 때만 ${Math.max(opt.aisleMax, opt.colAisleMax || 1500)}까지 넓혀요.`);
      }
      if (endAnch) notes.push(`아일랜드 끝에 줄지어 선 기둥 ${endAnch}곳은 그 아일랜드만 따로 기둥 중앙에 줄을 맞추고(기둥 면에 딱 붙여 시작) 기둥 사이 간격을 고르게 나눴어요.`);
      bestC.rs = rs.filter((r2) => !r2.dead);
      if (skipped && !colAnch) { const bay = colGrid.x.bay || colGrid.y.bay; notes.push(`아일랜드 가운데 선 기둥에 곤돌라 줄 중앙을 맞추려 했지만, 기둥 간격(${bay ? (bay / 1000).toFixed(1) + 'm' : ''})으로는 곤돌라 사이 ${opt.aisle}~${opt.aisleMax} 안에서 모든 기둥을 줄 가운데 둘 수 없어 그대로 두었어요. 곤돌라 사이 범위를 넓히면(최대값↑ 또는 최소값↓) 기둥 기준으로 맞춰요.`); }
      if (colAnch) notes.push(`아일랜드 가운데 선 기둥 ${colAnch}곳은 기둥 중앙에 곤돌라 줄 중앙을 맞추고(줄은 기둥 앞뒤로 딱 붙여 둘로), 거기서부터 줄 간격을 ${opt.aisle}~${opt.aisleMax} 안에서 다시 맞췄어요${wideUsed ? `(기둥 사이가 안 맞는 곳은 곤돌라 사이를 ${wideUsed}까지 넓힘)` : ""}.`);
    }
    // ---- 벽(벽면 곤돌라·벽·창)을 마주보는 줄 끝에는 엔드를 두지 않아요 (user 12-31 하나로마트): 기둥 맞춤으로 줄을 다시
    // 세울 때 본보기 줄의 엔드가 그대로 복사돼, 처음엔 엔드가 없던 벽 쪽 끝에도 엔드가 생겼음. 엔드 자리는 칸으로 채워요 ----
    if (bestC && bestC.rs.length && opt.ge !== false && opt.wallEndNoGE !== false) {
      const rs = bestC.rs, lim = opt.perim + 1000; let fixed = 0;
      const faceWall = (r2, atEnd) => {
        if (spineAhead(r2, atEnd, lim)) return false; // 주동선이 지나가면 벽을 마주보는 게 아니에요
        const e = atEnd ? r2.st + r2.runLen : r2.st, dir = atEnd ? 1 : -1;
        for (let d = 25; d <= lim; d += 25) {
          let wall = false, busy = false;
          for (let w = r2.v + 100; w <= r2.v + CEN_D - 100; w += 100) {
            const u = e + dir * d, x = r2.hz ? u : w, y = r2.hz ? w : u, i = G.ix(x), j = G.iy(y);
            if (i < 0 || j < 0 || i >= G.W || j >= G.H) { wall = true; break; }
            const k = j * G.W + i; if (!S[k] || O[k] || wallCell[k]) wall = true; else if (occ[k] === 1) busy = true;
          }
          if (wall) return true;
          if (busy) return false;
          // 같은 선 위 다른 줄이 먼저 나오면 벽을 마주보는 게 아니에요
          const u = e + dir * d; if (rs.some((o) => o !== r2 && !o.dead && o.hz === r2.hz && Math.abs(o.v - r2.v) < CEN_D && u > o.st && u < o.st + o.runLen)) return false;
        }
        return false;
      };
      for (const r2 of rs) {
        if (r2.dead || r2.band || r2.loneGE || !r2.mods || !r2.mods.length) continue;
        for (const atEnd of [true, false]) {
          if (!(atEnd ? r2.geE : r2.geS) || !faceWall(r2, atEnd)) continue;
          const keepS = atEnd ? r2.geS : false, keepE = atEnd ? false : r2.geE;
          const mods = fillCenter(r2.runLen - POST - (keepS ? GE_D : 0) - (keepE ? GE_D : 0), opt.maxUnits - (keepS ? 1 : 0) - (keepE ? 1 : 0));
          if (!mods || !mods.length) continue;
          const L = mods.reduce((x, y) => x + y, 0) + POST + (keepS ? GE_D : 0) + (keepE ? GE_D : 0);
          if (!atEnd) r2.st += r2.runLen - L; // 반대쪽(엔드가 남는 쪽) 끝 자리는 그대로
          r2.runLen = L; r2.geS = keepS; r2.geE = keepE; r2.useGE = keepS || keepE; r2.mods = ordMods(mods, keepS, keepE); fixed++;
        }
      }
      if (fixed) notes.push(`벽면 곤돌라·벽을 마주보는 줄 끝 ${fixed}곳은 엔드를 뺐어요(그 자리에 칸이 들어가면 채움).`);
    }
    // ---- a row cut by a column: both pieces run flush up to the column (module widths picked to meet it) ----
    let colFlushed = 0;
    if (bestC && opt.colSnap !== false && bestC.rs.length && colGrid.cols.length) {
      const M = relaxOn ? getAlo() : A;
      const rs = bestC.rs;
      const R = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      for (const C of colGrid.cols) {
        if (Math.max(C.x1 - C.x0, C.y1 - C.y0) > 1200) continue;
        for (const hz of [true, false]) {
          const [cp, cq] = hz ? [C.x0, C.x1] : [C.y0, C.y1], [ca, cb] = hz ? [C.y0, C.y1] : [C.x0, C.x1];
          // a column just beside a row (within 200) that still cut it: the row goes straight past it, in one piece
          {
            const beside = (r2) => r2.hz === hz && !r2.band && !(cb > r2.v + 60 && ca < r2.v + CEN_D - 60) && Math.max(0, r2.v - cb, ca - (r2.v + CEN_D)) <= 200;
            const lo2 = rs.find((r2) => beside(r2) && r2.st + r2.runLen <= cq && r2.st + r2.runLen >= cp - 900);
            const hi2 = lo2 && rs.find((r2) => r2 !== lo2 && beside(r2) && Math.abs(r2.v - lo2.v) < 30 && r2.st >= cp && r2.st <= cq + 900);
            if (lo2 && hi2) {
              const v = lo2.v, a0 = lo2.st, b0 = hi2.st + hi2.runLen, geS = lo2.geS, geE = hi2.geE;
              const mods = fillCenter(b0 - a0 - (geS ? GE_D : 0) - (geE ? GE_D : 0) - POST, opt.maxUnits - (geS ? 1 : 0) - (geE ? 1 : 0));
              const others = rs.filter((o) => o !== lo2 && o !== hi2);
              let ok = !!mods;
              const runLen = ok ? mods.reduce((x, y) => x + y, 0) + POST + (geS ? GE_D : 0) + (geE ? GE_D : 0) : 0;
              const s0 = a0 + (b0 - a0 - runLen) / 2;
              if (ok) for (let u = s0 + 25; u < s0 + runLen && ok; u += 50) for (let w = v + 25; w < v + CEN_D && ok; w += 50) {
                const x = hz ? u : w, y = hz ? w : u, i = G.ix(x), j = G.iy(y);
                if (i < 0 || j < 0 || i >= G.W || j >= G.H) { ok = false; break; }
                const k = j * G.W + i; if (!(M[k] || colM[k])) ok = false;
                if (x > C.x0 && x < C.x1 && y > C.y0 && y < C.y1) ok = false;
              }
              if (ok) {
                const r = hz ? [s0, v - opt.aisle + 1, s0 + runLen, v + CEN_D + opt.aisle - 1] : [v - opt.aisle + 1, s0, v + CEN_D + opt.aisle - 1, s0 + runLen];
                ok = !others.some((o) => { const q = R(o); return r[0] < q[2] && q[0] < r[2] && r[1] < q[3] && q[1] < r[3]; });
              }
              if (ok) {
                Object.assign(lo2, { st: s0, runLen, mods, geS, geE, useGE: geS || geE, byColumn: true });
                rs.splice(rs.indexOf(hi2), 1); colFlushed++; continue;
              }
            }
          }
          const inLine = (r2) => r2.hz === hz && !r2.band && cb > r2.v + 60 && ca < r2.v + CEN_D - 60;
          const lo = rs.find((r2) => inLine(r2) && r2.st + r2.runLen <= cp + 10 && r2.st + r2.runLen >= cp - 1500);
          const hi = rs.find((r2) => inLine(r2) && r2.st >= cq - 10 && r2.st <= cq + 1500 && (!lo || Math.abs(r2.v - lo.v) < 30));
          const maxLen = 2 * GE_D + (opt.maxUnits - 2) * 900 + POST;
          if (!lo && !hi) continue;
          for (const [pc, outerLo] of [[lo, true], [hi, false]]) {
            if (!pc) continue;
            const gap = outerLo ? cp - (pc.st + pc.runLen) : pc.st - cq;
            if (gap <= 40) continue;
            const v = pc.v, ge = outerLo ? pc.geS : pc.geE;
            const a = outerLo ? pc.st : cq + 20, b = outerLo ? cp - 20 : pc.st + pc.runLen;
            const others = rs.filter((o) => o !== pc);
            const clear = (u0, u1) => {
              for (let u = u0 + 25; u < u1; u += 50) for (let w = v + 25; w < v + CEN_D; w += 50) {
                const x = hz ? u : w, y = hz ? w : u, i = G.ix(x), j = G.iy(y);
                if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
                const k = j * G.W + i; if (!(M[k] || colM[k])) return false;
                if (inAnyCol(x, y)) return false;
              }
              const r = hz ? [u0, v - opt.aisle + 1, u1, v + CEN_D + opt.aisle - 1] : [v - opt.aisle + 1, u0, v + CEN_D + opt.aisle - 1, u1];
              return !others.some((o) => { const q = R(o); return r[0] < q[2] && q[0] < r[2] && r[1] < q[3] && q[1] < r[3]; });
            };
            let best = null;
            for (const extra of [0, 50, 100, 150]) { // the outer end may move out a little
              const mods = fillCenter(b - a + extra - (ge ? GE_D : 0) - POST, opt.maxUnits - (ge ? 1 : 0));
              if (!mods || mods.length < pc.mods.length) continue;
              const runLen = mods.reduce((x, y) => x + y, 0) + POST + (ge ? GE_D : 0);
              const s0 = outerLo ? b - runLen : a;
              if (Math.abs((outerLo ? s0 + runLen : s0) - (outerLo ? cp : cq)) > 40) continue; // must meet the column
              if (!clear(s0, s0 + runLen)) continue;
              // piece + column + the piece on the other side stay within one run's length
              const other = outerLo ? hi : lo;
              if (other && runLen + (cq - cp) + 40 + other.runLen > maxLen) continue;
              if (opt.colChain === true && other && mods.length + (ge ? 1 : 0) + nU(other) > opt.maxUnits) continue; // (old 12-17 rule; 12-18: a column never joins two pieces, so each side counts alone)
              if (!best || runLen > best.runLen) best = { st: s0, runLen, mods };
            }
            if (!best) continue;
            Object.assign(pc, { st: best.st, runLen: best.runLen, mods: best.mods, byColumn: true });
            if (outerLo) pc.geE = false; else pc.geS = false; // flush against the column: no GE on that end (runLen has none)
            colFlushed++;
          }
        }
      }
    }
    // ---- a column between gondolas: the pieces on both sides of it are one run, and together they keep 한 줄
    // 최대 칸수 (user: '기둥을 기준으로 양쪽 곤도라는 한 덩어리') — the longer side gives up modules at its outer end ----
    // 꺼 둠 (user 12-18: 기둥을 사이에 두고 두 덩어리가 이어지는 경우는 없다 — one side is taken off the column later)
    if (opt.colChain === true && bestC && bestC.rs.length && colGrid.cols.length) {
      const rs = bestC.rs, cols = colGrid.cols.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1500);
      const lines = new Map();
      for (const r2 of rs) { if (r2.band) continue; const k = (r2.hz ? "h" : "v") + Math.round(r2.v / 50); if (!lines.has(k)) lines.set(k, []); lines.get(k).push(r2); }
      let capped = 0;
      for (const L of lines.values()) {
        L.sort((a2, b2) => a2.st - b2.st);
        // chains: pieces whose gap holds a column (the column touches both, within 250)
        const chains = []; let cur = [L[0]];
        for (let i = 1; i < L.length; i++) {
          const a2 = L[i - 1], b2 = L[i], hz = a2.hz, g0 = a2.st + a2.runLen, g1 = b2.st;
          const col = cols.find((c) => { const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1]; return Math.min(w1, a2.v + CEN_D) - Math.max(w0, a2.v) > 100 && p0 - g0 <= 250 && g1 - p1 <= 250 && p0 >= g0 - 50 && p1 <= g1 + 50; });
          if (col) cur.push(b2); else { chains.push(cur); cur = [b2]; }
        }
        chains.push(cur);
        for (const ch of chains) {
          if (ch.length < 2) continue;
          let guard = 0;
          while (ch.reduce((a2, r2) => a2 + nU(r2), 0) > opt.maxUnits && guard++ < 40) {
            const first = ch[0], last = ch[ch.length - 1];
            const pc = first.mods.length >= last.mods.length ? first : last, fromStart = pc === first;
            if (pc.mods.length <= 1) { pc.dead = true; ch.splice(ch.indexOf(pc), 1); if (ch.length < 2) break; continue; }
            const m = fromStart ? pc.mods.shift() : pc.mods.pop(); if (fromStart) pc.st += m; pc.runLen -= m;
          }
          if (guard) capped++;
        }
      }
      if (capped) { bestC.rs = rs.filter((r2) => !r2.dead); notes.push(`기둥을 사이에 둔 곤돌라 ${capped}곳은 양쪽을 한 줄로 보고 한 줄 최대 칸수(${opt.maxUnits})에 맞춰 바깥 끝을 줄였어요.`); }
    }
    // ---- a column standing in the cross aisle between two islands: the pieces must not reach the column from both
    // sides and close that aisle (user 12-18: '기둥을 사이에 두고 양쪽으로 아일랜드 덩어리 두 개가 붙어서 동선을 막는 것
    // 안 된다'). When the rows next to this line have their gap (cross aisle) where the column is, the pieces stop at
    // those rows' ends, with their GE, like the rest of the island ----
    if (bestC && bestC.rs.length && colGrid.cols.length) {
      const rs = bestC.rs, cols = colGrid.cols.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1400);
      const end = (r2) => r2.st + r2.runLen;
      let opened = 0;
      for (const c of cols) for (const hz of [true, false]) {
        const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1];
        const live = rs.filter((r2) => !r2.dead && r2.hz === hz && !r2.band);
        const inLane = live.filter((r2) => Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v) > 50);
        const lo = inLane.find((r2) => end(r2) <= p0 + 50 && p0 - end(r2) <= 300);
        const hi = inLane.find((r2) => r2.st >= p1 - 50 && r2.st - p1 <= 300);
        if (!lo || !hi || Math.abs(lo.v - hi.v) > 30) continue; // only a run broken by the column on one line
        // neighbouring lines of the same island (one row pitch away): do they leave a gap across the column?
        const pitch = CEN_D + opt.aisleMax + 50;
        let g0 = -Infinity, g1 = Infinity, seen = 0;
        for (const side of [-1, 1]) {
          const nb = live.filter((r2) => r2 !== lo && r2 !== hi && Math.sign(r2.v - lo.v) === side && Math.abs(r2.v - lo.v) <= pitch + CEN_D);
          if (!nb.length) continue;
          // the next row over on this side: the islands on either side of the aisle may sit a little off one line
          const vNear = nb.reduce((m, r2) => (Math.abs(r2.v - lo.v) < Math.abs(m - lo.v) ? r2.v : m), nb[0].v);
          const line = nb.filter((r2) => Math.abs(r2.v - vNear) < 400);
          const L = line.filter((r2) => end(r2) <= p1 && end(r2) > lo.st), H = line.filter((r2) => r2.st >= p0 && r2.st < end(hi));
          if (line.some((r2) => r2.st < p1 && end(r2) > p0)) continue; // that line runs past the column: no aisle there
          if (!L.length || !H.length) continue;
          g0 = Math.max(g0, Math.min(...L.map(end).filter((x) => x <= p1).concat([Infinity])) === Infinity ? g0 : Math.max(...L.map(end)));
          g1 = Math.min(g1, Math.min(...H.map((r2) => r2.st)));
          seen++;
        }
        if (!seen || !isFinite(g0) || !isFinite(g1) || g1 - g0 < opt.cross - 50) continue;
        // pull both pieces back to the island's end lines; a GE goes back on the freed end when it fits
        const trimEnd = (r2, lim) => { let guard = 0; while (end(r2) > lim + 1 && guard++ < 12) { if (r2.mods.length <= 1) { r2.dead = true; return; } r2.runLen -= r2.mods.pop(); }
          if (!r2.dead && opt.ge !== false && !r2.geE && end(r2) + GE_D <= lim + 1) { r2.geE = true; r2.runLen += GE_D; } };
        const trimSt = (r2, lim) => { let guard = 0; while (r2.st < lim - 1 && guard++ < 12) { if (r2.mods.length <= 1) { r2.dead = true; return; } const m = r2.mods.shift(); r2.st += m; r2.runLen -= m; }
          if (!r2.dead && opt.ge !== false && !r2.geS && r2.st - GE_D >= lim - 1) { r2.geS = true; r2.st -= GE_D; r2.runLen += GE_D; } };
        // one side only goes back (the one sticking out further past its rows); the other stays against the column.
        // A piece left with fewer than 2 modules is taken out rather than left as a stub
        const outLo = end(lo) - g0, outHi = g1 - hi.st;
        if (outLo >= outHi && outLo > 1) { lo.byColumn = false; trimEnd(lo, g0); if (!lo.dead && lo.mods.length < 2) lo.dead = true; }
        else if (outHi > 1) { hi.byColumn = false; trimSt(hi, g1); if (!hi.dead && hi.mods.length < 2) hi.dead = true; }
        opened++;
      }
      if (opened) { bestC.rs = rs.filter((r2) => !r2.dead); notes.push(`아일랜드 사이 가로 통로에 선 기둥 ${opened}곳은 양쪽 줄이 기둥까지 붙어 통로를 막지 않게, 옆 줄 끝에 맞춰 줄였어요.`); }
    }
    // ---- a column is met by one line only: two runs on different lines touching the same column from opposite
    // sides look chained through it (user: '두 개의 곤도라 덩어리가 기둥을 기준으로 이어져 있는 이상한 형태').
    // The run whose lane holds less of the column (or the shorter) steps back to 900 from it ----
    if (bestC && bestC.rs.length && colGrid.cols.length) {
      const rs = bestC.rs; let parted = 0;
      for (const c of colGrid.cols) {
        if (Math.max(c.x1 - c.x0, c.y1 - c.y0) > 1200) continue;
        for (const hz of [true, false]) {
          const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1];
          const lane = (r2) => Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v);
          const live = rs.filter((r2) => !r2.dead && r2.hz === hz && lane(r2) > 50);
          const lo = live.filter((r2) => r2.st + r2.runLen <= p0 + 50 && p0 - (r2.st + r2.runLen) <= 200);
          const hi = live.filter((r2) => r2.st >= p1 - 50 && r2.st - p1 <= 200);
          // runs passing along the column's side (any direction) within 200
          const side = rs.filter((r2) => !r2.dead && Math.min(r2.st + r2.runLen, r2.hz ? c.x1 : c.y1) - Math.max(r2.st, r2.hz ? c.x0 : c.y0) > 0 && (() => { const [q0, q1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1]; const gp = Math.max(q0 - (r2.v + CEN_D), r2.v - q1); return gp >= -1 && gp <= 200; })());
          const pairs = [];
          for (const a2 of lo) for (const b2 of hi) pairs.push([a2, b2]);
          for (const e of lo.concat(hi)) for (const o of side) if (o !== e && !(o.hz === e.hz && Math.abs(o.v - e.v) < 30)) pairs.push([e, o, true]);
          for (const [a2, b2, lat] of pairs) {
            if (a2.dead || b2.dead || (!lat && Math.abs(a2.v - b2.v) < 30)) continue;
            // the run meeting the column with its end steps back; of two such, the one holding less of the column
            const loser = lat ? a2 : lane(a2) !== lane(b2) ? (lane(a2) < lane(b2) ? a2 : b2) : (a2.runLen < b2.runLen ? a2 : b2);
            const atEnd = lo.includes(loser);
            let guard = 0;
            while (guard++ < 12 && (atEnd ? p0 - (loser.st + loser.runLen) : loser.st - p1) < 900) {
              if (loser.mods.length <= 2) { loser.dead = true; break; }
              const m = atEnd ? loser.mods.pop() : loser.mods.shift(); if (!atEnd) loser.st += m; loser.runLen -= m;
            }
            parted++;
          }
        }
      }
      if (parted) { bestC.rs = rs.filter((r2) => !r2.dead); notes.push(`기둥 하나에 서로 다른 줄의 곤돌라가 양쪽에서 닿던 ${parted}곳은, 한 줄만 기둥에 붙이고 다른 줄은 900 띄웠어요.`); }
    }
    // ---- a column near a run: either the run's end sits right against it (in the run's lane), or it keeps 900
    // clear; and a column standing in the aisle between two runs must leave one side at least a 곤돌라 사이 wide
    // (user: '엔드가 기둥에 딱 붙지 않는 이상 이런 배치는 쓰지 않고, 기둥이 곤도라 사이에서 동선을 막으면 안돼') ----
    if (bestC && bestC.rs.length && colGrid.cols.length && opt.colRules !== false) {
      const rs = bestC.rs; let ends = 0, aisles = 0;
      const cutBack = (r2, atEnd, face) => { // modules off that end until it is 900 from the column face
        let guard = 0;
        while (guard++ < 14 && (atEnd ? face - (r2.st + r2.runLen) : r2.st - face) < 900) {
          if (r2.mods.length <= 2) { r2.dead = true; return; }
          const m = atEnd ? r2.mods.pop() : r2.mods.shift(); if (!atEnd) r2.st += m; r2.runLen -= m;
        }
      };
      for (const c of colGrid.cols) {
        if (Math.max(c.x1 - c.x0, c.y1 - c.y0) > 1200) continue;
        for (const hz of [true, false]) {
          const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1];
          const lane = (r2) => Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v);
          for (const r2 of rs) {
            if (r2.dead || r2.hz !== hz || lane(r2) <= 50) continue;
            const e = r2.st + r2.runLen, gLo = p0 - e, gHi = r2.st - p1; // the run ends before / starts after the column
            const flush = lane(r2) >= 0.5 * (w1 - w0);
            // an end a little short of the column (in its lane) is stretched to meet it (module widths change)
            const stretch = (atEnd, gap) => {
              if (!flush || gap > 300) return false;
              const ge = (r2.geS ? GE_D : 0) + (r2.geE ? GE_D : 0), target = r2.runLen + gap - 20;
              for (const t2 of [target, target - 25, target - 50]) {
                const mods = fillCenter(t2 - ge - POST, opt.maxUnits - (r2.geS ? 1 : 0) - (r2.geE ? 1 : 0)); if (!mods) continue;
                const L2 = mods.reduce((x, y) => x + y, 0) + ge + POST; if (L2 > target + 1 || L2 < r2.runLen) continue;
                if (!atEnd) r2.st = r2.st + r2.runLen - L2; r2.mods = mods; r2.runLen = L2; r2.byColumn = true; return true;
              }
              return false;
            };
            if (gLo >= -1 && gLo < 900 && !(flush && gLo <= 100)) { if (!stretch(true, gLo)) cutBack(r2, true, p0); ends++; }
            else if (gHi >= -1 && gHi < 900 && !(flush && gHi <= 100)) { if (!stretch(false, gHi)) cutBack(r2, false, p1); ends++; }
          }
          // the column in the aisle between two runs passing beside it
          const along = (r2) => Math.min(r2.st + r2.runLen, p1) - Math.max(r2.st, p0) > 0;
          const below = rs.filter((r2) => !r2.dead && r2.hz === hz && along(r2) && r2.v + CEN_D <= w0 + 1 && w0 - (r2.v + CEN_D) < opt.aisle + 1);
          const above = rs.filter((r2) => !r2.dead && r2.hz === hz && along(r2) && r2.v >= w1 - 1 && r2.v - w1 < opt.aisle + 1);
          for (const a2 of below) for (const b2 of above) {
            if (a2.dead || b2.dead) continue;
            const ga = w0 - (a2.v + CEN_D), gb = b2.v - w1;
            if (Math.max(ga, gb) >= opt.aisle) continue;
            // the run that loses fewer modules steps back from the column (along) to open the aisle around it
            const cost = (r2) => { const toEnd = Math.min(r2.st + r2.runLen - p0, p1 - r2.st); return toEnd; };
            const r2 = cost(a2) <= cost(b2) ? a2 : b2, atEnd = (r2.st + r2.runLen / 2) < (p0 + p1) / 2;
            // the column stands beside the middle of the run: the run is split, opening 900 on each side of it
            const lenLo = p0 - 900 - r2.st, lenHi = r2.st + r2.runLen - (p1 + 900);
            if (lenLo > 1500 && lenHi > 1500) {
              const mk = (a0, L, gS, gE) => { const mods = fillCenter(L - (gS ? GE_D : 0) - (gE ? GE_D : 0) - POST, opt.maxUnits - (gS ? 1 : 0) - (gE ? 1 : 0)); if (!mods || !mods.length) return null; const rl = mods.reduce((x, y) => x + y, 0) + POST + (gS ? GE_D : 0) + (gE ? GE_D : 0); return { st: a0, runLen: rl, mods, geS: gS, geE: gE }; };
              const A1 = mk(r2.st, lenLo, r2.geS, false), B1 = mk(0, lenHi, false, r2.geE);
              if (A1 && B1) { B1.st = r2.st + r2.runLen - B1.runLen; Object.assign(r2, A1); rs.push(Object.assign({}, r2, B1)); aisles++; continue; }
            }
            cutBack(r2, atEnd, atEnd ? p0 : p1); aisles++;
          }
        }
      }
      if (ends || aisles) { bestC.rs = rs.filter((r2) => !r2.dead); notes.push(`기둥 앞에서 딱 붙지도 900 떨어지지도 않은 곤돌라 끝 ${ends}곳은 기둥에 붙이거나(조금 모자란 곳) 900 물렸고, 기둥이 통로를 막던 ${aisles}곳은 한쪽 곤돌라를 기둥에서 900 물렸어요.`); }
    }
    // ---- last check: no run (and no two runs butting end to end on one line) holds more than 한 줄 최대 칸수 ----
    if (bestC && bestC.rs.length) {
      const rs = bestC.rs; let capped = 0;
      const lines = new Map();
      for (const r2 of rs) { if (r2.dead || !r2.mods.length) continue; const k = (r2.hz ? "h" : "v") + Math.round(r2.v / 50); if (!lines.has(k)) lines.set(k, []); lines.get(k).push(r2); }
      for (const L of lines.values()) {
        L.sort((a2, b2) => a2.st - b2.st);
        const groups = []; let cur = [L[0]];
        for (let i = 1; i < L.length; i++) { if (L[i].st - (L[i - 1].st + L[i - 1].runLen) < 100) cur.push(L[i]); else { groups.push(cur); cur = [L[i]]; } }
        groups.push(cur);
        for (const g2 of groups) {
          let guard = 0;
          while (g2.reduce((a2, r2) => a2 + nU(r2), 0) > opt.maxUnits && guard++ < 40) {
            const last = g2[g2.length - 1], first = g2[0];
            // the outer end that is not against a column/주동선 gives up a module (the far end of the line)
            const pc = last.mods.length >= first.mods.length ? last : first, fromStart = pc === first && pc !== last;
            if (pc.mods.length <= 1) { pc.dead = true; g2.splice(g2.indexOf(pc), 1); if (!g2.length) break; continue; }
            const m = fromStart ? pc.mods.shift() : pc.mods.pop(); if (fromStart) pc.st += m; pc.runLen -= m;
          }
          if (guard) capped++;
        }
      }
      if (capped) { bestC.rs = rs.filter((r2) => !r2.dead); notes.push(`한 줄 최대 칸수(${opt.maxUnits})를 넘던 줄 ${capped}곳은 끝에서 줄였어요.`); }
    }
    // ---- wide empty floor beside a stack of rows (user 12-18: '넓은 공간이 비게 되면 곤돌라 사이 값을 최대 범위 내에서
    // 조절'): the rows of a stack spread toward the empty side, every aisle opened evenly up to 곤돌라 사이 최대값, so
    // the space left over is shared out instead of sitting in one place. Only when the floor beyond the stack's edge
    // row stays empty for more than 600; rows keep free floor, the aisle to other runs and the column rules ----
    if (bestC && bestC.rs.length && opt.spreadStacks !== false) {
      const rs = bestC.rs, M = relaxOn ? getAlo() : A, allC = colGrid.cols.concat(colGrid.wallCols);
      const RR = (r2, v) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = v, v1 = v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      const okAt = (r2, v, skip) => {
        const b = RR(r2, v);
        // the floor mask is on a 50 grid: the run's very ends get one cell of slack along the run
        const e0 = r2.hz ? [b[0] + g, b[2] - g] : [b[1] + g, b[3] - g];
        for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) {
          const al = r2.hz ? x : y; if (al < e0[0] || al > e0[1]) { if (inAnyCol(x, y)) return false; continue; }
          const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
          const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k]) || inAnyCol(x, y)) return false;
        }
        // other runs: no overlap, and an aisle to a parallel one alongside
        for (const o of rs) {
          if (o === r2 || o.dead || skip.includes(o)) continue;
          const q = RR(o, o.v), pad = o.hz === r2.hz ? opt.aisle - 1 : 0;
          const e = r2.hz ? [b[0], b[1] - pad, b[2], b[3] + pad] : [b[0] - pad, b[1], b[2] + pad, b[3]];
          if (e[0] < q[2] - 1 && q[0] < e[2] - 1 && e[1] < q[3] - 1 && q[1] < e[3] - 1) return false;
        }
        // columns: none half across the run's lane near its body or ends, none pinching its side (200~900 off)
        for (const c of allC) {
          const [p0, p1] = r2.hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1];
          if (p1 < r2.st - 450 || p0 > r2.st + r2.runLen + 450) continue;
          const ov = Math.min(w1, v + CEN_D) - Math.max(w0, v);
          if (ov > 30 && ov < Math.min(CEN_D, w1 - w0) - 30) return false;
          if (p1 > r2.st && p0 < r2.st + r2.runLen) { const dd = Math.max(w0 - (v + CEN_D), v - w1); if (dd > 200 && dd < 900) return false; }
        }
        return true;
      };
      const used = new Set(); let spread = 0, addedRows = 0;
      for (const hz of [true, false]) {
        const L = rs.filter((r2) => !r2.dead && !r2.band && r2.hz === hz && r2.mods.length).sort((a2, b2) => a2.v - b2.v);
        for (const seed of L) {
          if (used.has(seed)) continue;
          // the stack: next rows over, one pitch apart, overlapping along by half
          const st = [seed]; used.add(seed);
          for (;;) {
            const last = st[st.length - 1];
            const nx = L.filter((o) => !used.has(o) && o.v > last.v && o.v - last.v - CEN_D >= opt.aisle - 60 && o.v - last.v - CEN_D <= opt.aisleMax + 60 &&
              Math.min(o.st + o.runLen, last.st + last.runLen) - Math.max(o.st, last.st) >= 0.5 * Math.min(o.runLen, last.runLen)).sort((a2, b2) => a2.v - b2.v)[0];
            if (!nx) break; st.push(nx); used.add(nx);
          }
          if (st.length < 2) continue;
          const n = st.length, a0 = (st[n - 1].v - st[0].v) / (n - 1) - CEN_D;
          if (a0 >= opt.aisleMax - 25) continue;
          // how far the edge rows could move out into empty floor
          const slack = (r2, dir) => { let d = 0; while (d < 6000 && okAt(r2, r2.v + dir * (d + 50), st)) d += 50; return d; };
          const sHi = slack(st[n - 1], 1), sLo = slack(st[0], -1);
          if (Math.max(sHi, sLo) < 600) continue;
          const dir = sHi >= sLo ? 1 : -1, anchor = dir > 0 ? st[0] : st[n - 1];
          // first: one row more, when closing the aisles back toward the minimum leaves room for it (the new row
          // copies the edge row's shape, shortened if it must be; at least 3 modules)
          {
            const edge = dir > 0 ? st[n - 1] : st[0], room = Math.max(sHi, sLo) + (n - 1) * (a0 - opt.aisle);
            let added = null;
            if (room >= CEN_D + opt.aisle - 1) for (let a = Math.floor(opt.aisleMax / 25) * 25; a >= opt.aisle && !added; a -= 25) {
              const vs = []; for (let i = 0; i <= n; i++) vs.push(dir > 0 ? anchor.v + i * (CEN_D + a) : anchor.v - i * (CEN_D + a));
              const order = dir > 0 ? st : st.slice().reverse(); // order[i] goes to vs[i]
              const nr = Object.assign({}, edge, { mods: edge.mods.slice(), dead: false, loneGE: false, byColumn: false });
              const shapes = [];
              for (let cutS = 0; cutS <= edge.mods.length - 3; cutS++) for (let cutE = 0; cutS + cutE <= edge.mods.length - 3; cutE++) shapes.push([cutS, cutE]);
              shapes.sort((x, y) => (x[0] + x[1]) - (y[0] + y[1]));
              if (!order.every((r2, i) => okAt(r2, vs[i], st))) continue;
              for (const [cS, cE] of shapes) {
                const mods = edge.mods.slice(cS, edge.mods.length - cE), sum0 = edge.mods.slice(0, cS).reduce((x, y) => x + y, 0), sumE = edge.mods.slice(edge.mods.length - cE).reduce((x, y) => x + y, 0);
                Object.assign(nr, { mods, st: edge.st + sum0, runLen: edge.runLen - sum0 - sumE });
                const tmp = st.map((r2, i) => r2.v); order.forEach((r2, i) => { r2.v = vs[i]; });
                const ok = okAt(nr, vs[n], []);
                if (ok) { nr.v = vs[n]; added = nr; break; }
                st.forEach((r2, i) => { r2.v = tmp[i]; });
              }
            }
            if (added) {
              rs.push(added); used.add(added); spread++; addedRows = (addedRows || 0) + 1; continue;
            }
          }
          const want = Math.min(opt.aisleMax, a0 + (Math.max(sHi, sLo) + Math.min(sHi, sLo)) / (n + 1) * 1); // share the slack over the aisles (and the two ends)
          let done = false;
          for (let a = Math.floor(want / 25) * 25; a > a0 + 24 && !done; a -= 25) {
            const vs = st.map((r2, i) => (dir > 0 ? anchor.v + i * (CEN_D + a) : anchor.v - (n - 1 - i) * (CEN_D + a)));
            // the whole stack may also slide toward the empty side by half the slack left, so both ends share it
            if (st.every((r2, i) => okAt(r2, vs[i], st))) { st.forEach((r2, i) => { r2.v = vs[i]; }); done = true; }
          }
          if (done) spread++;
        }
      }
      if (spread) notes.push(`줄 옆에 넓은 빈 공간이 남던 ${spread}곳은 곤돌라 사이를 범위(${opt.aisle}~${opt.aisleMax}) 안에서 조절해${addedRows ? ` 줄을 ${addedRows}개 더 넣거나` : ""} 남는 공간을 나눴어요.`);
    }
    // ---- a run ending just short of a column in its lane goes flush to it (user 12-18: '기둥에 딱 붙이고, 600을 700으로
    //바꾸면 옆 곤도라랑도 끝나는 지점이 얼추 비슷'): module widths are re-picked (same count first, one more if the 칸수 allows)
    // so the run meets the column and its far end stays as close as it can to where it was (then the run just slides) ----
    if (bestC && bestC.rs.length && colGrid.cols.length && opt.colRules !== false) {
      const rs = bestC.rs, cols = colGrid.cols, M = relaxOn ? getAlo() : A;
      const laneOk = (r2, c) => { const [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1]; return Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v) > 300; };
      const pOf = (c, hz) => (hz ? [c.x0, c.x1] : [c.y0, c.y1]);
      const RR = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      const inCol = (x, y) => cols.some((c) => x > c.x0 + 1 && x < c.x1 - 1 && y > c.y0 + 1 && y < c.y1 - 1);
      const free = (r2) => {
        const b = RR(r2);
        for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) {
          const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
          const k = j * G.W + i; if (inCol(x, y) || Kill[k] || (!M[k] && !colM[k])) return false;
        }
        return !rs.some((o) => { if (o === r2 || o.dead) return false; const q = RR(o); return b[0] < q[2] - 1 && q[0] < b[2] - 1 && b[1] < q[3] - 1 && q[1] < b[3] - 1; });
      };
      const sizes = ONLY9 ? [900] : [900, 700, 600];
      const combos = (n) => { const out = []; for (let a = 0; a <= n; a++) for (let b = 0; a + b <= n; b++) { const c = n - a - b; if (ONLY9 && a !== n) continue; out.push([].concat(Array(a).fill(900), Array(b).fill(700), Array(c).fill(600))); } return out.filter((m) => m.every((x) => sizes.includes(x))); };
      const sum = (m) => m.reduce((x, y) => x + y, 0);
      let flushed = 0;
      for (const r2 of rs) {
        if (r2.dead || r2.band || !r2.mods.length) continue;
        for (const atEnd of [true, false]) {
          const end = atEnd ? r2.st + r2.runLen : r2.st;
          let best = null;
          for (const c of cols) {
            if (!laneOk(r2, c)) continue;
            const [p0, p1] = pOf(c, r2.hz), gap = atEnd ? p0 - end : end - p1;
            if (gap > 20 && gap <= 450 && (!best || gap < best.gap)) best = { c, gap, face: atEnd ? p0 : p1 };
          }
          if (!best) continue;
          // only inside an island: a neighbouring line runs past the column's face, or the rows next to it end about
          // as far — a column out in the cross aisle between islands is not closed off (user 12-18)
          const nb = rs.filter((o) => o !== r2 && !o.dead && o.hz === r2.hz && Math.abs(o.v - r2.v) > CEN_D - 50 && Math.abs(o.v - r2.v) <= 2 * CEN_D + opt.aisleMax + 50);
          if (nb.length) {
            const spans = nb.some((o) => o.st < best.face - 50 && o.st + o.runLen > best.face + 50);
            const reach = atEnd ? Math.max(...nb.map((o) => o.st + o.runLen)) : Math.min(...nb.map((o) => o.st));
            if (!spans && (atEnd ? best.face > reach + 150 : best.face < reach - 150)) continue;
          }
          // the other end already against a column stays put
          const oEnd = atEnd ? r2.st : r2.st + r2.runLen;
          const oFixed = cols.some((c) => { if (!laneOk(r2, c)) return false; const [p0, p1] = pOf(c, r2.hz); const gp = atEnd ? oEnd - p1 : p0 - oEnd; return gp >= -5 && gp <= 20; });
          const ge = (r2.geS ? 1 : 0) + (r2.geE ? 1 : 0), geL = ge * GE_D, n = r2.mods.length, S0 = sum(r2.mods);
          const cands = [];
          for (const n2 of [n, n + 1]) {
            if (n2 + ge > opt.maxUnits) continue;
            for (const m of combos(n2)) {
              const delta = sum(m) - S0 - best.gap; // how far the far end moves out (+) or in (-)
              if (oFixed ? Math.abs(delta) > 20 : (delta > 100 || delta < -450)) continue;
              cands.push({ m, delta, n2 });
            }
          }
          cands.sort((x, y) => (x.n2 - y.n2) || (Math.abs(x.delta) - Math.abs(y.delta)));
          if (!oFixed) cands.push({ m: r2.mods.slice(), delta: -best.gap, n2: n }); // or just slide over
          const save = { st: r2.st, runLen: r2.runLen, mods: r2.mods };
          let done = false;
          for (const cd of cands) {
            const len = sum(cd.m) + POST + geL;
            r2.mods = cd.m; r2.runLen = len; r2.st = atEnd ? best.face - len : best.face;
            if (oFixed && Math.abs((atEnd ? r2.st : r2.st + r2.runLen) - oEnd) > 25) { Object.assign(r2, save); continue; }
            if (free(r2)) { done = true; break; }
            Object.assign(r2, save);
          }
          if (done) flushed++;
        }
      }
      if (flushed) notes.push(`기둥 바로 앞에서 조금 떨어져 끝나던 곤돌라 ${flushed}곳은 폭(600/700/900)을 바꿔 기둥에 딱 붙였어요.`);
    }
    // ---- learned from 기둥_예시.dxf (2026-12-17) ----
    // (1) 기둥 사이가 좁을 경우 엔드 없이: a run standing between two columns in its lane (each end facing one,
    //     the span under 6.5m) has no GE ends — the length goes to modules.
    // (2) 곤도라 중간에 기둥 (엔드+기둥+양면형): a run flush against a column with nothing on the column's other
    //     side gets a GE backed onto the far side of the column, facing out (when the floor there is free).
    if (bestC && bestC.rs.length && colGrid.cols.length && opt.colRules !== false) {
      const rs = bestC.rs, cols = colGrid.cols.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1500);
      const M = relaxOn ? getAlo() : A;
      const R = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      const laneOf = (r2, c) => { const [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1]; return Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v) >= 0.5 * (w1 - w0); };
      const pOf = (r2, c) => (r2.hz ? [c.x0, c.x1] : [c.y0, c.y1]);
      let noGE = 0, backGE = 0;
      for (const r2 of rs) {
        if (r2.dead || r2.band || !r2.mods.length) continue;
        const e = r2.st + r2.runLen;
        const cLo = cols.find((c) => laneOf(r2, c) && pOf(r2, c)[1] <= r2.st + 1 && r2.st - pOf(r2, c)[1] < 1600);
        const cHi = cols.find((c) => laneOf(r2, c) && pOf(r2, c)[0] >= e - 1 && pOf(r2, c)[0] - e < 1600);
        if (opt.narrowNoGE === true && cLo && cHi && (r2.geS || r2.geE) && pOf(r2, cHi)[0] - pOf(r2, cLo)[1] < 6500) { // (1) 꺼 둠 — user 12-17
          const a0 = pOf(r2, cLo)[1] + 900, b0 = pOf(r2, cHi)[0] - 900;
          const mods = fillCenter(b0 - a0 - POST, opt.maxUnits);
          if (mods && mods.length) { const L = mods.reduce((x, y) => x + y, 0) + POST; if (L >= r2.runLen - 2 * GE_D) { Object.assign(r2, { st: a0 + (b0 - a0 - L) / 2, runLen: L, mods, geS: false, geE: false }); noGE++; } }
        }
      }
      const added = [];
      for (const r2 of rs) {
        if (r2.dead || r2.band || !r2.mods.length) continue;
        for (const atEnd of [true, false]) {
          const end = atEnd ? r2.st + r2.runLen : r2.st;
          const c = cols.find((c2) => laneOf(r2, c2) && (atEnd ? Math.abs(pOf(r2, c2)[0] - end) <= 100 : Math.abs(pOf(r2, c2)[1] - end) <= 100));
          if (!c) continue;
          const [p0, p1] = pOf(r2, c), g0 = atEnd ? p1 : p0 - GE_D; // the GE's stretch beyond the column
          // nothing continues past the column on this line, and the GE plus an aisle in front of it are free floor
          if (rs.concat(added).some((o) => o !== r2 && o.hz === r2.hz && Math.abs(o.v - r2.v) < 30 && (atEnd ? o.st >= p1 - 1 && o.st - p1 < 1500 : o.st + o.runLen <= p0 + 1 && p0 - (o.st + o.runLen) < 1500))) continue;
          let ok = true;
          const span0 = atEnd ? g0 : g0 - opt.aisle, span1 = atEnd ? g0 + GE_D + opt.aisle : g0 + GE_D;
          for (let u = span0 + 25; u < span1 && ok; u += 50) for (let w = r2.v + 25; w < r2.v + CEN_D && ok; w += 50) {
            const x = r2.hz ? u : w, y = r2.hz ? w : u, i = G.ix(x), j = G.iy(y);
            if (i < 0 || j < 0 || i >= G.W || j >= G.H) { ok = false; break; }
            const k = j * G.W + i; if (!S[k] || O[k] || occ[k] || Kill[k]) ok = false; // not into a 주동선 / reserved strip
            if (cols.some((c2) => x > c2.x0 && x < c2.x1 && y > c2.y0 && y < c2.y1)) ok = false;
          }
          if (!ok) continue;
          const box = r2.hz ? [span0, r2.v - opt.aisle + 1, span1, r2.v + CEN_D + opt.aisle - 1] : [r2.v - opt.aisle + 1, span0, r2.v + CEN_D + opt.aisle - 1, span1];
          if (rs.concat(added).some((o) => { if (o === r2) return false; const q = R(o); return box[0] < q[2] && q[0] < box[2] && box[1] < q[3] && q[1] < box[3]; })) continue;
          // a GE-only piece: faces away from the column
          added.push(Object.assign({}, r2, atEnd ? { st: g0 - POST, runLen: POST + GE_D, mods: [], geS: false, geE: true, loneGE: true } : { st: g0, runLen: GE_D + POST, mods: [], geS: true, geE: false, loneGE: true }));
          backGE++;
        }
      }
      rs.push(...added);
      if (backGE) notes.push(`기둥 예시대로: 기둥에 딱 붙은 줄 끝 ${backGE}곳은 기둥 반대편에 엔드를 붙였어요.`);
    }
    // ---- 기둥을 사이에 둔 두 덩어리 (user 12-21): 기둥 양쪽에 딱 붙은 같은 줄 두 조각은 한 덩어리로 봐요.
    // 다만 기둥 쪽에 엔드가 있는 조각(엔드가 각각 있는 덩어리)이거나, 합치면 한 줄 최대 칸수(엔드 포함)를 넘으면 잇지 않아요.
    const joinCols = colGrid.cols.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1500);
    const joinCol = (a2, b2) => { // a2 before b2 on one line, a column between them, both against it
      if (!a2 || !b2 || a2.hz !== b2.hz || Math.abs(a2.v - b2.v) > 30) return null;
      const g0 = a2.st + a2.runLen, g1 = b2.st;
      return joinCols.find((c) => { const [p0, p1] = a2.hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = a2.hz ? [c.y0, c.y1] : [c.x0, c.x1];
        return Math.min(w1, a2.v + CEN_D) - Math.max(w0, a2.v) > 100 && p0 - g0 <= 250 && g1 - p1 <= 250 && p0 >= g0 - 50 && p1 <= g1 + 50; }) || null;
    };
    const joinedAcross = (a2, b2) => { if (a2.st > b2.st) [a2, b2] = [b2, a2];
      return !!joinCol(a2, b2) && !a2.geE && !b2.geS && !a2.loneGE && !b2.loneGE && nU(a2) + nU(b2) <= opt.maxUnits; };
    // ---- 기둥에 끝이 붙은 줄: 기둥 너머에 자리가 남으면 이어서 세워요 (user 12-22, 원주단계2호점) ----
    // 기둥 반대편이 비어 있고, 합쳐도 한 줄 최대 칸수(엔드 포함)를 넘지 않으면 기둥에 딱 붙여 곤돌라를 더 세워요.
    // 끝에는 엔드(GE)를 붙이되, 가로 통로(최소 cross)가 모자라면 엔드 없이 곤돌라만 세워요.
    if (bestC && bestC.rs.length && joinCols.length && opt.colFill !== false) {
      const rs = bestC.rs, M = relaxOn ? getAlo() : A;
      const R = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      let filled = 0, bare = 0;
      for (const c of joinCols) for (const pc of rs.slice()) {
        if (pc.dead || pc.band || pc.slant || pc.loneGE || pc.colFill) continue;
        const hz = pc.hz, [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = hz ? [c.y0, c.y1] : [c.x0, c.x1];
        if (Math.min(w1, pc.v + CEN_D) - Math.max(w0, pc.v) <= 100) continue;
        const e = pc.st + pc.runLen;
        let dir = 0;
        if (Math.abs(p0 - e) <= 60 && !pc.geE) dir = 1; else if (Math.abs(pc.st - p1) <= 60 && !pc.geS) dir = -1; else continue;
        const base0 = dir > 0 ? p1 : p0, v = pc.v;
        // runs in this lane or close beside it (closer than one aisle): the new piece keeps a cross aisle to them
        const near = (o) => o !== pc && !o.dead && o.hz === hz && Math.abs(o.v - v) < CEN_D + opt.aisle - 1;
        // 기둥 반대편에 엔드만 붙여 둔 곳(기둥 예시)은 그 자리에 곤돌라를 이어 세워요 (12-23, 2001)
        const backG = rs.filter((o) => o.loneGE && !o.dead && o.hz === hz && Math.abs(o.v - v) < 30 && (dir > 0 ? o.st >= base0 - 60 && o.st <= base0 + 300 : o.st + o.runLen <= base0 + 60 && o.st + o.runLen >= base0 - 300));
        if (rs.some((o) => !backG.includes(o) && near(o) && Math.abs(o.v - v) < 30 && (dir > 0 ? o.st >= base0 - 60 && o.st <= base0 + 300 : o.st + o.runLen <= base0 + 60 && o.st + o.runLen >= base0 - 300))) continue;
        const room = opt.maxUnits - nU(pc); if (room < 1) continue;
        const cellOk = (u) => { for (let w = v + 25; w < v + CEN_D; w += 50) { const x = hz ? u : w, y = hz ? w : u, i = G.ix(x), j = G.iy(y);
          if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; if (!(M[k] || colM[k])) return false; if (inAnyCol(x, y)) return false; } return true; };
        let gridL = 0; for (let t = 25; t < 8000; t += 50) { if (!cellOk(base0 + dir * t)) break; gridL = t + 25; }
        let runL = Infinity; for (const o of rs) if (near(o) && !backG.includes(o)) { const d = dir > 0 ? o.st - base0 : base0 - (o.st + o.runLen); if (d > -20) runL = Math.min(runL, d - opt.cross); }
        const usable = Math.min(gridL, runL);
        let mods = null, ge = false;
        // 옆 줄들이 그쪽 끝에 엔드가 없으면(뒤가 벽면 등) 이어 세운 조각도 엔드 없이 (user 12-23)
        const sideNb = rs.filter((o) => o !== pc && !o.dead && !o.loneGE && o.hz === hz && Math.abs(o.v - v) >= CEN_D + opt.aisle - 80 && Math.abs(o.v - v) <= CEN_D + opt.aisleMax + 400 && o.st < Math.max(base0, base0 + dir * 1500) && o.st + o.runLen > Math.min(base0, base0 + dir * 1500));
        const noGE = sideNb.length > 0 && sideNb.every((o) => !(dir > 0 ? o.geE : o.geS));
        if (!noGE && room >= 2 && usable >= GE_D + POST + 600) { mods = fillCenter(usable - GE_D - POST, room - 1); ge = !!(mods && mods.length); }
        if (!ge && usable >= POST + 600) mods = fillCenter(usable - POST, room);
        if (!mods || !mods.length) continue;
        const runLen = mods.reduce((x, y) => x + y, 0) + POST + (ge ? GE_D : 0);
        const st = dir > 0 ? base0 : base0 - runLen;
        const r = hz ? [st, v - opt.aisle + 1, st + runLen, v + CEN_D + opt.aisle - 1] : [v - opt.aisle + 1, st, v + CEN_D + opt.aisle - 1, st + runLen];
        if (rs.some((o) => o !== pc && !o.dead && !backG.includes(o) && (() => { const q = R(o); return r[0] < q[2] && q[0] < r[2] && r[1] < q[3] && q[1] < r[3]; })())) continue;
        backG.forEach((o) => { const ix = rs.indexOf(o); if (ix >= 0) rs.splice(ix, 1); });
        rs.push(Object.assign({}, pc, { st, runLen, mods, geS: ge && dir < 0, geE: ge && dir > 0, useGE: ge, byColumn: true, colFill: true }));
        filled++; if (!ge) bare++;
      }
      if (filled) notes.push(`끝이 기둥에 붙은 줄 ${filled}곳은 기둥 너머 남는 자리에 곤돌라를 이어 세웠어요(합쳐서 한 줄 최대 ${opt.maxUnits}칸 이내${bare ? `, 가로 통로 ${opt.cross} 확보가 안 되는 ${bare}곳은 엔드 없이` : ""}).`);
    }
    // ---- final: a column never has runs against it on both sides of one line (user 12-18: '기둥을 사이에 두고 두 덩어리가
    // 이어지는 경우는 없다'). The side that sticks out past the rows next to it (into the cross aisle) goes back to their
    // end line with its GE; with no rows next to it, the shorter side goes back until the aisle (가로 통로) is open ----
    if (bestC && bestC.rs.length && colGrid.cols.length) {
      const rs = bestC.rs; let split = 0;
      const end = (r2) => r2.st + r2.runLen;
      const laneOk = (r2, c) => { const [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1]; return Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v) > 150; };
      const trimEnd = (r2, lim) => { let gd = 0; while (end(r2) > lim + 1 && gd++ < 20) { if (r2.mods.length <= 1) { r2.dead = true; return; } r2.runLen -= r2.mods.pop(); }
        if (!r2.dead && opt.ge !== false && !r2.geE && nU(r2) < opt.maxUnits && end(r2) + GE_D <= lim + 1) { r2.geE = true; r2.runLen += GE_D; } };
      const trimSt = (r2, lim) => { let gd = 0; while (r2.st < lim - 1 && gd++ < 20) { if (r2.mods.length <= 1) { r2.dead = true; return; } const m = r2.mods.shift(); r2.st += m; r2.runLen -= m; }
        if (!r2.dead && opt.ge !== false && !r2.geS && nU(r2) < opt.maxUnits && r2.st - GE_D >= lim - 1) { r2.geS = true; r2.st -= GE_D; r2.runLen += GE_D; } };
      for (const c of colGrid.cols) for (const hz of [true, false]) {
        const [p0, p1] = hz ? [c.x0, c.x1] : [c.y0, c.y1];
        const live = rs.filter((r2) => !r2.dead && r2.hz === hz && laneOk(r2, c) && r2.mods.length && !r2.loneGE); // a GE backed onto the column is part of the run (기둥 예시)
        const lo = live.filter((r2) => end(r2) <= p0 + 50 && p0 - end(r2) <= 450).sort((a2, b2) => end(b2) - end(a2))[0];
        const hi = live.filter((r2) => r2.st >= p1 - 50 && r2.st - p1 <= 450).sort((a2, b2) => a2.st - b2.st)[0];
        if (!lo || !hi) continue;
        if (joinedAcross(lo, hi)) continue; // 12-21: 한 덩어리 (엔드 없음, 최대 칸수 이내)
        // where do the rows next to each piece end (same side of the column, next lines over)?
        const nbOf = (r2) => rs.filter((o) => o !== r2 && !o.dead && o.hz === hz && Math.abs(o.v - r2.v) > CEN_D - 50 && Math.abs(o.v - r2.v) <= 2 * CEN_D + opt.aisleMax + 50);
        const loNb = nbOf(lo).filter((o) => o.st < p0 && end(o) <= p1 + 50 && end(o) > lo.st), hiNb = nbOf(hi).filter((o) => end(o) > p1 && o.st >= p0 - 50 && o.st < end(hi));
        // a column inside an island (the rows next to it run on past the column): the row through it stays in two
        // pieces flush on both sides, like the CAD example — only a column out in an aisle between islands splits them
        // 12-21: 한 덩어리로 못 보는 경우(기둥 쪽 엔드, 최대 칸수 초과)는 섬 안 기둥이라도 잇지 않아요
        const overJoin = !!joinCol(lo, hi) && (lo.geE || hi.geS || nU(lo) + nU(hi) > opt.maxUnits);
        if (!overJoin && nbOf(lo).concat(nbOf(hi)).some((o) => o.st < p0 - 50 && end(o) > p1 + 50)) continue;
        const loLine = loNb.length ? Math.max(...loNb.map(end)) : null, hiLine = hiNb.length ? Math.min(...hiNb.map((o) => o.st)) : null;
        const loOut = loLine == null ? -Infinity : end(lo) - loLine, hiOut = hiLine == null ? -Infinity : hiLine - hi.st; // how far each sticks out past its rows
        let pull = null;
        if (loOut > hiOut + 100) pull = "lo"; else if (hiOut > loOut + 100) pull = "hi";
        else pull = nU(lo) <= nU(hi) ? "lo" : "hi";
        if (pull === "lo") { const lim = loLine != null && loOut > 100 ? Math.min(loLine, p0 - 50) : p0 - Math.max(opt.cross, 0); lo.byColumn = false; trimEnd(lo, lim); if (!lo.dead && lo.mods.length < 2) lo.dead = true; }
        else { const lim = hiLine != null && hiOut > 100 ? Math.max(hiLine, p1 + 50) : p1 + Math.max(opt.cross, 0); hi.byColumn = false; trimSt(hi, lim); if (!hi.dead && hi.mods.length < 2) hi.dead = true; }
        split++;
      }
      // a GE backed onto a column whose run is gone goes too
      for (const q of rs) if (q.loneGE && !q.dead && !rs.some((o) => o !== q && !o.dead && o.mods.length && o.hz === q.hz && Math.abs(o.v - q.v) < 30 && Math.min(Math.abs(o.st - (q.st + q.runLen)), Math.abs(q.st - (o.st + o.runLen))) <= 1700)) { q.dead = true; bestC.rs = rs.filter((r2) => !r2.dead); }
      if (split) { bestC.rs = rs.filter((r2) => !r2.dead); notes.push(`기둥 하나를 사이에 두고 같은 줄 양쪽 곤돌라가 모두 기둥에 붙어 덩어리가 이어지던 ${split}곳은, 한쪽만 기둥에 붙이고 다른 쪽은 옆 줄 끝에 맞춰(없으면 가로 통로만큼) 떼었어요.`); }
    }
    // ---- 기둥 때문에 줄였던 칸 되돌리기 (user 12-29 nc강서): 기둥 간격 규칙(붙이거나 900 이상)으로 줄인 줄이 뒤에서
    // 옆으로 옮겨져 이제 기둥과 900 이상 떨어지면, 줄였던 칸을 다시 붙여요 (한 줄 최대 칸수·통로·벽 간격은 그대로 지켜요) ----
    if (bestC && bestC.rs.length && bestC.rs.some((r2) => r2.colCut && r2.colCut.length)) {
      const rs = bestC.rs, M = relaxOn ? getAlo() : A, CG = opt.colGap || 900, FLUSH = 200;
      const allC = colGrid.cols.concat(colGrid.wallCols);
      const RR = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen; return r2.hz ? [u0, r2.v, u1, r2.v + CEN_D] : [r2.v, u0, r2.v + CEN_D, u1]; };
      const rdist = (a, b) => Math.hypot(Math.max(0, b[0] - a[2], a[0] - b[2]), Math.max(0, b[1] - a[3], a[1] - b[3]));
      const cellsOk = (b) => {
        for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) {
          if (inAnyCol(x, y)) return false;
          const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
          const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k])) return false;
        }
        return true;
      };
      let regrow = 0;
      for (const r2 of rs) {
        if (r2.dead || !r2.colCut || !r2.colCut.length) continue;
        while (r2.colCut.length) {
          const { m, fromStart } = r2.colCut[r2.colCut.length - 1];
          if (nU(r2) + 1 > opt.maxUnits) break;
          const save = { st: r2.st, runLen: r2.runLen, mods: r2.mods.slice() };
          if (fromStart) { r2.mods.unshift(m); r2.st -= m; } else r2.mods.push(m);
          r2.runLen += m;
          const a = RR(r2);
          // 새로 붙는 칸 자리만 검사
          const add = r2.hz ? (fromStart ? [r2.st, r2.v, r2.st + m + (r2.geS ? GE_D : 0), r2.v + CEN_D] : [r2.st + r2.runLen - m - (r2.geE ? GE_D : 0), r2.v, r2.st + r2.runLen, r2.v + CEN_D])
            : (fromStart ? [r2.v, r2.st, r2.v + CEN_D, r2.st + m + (r2.geS ? GE_D : 0)] : [r2.v, r2.st + r2.runLen - m - (r2.geE ? GE_D : 0), r2.v + CEN_D, r2.st + r2.runLen]);
          let ok = cellsOk(add);
          if (ok) for (const c0 of allC) { const c = c0.tb || c0; const d = rdist(a, [c.x0, c.y0, c.x1, c.y1]); if (d > FLUSH && d < CG - 1) { ok = false; break; } }
          if (ok) for (const o of rs) {
            if (o === r2 || o.dead) continue;
            const q = RR(o), d = rdist(a, q);
            const sameLane = o.hz === r2.hz && Math.abs(o.v - r2.v) < 30;
            if (d < (sameLane ? opt.cross : opt.aisle) - 1) { ok = false; break; }
          }
          if (!ok) { Object.assign(r2, save); break; }
          r2.colCut.pop(); regrow++;
        }
      }
      if (regrow) notes.push(`기둥 간격 때문에 줄였던 줄이 옮겨져 기둥과 충분히 떨어진 곳 ${regrow}칸은 다시 붙였어요.`);
    }
    // ---- last safety: no gondola stands in a column. A run reaching into a column box gives up modules at that
    // end until it is out (its GE moves in with it); a run that can't keep 2 modules goes ----
    if (bestC && bestC.rs.length) {
      const C = colGrid.cols.concat(colGrid.wallCols); let cut = 0;
      for (const r2 of bestC.rs) {
        if (r2.dead) continue;
        for (let guard = 0; guard < 20; guard++) {
          const a0 = r2.st, a1 = r2.st + r2.runLen;
          const hit = C.find((c) => { const [p0, p1] = r2.hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1]; return Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v) > 30 && Math.min(p1, a1) - Math.max(p0, a0) > 30; });
          if (!hit) break;
          const [p0, p1] = r2.hz ? [hit.x0, hit.x1] : [hit.y0, hit.y1];
          if (!r2.mods.length) { r2.dead = true; break; }
          // the end nearer the column gives way
          if ((p0 + p1) / 2 - a0 < a1 - (p0 + p1) / 2) { const m = r2.mods.shift(); r2.st += m; r2.runLen -= m; }
          else { const m = r2.mods.pop(); r2.runLen -= m; }
          cut++;
        }
        if (!r2.dead && r2.mods.length < 2 && !r2.loneGE && !r2.band && !(r2.colFill && r2.mods.length)) r2.dead = true; // 기둥 너머 이어 세운 조각은 1칸도 둠
      }
      if (cut) { bestC.rs = bestC.rs.filter((r2) => !r2.dead); notes.push(`기둥과 겹치던 곤돌라는 겹치지 않게 그쪽 끝을 줄였어요.`); }
    }
    // ---- between two columns in a wide cross aisle: a short double-sided run with no GE (learned from 서울가든호,
    // 2026-12-18): 3 modules laid along the line of columns, centred on that line, ~1100 clear of the column at
    // each end; the row ends beside it keep 곤돌라 사이 (970 there) on one side and a walkway (1500+) on the other ----
    if (bestC && bestC.rs.length && colGrid.cols.length && opt.colBridge === true) { // 꺼 둠 (user 12-18: 잊어줘)
      const rs = bestC.rs, M = relaxOn ? getAlo() : A, allC = colGrid.cols.concat(colGrid.wallCols);
      const RR = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen; return r2.hz ? [u0, r2.v, u1, r2.v + CEN_D] : [r2.v, u0, r2.v + CEN_D, u1]; };
      const END = opt.bridgeEnd || 1100, WALK = 1500;
      const cellsFree = (b) => { for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) { if (inAnyCol(x, y)) return false; const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false; const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k])) return false; } return true; };
      const hitRun = (b) => rs.some((o) => { if (o.dead) return false; const q = RR(o); return b[0] < q[2] && q[0] < b[2] && b[1] < q[3] && q[1] < b[3]; });
      const hitCol = (b) => allC.some((c) => b[0] < c.x1 && c.x0 < b[2] && b[1] < c.y1 && c.y0 < b[3]);
      let bridges = 0;
      for (const c of colGrid.cols) {
        for (const hz of [true, false]) for (const dir of [1, -1]) {
          // along the line of columns (hz: along x), from this column's face toward the next thing in that lane
          const cv = hz ? (c.y0 + c.y1) / 2 : (c.x0 + c.x1) / 2, v = cv - CEN_D / 2;
          const face = hz ? (dir > 0 ? c.x1 : c.x0) : (dir > 0 ? c.y1 : c.y0);
          let reach = 0; // free stretch of the lane from the column face
          for (let d = 50; d <= 9000; d += 50) {
            const u = face + dir * d, b = hz ? [Math.min(face, u), v, Math.max(face, u), v + CEN_D] : [v, Math.min(face, u), v + CEN_D, Math.max(face, u)];
            if (hitRun(b) || hitCol(b)) break; reach = d;
          }
          // the run: 3 modules (2 when that is all that fits), END clear of the column and of whatever ends the stretch
          let mods = null;
          for (const n of [3, 2]) { const m = fillCenter(reach - 2 * END - POST, n); if (m && m.length === n) { mods = m; break; } }
          if (!mods) continue;
          const runLen = mods.reduce((x, y) => x + y, 0) + POST;
          const free = reach - runLen; if (free < 2 * END - 1) continue;
          const st = dir > 0 ? face + free / 2 : face - free / 2 - runLen; // centred between the column and the next thing
          const q = { hz, v, st, runLen, mods: ordMods(mods, false, false), geS: false, geE: false, useGE: false, bridge: true };
          const b = RR(q);
          if (!cellsFree(b)) continue;
          // across: 곤돌라 사이 to anything on one side, a walkway on the other (it stands in a cross aisle)
          const side = (lo, depth) => { const e = hz ? [b[0], lo ? b[1] - depth : b[3], b[2], lo ? b[1] : b[3] + depth] : [lo ? b[0] - depth : b[2], b[1], lo ? b[0] : b[2] + depth, b[3]]; return !hitRun(e) && !hitCol(e) && cellsFree(e); };
          const okA = side(true, opt.aisle) && side(false, WALK), okB = side(false, opt.aisle) && side(true, WALK);
          if (!okA && !okB) continue;
          // as learned: it stands across the ends of the rows (rows run the other way, their ends ~곤돌라 사이 off its
          // side) — not as a stray piece among parallel rows
          const near = (o, d) => { const qb = RR(o); const e = hz ? [b[0] - 500, b[1] - d, b[2] + 500, b[3] + d] : [b[0] - d, b[1] - 500, b[2] + d, b[3] + 500]; return e[0] < qb[2] && qb[0] < e[2] && e[1] < qb[3] && qb[1] < e[3]; };
          if (rs.some((o) => !o.dead && o.hz === hz && !o.bridge && near(o, 2500))) continue;
          if (!rs.some((o) => !o.dead && o.hz !== hz && near(o, opt.aisle + 400))) continue;
          if (rs.some((o) => !o.dead && o.bridge && Math.abs(o.v - v) < 30 && o.hz === hz && Math.min(o.st + o.runLen, st + runLen) - Math.max(o.st, st) > -END)) continue; // one per stretch
          rs.push(q); bridges++;
        }
      }
      if (bridges) notes.push(`기둥 사이 넓은 가로 통로 ${bridges}곳에 엔드 없는 양면형 곤돌라(3칸)를 넣었어요(서울가든호 배치 학습).`);
    }
    // ---- ends facing each other keep the cross aisle (user 12-18: '엔드끼리 일정 간격 이하로 붙어 있는 경우'): two runs
    // in one lane whose ends are closer than 가로 통로 (and not one run joined end to end on the very same line) — the
    // shorter one gives up modules at that end (its GE moves in with it) until the aisle is open ----
    if (bestC && bestC.rs.length) {
      const rs = bestC.rs; let opened = 0;
      // not only ends straight across from each other: ends near each other — the lanes overlapping or less than
      // 500 apart side to side (user 12-18: '완전 마주보지 않더라도 근처에 있는 엔드끼리도 간격') — keep the aisle too
      const SIDE = Math.min(500, opt.aisle - 100);
      const lane = (a2, b2) => a2.hz === b2.hz && Math.min(a2.v, b2.v) + CEN_D - Math.max(a2.v, b2.v) > -SIDE;
      for (let pass = 0; pass < 3; pass++) {
        let changed = false;
        for (const a2 of rs) for (const b2 of rs) {
          if (a2 === b2 || a2.dead || b2.dead || !lane(a2, b2) || a2.st > b2.st) continue;
          const g0 = b2.st - (a2.st + a2.runLen);
          if (g0 < -3000 || g0 >= opt.cross - 5) continue; // ends past each other (staggered) count as well
          if (g0 >= -5 && g0 < 30 && Math.abs(a2.v - b2.v) < 10) continue; // one run butting on one line: kept
          if (joinedAcross(a2, b2)) continue; // 12-21: 기둥을 사이에 둔 한 덩어리
          const vic = nU(a2) < nU(b2) || (nU(a2) === nU(b2) && a2.runLen < b2.runLen) ? a2 : b2, atEnd = vic === a2;
          let guard = 0;
          while (b2.st - (a2.st + a2.runLen) < opt.cross - 5 && guard++ < 20) {
            if (vic.mods.length <= 1) { vic.dead = true; break; }
            const m = atEnd ? vic.mods.pop() : vic.mods.shift(); vic.runLen -= m; if (!atEnd) vic.st += m;
          }
          opened++; changed = true;
        }
        if (!changed) break;
      }
      // an end facing the side of a run laid the other way: the same aisle in front of it (the end gives way)
      const RRr = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D; return r2.hz ? [u0, v0, u1, v1] : [v0, u0, v1, u1]; };
      const frontHit = (r2, atEnd) => {
        const e = atEnd ? r2.st + r2.runLen : r2.st, z0 = atEnd ? e + 1 : e - opt.cross + 5, z1 = atEnd ? e + opt.cross - 5 : e - 1;
        const Z = r2.hz ? [z0, r2.v, z1, r2.v + CEN_D] : [r2.v, z0, r2.v + CEN_D, z1];
        return rs.some((o) => o !== r2 && !o.dead && o.hz !== r2.hz && (() => { const q = RRr(o); return Z[0] < q[2] && q[0] < Z[2] && Z[1] < q[3] && q[1] < Z[3]; })());
      };
      for (const r2 of rs) {
        if (r2.dead || r2.band || !r2.mods.length) continue;
        for (const atEnd of [true, false]) {
          let guard = 0;
          while (!r2.dead && frontHit(r2, atEnd) && guard++ < 20) {
            if (r2.mods.length <= 2) { r2.dead = true; break; }
            const m = atEnd ? r2.mods.pop() : r2.mods.shift(); r2.runLen -= m; if (!atEnd) r2.st += m;
          }
          if (guard) opened++;
        }
      }
      if (opened) { bestC.rs = rs.filter((r2) => !r2.dead); notes.push(`끝끼리 가로 통로(${opt.cross})보다 가깝던 곳 ${opened}곳은 짧은 쪽 줄을 줄여 통로를 열었어요.`); }
    }
    // ---- 그린 주동선 쪽으로 줄 늘리기 (user 12-30 스퀘어원 3,718): 줄 끝과 그린 주동선 사이에 곤돌라 한 칸 이상이
    // 비어 있으면 그 끝에 칸을 붙여요(한 줄 최대 칸수·바닥·통로·기둥 규칙 유지). 기둥 맞춤에서 옆 아일랜드 줄을
    // 보통 끝까지 줄였거나, 주동선이 아일랜드 사이 한가운데 그려져 양쪽이 비던 곳 ----
    if (bestC && bestC.rs.length && opt.paths && opt.paths.length && opt.pathGrow !== false) {
      const rs = bestC.rs, M = relaxOn ? getAlo() : A, FLUSH = 200, CG = opt.colGap || 900;
      const RR = (r2, v) => { const u0 = r2.st, u1 = r2.st + r2.runLen; return r2.hz ? [u0, v, u1, v + CEN_D] : [v, u0, v + CEN_D, u1]; };
      const dOf = (a, c) => Math.hypot(Math.max(0, c.x0 - a[2], a[0] - c.x1), Math.max(0, c.y0 - a[3], a[1] - c.y1));
      const CC = colGrid.cols.concat(colGrid.wallCols || []).map((c) => (c.tb ? c.tb : c));
      const colBad = (r2) => { if (opt.colRules === false) return false; const a = RR(r2, r2.v); return CC.some((c) => { const d = dOf(a, c); return d > FLUSH && d < CG - 1; }); };
      const placeOk = (r2) => {
        const b = RR(r2, r2.v);
        for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) {
          if (inAnyCol(x, y)) return false;
          const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
          const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k])) return false;
        }
        for (const o of rs) {
          if (o === r2 || o.dead) continue;
          const q = RR(o, o.v), gx = Math.max(q[0] - b[2], b[0] - q[2]), gy = Math.max(q[1] - b[3], b[1] - q[3]);
          if (o.hz === r2.hz) { const across = r2.hz ? gy : gx, along = r2.hz ? gx : gy; if (across < 0 ? along < opt.cross - 1 : across < opt.aisle - 1 && along < 0) return false; }
          else if (Math.max(gx, gy) < opt.aisle - 1) return false;
        }
        return !colBad(r2);
      };
      const widths = WIDE9 ? [900] : [900, 700, 600];
      const nU = (q) => q.mods.length + (q.geS ? 1 : 0) + (q.geE ? 1 : 0);
      let grown = 0, grownU = 0;
      for (const r2 of rs) {
        if (r2.dead || r2.band || !r2.mods || r2.mods.length < 2) continue;
        for (const atEnd of [true, false]) {
          // 줄 끝 앞으로 2.5m 안에 그린 주동선이 있고 그 사이가 한 칸 이상 비었을 때만
          const endU = atEnd ? r2.st + r2.runLen : r2.st, dir = atEnd ? 1 : -1, mid = r2.v + CEN_D / 2;
          let gap = null;
          for (let dd = g / 2; dd <= 2500; dd += g / 2) { const u = endU + dir * dd, P = r2.hz ? { x: u, y: mid } : { x: mid, y: u }; const i = G.ix(P.x), j = G.iy(P.y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) break; if (Kill[j * G.W + i]) { gap = dd - g / 2; break; } }
          if (gap == null || gap < Math.min(...widths)) continue;
          if (colBad(r2)) continue; // 기둥 규칙이 이미 안 맞는 줄은 마지막 확인에 맡겨요
          let added = 0;
          for (const w of widths) {
            for (let guard = 0; guard < 4 && nU(r2) < opt.maxUnits; guard++) {
              const save = { st: r2.st, runLen: r2.runLen, mods: r2.mods.slice() };
              if (atEnd) r2.mods.push(w); else { r2.mods.unshift(w); r2.st -= w; }
              r2.runLen += w;
              if (!placeOk(r2)) { Object.assign(r2, save); break; }
              added++;
            }
          }
          if (added) { grown++; grownU += added; r2.mods = ordMods(r2.mods, r2.geS, r2.geE); }
        }
      }
      if (grown) notes.push(`그린 주동선과 줄 끝 사이가 한 칸 이상 비던 곳 ${grown}곳은 주동선 쪽으로 곤돌라 ${grownU}칸을 더 붙였어요(한 줄 최대 ${opt.maxUnits}칸 이내).`);
    }
    // ---- 마지막 기둥 간격 확인 (user 12-29 nc강서: 기둥 옆 255): 앞 단계들이 줄을 옮기거나 새로 넣은 뒤에도 줄과 기둥은
    // 붙어 있거나(200 이하) 900 이상 떨어져 있어야 해요. 기둥이 줄 옆에 있으면 먼저 줄을 옆으로 옮겨 기둥에 붙여 보고
    // (통로·빈칸이 될 때만), 안 되면 기둥 쪽 칸을 빼서 900 이상 띄워요. 2칸도 못 남으면 줄을 빼요 ----
    if (bestC && bestC.rs.length && colGrid.cols.length && opt.colRules !== false) {
      const rs = bestC.rs, M = relaxOn ? getAlo() : A, FLUSH = 200, CG = opt.colGap || 900;
      const RR = (r2, v) => { const u0 = r2.st, u1 = r2.st + r2.runLen; return r2.hz ? [u0, v, u1, v + CEN_D] : [v, u0, v + CEN_D, u1]; };
      const dOf = (a, c) => Math.hypot(Math.max(0, c.x0 - a[2], a[0] - c.x1), Math.max(0, c.y0 - a[3], a[1] - c.y1));
      const CC = colGrid.cols.map((c) => c.tb ? Object.assign({ full: c }, c.tb) : Object.assign({ full: c }, c));
      const badCol = (r2, v) => { const a = RR(r2, v); return CC.find((c) => { const d = dOf(a, c); return d > FLUSH && d < CG - 1; }); };
      const placeOk = (r2, v) => {
        const b = RR(r2, v);
        for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) {
          if (inAnyCol(x, y)) return false;
          const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
          const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k])) return false;
        }
        for (const o of rs) {
          if (o === r2 || o.dead) continue;
          const q = RR(o, o.v), d = Math.hypot(Math.max(0, q[0] - b[2], b[0] - q[2]), Math.max(0, q[1] - b[3], b[1] - q[3]));
          if (d < (o.hz === r2.hz && Math.abs(o.v - r2.v) < 30 ? opt.cross : opt.aisle) - 1) return false;
        }
        return true;
      };
      let moved = 0, cutF = 0, dropped = 0;
      for (const r2 of rs) {
        if (r2.dead) continue;
        let c = badCol(r2, r2.v); if (!c) continue;
        // ① 기둥이 줄 옆(줄 길이 안)에 있으면 옆으로 옮겨 기둥에 붙여 보기
        const [p0, p1] = r2.hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1];
        if (Math.min(p1, r2.st + r2.runLen) - Math.max(p0, r2.st) > 0 && (r2.v + CEN_D <= w0 || r2.v >= w1)) {
          const nv = r2.v + CEN_D <= w0 ? w0 - CEN_D : w1;
          if (!badCol(r2, nv) && placeOk(r2, nv)) { r2.v = nv; moved++; continue; }
        }
        // ② 기둥 쪽 칸을 빼기: 앞에서 빼는 것과 뒤에서 빼는 것 중 칸이 더 많이 남는 쪽
        const tryCut = (fromStart) => {
          const q = { st: r2.st, runLen: r2.runLen, mods: r2.mods.slice(), hz: r2.hz, v: r2.v };
          while (badCol(q, q.v) && q.mods.length) { const m = fromStart ? q.mods.shift() : q.mods.pop(); if (fromStart) q.st += m; q.runLen -= m; }
          return q;
        };
        const A1 = tryCut(true), A2 = tryCut(false), best = A1.mods.length >= A2.mods.length ? A1 : A2;
        if (best.mods.length < 2 || badCol(best, best.v)) { r2.dead = true; dropped++; continue; }
        r2.st = best.st; r2.runLen = best.runLen; r2.mods = best.mods; cutF++;
      }
      if (moved || cutF || dropped) {
        bestC.rs = rs.filter((r2) => !r2.dead);
        notes.push(`마지막 확인에서 기둥과 200~900 사이에 있던 줄 ${moved + cutF + dropped}곳은 기둥에 붙이거나(${moved}) 기둥 쪽 칸을 빼 900 이상 띄웠어요(${cutF}${dropped ? `, 2칸이 안 남아 뺀 줄 ${dropped}` : ""}).`);
      }
    }
    // ---- 기둥 바깥 외곽선(마감 네모)에 겹친 곤돌라 (user 12-30 스퀘어원: 원형 기둥 둘레 네모에 엔드가 28 겹침) ----
    // 겹친 만큼 줄을 기둥 반대쪽으로 옮기고(통로·바닥·다른 기둥이 될 때), 안 되면 그쪽 끝 칸을 빼요
    if (bestC && bestC.rs.length && (colGrid.cols.length || (colGrid.wallCols || []).length) && opt.colBoxClear !== false) {
      const rs = bestC.rs, M = relaxOn ? getAlo() : A;
      const BX = colGrid.cols.concat(colGrid.wallCols || []).map((c) => (c.tb ? c.tb : c));
      const RR = (r2) => { const u0 = r2.st, u1 = r2.st + r2.runLen; return r2.hz ? [u0, r2.v, u1, r2.v + CEN_D] : [r2.v, u0, r2.v + CEN_D, u1]; };
      // 엔드(GE)는 몸체보다 양옆으로 조금 넓어서 그 폭으로도 봐요
      const rects = (r2) => {
        const out = [RR(r2)], ex = (GE_W - CEN_D) / 2, P = (u0, u1) => (r2.hz ? [u0, r2.v - ex, u1, r2.v + CEN_D + ex] : [r2.v - ex, u0, r2.v + CEN_D + ex, u1]);
        if (r2.geS) out.push(P(r2.st, r2.st + GE_D)); if (r2.geE) out.push(P(r2.st + r2.runLen - GE_D, r2.st + r2.runLen));
        return out;
      };
      const hits = (r2) => { const rr = rects(r2); return BX.filter((c) => rr.some((a) => Math.min(a[2], c.x1) - Math.max(a[0], c.x0) > 1 && Math.min(a[3], c.y1) - Math.max(a[1], c.y0) > 1)); };
      const badNb = (r2) => {
        const b = RR(r2), out = new Set();
        for (const o of rs) {
          if (o === r2 || o.dead) continue;
          const q = RR(o), gx = Math.max(q[0] - b[2], b[0] - q[2]), gy = Math.max(q[1] - b[3], b[1] - q[3]);
          if (o.hz === r2.hz) {
            const across = r2.hz ? gy : gx, along = r2.hz ? gx : gy;
            if (Math.abs(o.v - r2.v) < 30 ? along < opt.cross - 1 : across < opt.aisle - 1 && along < opt.cross - 1) out.add(o);
          } else if (Math.max(gx, gy) < opt.aisle - 1) out.add(o);
        }
        return out;
      };
      const okHere = (r2, before) => {
        if (hits(r2).length) return false;
        const b = RR(r2);
        for (let x = b[0] + g / 2; x < b[2]; x += g) for (let y = b[1] + g / 2; y < b[3]; y += g) {
          if (inAnyCol(x, y)) return false;
          const al = r2.hz ? x : y; if (al < r2.st + g || al > r2.st + r2.runLen - g) continue; // 끝 한 칸은 바닥 여유
          const i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
          const k = j * G.W + i; if (Kill[k] || (!M[k] && !colM[k])) return false;
        }
        for (const o of badNb(r2)) if (!before.has(o)) return false; // 원래 없던 통로 문제만 막아요
        return true;
      };
      let shifted = 0, trimmed = 0, gone = 0;
      for (const r2 of rs) {
        if (r2.dead) continue;
        for (let guard = 0; guard < 4; guard++) {
          const hs = hits(r2); if (!hs.length) break;
          const c = hs[0], [p0, p1] = r2.hz ? [c.x0, c.x1] : [c.y0, c.y1], [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1];
          const ovS = p1 - r2.st, ovE = r2.st + r2.runLen - p0; // 줄 앞끝·뒤끝 쪽으로 겹친 길이
          const exV = (r2.geS || r2.geE) ? (GE_W - CEN_D) / 2 : 0, ovV0 = w1 - (r2.v - exV), ovV1 = r2.v + CEN_D + exV - w0; // 옆으로 겹친 폭
          const save = { st: r2.st, v: r2.v, runLen: r2.runLen, mods: r2.mods.slice() };
          const tries = [];
          if (Math.min(ovS, ovE) <= 300) tries.push(ovS <= ovE ? { st: r2.st + ovS } : { st: r2.st - ovE });
          if (Math.min(ovV0, ovV1) <= 150) tries.push(ovV0 <= ovV1 ? { v: r2.v + ovV0 } : { v: r2.v - ovV1 });
          let done = false;
          const before = badNb(r2);
          for (const t of tries) { Object.assign(r2, save, t); if (okHere(r2, before)) { done = true; shifted++; break; } }
          if (done) break;
          Object.assign(r2, save);
          // 옮길 수 없으면 겹친 쪽 끝 칸을 빼요
          const fromStart = ovS <= ovE;
          if (r2.mods.length <= 2) { r2.dead = true; gone++; break; }
          const m = fromStart ? r2.mods.shift() : r2.mods.pop(); r2.runLen -= m; if (fromStart) r2.st += m;
          trimmed++;
        }
      }
      if (shifted || trimmed || gone) {
        bestC.rs = rs.filter((r2) => !r2.dead);
        notes.push(`기둥 바깥 외곽선(마감선)에 겹치던 곤돌라 ${shifted + trimmed + gone}곳은 겹친 만큼 옮기거나(${shifted}) 그쪽 끝 칸을 뺐어요(${trimmed}${gone ? `, 2칸이 안 남아 뺀 줄 ${gone}` : ""}).`);
      }
    }
    // ---- 기둥에 맞닿은 끝은 엔드가 아니에요 (user 12-30 스퀘어원): 모든 단계가 끝난 뒤 ----
    if (bestC && bestC.rs.length && colGrid.cols.length && opt.colEndNoGE !== false) {
      const rs = bestC.rs, cols = colGrid.cols.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 1500).map((c) => (c.tb ? c.tb : c));
      const laneOf = (r2, c) => { const [w0, w1] = r2.hz ? [c.y0, c.y1] : [c.x0, c.x1]; return Math.min(w1, r2.v + CEN_D) - Math.max(w0, r2.v) >= 0.5 * (w1 - w0); };
      const pOf = (r2, c) => (r2.hz ? [c.x0, c.x1] : [c.y0, c.y1]);
      // 기둥에 맞닿은 끝은 엔드가 아니에요 (user 12-30): 기둥 너머로 이어지는 줄이 없는데 줄 끝 엔드가 기둥에 붙어 있으면
      // 그 엔드를 빼고 줄을 기둥 쪽으로 엔드 폭만큼 옮겨 곤돌라가 기둥에 바로 닿게 해요(빈 자리는 반대쪽 끝에 생겨요)
      let geOff = 0;
      for (const r2 of rs) {
        if (r2.dead || !r2.mods.length || r2.loneGE) continue; // 주동선 끝 띠 줄도 같아요
        for (const atEnd of [true, false]) {
          if (!(atEnd ? r2.geE : r2.geS)) continue;
          const end = atEnd ? r2.st + r2.runLen : r2.st;
          const c = cols.find((c2) => laneOf(r2, c2) && (atEnd ? pOf(r2, c2)[0] - end >= -100 && pOf(r2, c2)[0] - end <= 200 : end - pOf(r2, c2)[1] >= -100 && end - pOf(r2, c2)[1] <= 200));
          if (!c) continue;
          const [p0, p1] = pOf(r2, c);
          if (rs.some((o) => o !== r2 && !o.dead && o.hz === r2.hz && Math.abs(o.v - r2.v) < 30 && (atEnd ? o.st >= p1 - 1 && o.st - p1 < 1500 : o.st + o.runLen <= p0 + 1 && p0 - (o.st + o.runLen) < 1500))) continue;
          // 기둥에 겹쳐 있던 만큼은 덜 옮겨 곤돌라 끝이 기둥 면에 딱 맞게
          const ovl = Math.max(0, atEnd ? end - p0 : p1 - end);
          r2.runLen -= GE_D;
          if (atEnd) { r2.geE = false; r2.st += GE_D - ovl; } else { r2.geS = false; r2.st += ovl; }
          r2.useGE = r2.geS || r2.geE;
          r2.mods = ordMods(r2.mods, r2.geS, r2.geE);
          geOff++;
        }
      }
      if (geOff) notes.push(`기둥에 맞닿은 줄 끝 엔드 ${geOff}곳은 엔드를 빼고 곤돌라가 기둥에 바로 닿게 했어요(기둥 너머로 이어지는 줄이 없는 곳).`);
    }
    if (bestC) {
      // runs close to wall gondolas (and not on the 주동선) are the high ones
      const dW = edt(G, wallCell);
      const nearWallG = (r2) => {
        const lim = (opt.perim + 300) / g;
        const P2 = (u, v) => r2.hz ? { x: u, y: v } : { x: v, y: u };
        for (let t = r2.st; t <= r2.st + r2.runLen; t += 200) for (const v of [r2.v, r2.v + CEN_D]) {
          const q = P2(t, v), i = G.ix(q.x), j = G.iy(q.y); if (i >= 0 && j >= 0 && i < G.W && j < G.H && dW[j * G.W + i] <= lim) return true;
        }
        for (const t of [r2.st, r2.st + r2.runLen]) for (let v = r2.v; v <= r2.v + CEN_D; v += 200) {
          const q = P2(t, v), i = G.ix(q.x), j = G.iy(q.y); if (i >= 0 && j >= 0 && i < G.W && j < G.H && dW[j * G.W + i] <= lim) return true;
        }
        return false;
      };
      // 거리가 멀어도 벽면 집기를 바로 마주보는 아일랜드(사이에 다른 줄·막힌 곳이 없음 — 주동선은 괜찮음, 4m 안)는 벽면집기 앞 아일랜드로 봐요 (user 12-30)
      const RG = new Uint8Array(G.N);
      for (const r2 of bestC.rs) {
        const a = r2.hz ? [r2.st, r2.v, r2.st + r2.runLen, r2.v + CEN_D] : [r2.v, r2.st, r2.v + CEN_D, r2.st + r2.runLen];
        for (let j = Math.max(0, G.iy(a[1])); j <= Math.min(G.H - 1, G.iy(a[3])); j++) for (let i = Math.max(0, G.ix(a[0])); i <= Math.min(G.W - 1, G.ix(a[2])); i++) RG[j * G.W + i] = 1;
      }
      const facesWallG = (r2) => {
        const a = r2.hz ? [r2.st, r2.v, r2.st + r2.runLen, r2.v + CEN_D] : [r2.v, r2.st, r2.v + CEN_D, r2.st + r2.runLen];
        const ray = (x, y, dx, dy) => {
          for (let d = g * 1.5; d <= 4000; d += g / 2) {
            const i = G.ix(x + dx * d), j = G.iy(y + dy * d); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
            const k = j * G.W + i;
            if (wallCell[k]) return true;
            // 벽면 집기 사이에 선 기둥(바로 옆 1.5m 안에 벽면 집기가 있는 기둥)을 마주봐도 벽면집기 앞으로 봐요 (12-30 스퀘어원 오른쪽)
            // 기둥 테두리 선(O)이 기둥 상자 바로 앞에 걸린 경우: 300 안에 기둥이 있으면 기둥으로 봐요
            let dc = -1; if (O[k] && !wallCell[k]) for (let e2 = 0; e2 <= 300; e2 += 50) if (inAnyCol(x + dx * (d + e2), y + dy * (d + e2))) { dc = d + e2; break; }
            if (dc >= 0) d = dc;
            if (inAnyCol(x + dx * d, y + dy * d)) {
              if (dW[k] * g <= 1500) return true;
              // 벽에 붙은 기둥: 기둥을 지나 1.5m 안에 벽(바닥 끝)이나 벽면 집기가 나오면 벽면 앞으로 봐요
              // (기둥 상자를 지난 뒤 바닥이 아닌 곳이 600 넘게 이어지거나 벽면 집기가 나오면 벽, 바닥·다른 줄이 나오면 아님)
              let off = 0;
              for (let d2 = d; d2 <= d + 3000; d2 += g / 2) {
                const i2 = G.ix(x + dx * d2), j2 = G.iy(y + dy * d2); if (i2 < 0 || j2 < 0 || i2 >= G.W || j2 >= G.H) return true;
                const k2 = j2 * G.W + i2; if (inAnyCol(x + dx * d2, y + dy * d2)) { off = 0; continue; }
                if (wallCell[k2]) return true;
                if (S[k2] || RG[k2]) return false;
                off += g / 2; if (off >= 600) return true;
              }
              return false;
            }
            if (RG[k] || !S[k] || O[k]) return false; // 주동선은 사이에 있어도 괜찮아요 (12-30 스퀘어원 위쪽)
          }
          return false;
        };
        const side = (pts, dx, dy) => { let hit = 0; for (const [x, y] of pts) if (ray(x, y, dx, dy)) hit++; return pts.length && hit / pts.length >= 0.5; };
        const along = (x0, x1, n) => Array.from({ length: n }, (_, k) => x0 + (x1 - x0) * (k + 0.5) / n);
        const nx = Math.max(3, Math.round((a[2] - a[0]) / 400)), ny = Math.max(3, Math.round((a[3] - a[1]) / 400));
        return side(along(a[1], a[3], ny).map((y) => [a[0], y]), -1, 0) || side(along(a[1], a[3], ny).map((y) => [a[2], y]), 1, 0)
          || side(along(a[0], a[2], nx).map((x) => [x, a[1]]), 0, -1) || side(along(a[0], a[2], nx).map((x) => [x, a[3]]), 0, 1);
      };
      bestC.rs.forEach((r2) => { r2.high = nearWallG(r2) || facesWallG(r2); });
      // 와이드 순서·엔드 (user 12-31 다시 정리):
      //  · 엔드가 한쪽만: 엔드 쪽이 짧은 곤돌라 (ordMods)
      //  · 엔드가 양쪽: 입구 쪽이 짧은 곤돌라, 입구가 없으면 주동선 쪽이 짧은 곤돌라 (먼 쪽으로 갈수록 넓게)
      //  · 엔드가 하나도 없는 줄은 두지 않아요: 같은 방향으로 선 양옆 아일랜드의 엔드와 같은 쪽 끝에 엔드를 세워요
      //    (벽·벽면 곤돌라를 마주보는 끝, 기둥에 닿은 끝은 빼요). 줄 길이는 그대로, 엔드 자리만큼 칸을 다시 채워요
      {
        const rs = bestC.rs, lim = opt.perim + 1000;
        const live = (o) => !o.dead && o.mods && o.mods.length;
        const faceWallE = (r2, atEnd) => {
          if (spineAhead(r2, atEnd, lim)) return false; // 주동선이 지나가면 엔드를 세워요
          const e = atEnd ? r2.st + r2.runLen : r2.st, dir = atEnd ? 1 : -1;
          for (let d = 25; d <= lim; d += 25) {
            let wall = false, busy = false;
            for (let w = r2.v + 100; w <= r2.v + CEN_D - 100; w += 100) {
              const u = e + dir * d, x = r2.hz ? u : w, y = r2.hz ? w : u, i = G.ix(x), j = G.iy(y);
              if (i < 0 || j < 0 || i >= G.W || j >= G.H) { wall = true; break; }
              const k = j * G.W + i;
              // 매장 안에 선 기둥(테두리 선 포함)을 마주보는 건 벽이 아니에요: 엔드를 둬도 돼요
              if (!wallCell[k] && colGrid.cols.some((c) => x > c.x0 - 300 && x < c.x1 + 300 && y > c.y0 - 300 && y < c.y1 + 300)) { busy = true; continue; }
              if (!S[k] || O[k] || wallCell[k]) wall = true; else if (occ[k] === 1) busy = true;
            }
            if (wall) return true;
            if (busy) return false;
            const u = e + dir * d; if (rs.some((o) => o !== r2 && live(o) && o.hz === r2.hz && Math.abs(o.v - r2.v) < CEN_D && u > o.st && u < o.st + o.runLen)) return false;
          }
          return false;
        };
        // 끝 앞이 통로예요? (900 안에 벽·선·곤돌라·다른 줄이 없거나, 주동선이 지나가요) — user 12-31: 기둥에 붙었다고 무조건 엔드가 아니라 통로·주동선·입구 앞일 때만
        const aisleAhead = (r2, atEnd) => {
          if (spineAhead(r2, atEnd, lim)) return true;
          if (entrance) { const u = atEnd ? r2.st + r2.runLen : r2.st, w = r2.v + CEN_D / 2, p = r2.hz ? { x: u, y: w } : { x: w, y: u }; if (Math.hypot(p.x - entrance.x, p.y - entrance.y) < 2500) return true; }
          const e = atEnd ? r2.st + r2.runLen : r2.st, dir = atEnd ? 1 : -1, need = opt.aisle || 950;
          for (let d = 25; d <= need; d += 25) {
            for (let w = r2.v + 50; w <= r2.v + CEN_D - 50; w += 100) {
              const u = e + dir * d, x = r2.hz ? u : w, y = r2.hz ? w : u, i = G.ix(x), j = G.iy(y);
              if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
              const k = j * G.W + i; if (!S[k] || O[k] || wallCell[k] || occ[k] === 1 || inAnyCol(x, y)) return false;
            }
            const u = e + dir * d;
            if (rs.some((o) => o !== r2 && live(o) && (o.hz === r2.hz ? (Math.abs(o.v - r2.v) < CEN_D && u > o.st && u < o.st + o.runLen) : (u > o.v && u < o.v + CEN_D && r2.v + CEN_D > o.st && r2.v < o.st + o.runLen)))) return false;
          }
          return true;
        };
        const touchCol = (r2, atEnd) => {
          const e = atEnd ? r2.st + r2.runLen : r2.st, dir = atEnd ? 1 : -1;
          for (let d = 5; d <= 250; d += 25) for (let w = r2.v + 50; w <= r2.v + CEN_D - 50; w += 100) { const u = e + dir * d; if (inAnyCol(r2.hz ? u : w, r2.hz ? w : u)) return true; }
          return false;
        };
        // 기준점: 입구, 없으면 가장 가까운 (줄을 가로지르는) 주동선
        const endPt = (r2, atEnd) => { const u = atEnd ? r2.st + r2.runLen : r2.st, w = r2.v + CEN_D / 2; return r2.hz ? { x: u, y: w } : { x: w, y: u }; };
        const refDist = (r2, atEnd) => {
          const p = endPt(r2, atEnd);
          if (entrance) return Math.hypot(p.x - entrance.x, p.y - entrance.y);
          let best = Infinity;
          for (const sp of allSpines) { const across = r2.hz ? !sp.alongX : sp.alongX; if (!across) continue; const c = (sp.lo + sp.hi) / 2; best = Math.min(best, Math.abs((r2.hz ? p.x : p.y) - c)); }
          return best;
        };
        // 기둥에 붙은 한 칸짜리 조각(줄이 기둥을 지나 이어 세운 것)은 반대쪽이 통로면 엔드로 바꿔요 (user 12-31 강서 G-6-15)
        let toGE = 0;
        for (const r2 of rs) {
          if (!live(r2) || r2.band || r2.loneGE || r2.geS || r2.geE || r2.mods.length !== 1) continue;
          const cS = touchCol(r2, false), cE = touchCol(r2, true); if (cS === cE) continue;
          if (cE ? faceWallE(r2, false) : faceWallE(r2, true)) continue;
          if (!aisleAhead(r2, !cE)) continue; // 반대쪽이 통로·주동선·입구 앞일 때만
          if (cE) { const face = r2.st + r2.runLen; r2.st = face - GE_D; r2.runLen = GE_D + POST; r2.geS = true; r2.geE = false; } // 엔드 뒤가 기둥 면에 딱 붙게
          else { const face = r2.st; r2.st = face - POST; r2.runLen = POST + GE_D; r2.geS = false; r2.geE = true; }
          r2.mods = []; r2.useGE = true; r2.loneGE = true; toGE++;
        }
        if (toGE) notes.push(`기둥에 붙은 한 칸짜리 조각 ${toGE}곳은 통로 쪽을 보는 엔드로 바꿨어요.`);
        // 옆 줄들 끝선 맞춤 (user 12-31 강서 하얀 선): 같은 방향 양옆 줄의 끝이 한 선에 모여 있는데 이 줄만 짧으면,
        // 반대쪽 끝(기둥에 붙은 쪽)은 그대로 두고 그 선까지 늘려요. 늘린 끝 앞에 가로 통로(opt.cross, 1200)가 안 남으면 안 늘려요
        let toLine = 0;
        if (opt.alignEnds !== false) for (const r2 of rs) {
          if (!live(r2) || r2.band || r2.loneGE || r2.bridge) continue;
          for (const atEnd of [true, false]) {
            const e = atEnd ? r2.st + r2.runLen : r2.st, dir = atEnd ? 1 : -1;
            const nb = (sg) => { let b = null; for (const o of rs) { if (o === r2 || !live(o) || o.hz !== r2.hz || o.band || o.loneGE) continue; const dv = (o.v - r2.v) * sg; if (dv < CEN_D - 5 || dv > 2 * CEN_D + opt.aisleMax + 60) continue; if (Math.min(o.st + o.runLen, r2.st + r2.runLen) - Math.max(o.st, r2.st) < 1500) continue; if (!b || dv < b.dv) b = { o, dv }; } return b && b.o; };
            const ns = [nb(1), nb(-1)].filter(Boolean); if (!ns.length) continue;
            const ends = ns.map((o) => atEnd ? o.st + o.runLen : o.st);
            if (Math.max(...ends) - Math.min(...ends) > 30) continue;
            const T = atEnd ? Math.min(...ends) : Math.max(...ends), grow = (T - e) * dir;
            if (grow < 60 || grow > 1500) continue;
            const ge = ns.every((o) => atEnd ? o.geE : o.geS) || (atEnd ? r2.geE : r2.geS);
            // 늘릴 자리와 그 앞 가로 통로가 비어 있어요?
            const need = opt.cross || 1200; let ok = true;
            for (let d = 25; d <= grow + need && ok; d += 25) {
              const u = e + dir * d;
              for (let w = r2.v + 50; w <= r2.v + CEN_D - 50; w += 100) {
                const x = r2.hz ? u : w, y = r2.hz ? w : u, i = G.ix(x), j = G.iy(y);
                if (i < 0 || j < 0 || i >= G.W || j >= G.H) { ok = false; break; }
                const k2 = j * G.W + i; if (!S[k2] || O[k2] || wallCell[k2] || occ[k2] === 1 || inAnyCol(x, y)) { ok = false; break; }
              }
              if (ok && rs.some((o) => o !== r2 && live(o) && (o.hz === r2.hz ? (Math.abs(o.v - r2.v) < CEN_D && u > o.st && u < o.st + o.runLen) : (u > o.v && u < o.v + CEN_D && r2.v + CEN_D > o.st && r2.v < o.st + o.runLen)))) ok = false;
            }
            if (!ok) continue;
            const gS = atEnd ? r2.geS : ge, gE = atEnd ? ge : r2.geE, nG = (gS ? 1 : 0) + (gE ? 1 : 0);
            const mods = fillCenter(r2.runLen + grow - POST - nG * GE_D, opt.maxUnits - nG);
            if (!mods || !mods.length) continue;
            const L = mods.reduce((x, y) => x + y, 0) + POST + nG * GE_D;
            if (L <= r2.runLen + 1) continue;
            if (!atEnd) r2.st = r2.st + r2.runLen - L;
            r2.runLen = L; r2.geS = gS; r2.geE = gE; r2.useGE = r2.useGE || nG > 0;
            r2.mods = nG ? ordMods(mods, gS, gE) : mods; toLine++;
            break;
          }
        }
        if (toLine) notes.push(`옆 줄들 끝선보다 짧던 줄 ${toLine}곳은 기둥 쪽 끝은 그대로 두고 끝선까지 늘렸어요(앞에 가로 통로 ${opt.cross || 1200} 확보될 때만).`);
        // 엔드가 한쪽만 있는 줄: 다른 쪽 끝이 벽·벽면 곤돌라를 마주보지 않고 기둥에도 닿지 않으면(통로·주동선) 그쪽에도 엔드 (user 12-31 강서 1500 줄)
        let both = 0;
        for (const r2 of rs) {
          if (!live(r2) || r2.band || r2.loneGE || r2.bridge || r2.geS === r2.geE || opt.ge === false) continue;
          const atEnd = !r2.geE; // 엔드가 없는 쪽
          if (touchCol(r2, atEnd) || faceWallE(r2, atEnd) || !aisleAhead(r2, atEnd)) continue;
          const mods = fillCenter(r2.runLen - POST - 2 * GE_D, opt.maxUnits - 2);
          if (!mods || !mods.length) continue;
          const L = mods.reduce((x, y) => x + y, 0) + POST + 2 * GE_D;
          if (atEnd) { /* 엔드가 있던 시작 쪽은 그대로 */ } else r2.st += r2.runLen - L;
          r2.runLen = L; r2.geS = true; r2.geE = true; r2.mods = ordMods(mods, true, true); both++;
        }
        if (both) notes.push(`엔드가 한쪽만 있던 줄 ${both}곳은 통로(주동선)를 마주보는 다른 쪽 끝에도 엔드를 세웠어요.`);
        let added = 0;
        // 오른쪽(가까운) 아일랜드부터 차례로: 엔드를 새로 세운 줄도 다음 줄의 본보기가 돼요 (user 12-31 영종도)
        const todo = new Set(rs.filter((r2) => live(r2) && !r2.band && !r2.loneGE && !r2.geS && !r2.geE));
        if (opt.ge === false || opt.noGEFill === false) todo.clear();
        for (let guard = 0; todo.size && guard < 50; guard++) {
          // 엔드가 한쪽만 있는 같은 방향 줄(길이 방향으로 겹침) 중 가장 가까운 것을 본보기로
          let pick = null;
          for (const r2 of todo) {
            for (const o of rs) {
              if (o === r2 || !live(o) || o.hz !== r2.hz || todo.has(o) || o.geS === o.geE) continue;
              if (Math.min(o.st + o.runLen, r2.st + r2.runLen) - Math.max(o.st, r2.st) < 300) continue;
              const dv = Math.abs(o.v - r2.v); if (!pick || dv < pick.dv) pick = { r2, o, dv };
            }
          }
          let r2, atEnd;
          if (pick) { r2 = pick.r2; atEnd = !!pick.o.geE; }
          else { // 본보기가 없으면 입구(없으면 주동선)에 가까운 끝
            r2 = todo.values().next().value; const dS = refDist(r2, false), dE = refDist(r2, true);
            if (!isFinite(dS) && !isFinite(dE)) { todo.delete(r2); continue; } atEnd = dE < dS;
          }
          todo.delete(r2);
          const colS = touchCol(r2, false), colE = touchCol(r2, true), fwS = faceWallE(r2, false), fwE = faceWallE(r2, true);
          // 기둥에 닿은 끝은 안 돼요. 벽을 마주보는 끝은 반대쪽이 비어 있으면 그쪽으로, 양쪽 다 벽이면 본보기를 따라요
          // 한쪽은 기둥에 딱 붙고 다른 쪽은 벽(벽면 곤돌라)을 마주보면 엔드 없는 아일랜드로 둬요 (user 12-31)
          if ((colS && fwE) || (colE && fwS)) continue;
          const okS = !colS && (!fwS || fwE), okE = !colE && (!fwE || fwS);
          if (atEnd ? !okE : !okS) { if (atEnd ? okS : okE) atEnd = !atEnd; else continue; }
          const mods = fillCenter(r2.runLen - POST - GE_D, opt.maxUnits - 1);
          if (!mods || !mods.length) continue;
          const L = mods.reduce((x, y) => x + y, 0) + POST + GE_D;
          if (!atEnd) r2.st += r2.runLen - L;
          r2.runLen = L; r2.geS = !atEnd; r2.geE = atEnd; r2.useGE = true; r2.mods = ordMods(mods, r2.geS, r2.geE); added++;
        }
        if (added) notes.push(`엔드가 하나도 없던 줄 ${added}곳은 양옆 아일랜드와 같은 쪽 끝에 엔드를 세웠어요(줄 길이는 그대로, 칸을 다시 채움).`);
        // 방향이 다른 아일랜드끼리도 간격 (user 12-31 강서): 한 줄 끝이 다른 줄 옆면을 950(아일랜드 간격 최소)보다 가깝게 보면,
        // 끝이 상대를 향한 줄을 모자란 만큼 줄여요(칸을 다시 채움, 엔드는 그대로). 남는 칸이 없으면 그 줄은 빼요
        {
          const need = opt.aisle || 950; let fixedP = 0, dropped = 0;
          const box = (q) => q.hz ? [q.st, q.v, q.st + q.runLen, q.v + CEN_D] : [q.v, q.st, q.v + CEN_D, q.st + q.runLen];
          for (let it = 0; it < 3; it++) for (const a of rs) {
            if (!live(a)) continue;
            for (const b of rs) {
              if (a === b || !live(b) || a.hz === b.hz) continue;
              const A = box(a), B = box(b);
              // a의 줄 방향(끝)으로 b와 떨어진 거리, 옆 방향으로는 겹쳐야 해요
              const ovSide = a.hz ? Math.min(A[3], B[3]) - Math.max(A[1], B[1]) : Math.min(A[2], B[2]) - Math.max(A[0], B[0]);
              const gEnd = a.hz ? (B[0] >= A[2] - 1 ? B[0] - A[2] : A[0] >= B[2] - 1 ? A[0] - B[2] : -1) : (B[1] >= A[3] - 1 ? B[1] - A[3] : A[1] >= B[3] - 1 ? A[1] - B[3] : -1);
              if (gEnd < 0) continue;
              let cut;
              if (ovSide > 0) { if (gEnd >= need - 1) continue; cut = need - gEnd; }
              else {
                // 모서리끼리 비스듬히 가까운 곳 (user 12-31 강서: 가로 줄 엔드가 세로 줄 끝 사이 통로 모서리에 251): 짧은 줄을 줄여 대각선 거리도 need 이상
                const gSide = -ovSide; if (gSide >= need - 1 || Math.hypot(gEnd, gSide) >= need - 1) continue;
                if (a.runLen > b.runLen) continue; // 긴 줄은 두고 짧은 줄을 줄여요 (짝을 바꿔 다시 봐요)
                cut = Math.sqrt(need * need - gSide * gSide) - gEnd + 1;
              }
              const atEnd = a.hz ? B[0] >= A[2] - 1 : B[1] >= A[3] - 1;
              const nG = (a.geS ? 1 : 0) + (a.geE ? 1 : 0), newLen = a.runLen - cut;
              const mods = a.loneGE ? null : fillCenter(newLen - POST - nG * GE_D, opt.maxUnits - nG);
              if (!mods || !mods.length) { a.dead = true; dropped++; break; }
              const L = mods.reduce((x, y) => x + y, 0) + POST + nG * GE_D;
              if (!atEnd) a.st += a.runLen - L;
              a.runLen = L; a.mods = ordMods(mods, a.geS, a.geE); fixedP++;
            }
          }
          if (fixedP || dropped) notes.push(`방향이 다른 아일랜드끼리 ${need}보다 가깝던 곳 ${fixedP + dropped}곳은 끝이 마주보는 줄을 줄였어요${dropped ? `(칸이 안 남아 뺀 줄 ${dropped})` : ""}.`);
        }
        // 양쪽 엔드: 입구(없으면 주동선)에 가까운 끝이 짧은 곤돌라
        for (const r2 of rs) {
          delete r2.wideAt;
          if (!live(r2) || !r2.geS || !r2.geE || new Set(r2.mods).size < 2) continue;
          const dS = refDist(r2, false), dE = refDist(r2, true); if (!isFinite(dS) && !isFinite(dE)) continue;
          r2.wideAt = dS <= dE ? "E" : "S"; // 먼 쪽이 넓게
        }
        // 엔드 없는 줄: 와이드 순서는 엔드가 있는 가장 가까운 옆 아일랜드와 같게 (짧은 곤돌라가 같은 쪽, user 12-31)
        for (const r2 of rs) {
          if (!live(r2) || r2.geS || r2.geE || new Set(r2.mods).size < 2) continue;
          let best = null;
          for (const o of rs) {
            if (o === r2 || !live(o) || o.hz !== r2.hz || (!o.geS && !o.geE)) continue;
            if (Math.min(o.st + o.runLen, r2.st + r2.runLen) - Math.max(o.st, r2.st) < 300) continue;
            const dv = Math.abs(o.v - r2.v); if (!best || dv < best.dv) best = { o, dv };
          }
          if (!best) continue;
          const o = best.o;
          const narrowAtEnd = o.geS && o.geE ? o.wideAt === "S" : !!o.geE; // 옆 줄의 짧은 곤돌라 쪽
          r2.wideAt = narrowAtEnd ? "S" : "E";
        }
      }
      var halfCols = 0;
      for (const r2 of bestC.rs) {
        if (r2.dead || (!r2.loneGE && (!r2.mods || !r2.mods.length) && !r2.geS && !r2.geE)) continue; // 뺀 줄은 놓지 않아요 (12-31)
        const hz = r2.hz;
        const P = (u, v) => hz ? { x: u, y: v } : { x: v, y: u };
        const ux = hz ? 1 : 0, uy = hz ? 0 : 1;
        const run = { units: [] };
        const vc = r2.v + CEN_D / 2;
        // runs lining the 주동선 use the 주동선 height; otherwise runs next to wall gondolas are high
        let H = r2.high ? opt.highH : opt.centerH;

        if (opt.mainH && spine && !r2.band) { // the band at the 주동선's end follows the wall rule (next to wall gondolas → high)
          const t0 = r2.st, t1 = r2.st + r2.runLen, v0 = r2.v, v1 = r2.v + CEN_D;
          // spine coordinate range in (u,v) terms
          const near = allSpines.some((sp) => {
            const across = hz ? !sp.alongX : sp.alongX; // 주동선 perpendicular to runs → compare u
            const hw = (sp.w || opt.main) / 2;
            if (sp.a0 != null && (across ? !(v0 < sp.a1 + hw && v1 > sp.a0 - hw) : !(t0 < sp.a1 + hw && t1 > sp.a0 - hw))) return false; // a drawn piece only reaches as far as drawn
            return across ? (Math.abs(t1 - sp.lo) < 300 || Math.abs(t0 - sp.hi) < 300) : (Math.abs(v1 - sp.lo) < 300 || Math.abs(v0 - sp.hi) < 300);
          });
          // a single run reaching from the wall gondolas to the 주동선 counts as next to the wall → high
          if (near && !(r2.high && r2.attached)) { H = opt.mainH; run.main = true; }
        }
        let t = r2.st;
        if (r2.geS) {
          const c = P(t + GE_D / 2, vc);
          const u = { code: `GE-${GE_N}-${H}`, kind: "ge", cx: c.x, cy: c.y, ux: -uy, uy: ux, w: GE_W, d: GE_D, faces: 1 };
          u.nx = -ux; u.ny = -uy; u.rot = Math.atan2(u.ny, u.nx) * 180 / Math.PI - 90; u.pts = rect(c.x, c.y, -u.ny, u.nx, GE_W, GE_D);
          u.ins = { x: c.x - u.nx * GE_D / 2, y: c.y - u.ny * GE_D / 2, rot: Math.atan2(u.ny, u.nx) * 180 / Math.PI + 90 };
          if (run.main) u.main = true; if (r2.high && !run.main) u.high = true; units.push(u); run.units.push(u); t += GE_D;
        }
        for (const m of (r2.wideAt && r2.geS === r2.geE ? r2.mods.slice().sort((x, y) => (r2.wideAt === "S" ? y - x : x - y)) : ordMods(r2.mods, r2.geS, r2.geE))) {
          const c = P(t + (m + POST) / 2, vc);
          const u = { code: `G-${m / 100}-${H}`, kind: "center", cx: c.x, cy: c.y, ux, uy, w: m + POST, d: CEN_D, faces: 2, rot: hz ? 0 : 90 };
          u.pts = rect(c.x, c.y, ux, uy, m + POST, CEN_D);
          const st0 = P(t, vc); u.ins = { x: st0.x, y: st0.y, rot: hz ? 0 : 90 };
          if (run.main) u.main = true; if (r2.high && !run.main) u.high = true; units.push(u); run.units.push(u); t += m;
        }
        t += POST;
        if (r2.geE) {
          const c = P(t + GE_D / 2, vc);
          const u = { code: `GE-${GE_N}-${H}`, kind: "ge", cx: c.x, cy: c.y, w: GE_W, d: GE_D, faces: 1 };
          u.nx = ux; u.ny = uy; u.rot = Math.atan2(u.ny, u.nx) * 180 / Math.PI - 90; u.pts = rect(c.x, c.y, -u.ny, u.nx, GE_W, GE_D);
          u.ins = { x: c.x - u.nx * GE_D / 2, y: c.y - u.ny * GE_D / 2, rot: Math.atan2(u.ny, u.nx) * 180 / Math.PI + 90 };
          if (run.main) u.main = true; if (r2.high && !run.main) u.high = true; units.push(u); run.units.push(u);
        }
        // a column covering one side of the run's end: the other side goes on with a one-sided GE-6 (faces out,
        // its back against the column) — real layouts tuck the column in like that
        if (opt.halfCol !== false && !r2.band && !r2.loneGE) for (const sgn of [1, -1]) {
          if (sgn > 0 ? r2.geE : r2.geS) continue;
          const ue = sgn > 0 ? r2.st + r2.runLen : r2.st;
          // the neighbouring rows' ends on this side: the GE is as long as it takes to line up with them
          const ends = bestC.rs.filter((o) => o !== r2 && o.hz === hz && Math.abs(o.v - r2.v) <= 2 * (CEN_D + opt.aisleMax) + 50)
            .map((o) => (sgn > 0 ? o.st + o.runLen : o.st)).filter((e) => sgn * (e - ue) > 100 && sgn * (e - ue) < 1100);
          const target = ends.length ? ends.sort((a, b) => a - b)[ends.length >> 1] : null;
          let placed = false;
          for (const c of colGrid.cols) {
            if (placed) break;
            const cu0 = hz ? c.x0 : c.y0, cu1 = hz ? c.x1 : c.y1, cv0 = hz ? c.y0 : c.x0, cv1 = hz ? c.y1 : c.x1;
            // the column starts right at the run's end
            const near = sgn > 0 ? cu0 - ue : ue - cu1; if (near < -50 || near > 200) continue;
            // the row goes on beyond the column (a piece flush on its far side): no end unit at the column
            if (bestC.rs.some((o) => o !== r2 && o.hz === hz && Math.abs(o.v - r2.v) < 50 && (sgn > 0 ? Math.abs(o.st - cu1) < 250 : Math.abs(o.st + o.runLen - cu0) < 250))) continue;
            const v0 = r2.v, v1 = r2.v + CEN_D;
            let side = 0; // -1: free half at v0 (column above), +1: free half at v1
            if (cv0 >= v0 + GE_D - 30 && cv0 < v1 && cv1 > v1 - 50) side = -1;
            else if (cv1 <= v1 - GE_D + 30 && cv1 > v0 && cv0 < v0 + 50) side = 1;
            if (!side) continue;
            const g0 = side < 0 ? v0 : v1 - GE_D, g1 = g0 + GE_D;
            // GE-9 / 7 / 6: the longest that fits and doesn't run past the neighbours' end (without neighbours:
            // no longer than the column)
            const lim = target != null ? Math.abs(target - ue) + 60 : (sgn > 0 ? cu1 - ue : ue - cu0) + 100;
            for (const HW of WIDE9 ? [925] : GE7 ? [725] : [925, 725, 625]) {
              if (HW > lim) continue;
              const s0 = Math.min(ue, ue + sgn * HW), s1 = Math.max(ue, ue + sgn * HW);
              let ok = true;
              for (let t = s0 + 25; t < s1 && ok; t += 50) for (let w = g0 + 25; w < g1 && ok; w += 50) {
                const q = P(t, w), i = G.ix(q.x), j = G.iy(q.y);
                if (i < 0 || j < 0 || i >= G.W || j >= G.H) { ok = false; break; }
                const k = j * G.W + i;
                if (q.x > c.x0 + 10 && q.x < c.x1 - 10 && q.y > c.y0 + 10 && q.y < c.y1 - 10) { ok = false; break; }
                if (!(A[k] || colM[k])) ok = false;
              }
              const ra = P(s0, g0), rb = P(s1, g1), bx0 = Math.min(ra.x, rb.x) + 10, bx1 = Math.max(ra.x, rb.x) - 10, by0 = Math.min(ra.y, rb.y) + 10, by1 = Math.max(ra.y, rb.y) - 10;
              if (!ok || units.some((u) => { const xs = u.pts.map((p) => p.x), ys = u.pts.map((p) => p.y); return Math.min(...xs) < bx1 && Math.max(...xs) > bx0 && Math.min(...ys) < by1 && Math.max(...ys) > by0; })) continue;
              const cc = P((s0 + s1) / 2, (g0 + g1) / 2);
              const nv = side < 0 ? -1 : 1; // faces out of the run's side, away from the column
              const nx = hz ? 0 : nv, ny = hz ? nv : 0;
              const u = { code: `GE-${HW === 925 ? 9 : HW === 725 ? 7 : 6}-${H}`, kind: "ge", cx: cc.x, cy: cc.y, w: HW, d: GE_D, faces: 1, half: true };
              u.nx = nx; u.ny = ny; u.rot = Math.atan2(ny, nx) * 180 / Math.PI - 90; u.pts = rect(cc.x, cc.y, -ny, nx, HW, GE_D);
              u.ins = { x: cc.x - nx * GE_D / 2, y: cc.y - ny * GE_D / 2, rot: Math.atan2(ny, nx) * 180 / Math.PI + 90 };
              if (run.main) u.main = true; if (r2.high && !run.main) u.high = true;
              units.push(u); run.units.push(u); halfCols++; placed = true;
              break;
            }
          }
        }
        centerRuns.push(run);
      }
    }

    if (opt.debug && typeof halfCols !== "undefined") console.log("halfCols", halfCols);
    // ---- a slanted corridor (two parallel walls at an angle, too narrow for wall gondolas on both sides plus a
    // center run): a center run along the corridor and wall gondolas on one side only — as drawn in finished layouts
    // (원주단계2: stair wall | 1350 | center run | 1250 | wall gondolas). A center run has 2 faces a module.
    let slantRuns = 0, slantLoss = 0;
    if (opt.slantCorridor !== false) {
      const runInfo = wallRuns.filter((r) => r.units.length).map((r) => {
        const u0 = r.units[0], ux = u0.ux, uy = u0.uy, nx = u0.nx, ny = u0.ny;
        const fx = u0.cx - nx * WALL_D / 2, fy = u0.cy - ny * WALL_D / 2; // a point on the wall face
        const ts = r.units.flatMap((u) => [(u.cx - fx) * ux + (u.cy - fy) * uy - u.w / 2, (u.cx - fx) * ux + (u.cy - fy) * uy + u.w / 2]);
        return { r, ux, uy, nx, ny, fx, fy, t0: Math.min(...ts), t1: Math.max(...ts) };
      }).filter((q) => { const m = Math.abs(Math.atan2(q.uy, q.ux) * 180 / Math.PI) % 90; return m > 5 && m < 85; });
      // pieces on the same wall line (split by a door, a column) count as one wall
      const runInfo2 = [];
      for (const q of runInfo) {
        const g2 = runInfo2.find((p2) => p2.ux * q.ux + p2.uy * q.uy > 0.995 && Math.abs((q.fx - p2.fx) * p2.nx + (q.fy - p2.fy) * p2.ny) < 60);
        if (!g2) { runInfo2.push(Object.assign({}, q, { r: { units: q.r.units.slice(), parts: [q.r] } })); continue; }
        const tq = [q.t0, q.t1].map((t) => (q.fx + q.ux * t - g2.fx) * g2.ux + (q.fy + q.uy * t - g2.fy) * g2.uy);
        g2.t0 = Math.min(g2.t0, ...tq); g2.t1 = Math.max(g2.t1, ...tq); g2.r.units.push(...q.r.units); g2.r.parts.push(q.r);
      }
      runInfo.length = 0; runInfo.push(...runInfo2);
      const used = new Set();
      // width of the corridor in front of a wall: walk out from the wall face until the floor ends
      const widthAt = (q, t) => { for (let o = WALL_D; o < 2 * WALL_D + 2 * opt.perimMax + 3 * CEN_D + 2 * opt.aisleMax + 300; o += 50) { const x = q.fx + q.ux * t + q.nx * o, y = q.fy + q.uy * t + q.ny * o, i = G.ix(x), j = G.iy(y); if (i < 0 || j < 0 || i >= G.W || j >= G.H) return o; const k = j * G.W + i; if (!S[k] || O[k]) return o; } return Infinity; };
      for (const A of runInfo) {
        if (used.has(A)) continue;
        // the corridor width along the wall (median over its length)
        const ws = []; for (let t = A.t0 + 200; t <= A.t1 - 200; t += 200) ws.push(widthAt(A, t));
        const fin = ws.filter((w) => isFinite(w)).sort((a2, b2) => a2 - b2); if (fin.length < Math.max(3, ws.length * 0.6)) continue;
        const d = fin[fin.length >> 1];
        // the stretch where the width is about d
        const okT = []; for (let t = A.t0; t <= A.t1; t += 100) { const w = widthAt(A, t); if (Math.abs(w - d) <= 300) okT.push(t); }
        if (okT.length < 20) continue;
        const o0 = okT[0], o1 = okT[okT.length - 1];
        // the wall gondolas across (if any)
        const B = runInfo.find((q) => q !== A && !used.has(q) && A.ux * q.ux + A.uy * q.uy < -0.99 && A.nx * q.nx + A.ny * q.ny < -0.99 && Math.abs((q.fx - A.fx) * A.nx + (q.fy - A.fy) * A.ny - d) < 800) || null;
        // rows that fit with the wall gondolas on both sides kept (a wall with none still keeps the wall gap)
        const availBoth = d - WALL_D - (B ? WALL_D : 0) - 2 * opt.perim;
        let nRows = Math.min(3, Math.floor((availBoth + opt.aisle) / (CEN_D + opt.aisle)));
        let K = A, Dp = null, offs = [];
        if (nRows >= 1) {
          const used2 = nRows * CEN_D + (nRows - 1) * opt.aisle, spare = availBoth - used2;
          const ai = nRows > 1 ? Math.min(opt.aisleMax, opt.aisle + spare / (nRows + 1)) : opt.aisle, side = (availBoth - nRows * CEN_D - (nRows - 1) * ai) / 2;
          for (let k = 0; k < nRows; k++) offs.push(WALL_D + opt.perim + side + CEN_D / 2 + k * (CEN_D + ai));
        } else {
          // too narrow for both: a run along the corridor and the wall gondolas on one side (the side with more of them)
          const rem = d - WALL_D - CEN_D;
          if (rem < opt.aisle + opt.perim - 50) continue;
          const nA = A.r.units.length, nB = B ? B.r.units.length : 0;
          K = !B || nA >= nB ? A : B; Dp = K === A ? B : A;
          offs = [WALL_D + Math.max(opt.aisle, rem / 2 - 50) + CEN_D / 2];
        }
        const kx = K.fx, ky = K.fy, ux = K.ux, uy = K.uy, nx = K.nx, ny = K.ny;
        const kt = (x, y) => (x - kx) * ux + (y - ky) * uy;
        const ka = [o0, o1].map((t) => kt(A.fx + A.ux * t, A.fy + A.uy * t)), k0 = Math.min(...ka), k1 = Math.max(...ka);
        const drop = Dp ? Dp.r.units.filter((u) => { const t = kt(u.cx, u.cy); return t > k0 - 50 && t < k1 + 50; }) : [];
        // between two parallel slanted walls, square-on runs already standing in the strip may give way to
        // slanted ones (kept only if the slanted rows hold more)
        const inStrip = (u) => { const t = kt(u.cx, u.cy), o = (u.cx - kx) * nx + (u.cy - ky) * ny; return t > k0 && t < k1 && o > WALL_D && o < d - (B ? WALL_D : 0); };
        const yield_ = centerRuns.filter((r2) => !r2.slant && r2.units.some((u) => u.kind !== "wall" && inStrip(u)));
        const yU = yield_.flatMap((r2) => r2.units);
        const others = units.filter((u) => !drop.includes(u) && !yU.includes(u));
        const Pt = (t, o) => ({ x: kx + ux * t + nx * o, y: ky + uy * t + ny * o });
        const placed = [];
        for (const off of offs) {
          // free stretch: floor, not a wall, and no other fixture within an aisle of the run
          const freeAt = (t) => {
            for (let o = off - CEN_D / 2 - 300; o <= off + CEN_D / 2 + 300; o += 100) {
              const q = Pt(t, o), i = G.ix(q.x), j = G.iy(q.y);
              if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
              const k = j * G.W + i; if (!S[k] || O[k]) return false;
            }
            for (let o = off - CEN_D / 2 - opt.aisle + 50; o <= off + CEN_D / 2 + opt.aisle - 50; o += 100) {
              const q = Pt(t, o); if (others.some((u) => inPoly(q.x, q.y, u.pts))) return false;
            }
            return true;
          };
          // in front of each end (along the run): floor, no wall, no fixture for a full aisle (the GE faces out there)
          const endFree = (t) => {
            for (let o = off - CEN_D / 2 + 25; o <= off + CEN_D / 2 - 25; o += 100) {
              const q = Pt(t, o), i = G.ix(q.x), j = G.iy(q.y);
              if (i < 0 || j < 0 || i >= G.W || j >= G.H) return false;
              const k = j * G.W + i; if (!S[k] || O[k]) return false;
              if (others.some((u) => inPoly(q.x, q.y, u.pts))) return false;
            }
            return true;
          };
          const EC = opt.perim, eMemo = new Map(), eF = (t) => { const k = Math.round(t / 50); if (!eMemo.has(k)) eMemo.set(k, endFree(k * 50)); return eMemo.get(k); };
          const clearBefore = (t) => { for (let s2 = t - 50; s2 >= t - EC; s2 -= 50) if (!eF(s2)) return false; return true; };
          const clearAfter = (t) => { for (let s2 = t + 50; s2 <= t + EC; s2 += 50) if (!eF(s2)) return false; return true; };
          let best = null, cur = null;
          const tk0 = Math.round((k0 + 300) / 50) * 50;
          for (let t = tk0; t <= k1 - 300; t += 50) { if (freeAt(t)) { if (!cur) cur = [t, t]; cur[1] = t; } else cur = null;
            if (cur) { let a2 = cur[0]; while (a2 <= t && !clearBefore(a2)) a2 += 50; if (a2 <= t && clearAfter(t) && (!best || t - a2 > best[1] - best[0])) best = [a2, t]; } }
          if (!best || best[1] - best[0] < 2500) continue;
          const L = best[1] - best[0];
          let geS = true, geE = true, mods = fillCenter(L - 2 * GE_D - POST, opt.maxUnits - 2);
          if (!mods || mods.length < 2) { geS = geE = false; mods = fillCenter(L - POST, opt.maxUnits); }
          if (!mods || mods.length < 2) continue;
          placed.push({ off, best, L, geS, geE, mods });
        }
        if (!placed.length) continue;
        const gain = placed.reduce((a2, pl) => a2 + 2 * pl.mods.length + (pl.geS ? 1 : 0) + (pl.geE ? 1 : 0), 0);
        const loss = yU.reduce((a2, u) => a2 + u.faces, 0) + drop.reduce((a2, u) => a2 + u.faces, 0);
        if (gain < loss && opt.slantPrefer === false) continue; // by default the rows follow the slanted walls (as in finished layouts) even at a few faces less
        if (gain < loss) slantLoss += loss - gain;
        for (const u of yU) { const i = units.indexOf(u); if (i >= 0) units.splice(i, 1); }
        for (const r2 of yield_) { const i = centerRuns.indexOf(r2); if (i >= 0) centerRuns.splice(i, 1); }
        // take the dropped wall gondolas out
        for (const u of drop) { const i = units.indexOf(u); if (i >= 0) units.splice(i, 1); for (const pr of Dp ? Dp.r.parts || [Dp.r] : []) { const j = pr.units.indexOf(u); if (j >= 0) pr.units.splice(j, 1); } }
        const rot = Math.atan2(uy, ux) * 180 / Math.PI, H = opt.centerH;
        for (const pl of placed) {
          const { off, best, L, geS, geE, mods } = pl, run = { units: [], slant: true };
          const runLen = mods.reduce((a2, b2) => a2 + b2, 0) + POST + (geS + geE) * GE_D;
          let t = best[0] + (L - runLen) / 2;
          const ge = (t0, dirS) => { // GE at the end, facing out along the corridor
            const c = Pt(t0 + GE_D / 2, off), ex = dirS * ux, ey = dirS * uy;
            const u = { code: `GE-${GE_N}-${H}`, kind: "ge", cx: c.x, cy: c.y, w: GE_W, d: GE_D, faces: 1, nx: ex, ny: ey };
            u.rot = Math.atan2(ey, ex) * 180 / Math.PI - 90; u.pts = rect(c.x, c.y, -ey, ex, GE_W, GE_D);
            u.ins = { x: c.x - ex * GE_D / 2, y: c.y - ey * GE_D / 2, rot: Math.atan2(ey, ex) * 180 / Math.PI + 90 };
            units.push(u); run.units.push(u);
          };
          if (geS) { ge(t, -1); t += GE_D; }
          for (const m of ordMods(mods, geS, geE)) {
            const c = Pt(t + (m + POST) / 2, off);
            const u = { code: `G-${m / 100}-${H}`, kind: "center", cx: c.x, cy: c.y, ux, uy, w: m + POST, d: CEN_D, faces: 2, rot };
            u.pts = rect(c.x, c.y, ux, uy, m + POST, CEN_D);
            const s0 = Pt(t, off); u.ins = { x: s0.x, y: s0.y, rot };
            units.push(u); run.units.push(u); t += m;
          }
          t += POST;
          if (geE) ge(t, 1);
          centerRuns.push(run); slantRuns++;
        }
        used.add(A); if (B) used.add(B);
      }
      if (slantRuns) notes.push(`비스듬한 벽 사이 ${slantRuns}줄은 벽을 따라 비스듬한 중앙 곤돌라로 넣었어요(좁은 통로는 한쪽 벽면 집기만 두고 중앙 곤돌라 한 줄).` + (slantLoss ? ` 반듯하게 세울 때보다 ${slantLoss}면 적어요. 면수를 우선하려면 '비스듬한 벽 사이는 벽 따라 세우기'를 끄세요.` : ""));
    }
    if (colFlushed) notes.push(`기둥이 줄을 끊는 곳 ${colFlushed}곳은 곤돌라 폭을 바꿔 기둥에 딱 붙였어요.`);
    if (evened) notes.push(`중앙 곤돌라 사이 간격이 혼자 넓던(1500 이상) 줄 묶음 ${evened}곳은 간격을 고르게 다시 맞췄어요.`);
    if (colPitched) notes.push(`기둥 ${colPitched}개가 줄 안에 오도록 중앙 곤돌라 줄 간격을 기둥 기준으로 다시 맞췄어요(통로 ${opt.aisle}~${opt.aisleMax}, 기둥 쪽은 곤돌라를 기둥에 딱 붙임).`);
    if (colSnapped) notes.push(`기둥 옆을 스치던 줄 ${colSnapped}곳은 줄 묶음을 옮겨 기둥이 줄 안에 오게 하고, 곤돌라를 기둥에 딱 붙였어요(기둥 쪽 엔드 없음).`);
    if (stackAdded) notes.push(`같은 길이 줄이 모인 곳 ${stackAdded}곳은 양끝에 남는 공간을 모아 줄을 하나 더 넣었어요(줄 간격을 고르게 다시 맞춤).`);
    // ---- ends near each other keep the aisle even when one sits against a column (user 12-18): a one-sided GE beside
    // a column with another gondola less than 가로 통로 in front of it (500 either side) is left out ----
    {
      const bx = (u) => { const xs = u.pts.map((p) => p.x), ys = u.pts.map((p) => p.y); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
      const zoneHit = (u) => {
        const b = bx(u), nx = Math.round(u.nx || 0), ny = Math.round(u.ny || 0); if (!nx && !ny) return false;
        const Z = nx > 0 ? [b[2] + 5, b[1] - 500, b[2] + opt.cross - 10, b[3] + 500] : nx < 0 ? [b[0] - opt.cross + 10, b[1] - 500, b[0] - 5, b[3] + 500]
          : ny > 0 ? [b[0] - 500, b[3] + 5, b[2] + 500, b[3] + opt.cross - 10] : [b[0] - 500, b[1] - opt.cross + 10, b[2] + 500, b[1] - 5];
        return units.some((q) => { if (q === u || (q.kind !== "center" && q.kind !== "ge")) return false; const c = bx(q); return c[0] < Z[2] && Z[0] < c[2] && c[1] < Z[3] && Z[1] < c[3]; });
      };
      let dropHalf = 0;
      for (const u of units.slice()) {
        if (u.kind !== "ge" || !u.half || !zoneHit(u)) continue;
        units.splice(units.indexOf(u), 1); for (const r2 of centerRuns) { const i = r2.units.indexOf(u); if (i >= 0) r2.units.splice(i, 1); }
        dropHalf++; if (typeof halfCols !== "undefined") halfCols--;
      }
      if (dropHalf) notes.push(`기둥 옆 편면 GE 중 앞쪽 ${opt.cross} 안에 다른 엔드·곤돌라가 있던 ${dropHalf}곳은 넣지 않았어요(엔드끼리 간격).`);
    }
    if (typeof halfCols !== "undefined" && halfCols) notes.push(`기둥이 중앙 곤돌라 끝의 한쪽만 막는 곳 ${halfCols}곳은, 다른 쪽에 편면 GE(옆 줄 끝에 맞춰 GE-9/7/6)를 기둥 옆에 붙여 넣었어요.`);
    // empty floor: cells farther than 1700 from any fixture, wall, 주동선 or reserved area (a 3.4m wide hole)
    let emptyArea = 0, emptyCells = null, oddAisles = 0, ragged = 0;
    {
      const Blk = new Uint8Array(G.N);
      for (let i = 0; i < G.N; i++) Blk[i] = !S[i] || O[i] || colM[i] || occ[i] ? 1 : 0;
      // the 주동선 corridors themselves are meant to be open
      for (const p of opt.paths || []) { const q = p.pts || p; for (let k = 1; k < q.length; k++) { const a2 = q[k - 1], b2 = q[k], R2 = 1000;
        for (let j = Math.max(0, G.iy(Math.min(a2.y, b2.y) - R2)); j <= Math.min(G.H - 1, G.iy(Math.max(a2.y, b2.y) + R2)); j++) for (let i = Math.max(0, G.ix(Math.min(a2.x, b2.x) - R2)); i <= Math.min(G.W - 1, G.ix(Math.max(a2.x, b2.x) + R2)); i++) {
          const x = G.cx(i), y = G.cy(j), dx = b2.x - a2.x, dy = b2.y - a2.y, L2 = dx * dx + dy * dy || 1; let t = ((x - a2.x) * dx + (y - a2.y) * dy) / L2; t = Math.max(0, Math.min(1, t));
          if (Math.hypot(a2.x + t * dx - x, a2.y + t * dy - y) <= R2) Blk[j * G.W + i] = 1; } } }
      for (const u of units.concat(mukt || [])) { if (!u.pts) continue; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; u.pts.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
        for (let j = Math.max(0, G.iy(y0)); j <= Math.min(G.H - 1, G.iy(y1)); j++) for (let i = Math.max(0, G.ix(x0)); i <= Math.min(G.W - 1, G.ix(x1)); i++) if (inPoly(G.cx(i), G.cy(j), u.pts)) Blk[j * G.W + i] = 1; }
      if (checkout && checkout.parts) for (const pt of checkout.parts) { const P2 = pt.pts; if (!P2) continue; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; P2.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }); for (let j = Math.max(0, G.iy(y0 - 1500)); j <= Math.min(G.H - 1, G.iy(y1 + 1500)); j++) for (let i = Math.max(0, G.ix(x0 - 1500)); i <= Math.min(G.W - 1, G.ix(x1 + 1500)); i++) Blk[j * G.W + i] = 1; }
      const dE = edt(G, Blk), th = 1000 / g; emptyCells = [];
      // odd aisles: two parallel rows facing each other 1500~4000 apart with no 주동선 between (one wide aisle)
      const PM = new Uint8Array(G.N);
      for (const p of opt.paths || []) { const q = p.pts || p; for (let k = 1; k < q.length; k++) { const a2 = q[k - 1], b2 = q[k], R2 = 1000;
        for (let j = Math.max(0, G.iy(Math.min(a2.y, b2.y) - R2)); j <= Math.min(G.H - 1, G.iy(Math.max(a2.y, b2.y) + R2)); j++) for (let i = Math.max(0, G.ix(Math.min(a2.x, b2.x) - R2)); i <= Math.min(G.W - 1, G.ix(Math.max(a2.x, b2.x) + R2)); i++) {
          const x = G.cx(i), y = G.cy(j), dx = b2.x - a2.x, dy = b2.y - a2.y, L2 = dx * dx + dy * dy || 1; let t = ((x - a2.x) * dx + (y - a2.y) * dy) / L2; t = Math.max(0, Math.min(1, t));
          if (Math.hypot(a2.x + t * dx - x, a2.y + t * dy - y) <= R2) PM[j * G.W + i] = 1; } } }
      const bx = units.filter((u) => u.kind === "center" && u.pts).map((u) => { const xs = u.pts.map((p) => p.x), ys = u.pts.map((p) => p.y); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; });
      const oddSet = new Set();
      for (const a of bx) for (const vert of [true, false]) {
        const w = vert ? a[2] - a[0] : a[3] - a[1], l = vert ? a[3] - a[1] : a[2] - a[0]; if (w > 1000 || l < w) continue;
        let near = null;
        for (const b of bx) { if (b === a) continue; const ov = vert ? Math.min(a[3], b[3]) - Math.max(a[1], b[1]) : Math.min(a[2], b[2]) - Math.max(a[0], b[0]); if (ov < 400) continue; const gp = vert ? b[0] - a[2] : b[1] - a[3]; if (gp < -1) continue; if (!near || gp < near.gp) near = { gp, b, ov }; }
        if (!near || near.gp <= 1500 || near.gp > 4000) continue;
        const mx = vert ? (a[2] + near.gp / 2) : (Math.max(a[0], near.b[0]) + near.ov / 2), my = vert ? (Math.max(a[1], near.b[1]) + near.ov / 2) : (a[3] + near.gp / 2);
        const i = G.ix(mx), j = G.iy(my); if (i < 0 || j < 0 || i >= G.W || j >= G.H || PM[j * G.W + i]) continue;
        oddSet.add(Math.round(mx / 500) + ',' + Math.round(my / 2000));
      }
      oddAisles = oddSet.size;
      // ragged ends: in a stack of parallel rows, rows that start or end more than 300 off the others
      const bxg = units.filter((u) => (u.kind === "center" || u.kind === "ge") && u.pts).map((u) => { const xs = u.pts.map((p) => p.x), ys = u.pts.map((p) => p.y); const dx = u.kind === "ge" ? u.nx : u.ux, dy = u.kind === "ge" ? u.ny : u.uy; const ax = Math.abs(dx || 0), ay = Math.abs(dy || 0); const b4 = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; b4.vert = ay > 0.99 ? true : ax > 0.99 ? false : null; return b4; });
      for (const vert of [true, false]) {
        const ln = [];
        for (const a of bxg) { if (a.vert !== vert) continue; const c = vert ? (a[0] + a[2]) / 2 : (a[1] + a[3]) / 2, s0 = vert ? a[1] : a[0], s1 = vert ? a[3] : a[2];
          let L = ln.find((l) => Math.abs(l.c - c) < 60 && s0 <= l.e + 1500 && s1 >= l.s - 1500); if (!L) ln.push(L = { c, s: s0, e: s1 }); else { L.s = Math.min(L.s, s0); L.e = Math.max(L.e, s1); } }
        ln.sort((a2, b2) => a2.c - b2.c);
        const used = new Set();
        for (const L of ln) { if (used.has(L)) continue; const st = [L]; used.add(L);
          for (const K of ln) { if (used.has(K)) continue; const last = st[st.length - 1]; const ov = Math.min(last.e, K.e) - Math.max(last.s, K.s);
            if (K.c - last.c > 0 && K.c - last.c <= 2600 && ov >= 0.5 * Math.max(last.e - last.s, K.e - K.s)) { st.push(K); used.add(K); } }
          if (st.length < 3) continue;
          const med = (arr) => arr.slice().sort((a2, b2) => a2 - b2)[arr.length >> 1], mS = med(st.map((q) => q.s)), mE = med(st.map((q) => q.e));
          if (opt.debug) console.log('STACK', vert ? 'V' : 'H', st.map((q) => Math.round(q.c - (vert ? 4113521 : -890026)) + ':' + Math.round(q.s - (vert ? -890026 : 4113521)) + '-' + Math.round(q.e - (vert ? -890026 : 4113521))).join(' '));
          ragged += st.filter((q) => Math.abs(q.s - mS) > 300).length + st.filter((q) => Math.abs(q.e - mE) > 300).length; }
      }
      for (let i = 0; i < G.N; i++) if (!Blk[i] && dE[i] > th) { emptyArea++; emptyCells.push(i); }
      emptyArea = Math.round(emptyArea * g * g / 1e5) / 10; // m²
    }
    const wallFaces = units.filter((u) => u.kind === "wall").reduce((a, u) => a + u.faces, 0);
    const centerFaces = units.filter((u) => u.kind !== "wall").reduce((a, u) => a + u.faces, 0);
    return {
      emptyArea, oddAisles, ragged, opt, unit, segs, grid: G, S, entrance, drawnCheckout: drawnCo.length, spine, spines: allSpines, entranceAuto, doors, cols: colGrid.cols, wallCols: colGrid.wallCols, checkout, units, mukt, notes: notes.filter(Boolean), area,
      orient: bestC ? (bestC.mixed ? "mix" : bestC.horizontal ? "h" : "v") : null,
      totals: { wall: wallFaces, center: centerFaces, total: wallFaces + centerFaces, units: units.length, wallRuns: wallRuns.length, centerRuns: centerRuns.length },
    };
  }
  function inPoly(x, y, pts) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }

  // ---------- DXF writer (R12, ASCII with \U+ escapes) ----------
  function esc(s) { return String(s).replace(/[^\x20-\x7e]/g, (ch) => "\\U+" + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")); }
  function toDXF(res, opts) {
    opts = opts || {};
    const L = [];
    const p = (c, v) => { L.push(String(c)); L.push(String(v)); };
    const f = (n) => (Math.round(n * 1000) / 1000).toString();
    const layers = new Map();
    const lay = (n, col) => { if (!layers.has(n)) layers.set(n, col || 7); return n; };
    const ents = [];
    const line = (layer, a, b) => ents.push(["LINE", layer, a, b]);
    // original geometry
    if (opts.keepOriginal !== false) for (const s of res.segs) line(lay(s.layer || "0", s.kind === "door" ? 3 : s.kind === "window" ? 4 : 8), { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
    const LG = lay("곤도라 배치", 8), LC = lay("배치-계산대", 1), LM = lay("먹통", 3), LT = lay("배치-글씨", 7);
    const codes = new Map();
    res.units.forEach((u) => { const m = u.code.match(/^(GE?)-(\d+)-(\d+)$/); codes.set(u.code, { w: u.w, d: u.d }); });
    const blocks = [];
    for (const [name, sz] of codes) {
      const e = [];
      const hw = sz.w / 2, hd = sz.d / 2, c = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
      for (let i = 0; i < 4; i++) e.push(["LINE", "0", { x: c[i][0], y: c[i][1] }, { x: c[(i + 1) % 4][0], y: c[(i + 1) % 4][1] }]);
      e.push(["TEXT", "0", { x: 0, y: 0 }, Math.min(120, sz.d * 0.25), name, 0]);
      blocks.push([name, e]);
    }
    if (res.checkout) {
      const ch = res.checkout, e = [];
      const toLocal = (pt) => { const r = -ch.rot * Math.PI / 180, x = pt.x - ch.cx, y = pt.y - ch.cy; return { x: x * Math.cos(r) - y * Math.sin(r), y: x * Math.sin(r) + y * Math.cos(r) }; };
      const addPoly = (pts) => pts.forEach((pt, i) => e.push(["LINE", "0", toLocal(pt), toLocal(pts[(i + 1) % pts.length])]));
      ch.parts.forEach((pa) => { addPoly(pa.pts); const c = pa.pts.reduce((a, q) => ({ x: a.x + q.x / 4, y: a.y + q.y / 4 }), { x: 0, y: 0 }); e.push(["TEXT", "0", toLocal(c), 110, pa.name, 0]); });
      blocks.push(["CHECKOUT-AUTO", e]);
    }
    res.units.forEach((u) => ents.push(["INSERT", LG, u.code, { x: u.cx, y: u.cy }, u.kind === "center" ? (u.rot || 0) : u.rot]));
    if (res.checkout) ents.push(["INSERT", LC, "CHECKOUT-AUTO", { x: res.checkout.cx, y: res.checkout.cy }, res.checkout.rot]);
    res.mukt.forEach((m) => { const q = m.pts; for (let i = 0; i < 4; i++) line(LM, q[i], q[(i + 1) % 4]); if (m.inner) { const r = m.inner; for (let i = 0; i < 4; i++) line(LM, r[i], r[(i + 1) % 4]); return; } line(LM, q[0], q[2]); line(LM, q[1], q[3]); });
    if (res.entrance) ents.push(["TEXT", LT, { x: res.entrance.x, y: res.entrance.y }, 250, "입구", 0]);

    const writeEnt = (e) => {
      if (e[0] === "LINE") { p(0, "LINE"); p(8, esc(e[1])); p(10, f(e[2].x)); p(20, f(e[2].y)); p(30, 0); p(11, f(e[3].x)); p(21, f(e[3].y)); p(31, 0); }
      else if (e[0] === "TEXT") { p(0, "TEXT"); p(8, esc(e[1])); p(10, f(e[2].x)); p(20, f(e[2].y)); p(30, 0); p(40, f(e[3])); p(1, esc(e[4])); p(50, f(e[5] || 0)); p(72, 1); p(11, f(e[2].x)); p(21, f(e[2].y)); p(31, 0); p(73, 2); }
      else if (e[0] === "INSERT") { p(0, "INSERT"); p(8, esc(e[1])); p(2, esc(e[2])); p(10, f(e[3].x)); p(20, f(e[3].y)); p(30, 0); p(41, 1); p(42, 1); p(43, 1); p(50, f(((e[4] || 0) % 360 + 360) % 360)); }
    };
    // extents
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    res.segs.forEach((s) => { x0 = Math.min(x0, s.x1, s.x2); x1 = Math.max(x1, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2); y1 = Math.max(y1, s.y1, s.y2); });
    p(0, "SECTION"); p(2, "HEADER"); p(9, "$ACADVER"); p(1, "AC1009"); p(9, "$INSBASE"); p(10, 0); p(20, 0); p(30, 0);
    p(9, "$EXTMIN"); p(10, f(x0)); p(20, f(y0)); p(30, 0); p(9, "$EXTMAX"); p(10, f(x1)); p(20, f(y1)); p(30, 0); p(0, "ENDSEC");
    p(0, "SECTION"); p(2, "TABLES");
    p(0, "TABLE"); p(2, "LTYPE"); p(70, 1); p(0, "LTYPE"); p(2, "CONTINUOUS"); p(70, 0); p(3, "Solid line"); p(72, 65); p(73, 0); p(40, 0); p(0, "ENDTAB");
    p(0, "TABLE"); p(2, "LAYER"); p(70, layers.size + 1);
    p(0, "LAYER"); p(2, "0"); p(70, 0); p(62, 7); p(6, "CONTINUOUS");
    for (const [n, col] of layers) { if (n === "0") continue; p(0, "LAYER"); p(2, esc(n)); p(70, 0); p(62, col); p(6, "CONTINUOUS"); }
    p(0, "ENDTAB");
    p(0, "TABLE"); p(2, "STYLE"); p(70, 1); p(0, "STYLE"); p(2, "STANDARD"); p(70, 0); p(40, 0); p(41, 1); p(50, 0); p(71, 0); p(42, 2.5); p(3, "txt"); p(4, ""); p(0, "ENDTAB");
    p(0, "ENDSEC");
    p(0, "SECTION"); p(2, "BLOCKS");
    for (const [name, es] of blocks) { p(0, "BLOCK"); p(8, "0"); p(2, esc(name)); p(70, 0); p(10, 0); p(20, 0); p(30, 0); p(3, esc(name)); es.forEach(writeEnt); p(0, "ENDBLK"); p(8, "0"); }
    p(0, "ENDSEC");
    p(0, "SECTION"); p(2, "ENTITIES"); ents.forEach(writeEnt); p(0, "ENDSEC"); p(0, "EOF");
    return L.join("\r\n") + "\r\n";
  }

  // ---------- DXF writer using the company block library (template from 따미's drawings) ----------
  function toDXFLib(res, tplText) {
    const L = tplText.split(/\r?\n/);
    if (L[L.length - 1] === "") L.pop();
    const pairs = []; for (let i = 0; i + 1 < L.length; i += 2) pairs.push([L[i].trim(), L[i + 1]]);
    const find = (pred, from = 0) => { for (let i = from; i < pairs.length; i++) if (pred(pairs[i], i)) return i; return -1; };
    // handles
    const hs = find((p) => p[0] === "9" && p[1].trim() === "$HANDSEED");
    let seed = parseInt(pairs[hs + 1][1].trim(), 16);
    const H = () => (seed++).toString(16).toUpperCase();
    // model space block record
    let ms = null, layerTable = null, ph = null, entEnd = -1, layerEndtab = -1;
    const layers = new Set(), blocksIn = new Set();
    let section = "", table = "";
    for (let i = 0; i < pairs.length; i++) {
      const [c, v0] = pairs[i], v = v0.trim();
      if (c === "0" && v === "SECTION") { section = pairs[i + 1][1].trim(); continue; }
      if (c === "0" && v === "ENDSEC" && section === "ENTITIES") entEnd = i;
      if (section === "TABLES") {
        if (c === "0" && v === "TABLE") { table = pairs[i + 1][1].trim(); if (table === "LAYER") { const j = find((p) => p[0] === "5", i); layerTable = pairs[j][1].trim(); } }
        if (c === "0" && v === "ENDTAB" && table === "LAYER") layerEndtab = i;
        if (c === "0" && v === "LAYER") { const n = find((p) => p[0] === "2", i); layers.add(pairs[n][1]); const q = find((p) => p[0] === "390" || p[0] === "0", i + 1); if (pairs[q][0] === "390" && !ph) ph = pairs[q][1].trim(); }
        if (c === "0" && v === "BLOCK_RECORD") { const n = find((p) => p[0] === "2", i); const h = find((p) => p[0] === "5", i); const nm = pairs[n][1]; blocksIn.add(nm); if (nm === "*Model_Space") ms = pairs[h][1].trim(); }
      }
    }
    if (!ms || entEnd < 0 || layerEndtab < 0) throw new Error("template");
    const f = (n) => (Math.round(n * 1000) / 1000).toString();
    const out = [];
    const p = (c, v) => out.push([String(c), String(v)]);
    const newLayers = [];
    const lay = (n, col) => { n = n || "0"; if (!layers.has(n)) { layers.add(n); newLayers.push([n, col || 7]); } return n; };
    const ent = (type, layer, sub) => { p(0, type); p(5, H()); p(330, ms); p(100, "AcDbEntity"); p(8, layer); p(100, sub); };
    const line = (layer, a, b) => { ent("LINE", layer, "AcDbLine"); p(10, f(a.x)); p(20, f(a.y)); p(30, 0); p(11, f(b.x)); p(21, f(b.y)); p(31, 0); };
    const text = (layer, at, h, s, rot) => { ent("TEXT", layer, "AcDbText"); p(10, f(at.x)); p(20, f(at.y)); p(30, 0); p(40, f(h)); p(1, s); p(50, f(rot || 0)); p(7, STY); p(72, 1); p(11, f(at.x)); p(21, f(at.y)); p(31, 0); p(100, "AcDbText"); p(73, 2); };
    const STY = tplText.includes("\n나눔고딕\n") ? "나눔고딕" : "Standard";
    const insert = (layer, name, at, rot, xs) => { ent("INSERT", layer, "AcDbBlockReference"); p(2, name); p(10, f(at.x)); p(20, f(at.y)); p(30, 0); p(41, xs || 1); p(42, 1); p(43, 1); p(50, f(((rot || 0) % 360 + 360) % 360)); };
    for (const s of res.segs) line(lay(s.layer, s.kind === "door" ? 3 : s.kind === "window" ? 4 : 8), { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
    const LG = lay("곤도라 배치", 8), LC = lay("배치-계산대", 1), LM = lay("먹통", 3), LT = lay("배치-글씨", 7);
    const missing = new Set();
    res.units.forEach((u) => { if (!blocksIn.has(u.code)) { missing.add(u.code); return; } insert(LG, u.code, u.ins, u.ins.rot); });
    if (res.checkout) res.checkout.parts.forEach((pa) => {
      if (pa.block && blocksIn.has(pa.block)) { insert(LC, pa.block, pa.ins, pa.ins.rot, pa.ins.xs); return; }
      pa.pts.forEach((q, i) => line(LC, q, pa.pts[(i + 1) % pa.pts.length]));
      const c = pa.pts.reduce((a, q) => ({ x: a.x + q.x / 4, y: a.y + q.y / 4 }), { x: 0, y: 0 });
      text(LT, c, 110, pa.name, 0);
    });
    res.mukt.forEach((m) => { const q = m.pts; for (let i = 0; i < 4; i++) line(LM, q[i], q[(i + 1) % 4]); if (m.inner) { const r = m.inner; for (let i = 0; i < 4; i++) line(LM, r[i], r[(i + 1) % 4]); return; } line(LM, q[0], q[2]); line(LM, q[1], q[3]); });
    if (res.entrance) text(LT, { x: res.entrance.x, y: res.entrance.y }, 250, "입구", 0);
    // layer records
    const lrec = [];
    for (const [n, col] of newLayers) { lrec.push(["0", "LAYER"], ["5", H()], ["330", layerTable], ["100", "AcDbSymbolTableRecord"], ["100", "AcDbLayerTableRecord"], ["2", n], ["70", "0"], ["62", String(col)], ["6", "Continuous"], ["370", "-3"]); if (ph) lrec.push(["390", ph]); }
    const merged = pairs.slice(0, layerEndtab).concat(lrec, pairs.slice(layerEndtab, entEnd), out, pairs.slice(entEnd));
    const hsi = merged.findIndex((q) => q[0] === "9" && q[1].trim() === "$HANDSEED");
    merged[hsi + 1] = ["5", seed.toString(16).toUpperCase()];
    return { text: merged.map(([c, v]) => c + "\n" + v).join("\n") + "\n", missing: [...missing] };
  }


  // ---------- keep the uploaded DXF byte-for-byte and add the layout on top ----------

  // ---- 곤돌라 사이 치수 (12-29): 나란한 줄 옆면 사이, 줄 끝~앞 곤돌라 사이. 가로·세로로 선 곤돌라만 ----
  function dimsOf(res) {
    const R = [];
    for (const u of res.units || []) {
      if (!u.pts || u.pts.length < 4) continue;
      const xs = u.pts.map((p) => p.x), ys = u.pts.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const ar = Math.abs((x1 - x0) * (y1 - y0)), pa = Math.abs(u.pts.reduce((a, p, i) => { const q = u.pts[(i + 1) % u.pts.length]; return a + p.x * q.y - q.x * p.y; }, 0) / 2);
      if (pa < ar * 0.97) continue; // 비스듬한 곤돌라는 빼요
      const w = x1 - x0, h = y1 - y0, ge = u.kind === "ge";
      const alongX = ge ? (u.nx != null ? Math.abs(u.nx) > Math.abs(u.ny) : w < h) : (u.ux != null ? Math.abs(u.ux) > Math.abs(u.uy) : w >= h); // 줄 방향 (짧은 600 곤돌라는 모양으로 알 수 없어서 방향값으로)
      R.push({ kind: u.kind, alongX, x0, x1, y0, y1 });
    }
    // 같은 줄(가운데 곤돌라 + 엔드)을 한 덩어리로
    const runs = [], cen = R.filter((r) => r.kind !== "wall");
    const lane = (r) => (r.alongX ? "X" : "Y") + Math.round((r.alongX ? (r.y0 + r.y1) : (r.x0 + r.x1)) / 2 / 100);
    const byLane = new Map(); for (const r of cen) { const k = lane(r); if (!byLane.has(k)) byLane.set(k, []); byLane.get(k).push(r); }
    for (const [, L] of byLane) {
      L.sort((a, b) => (a.alongX ? a.x0 - b.x0 : a.y0 - b.y0));
      let cur = null;
      for (const r of L) {
        const a0 = r.alongX ? r.x0 : r.y0, a1 = r.alongX ? r.x1 : r.y1, c0 = r.alongX ? r.y0 : r.x0, c1 = r.alongX ? r.y1 : r.x1;
        // 옆면 폭은 곤돌라 몸체로 재요: 엔드(GE)는 몸체보다 양쪽 17.5씩 넓어서, 엔드끼리 재면 950이 915로 나와요 (12-29)
        const body = r.kind !== "ge";
        if (cur && a0 - cur.a1 <= 60) { cur.a1 = Math.max(cur.a1, a1); if (body) { cur.c0 = cur.hasBody ? Math.min(cur.c0, c0) : c0; cur.c1 = cur.hasBody ? Math.max(cur.c1, c1) : c1; cur.b0 = cur.hasBody ? Math.min(cur.b0, a0) : a0; cur.b1 = cur.hasBody ? Math.max(cur.b1, a1) : a1; cur.hasBody = true; } }
        else { cur = { alongX: r.alongX, a0, a1, c0, c1, wall: false, hasBody: body, b0: a0, b1: a1 }; runs.push(cur); }
      }
    }
    const walls = R.filter((r) => r.kind === "wall").map((r) => ({ alongX: r.alongX, a0: r.alongX ? r.x0 : r.y0, a1: r.alongX ? r.x1 : r.y1, c0: r.alongX ? r.y0 : r.x0, c1: r.alongX ? r.y1 : r.x1, wall: true }));
    const all = runs.concat(walls);
    // 한 물체를 x·y 범위로
    const box = (o) => { const bb = o.alongX ? { x0: o.a0, x1: o.a1, y0: o.c0, y1: o.c1 } : { x0: o.c0, x1: o.c1, y0: o.a0, y1: o.a1 };
      // 몸체 범위(엔드 제외): 옆면 치수는 양쪽 곤돌라 몸체가 마주 보는 구간에 놓아요 (12-29)
      const b0 = o.b0 != null ? o.b0 : o.a0, b1 = o.b1 != null ? o.b1 : o.a1;
      bb.bx0 = o.alongX ? b0 : bb.x0; bb.bx1 = o.alongX ? b1 : bb.x1; bb.by0 = o.alongX ? bb.y0 : b0; bb.by1 = o.alongX ? bb.y1 : b1; return bb; };
    const B = all.map(box), out = [], seen = new Set();
    // 기둥도 재는 대상 (12-29): 곤돌라와 기둥 사이면 기둥까지 재요
    for (const c of (res.cols || []).concat(res.wallCols || [])) if (Math.max(c.x1 - c.x0, c.y1 - c.y0) <= 2000) B.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, col: true });
    const MAXG = 3500, MING = 150;
    // 치수선 위를 가로막는 기둥·벽 선 (축에 나란한 치수선과 만나는 첫 지점까지 거리)
    const obst = (res.segs || []).filter((s) => (s.kind === "column" || s.kind === "wall" || (s.kind === "window")) && !/LED|등기구|조명|light/i.test(s.layer || ""));
    const blockAt = (a, dx, dy, len) => {
      let best = null;
      for (const s of obst) {
        if (dx) { // 가로 치수선 y = a.y
          if ((s.y1 - a.y) * (s.y2 - a.y) > 0 || s.y1 === s.y2) continue;
          const x = s.x1 + (s.x2 - s.x1) * (a.y - s.y1) / (s.y2 - s.y1), t = (x - a.x) * dx;
          if (t > 5 && t < len - 5 && (best == null || t < best)) best = t;
        } else {
          if ((s.x1 - a.x) * (s.x2 - a.x) > 0 || s.x1 === s.x2) continue;
          const y = s.y1 + (s.y2 - s.y1) * (a.x - s.x1) / (s.x2 - s.x1), t = (y - a.y) * dy;
          if (t > 5 && t < len - 5 && (best == null || t < best)) best = t;
        }
      }
      return best;
    };
    runs.forEach((r, i) => {
      const b = B[i];
      // 옆면 (줄과 수직 방향) / 끝 (줄 방향): 네 방향으로 가장 가까운 곤돌라
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let best = null;
        B.forEach((q, j) => {
          if (j === i) return;
          const gap = dx > 0 ? q.x0 - b.x1 : dx < 0 ? b.x0 - q.x1 : dy > 0 ? q.y0 - b.y1 : b.y0 - q.y1;
          if (gap < -10 || gap > MAXG) return;
          const endD = (dx !== 0) === r.alongX, BY0 = (o) => endD || o.by0 == null ? o.y0 : o.by0, BY1 = (o) => endD || o.by1 == null ? o.y1 : o.by1, BX0 = (o) => endD || o.bx0 == null ? o.x0 : o.bx0, BX1 = (o) => endD || o.bx1 == null ? o.x1 : o.bx1;
          const QY0 = (o) => o.by0 != null ? o.by0 : o.y0, QY1 = (o) => o.by1 != null ? o.by1 : o.y1, QX0 = (o) => o.bx0 != null ? o.bx0 : o.x0, QX1 = (o) => o.bx1 != null ? o.bx1 : o.x1; // 상대 쪽은 늘 몸체에 닿게
          const o0 = dx ? Math.max(BY0(b), QY0(q)) : Math.max(BX0(b), QX0(q)), o1 = dx ? Math.min(BY1(b), QY1(q)) : Math.min(BX1(b), QX1(q));
          if (o1 - o0 < (q.col ? 150 : 300)) return;
          if (!best || gap < best.gap) best = { j, gap, m: (o0 + o1) / 2 };
        });
        if (!best) continue;
        // 가장 가까운 것이 바로 붙어 있으면(기둥에 붙인 줄, 기둥을 사이에 둔 조각) 통로가 아니라 빼요
        const endDir = (dx !== 0) === r.alongX;
        if (best.gap < MING || (endDir && best.gap < 800 && !B[best.j].col)) continue;
        const q = B[best.j];
        const a = dx ? { x: dx > 0 ? b.x1 : b.x0, y: best.m } : { x: best.m, y: dy > 0 ? b.y1 : b.y0 };
        let c = dx ? { x: dx > 0 ? q.x0 : q.x1, y: best.m } : { x: best.m, y: dy > 0 ? q.y0 : q.y1 }, v = best.gap;
        // 사이에 기둥·벽이 있으면 뒤의 곤돌라가 아니라 그 기둥·벽까지 재요 (user 12-29)
        const hit = blockAt(a, dx, dy, best.gap);
        let key = [Math.min(i, best.j), Math.max(i, best.j), dx ? "x" : "y"].join(":");
        if (hit != null) {
          if (hit < MING) continue; // 기둥에 바로 붙은 줄
          v = hit; c = { x: a.x + dx * hit, y: a.y + dy * hit }; key = "blk:" + i + ":" + dx + ":" + dy;
        }
        if (seen.has(key)) continue; seen.add(key);
        out.push({ a, b: c, v: Math.round(v), horiz: !!dx, m: best.m, end: (dx !== 0) === r.alongX });
      }
    });
    // 같은 통로를 여러 줄에서 잰 치수는 하나만 (12-29): 같은 두 면 사이이고 줄 간격만큼 이어져 있으면 가운데 것 하나
    const groups = new Map();
    for (const d of out) {
      const f1 = d.horiz ? Math.min(d.a.x, d.b.x) : Math.min(d.a.y, d.b.y), f2 = d.horiz ? Math.max(d.a.x, d.b.x) : Math.max(d.a.y, d.b.y);
      const k = (d.horiz ? "H" : "V") + Math.round(f1 / 20) + ":" + Math.round(f2 / 20);
      if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d);
    }
    const keep = [];
    for (const [, L] of groups) {
      L.sort((p, q) => p.m - q.m);
      let cl = [L[0]];
      const flush = () => keep.push(cl[Math.floor((cl.length - 1) / 2)]);
      // 가로 통로(줄 끝끼리)는 중간에 짧은 줄이 하나 끼어도 같은 통로로 봐요
      for (let i = 1; i < L.length; i++) { if (L[i].m - L[i - 1].m <= (L[i].end ? 6000 : 3000)) cl.push(L[i]); else { flush(); cl = [L[i]]; } }
      flush();
    }
    return keep.map((d) => ({ a: d.a, b: d.b, v: d.v }));
  }
  function appendToOriginal(bytes, res, tplText, xo) {
    const dec = new TextDecoder("windows-1252");
    const S = dec.decode(bytes);
    // tokenize into pairs with offsets
    const toks = [];
    let pos = 0; const N = S.length;
    const nextLine = () => { if (pos >= N) return null; let e = S.indexOf("\n", pos); if (e < 0) e = N; const st = pos; pos = e + 1; let t = S.slice(st, e); if (t.endsWith("\r")) t = t.slice(0, -1); return { st, t }; };
    while (true) { const a = nextLine(); if (!a) break; const b = nextLine(); if (!b) break; toks.push({ c: a.t.trim(), v: b.t, vt: b.t.trim(), st: a.st, vst: b.st, end: pos }); }
    const EOL = S.indexOf("\r\n") >= 0 ? "\r\n" : "\n";
    const verI = toks.findIndex((t) => t.c === "9" && t.vt === "$ACADVER");
    const ver = verI >= 0 ? toks[verI + 1].vt : "AC1009";
    if (ver < "AC1015") throw new Error("old-dxf");
    const utf8 = ver >= "AC1021";
    const encTxt = (str) => utf8 ? new TextEncoder().encode(str) : new TextEncoder().encode(str.replace(/[^\x00-\x7e]/g, (ch) => "\\U+" + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")));
    const key = (name) => dec.decode(encTxt(name)).toUpperCase(); // how a name looks in this file
    let section = "", table = "", tableHandle = {}, endtab = {}, names = { LAYER: new Set(), STYLE: new Set(), BLOCK_RECORD: new Set(), LTYPE: new Set(), DIMSTYLE: new Set() }, hOf = { STYLE: new Map(), BLOCK_RECORD: new Map() }, maxD = 0;
    let ms = null, ph = null, hsI = -1, blocksEnd = -1, entEnd = -1;
    const layerColTok = new Map(), lineRepl = []; // 이미 있는 레이어의 색을 바꿀 자리 (user 12-31: 곤도라 배치 8, 먹통 3)
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.c === "9" && t.vt === "$HANDSEED") hsI = i + 1;
      if (t.c === "0" && t.vt === "SECTION") { section = toks[i + 1].vt; continue; }
      if (t.c === "0" && t.vt === "ENDSEC") { if (section === "BLOCKS") blocksEnd = t.st; if (section === "ENTITIES") entEnd = t.st; section = ""; }
      if (section !== "TABLES") continue;
      if (t.c === "0" && t.vt === "TABLE") { table = toks[i + 1].vt; for (let j = i + 1; j < i + 6; j++) if (toks[j].c === "5") { tableHandle[table] = toks[j].vt; break; } }
      if (t.c === "0" && t.vt === "ENDTAB") endtab[table] = t.st;
      if (t.c === "0" && (t.vt === "LAYER" || t.vt === "STYLE" || t.vt === "BLOCK_RECORD" || t.vt === "LTYPE" || t.vt === "DIMSTYLE")) {
        let nm = null, h = null, p390 = null;
        for (let j = i + 1; j < toks.length && toks[j].c !== "0"; j++) { if (toks[j].c === "2" && nm === null) nm = toks[j].vt; if (toks[j].c === "5" || (toks[j].c === "105" && t.vt === "DIMSTYLE")) h = toks[j].vt; if (toks[j].c === "390") p390 = toks[j].vt; }
        if (nm !== null) names[t.vt].add(nm.toUpperCase());
        if (nm !== null && hOf[t.vt] && h) hOf[t.vt].set(nm.toUpperCase(), h);
        if (t.vt === "BLOCK_RECORD" && nm && /^\*D\d+$/i.test(nm)) maxD = Math.max(maxD, +nm.slice(2));
        if (t.vt === "BLOCK_RECORD" && nm && nm.toUpperCase() === "*MODEL_SPACE") ms = h;
        if (t.vt === "LAYER" && p390 && !ph) ph = p390;
        if (t.vt === "LAYER" && nm !== null) { for (let j = i + 1; j < toks.length && toks[j].c !== "0"; j++) if (toks[j].c === "62") { layerColTok.set(nm.toUpperCase(), toks[j]); break; } }
      }
    }
    if (hsI < 0 || !ms || blocksEnd < 0 || entEnd < 0 || endtab.LAYER == null || endtab.BLOCK_RECORD == null || endtab.STYLE == null) throw new Error("structure");
    let seed = parseInt(toks[hsI].vt, 16);
    const H = () => (seed++).toString(16).toUpperCase();
    const fmt = (c) => String(c).padStart(3, " ");
    const join = (pairs) => pairs.map(([c, v]) => fmt(c) + EOL + v).join(EOL) + EOL;

    // template pieces
    const TL = tplText.split(/\r?\n/); const tp = []; for (let i = 0; i + 1 < TL.length; i += 2) tp.push([TL[i].trim(), TL[i + 1]]);
    const recEnd = (i) => { let j = i + 1; while (j < tp.length && tp[j][0] !== "0") j++; return j; };
    const tplRecord = (type, name) => { let tb = ""; for (let i = 0; i < tp.length; i++) { if (tp[i][0] === "0" && tp[i][1] === type) { const e = recEnd(i); const n = tp.slice(i, e).find((q) => q[0] === "2"); if (n && n[1] === name) return tp.slice(i, e); } } return null; };
    const tplBlock = (name) => {
      for (let i = 0; i < tp.length; i++) if (tp[i][0] === "0" && tp[i][1] === "BLOCK") {
        const e = recEnd(i); const n = tp.slice(i, e).find((q) => q[0] === "2");
        if (n && n[1] === name) { let j = i; while (!(tp[j][0] === "0" && tp[j][1] === "ENDBLK")) j++; return tp.slice(i, recEnd(j)); }
      }
      return null;
    };
    const clean = (pairs) => { const out = []; let skip = false; for (const q of pairs) { if (q[0] === "102") { skip = q[1].startsWith("{"); continue; } if (skip) continue; const c = +q[0]; if (c >= 1000 || c === 310) continue; out.push(q.slice()); } return out; };
    const remap = (pairs, fixedOwner) => {
      const m = new Map(); pairs.forEach((q) => { if (q[0] === "5") m.set(q[1].trim(), H()); });
      return pairs.map((q, k) => {
        if (["5", "330", "340", "360"].includes(q[0])) { const v = q[1].trim(); if (m.has(v)) return [q[0], m.get(v)]; if (q[0] === "330" && fixedOwner && k < 6) return [q[0], fixedOwner]; if (q[0] === "340") return [q[0], "0"]; }
        return q;
      });
    };
    const addTables = { LAYER: [], STYLE: [], BLOCK_RECORD: [], LTYPE: [], DIMSTYLE: [] }, addBlocks = [];
    const ensureLayer = (n, col) => { if (names.LAYER.has(key(n))) return n; names.LAYER.add(key(n)); const r = [["0", "LAYER"], ["5", H()], ["330", tableHandle.LAYER], ["100", "AcDbSymbolTableRecord"], ["100", "AcDbLayerTableRecord"], ["2", n], ["70", "0"], ["62", String(col || 7)], ["6", "Continuous"], ["370", "-3"]]; if (ph) r.push(["390", ph]); addTables.LAYER.push(...r); return n; };
    const ensureStyle = (n) => { if (names.STYLE.has(key(n))) return; const r = tplRecord("STYLE", n); if (!r) return; names.STYLE.add(key(n)); const rr = remap(clean(r), tableHandle.STYLE); const hh = rr.find((q) => q[0] === "5"); if (hh) hOf.STYLE.set(key(n), hh[1]); addTables.STYLE.push(...rr.map((q, k) => q[0] === "330" && k < 6 ? ["330", tableHandle.STYLE] : q)); };
    const ensureLtype = (n) => { if (!n || /^(bylayer|byblock|continuous)$/i.test(n) || names.LTYPE.has(key(n)) || endtab.LTYPE == null) return; const r = tplRecord("LTYPE", n); if (!r) return; names.LTYPE.add(key(n)); addTables.LTYPE.push(...remap(clean(r)).map((q, k) => q[0] === "330" && k < 6 ? ["330", tableHandle.LTYPE] : q)); };
    const ensureBlock = (name) => {
      if (names.BLOCK_RECORD.has(key(name))) return true;
      const br = tplRecord("BLOCK_RECORD", name), bk = tplBlock(name);
      if (!br || !bk) return false;
      names.BLOCK_RECORD.add(key(name));
      const both = remap(clean(br).concat(clean(bk)));
      const brLen = clean(br).length;
      const rec = both.slice(0, brLen).map((q, k) => q[0] === "330" && k < 6 ? ["330", tableHandle.BLOCK_RECORD] : q);
      { const hh = rec.find((q) => q[0] === "5"); if (hh) hOf.BLOCK_RECORD.set(key(name), hh[1]); }
      const blk = both.slice(brLen);
      const nested = [];
      blk.forEach((q, k) => {
        // 블록 안 도형의 레이어를 새로 만들 땐 템플릿의 색 그대로 (user 12-31 영종도: '01. 다이소 집기 - 기본'이 색 7로 만들어져 곤돌라가 흰색이었음, 템플릿은 8)
        if (q[0] === "8") { const lr = tplRecord("LAYER", q[1]), c62 = lr && lr.find((x) => x[0] === "62"); ensureLayer(q[1], c62 ? Math.abs(parseInt(c62[1], 10)) || 7 : 7); }
        if (q[0] === "7") ensureStyle(q[1]);
        if (q[0] === "6") ensureLtype(q[1]);
        if (q[0] === "2" && k > 0) { for (let j = k - 1; j >= 0; j--) if (blk[j][0] === "0") { if (blk[j][1] === "INSERT") nested.push(q[1]); break; } }
      });
      addTables.BLOCK_RECORD.push(...rec); addBlocks.push(...blk);
      nested.forEach((n) => ensureBlock(n)); // blocks used inside this block (e.g. 카운터, 포장대700 inside pos700)
      return true;
    };
    // entities
    const u = res.unit || 1, f = (n) => (Math.round(n / u * 1000) / 1000).toString(), sc = String(1 / u);
    const ents = [];
    const ent = (type, layer, sub) => { ents.push(["0", type], ["5", H()], ["330", ms], ["100", "AcDbEntity"], ["8", layer], ["100", sub]); };
    const line = (layer, a, b) => { ent("LINE", layer, "AcDbLine"); ents.push(["10", f(a.x)], ["20", f(a.y)], ["30", "0"], ["11", f(b.x)], ["21", f(b.y)], ["31", "0"]); };
    const STY = (ensureStyle("나눔고딕"), names.STYLE.has(key("나눔고딕")) ? "나눔고딕" : "Standard");
    const text = (layer, at, h, str) => { ent("TEXT", layer, "AcDbText"); ents.push(["10", f(at.x)], ["20", f(at.y)], ["30", "0"], ["40", f(h)], ["1", str], ["50", "0"], ["7", STY], ["72", "1"], ["11", f(at.x)], ["21", f(at.y)], ["31", "0"], ["100", "AcDbText"], ["73", "2"]); };
    const insert = (layer, name, at, rot, xs) => { ent("INSERT", layer, "AcDbBlockReference"); ents.push(["2", name], ["10", f(at.x)], ["20", f(at.y)], ["30", "0"], ["41", String((xs || 1) / u)], ["42", sc], ["43", sc], ["50", String(Math.round((((rot || 0) % 360 + 360) % 360) * 1e6) / 1e6)]); };
    const LG = ensureLayer("곤도라 배치", 8), LC = ensureLayer("배치-계산대", 1), LM = ensureLayer("먹통", 3), LT = ensureLayer("배치-글씨", 7);
    // 원본에 이미 있는 레이어도 색을 맞춰요 (스퀘어원: '곤도라 배치' 7, '먹통' 8이 원래 있었음). 꺼진 레이어(음수)는 꺼진 채로
    for (const [n, col] of [["곤도라 배치", 8], ["먹통", 3]]) { const tk = layerColTok.get(key(n)); if (tk) lineRepl.push([tk.vst, String(+tk.vt < 0 ? -col : col).padStart(6, " ")]); } // user 12-31: 곤도라 배치 색 8, 먹통 레이어 색 3
    const missing = new Set();
    for (const un of res.units) { if (!ensureBlock(un.code)) { missing.add(un.code); continue; } insert(LG, un.code, un.ins, un.ins.rot); }
    // 서랍장 (user 12-31, 서랍장_높은형/낮은형 도면): 높이 1300은 없음, 1400~1500은 낮은형, 1600 이상은 높은형.
    // 칸 폭에서 양쪽 25씩 뺀 폭(600→575, 700→675, 900→875), 깊이 373. 중앙 곤돌라는 앞뒤 면마다 하나씩(바깥에서 47),
    // 벽면·엔드는 깊이 가운데에 하나. 레이어 '집기-서랍장'
    const nDrawer = { n: 0 };
    if (!xo || xo.drawers !== false) {
      const DD = 373, LDR = ensureLayer("집기-서랍장", 1); // user 12-31: 서랍장은 새 레이어 '집기-서랍장'
      const blkGeo = new Map(); // 블록 이름 → {cx, cy, alongY}: 원본 도면에 이미 있는 같은 이름 블록은 그 모양대로 넣어요
      const fileBlockGeo = (name) => {
        // 블록 머리(BLOCK 줄)의 기준점 10/20은 빼고, 안의 도형 점만 모아요 (user 12-31 하나로마트: 기준점 0,0이 섞여 엉뚱한 자리에 들어갔음)
        const K = key(name); let inBlk = false, inEnt = false, xs = [], ys = [];
        for (let i = 0; i < toks.length; i++) {
          const t = toks[i];
          if (t.c === "0" && t.vt === "BLOCK") { inBlk = false; inEnt = false; for (let j = i + 1; j < toks.length && toks[j].c !== "0"; j++) if (toks[j].c === "2") { inBlk = toks[j].vt.toUpperCase() === K; break; } continue; }
          if (t.c === "0" && t.vt === "ENDBLK") { if (inBlk) break; continue; }
          if (t.c === "0") { inEnt = inBlk; continue; }
          if (inEnt && t.c === "10") xs.push(parseFloat(t.vt)); if (inEnt && t.c === "20") ys.push(parseFloat(t.vt));
        }
        if (!xs.length || !ys.length) return null;
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, alongY: (y1 - y0) > (x1 - x0) };
      };
      // 회사 표준 서랍장 블록(서랍장_높은형/낮은형 도면, 하나로마트 도면과 같은 정의): 기준점이 모양에서 멀리 떨어져 있어요.
      // 같은 정의로 만들어야 다른 도면에 복사·붙여넣기 해도(같은 이름 블록이 있으면 그 정의를 씀) 제자리에 보여요
      const STD = {
        "높은형 600": [225653.0336040648, 1215011.105996185, 226026.0336040645, 1215586.105996186],
        "높은형 700": [225653.0336040646, 1213864.903926178, 226026.0336040643, 1214539.903926179],
        "높은형 900": [226643.5669244447, 1213820.281842667, 227016.5669244448, 1214695.281842668],
        "낮은형 600": [224723.1690862485, 1210296.252974347, 225096.1690862486, 1210871.252974347],
        "낮은형 700": [225653.0336040646, 1209150.05090434, 226026.0336040643, 1209825.050904341],
        "낮은형 900": [226643.5669244447, 1209105.428820829, 227016.5669244448, 1209980.42882083],
      };
      const ensureDrawer = (name, W, col) => {
        if (blkGeo.has(name)) return blkGeo.get(name);
        let g = null;
        if (names.BLOCK_RECORD.has(key(name))) g = Object.assign(fileBlockGeo(name) || { cx: 0, cy: 0, alongY: false }, { file: true });
        else {
          names.BLOCK_RECORD.add(key(name));
          const brH = H(), bkH = H(), ekH = H();
          const sb = STD[name] || [-W / 2, -DD / 2, W / 2, DD / 2].map((v, i) => v), std = !!STD[name];
          // 표준 블록은 폭이 블록 안 y 방향(373 x 폭), 없으면 가운데 기준 가로 폭
          const [x0, y0, x1, y1] = std ? sb : [-W / 2, -DD / 2, W / 2, DD / 2];
          addTables.BLOCK_RECORD.push(["0", "BLOCK_RECORD"], ["5", brH], ["330", tableHandle.BLOCK_RECORD], ["100", "AcDbSymbolTableRecord"], ["100", "AcDbBlockTableRecord"], ["2", name], ["70", "0"], ["280", "1"], ["281", "0"]);
          addBlocks.push(["0", "BLOCK"], ["5", bkH], ["330", brH], ["100", "AcDbEntity"], ["8", "0"], ["100", "AcDbBlockBegin"], ["2", name], ["70", "0"], ["10", "0"], ["20", "0"], ["30", "0"], ["3", name], ["1", ""],
            ["0", "LWPOLYLINE"], ["5", H()], ["330", brH], ["100", "AcDbEntity"], ["8", "0"], ["62", String(col)], ["100", "AcDbPolyline"], ["90", "4"], ["70", "1"], ["43", "0"],
            ["10", String(x1)], ["20", String(y0)], ["10", String(x1)], ["20", String(y1)], ["10", String(x0)], ["20", String(y1)], ["10", String(x0)], ["20", String(y0)],
            ["0", "ENDBLK"], ["5", ekH], ["330", brH], ["100", "AcDbEntity"], ["8", "0"], ["100", "AcDbBlockEnd"]);
          g = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, alongY: (y1 - y0) > (x1 - x0) }; // mm 단위 모양 → 삽입 배율은 다른 곤돌라와 같게
        }
        blkGeo.set(name, g); return g;
      };
      for (const un of res.units) {
        const m = /^(G|GE)-(\d+)-(\d+)$/.exec(un.code || ""); if (!m) continue;
        const cls = +m[2], hh = +m[3];
        if (hh < 14 || ![6, 7, 9].includes(cls)) continue;
        const type = hh >= 16 ? "높은형" : "낮은형", name = `${type} ${cls * 100}`, W = cls * 100 - 25; // user 12-31: 이름은 회사 표준 그대로('높은형 900'), 모양·기준점도 표준 블록과 똑같이
        const g = ensureDrawer(name, W, hh >= 16 ? 5 : 3);
        // 칸 폭 방향(ax)과 앞쪽 방향(nv)
        let ax, nv;
        if (un.kind === "ge") { nv = { x: un.nx, y: un.ny }; ax = { x: -un.ny, y: un.nx }; }
        else { ax = { x: un.ux, y: un.uy }; nv = un.kind === "wall" ? { x: un.nx, y: un.ny } : { x: -un.uy, y: un.ux }; }
        const offs = un.kind === "center" ? [un.d / 2 - 47 - DD / 2, -(un.d / 2 - 47 - DD / 2)] : [0];
        const angW = Math.atan2(ax.y, ax.x) * 180 / Math.PI, rot = g.alongY ? angW - 90 : angW;
        const rr = rot * Math.PI / 180, cs = Math.cos(rr), sn = Math.sin(rr);
        // user 12-31 (서랍장_높은형/낮은형 도면 그대로): 곤돌라 블록 안 자리로 넣어요. 폭 방향은 블록 양 끝에서 25씩,
        // 중앙(깊이 890)은 앞뒤 면에서 47, 벽면·엔드(깊이 470, 블록 y -470~0)는 y=-470 면에서 47·y=0 면에서 50
        const R0 = (un.ins.rot || 0) * Math.PI / 180, c0 = Math.cos(R0), s0 = Math.sin(R0);
        const one = un.kind !== "center", bw = cls * 100 + 25;
        const locs = one ? [[0, -470 + 47 + DD / 2]] : [[bw / 2, -445 + 47 + DD / 2], [bw / 2, 445 - 47 - DD / 2]];
        for (const [qx, qy] of locs) {
          const c = { x: un.ins.x + qx * c0 - qy * s0, y: un.ins.y + qx * s0 + qy * c0 };
          // 블록 안 모양의 가운데가 c에 오게 (원본 블록은 기준점이 멀리 떨어져 있을 수 있어요)
          const lx = g.file ? g.cx * u : g.cx, ly = g.file ? g.cy * u : g.cy, at = { x: c.x - (lx * cs - ly * sn), y: c.y - (lx * sn + ly * cs) };
          ent("INSERT", LDR, "AcDbBlockReference");
          ents.splice(ents.length - 1, 0, ["62", "1"]);
          const ks = g.file ? "1" : sc;
          ents.push(["2", name], ["10", f(at.x)], ["20", f(at.y)], ["30", "0"], ["41", ks], ["42", ks], ["43", ks], ["50", String(Math.round(((rot % 360) + 360) % 360 * 1e6) / 1e6)]);
          nDrawer.n++;
        }
      }
    }
    if (res.checkout) res.checkout.parts.forEach((pa) => {
      if (pa.block && ensureBlock(pa.block)) { insert(LC, pa.block, pa.ins, pa.ins.rot, pa.ins.xs); return; }
      pa.pts.forEach((q, i) => line(LC, q, pa.pts[(i + 1) % pa.pts.length]));
      const c = pa.pts.reduce((a, q) => ({ x: a.x + q.x / 4, y: a.y + q.y / 4 }), { x: 0, y: 0 });
      text(LT, c, 110, pa.name);
    });
    // 먹통: closed rectangle + label, like yesterday's draft
    res.mukt.forEach((m) => {
      const q = m.pts; ent("LWPOLYLINE", LM, "AcDbPolyline"); ents.push(["90", "4"], ["70", "1"]); q.forEach((pt) => ents.push(["10", f(pt.x)], ["20", f(pt.y)]));
      // 코너 먹통 (user 12-31): 500x500 바깥 네모 + 방 쪽 두 면 두께 100을 뺀 안쪽 네모, 글씨 없음
      if (m.inner) { ent("LWPOLYLINE", LM, "AcDbPolyline"); ents.push(["90", "4"], ["70", "1"]); m.inner.forEach((pt) => ents.push(["10", f(pt.x)], ["20", f(pt.y)])); return; }
      const c = q.reduce((a, pt) => ({ x: a.x + pt.x / 4, y: a.y + pt.y / 4 }), { x: 0, y: 0 });
      ent("MTEXT", LM, "AcDbMText"); ents.push(["10", f(c.x)], ["20", f(c.y)], ["30", "0"], ["40", f(80)], ["41", "0"], ["71", "5"], ["72", "1"], ["1", "먹통"], ["7", STY]);
    });
    // 치수 (12-29): 주석 스타일 DAISO 100, 레이어 '치수'. 치수마다 *D 블록(선·점·글씨)을 같이 넣어 CAD에서 그대로 보여요
    const dimN = { n: 0 };
    if (xo && xo.dims && endtab.DIMSTYLE != null && tableHandle.DIMSTYLE) {
      const DS = "DAISO 100";
      let dsOk = names.DIMSTYLE.has(key(DS));
      if (!dsOk) {
        const r = tplRecord("DIMSTYLE", DS);
        if (r) {
          ensureStyle("나눔고딕ExtraBold"); ensureBlock("_DOT");
          const sH = hOf.STYLE.get(key("나눔고딕ExtraBold")), bH = hOf.BLOCK_RECORD.get(key("_DOT"));
          const rec = clean(r).map((q, k) => {
            if (q[0] === "105") return ["105", H()];
            if (q[0] === "330" && k < 6) return ["330", tableHandle.DIMSTYLE];
            if (q[0] === "340") return sH ? ["340", sH] : null;
            if (["341", "342", "343", "344"].includes(q[0])) return bH ? [q[0], bH] : null;
            return q;
          }).filter(Boolean);
          addTables.DIMSTYLE.push(...rec); names.DIMSTYLE.add(key(DS)); dsOk = true;
        }
      } else { ensureBlock("_DOT"); }
      const dotOk = names.BLOCK_RECORD.has(key("_DOT")) || ensureBlock("_DOT");
      const TS = names.STYLE.has(key("나눔고딕ExtraBold")) || (ensureStyle("나눔고딕ExtraBold"), names.STYLE.has(key("나눔고딕ExtraBold"))) ? "나눔고딕ExtraBold" : STY;
      if (dsOk) {
        const LD = ensureLayer("치수", 4); ensureLayer("DEFPOINTS", 7);
        const SC = 100, EXO = 3 * SC, EXE = 1 * SC, DOT = 0.8 * SC, GAP = 0.8 * SC, TH = 2 * SC, CLR = "134";
        const fmtV = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        for (const dm of dimsOf(res)) {
          const a = dm.a, b = dm.b, L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1) continue;
          const vert = Math.abs(b.x - a.x) < Math.abs(b.y - a.y);
          // 읽는 방향: 가로는 왼→오, 세로는 아래→위. 글씨는 치수선 위(세로면 왼쪽)
          const p1 = vert ? (a.y <= b.y ? a : b) : (a.x <= b.x ? a : b), p2 = p1 === a ? b : a;
          const ux = (p2.x - p1.x) / L, uy = (p2.y - p1.y) / L, nx = -uy, ny = ux;
          const tm = { x: (p1.x + p2.x) / 2 + nx * (GAP + TH / 2), y: (p1.y + p2.y) / 2 + ny * (GAP + TH / 2) };
          const bn = "*D" + (maxD + (++dimN.n)), brH = H(), bkH = H(), ekH = H();
          addTables.BLOCK_RECORD.push(["0", "BLOCK_RECORD"], ["5", brH], ["330", tableHandle.BLOCK_RECORD], ["100", "AcDbSymbolTableRecord"], ["100", "AcDbBlockTableRecord"], ["2", bn], ["70", "0"], ["280", "1"], ["281", "0"]);
          const bl = [["0", "BLOCK"], ["5", bkH], ["330", brH], ["100", "AcDbEntity"], ["8", "0"], ["100", "AcDbBlockBegin"], ["2", bn], ["70", "1"], ["10", "0"], ["20", "0"], ["30", "0"], ["3", bn], ["1", ""]];
          const be = (type, layer, sub, extra) => { bl.push(["0", type], ["5", H()], ["330", brH], ["100", "AcDbEntity"], ["8", layer], ...(extra || []), ["100", sub]); };
          // 치수선 (양 끝 점 크기만큼 짧게)
          be("LINE", LD, "AcDbLine", [["62", CLR]]); bl.push(["10", f(p1.x + ux * DOT)], ["20", f(p1.y + uy * DOT)], ["30", "0"], ["11", f(p2.x - ux * DOT)], ["21", f(p2.y - uy * DOT)], ["31", "0"]);
          if (dotOk) for (const [pt, rot] of [[p1, Math.atan2(-uy, -ux)], [p2, Math.atan2(uy, ux)]]) {
            be("INSERT", LD, "AcDbBlockReference", [["62", CLR]]); bl.push(["2", "_DOT"], ["10", f(pt.x)], ["20", f(pt.y)], ["30", "0"], ["41", String(DOT / u)], ["42", String(DOT / u)], ["43", String(DOT / u)], ["50", String(Math.round(((rot * 180 / Math.PI) % 360 + 360) % 360 * 1000) / 1000)]);
          }
          be("MTEXT", LD, "AcDbMText", [["62", "7"]]); bl.push(["10", f(tm.x)], ["20", f(tm.y)], ["30", "0"], ["40", f(TH)], ["41", "0"], ["46", "0"], ["71", "5"], ["72", "1"], ["1", "\\A1;" + fmtV(dm.v)], ["7", TS], ["11", String(Math.round(ux * 1e6) / 1e6)], ["21", String(Math.round(uy * 1e6) / 1e6)], ["31", "0"], ["73", "1"], ["44", "1.0"]);
          for (const pt of [p1, p2]) { be("POINT", "DEFPOINTS", "AcDbPoint", [["62", "0"]]); bl.push(["10", f(pt.x)], ["20", f(pt.y)], ["30", "0"]); }
          bl.push(["0", "ENDBLK"], ["5", ekH], ["330", brH], ["100", "AcDbEntity"], ["8", "0"], ["100", "AcDbBlockEnd"]);
          addBlocks.push(...bl);
          // 치수 개체: 두 점(곤돌라 면)을 잇는 회전 치수, 치수선은 두 점 위
          const ang = Math.round(((Math.atan2(uy, ux) * 180 / Math.PI) % 360 + 360) % 360 * 1000) / 1000;
          ent("DIMENSION", LD, "AcDbDimension"); ents.push(["280", "0"], ["2", bn], ["10", f(p2.x)], ["20", f(p2.y)], ["30", "0"], ["11", f(tm.x)], ["21", f(tm.y)], ["31", "0"], ["70", "32"], ["71", "5"], ["42", f(L)], ["3", DS],
            ["100", "AcDbAlignedDimension"], ["13", f(p1.x)], ["23", f(p1.y)], ["33", "0"], ["14", f(p2.x)], ["24", f(p2.y)], ["34", "0"], ["50", String(ang)], ["100", "AcDbRotatedDimension"],
            // 치수마다 색을 고정 (user 12-31 강서: 원본의 같은 이름 치수 스타일이 빨강이라 CAD에서 고치면 빨갛게 바뀌었음)
            ["1001", "ACAD"], ["1000", "DSTYLE"], ["1002", "{"], ["1070", "176"], ["1070", CLR], ["1070", "177"], ["1070", CLR], ["1070", "178"], ["1070", "7"], ["1002", "}"]);
        }
      }
    }
    // splice
    const cuts = [
      [endtab.LAYER, join(addTables.LAYER)], [endtab.STYLE, join(addTables.STYLE)], ...(endtab.DIMSTYLE != null ? [[endtab.DIMSTYLE, join(addTables.DIMSTYLE)]] : []), [endtab.LTYPE != null ? endtab.LTYPE : endtab.LAYER, join(addTables.LTYPE)], [endtab.BLOCK_RECORD, join(addTables.BLOCK_RECORD)],
      [blocksEnd, join(addBlocks)], [entEnd, join(ents)],
    ].filter((c) => c[1].trim()).sort((a, b) => a[0] - b[0]);
    const parts = []; let last = 0;
    const hsTok = toks[hsI];
    const pieces = cuts.concat([[hsTok.vst, null]], lineRepl.map(([at, v]) => [at, { line: v }])).sort((a, b) => a[0] - b[0]);
    for (const [at, str] of pieces) {
      parts.push(bytes.subarray(last, at));
      if (str && typeof str === "object") { // 값 한 줄 바꾸기 (레이어 색)
        const lineEnd = S.indexOf("\n", at);
        parts.push(encTxt(str.line + (S[lineEnd - 1] === "\r" ? "\r" : ""))); last = lineEnd;
      } else if (str === null) { // replace the $HANDSEED value line
        const lineEnd = S.indexOf("\n", at);
        parts.push(encTxt(seed.toString(16).toUpperCase() + (S[lineEnd - 1] === "\r" ? "\r" : "")));
        last = lineEnd;
      } else { parts.push(encTxt(str)); last = at; }
    }
    parts.push(bytes.subarray(last));
    return { parts, missing: [...missing], ver, dims: dimN.n, drawers: nDrawer.n };
  }

  // 추천 안: two 주동선 side by side along the store's long side (one in front of the entrance with a band at its
  // end, one on the far side), the rows standing between them — the shape of the finished 원주 layout. A few
  // spacings and lengths are offered; the page runs them and ranks them (faces, empty floor, odd aisles).
  function suggestPaths(res) {
    const G = res.grid, S = res.S, e = res.entrance; if (!G || !S || !e) return [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) if (S[j * G.W + i]) { const x = G.cx(i), y = G.cy(j); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (!(x1 > x0)) return [];
    const inS = (x, y) => { const i = G.ix(x), j = G.iy(y); return i >= 0 && j >= 0 && i < G.W && j < G.H && S[j * G.W + i] === 1; };
    const hzL = x1 - x0 >= y1 - y0; // paths run along the long side
    const U0 = hzL ? x0 : y0, U1 = hzL ? x1 : y1, V0 = hzL ? y0 : x0, V1 = hzL ? y1 : x1;
    const eu = hzL ? e.x : e.y, ev = hzL ? e.y : e.x;
    const fromLo = eu - U0 <= U1 - eu, dir = fromLo ? 1 : -1, uStart = fromLo ? U0 : U1, len = U1 - U0;
    const nearLo = ev - V0 <= V1 - ev, vdir = nearLo ? 1 : -1;
    const P = (u, v) => (hzL ? { x: u, y: v } : { x: v, y: u });
    // a straight run inside the floor from u=a toward u=b at v (stops where the floor ends)
    const run = (v, a, b) => { let s0 = null, last = null; const st = 250 * Math.sign(b - a); for (let u = a; (b - u) * st > 0; u += st) { const q = P(u, v); if (inS(q.x, q.y)) { if (s0 == null) s0 = u; last = u; } else if (s0 != null) break; } return s0 == null || Math.abs(last - s0) < 6000 ? null : [s0, last]; };
    const out = [];
    // path 1: the first line in front of the entrance where a long straight run fits (an elevator in a core: below it)
    let v1 = null;
    for (let off = 1000; off <= 9000 && v1 == null; off += 250) { const v = ev + vdir * off; if (v < V0 + 2500 || v > V1 - 2500) continue; const r = run(v, uStart, uStart + dir * len); if (r && Math.abs(r[1] - r[0]) >= 0.5 * len) v1 = v; }
    if (v1 == null) return [];
    for (const [D, f] of [[7200, 0.6], [6500, 0.6], [7200, 0.5]]) {
      // behind path 2 there must be room for a row stack (rows + aisles to the far wall), else it only hugs the wall
      const v2 = v1 + vdir * D; if (v2 < V0 + 4500 || v2 > V1 - 4500) continue;
      const a = uStart + dir * 2500, b = uStart + dir * len * f;
      const r1 = run(v1, a, b), r2 = run(v2, a, b); if (!r1 || !r2) continue;
      out.push({ label: `주동선 2줄 · 간격 ${(D / 1000).toFixed(1)}m · 길이 ${Math.round(f * 100)}%`, hzL, vdir, dir, paths: [{ pts: [P(r1[0], v1), P(r1[1], v1)], band: true }, { pts: [P(r2[0], v2), P(r2[1], v2)], band: false }] });
    }
    return out;
  }
  // 고른 배치: faces, less empty floor, no lone wide aisle, rows in a stack starting and ending together
  // second round: the best first-round 안 nudged (both 주동선 100/200 further from the entrance side, or 700 longer)
  function refinePaths(c) {
    if (!c || !c.paths || c.paths.length !== 2 || c.hzL == null) return [];
    const mv = (p, dv, du) => ({ band: p.band, pts: p.pts.map((q, i) => { const n = { x: q.x, y: q.y }; if (c.hzL) { n.y += c.vdir * dv; if (i === p.pts.length - 1) n.x += c.dir * du; } else { n.x += c.vdir * dv; if (i === p.pts.length - 1) n.y += c.dir * du; } return n; }) });
    const a0 = c.aisle || 950, out = [];
    // narrower 곤돌라 사이 (down to 900) often lines the rows up better
    for (const a of [a0 - 50, a0 - 100]) if (a >= 900) out.push({ label: c.label + ` · 곤돌라 사이 ${a}`, hzL: c.hzL, vdir: c.vdir, dir: c.dir, aisle: a, paths: c.paths });
    out.push({ label: c.label + " · 0.7m 길게", hzL: c.hzL, vdir: c.vdir, dir: c.dir, aisle: c.aisle, paths: c.paths.map((p) => mv(p, 0, 700)) });
    return out;
  }
  const scorePlan = (r) => r.totals.total - 4 * (r.emptyArea || 0) - 6 * (r.oddAisles || 0) - 3 * (r.ragged || 0);

  const API = { plan, suggestPaths, refinePaths, scorePlan, toDXF, toDXFLib, appendToOriginal, dimsOf, fitWall, fillCenter, extract, markColumns, DEF };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.GPlan = API;
})(typeof self !== "undefined" ? self : this);
