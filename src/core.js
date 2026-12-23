// Gondola face counter core: DXF (parsed by dxf-parser) -> faces with labels and categories
(function (root) {
  const CODE_RE = /^(GE?)-(\d+)-(\d+)$/;
  const NOISE_RE = /\d+\s*\*\s*\d+|\d\s*단\s*벌크|벌크\s*스테이지|평대|냉장고(?!\s*정리)|계산대|포장대|포스대|창고|>|사다리|경량랙|캐비넷|책상|사무용|^[\d,.\s+-]+$/;

  const DEFAULT_CATS = ["수납","세탁","청소","국민득템","욕실","도자기/유리","홈카페","밀폐","주방 조리/테이블","주방 위생/일회","홈데코","반려동물","뜨개/수예/신발관리","공구/차량","원예/조화","홈트/스포츠","캠핑","여행","식품","문구","화장품/미용","패션","내추럴","일본상품","인테리어","택배/폴꾸/포장/파티","건강코너","완구/인형/디즈니/캐릭터","디지털","ACC","천원의 행복","계산대 연계집기","시즌"];

  // keyword -> category. Checked in order; first hit wins (put specific/brand words first).
  const DEFAULT_MAP = [
    ["내추럴","내추럴"],["일본상품","일본상품"],["시즌","시즌"],["ACC","ACC"],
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
    ["밀폐","밀폐"],["냉장고정리","밀폐"],["템바보드펜트리","수납"],["탁시리즈","밀폐"],["도시락일회","주방 위생/일회"],["도시락","밀폐"],["물병","밀폐"],["텀블러","밀폐"],["전자렌지","밀폐"],["저장용기","밀폐"],["찬통","밀폐"],
    ["일회","주방 위생/일회"],["지퍼백","주방 위생/일회"],["위생","주방 위생/일회"],["호일","주방 위생/일회"],["종이컵","주방 위생/일회"],["다시백","주방 위생/일회"],["믹싱볼","주방 위생/일회"],["주방대야","주방 위생/일회"],["고무장갑","주방 위생/일회"],["씽크","주방 위생/일회"],["행주","주방 위생/일회"],["주방세제","주방 위생/일회"],["수세미","주방 위생/일회"],["스카치","주방 위생/일회"],
    ["쟁반","주방 조리/테이블"],["멜라민","주방 조리/테이블"],["수저","주방 조리/테이블"],["티스푼","주방 조리/테이블"],["양식기","주방 조리/테이블"],["주방패브릭","주방 조리/테이블"],["조리","주방 조리/테이블"],["집게","주방 조리/테이블"],["가위집게","주방 조리/테이블"],["도마","주방 조리/테이블"],["과도","주방 조리/테이블"],["식도","주방 조리/테이블"],["채칼","주방 조리/테이블"],["냄비","주방 조리/테이블"],["후라이팬","주방 조리/테이블"],["뚜껑","주방 조리/테이블"],["스텐","주방 조리/테이블"],["양념","주방 조리/테이블"],["쿠킹","주방 조리/테이블"],["주걱","주방 조리/테이블"],
    ["베개","홈데코"],["방석","홈데코"],["쿠션","홈데코"],["발매트","홈데코"],["거실화","홈데코"],["EVA매트","홈데코"],["문닫힘","홈데코"],["문풍지","홈데코"],["시트지","홈데코"],
    ["욕실","욕실"],["목욕","욕실"],["샤워","욕실"],["변기","욕실"],["슬리퍼","욕실"],["바스","욕실"],["치실","욕실"],["칫솔","욕실"],["가글","욕실"],["치약","욕실"],["수건","욕실"],["탈취","청소"],["제습","청소"],["살충","청소"],
    ["옷걸이","세탁"],["바지걸이","세탁"],["보관커버","세탁"],["압축팩","세탁"],["섬유","세탁"],["세탁","세탁"],["다리미","세탁"],
    ["청소","청소"],["봉걸레","청소"],["롤클리너","청소"],
    ["편지","문구"],["카드","문구"],["노트","문구"],["독서대","문구"],["북홀더","문구"],
    ["김치통","밀폐"],["채반","주방 조리/테이블"],["주방와이어","주방 조리/테이블"],["빨대","주방 위생/일회"],
    ["바베큐","캠핑"],["식물재배","원예/조화"],["씨앗","원예/조화"],["분무기","원예/조화"],["물조루","원예/조화"],
    ["캐리어","여행"],["여행압축팩","여행"],["요가","홈트/스포츠"],["커튼","홈데코"],["샤워커튼","욕실"],
    ["모자","패션"],["스카프","패션"],["핸드워시","화장품/미용"],["바디","화장품/미용"],["BODY","화장품/미용"],["핸드","화장품/미용"],["HAND","화장품/미용"],["SKINCARE","화장품/미용"],["DERMA","화장품/미용"],["마스크팩","화장품/미용"],["MASKPACK","화장품/미용"],["헤어케어","화장품/미용"],["HAIRCARE","화장품/미용"],["MENSCARE","화장품/미용"],["MENCARE","화장품/미용"],["맨즈케어","화장품/미용"],["MAKE-UP","화장품/미용"],["에센스","화장품/미용"],["스타일링","화장품/미용"],["토니모리","화장품/미용"],
    // 고정 단어 (12-18): also listed here so they show in the 매핑표 (fixedCat decides them first)
    ["시즌","시즌"],["목욕바구니","욕실"],["시트지","홈데코"],["여행","여행"],["화분","원예/조화"],["조화","원예/조화"],["건강기능연계식품","건강코너"],["건전지","디지털"],["천원의 행복","천원의 행복"],["배수용품","욕실"],["홈데코","홈데코"],["캐리어","여행"],["케리어","여행"],["도자기","도자기/유리"],["밀폐","밀폐"],
    // from the 워딩 기준 매핑표 (12-17): short forms seen in drawings
    // learned from 대분류 zones vs detail labels (학동역 / 면목역 / NC강서, 12-17)
    ["로봇","완구/인형/디즈니/캐릭터"],["토이스토리","완구/인형/디즈니/캐릭터"],["블럭","완구/인형/디즈니/캐릭터"],["퍼즐","완구/인형/디즈니/캐릭터"],["카카오","완구/인형/디즈니/캐릭터"],["키티","완구/인형/디즈니/캐릭터"],["산리오","완구/인형/디즈니/캐릭터"],["심슨","완구/인형/디즈니/캐릭터"],["픽사","완구/인형/디즈니/캐릭터"],["랏소","완구/인형/디즈니/캐릭터"],["미키","완구/인형/디즈니/캐릭터"],
    ["빨래건조","세탁"],["리빙박스","수납"],["대물벌크","수납"],
    ["스티커","문구"],["명함","문구"],["명찰","문구"],["견출지","문구"],["점착메모","문구"],["모나미","문구"],["사무용품","문구"],["사무수납","문구"],
    ["진공저장","밀폐"],["실리콘용기","밀폐"],["식기건조","주방 위생/일회"],["니트릴","주방 위생/일회"],
    ["실리콘용품","주방 조리/테이블"],["커트러리","주방 조리/테이블"],["주방타올","주방 조리/테이블"],["주방장갑","주방 조리/테이블"],["앞치마","주방 조리/테이블"],["베이킹","주방 조리/테이블"],["런치매트","주방 조리/테이블"],["테이블커버","주방 조리/테이블"],
    ["커피잔","홈카페"],["홈카페","홈카페"],
    ["덧신","패션"],["보디가드","패션"],["언더웨어","패션"],["여성언더","패션"],["남성언더","패션"],
    ["복사용지","디지털"],["삼각대","디지털"],["방수팩","디지털"],["스마트폰스트랩","디지털"],
    ["안마기","홈트/스포츠"],["테니스","홈트/스포츠"],["보호대","홈트/스포츠"],["구기","홈트/스포츠"],["러닝","홈트/스포츠"],["등산","홈트/스포츠"],
    ["장갑","공구/차량"],["차량액세서리","공구/차량"],["차량방향제","공구/차량"],["핸들","공구/차량"],
    ["지주","원예/조화"],["홑이불","홈데코"],["담요","홈데코"],
    ["휴지통","청소"],["츄잉","식품"],["캔디","식품"],["OPP","택배/폴꾸/포장/파티"],
    ["건강기능식품","건강코너"],["건기식","건강코너"],
    ["여행용파우치","여행"],["여행용수납","여행"],["여행물티슈","여행"],
    ["반려견","반려동물"],["반려묘","반려동물"],["캣타워","반려동물"],["켓타워","반려동물"],["스크레쳐","반려동물"],["캣방석","반려동물"],
    ["욕실바구니","욕실"],["목재정리","내추럴"],["목재수납","내추럴"],
    ["가드스티커","홈데코"],["도기컵","도자기/유리"],["크로스백","패션"],["디퓨저","인테리어"],["인테리어","인테리어"],["방향","인테리어"],["달항아리","인테리어"],
    ["세정제","청소"],["세제","청소"],["방충","청소"],["트랩","청소"],["층간소음","홈데코"],["매트","홈데코"],["화병","원예/조화"],["껌","식품"],["라탄","수납"],
    ["스케치북","문구"],["도화지","문구"],["목재주방","내추럴"],["기내","여행"],
    ["득템","국민득템"],["유한양행","건강코너"],["티니핑","완구/인형/디즈니/캐릭터"],["세안","화장품/미용"],["풍선","택배/폴꾸/포장/파티"],["워셔액","공구/차량"],["완충","택배/폴꾸/포장/파티"],["배변","반려동물"],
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
    { key: "홈카페평대", name: "홈카페 평대", cat: "홈카페", n: C6 },
    { key: "원예평대", name: "원예 평대", cat: "원예/조화", n: C6 },
    { key: "캠핑평대", name: "캠핑 평대", cat: "캠핑", n: C6 },
    { key: "문구평대", name: "문구 평대", cat: "문구", n: C6 },
    { key: "중앙형평대", name: "중앙형 평대", cat: null, n: C6 },
    // 기타집기 (blocks)
    { key: "문구회전매대", name: "문구 회전매대", cat: "문구", n: 1, group: "기타집기", round: true },
    { key: "agsgshfh", name: "계산대 연계집기", cat: "계산대 연계집기", n: 1, group: "기타집기", exact: true },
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
    { re: /연계\s*집기/, name: "계산대 연계집기", cat: "계산대 연계집기", n: 1 },
  ];
  // 특화집기 written only as a label (no block)
  const SPECIAL_TEXT_RULES = [
    { re: /계단식\s*평대/, name: "계단식 평대", n: E3 },
    { re: /[앤엔]드\s*평대/, name: "엔드 평대", n: E3 },
    // 하부단 + 스테이지 with a VMD camping tent (수색역점, 12-17): counted as one 캠핑 평대
    { re: /캠핑\s*텐트|캠핑\s*평대/, name: "캠핑 평대", cat: "캠핑", n: C6 },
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

  // the outer outline of a fixture block (largest polyline, arcs kept as bulges) in drawing coordinates, so the page
  // can draw a rounded 엔드 평대 as it looks (12-18). null when the block has no usable polyline.
  function outlineOf(ins, blk) {
    let best = null, ba = 0;
    for (const e of blk.entities || []) {
      if ((e.type !== "LWPOLYLINE" && e.type !== "POLYLINE") || !e.vertices || e.vertices.length < 3) continue;
      const xs = e.vertices.map((v) => v.x), ys = e.vertices.map((v) => v.y);
      const a = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      if (a > ba) { ba = a; best = e; }
    }
    if (!best || !best.vertices.some((v) => v.bulge)) return null; // plain boxes keep the simple rectangle
    const base = blk.position || { x: 0, y: 0 }, flip = (ins.xScale || 1) * (ins.yScale || 1) < 0 ? -1 : 1;
    return { closed: !!(best.shape || best.closed), pts: best.vertices.map((v) => Object.assign(xf(ins, base, v), { b: (v.bulge || 0) * flip })) };
  }

  function blockCode(blk) {
    if (CODE_RE.test(blk.name)) return blk.name;
    for (const e of blk.entities || []) {
      if (e.type === "MTEXT" || e.type === "TEXT") {
        const t = cleanMText(e.text || "").replace(/\s/g, "");
        if (CODE_RE.test(t)) return t;
        // the code on its own line beside a note (e.g. "G-9-26 / 600밑판" in 900D600면 at 수색역점)
        const line = cleanMText(e.text || "").split(/\n/).map((x) => x.replace(/\s/g, "")).find((x) => CODE_RE.test(x));
        if (line) return line;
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
    // a group block (e.g. 여행1 / 여행2 at 수색역점) holding gondola or special blocks inside it: count the blocks inside
    const NESTED_RE = /^GE?-\d+-\d+$|평대|엔드|게이트/;
    const holdsFixtures = (blk) => (blk.entities || []).some((e) => e.type === "INSERT" && NESTED_RE.test(String(e.name || "").replace(/\s/g, "")));
    const flatten = (ins, depth) => {
      const blk = blocks[ins.name];
      if (!blk || depth > 3 || CODE_RE.test(String(ins.name).replace(/\s/g, "")) || specialRule(ins.name, blk, { x0: 0, y0: 0, x1: 0, y1: 0 }) || !holdsFixtures(blk)) return [ins];
      const base = blk.position || { x: 0, y: 0 };
      const psx = ins.xScale || 1, psy = ins.yScale || 1, mir = psx * psy < 0 ? -1 : 1;
      return (blk.entities || []).filter((e) => e.type === "INSERT").flatMap((c) => {
        const p = xf(ins, base, c.position || { x: 0, y: 0 });
        const child = Object.assign({}, c, { position: p, rotation: (ins.rotation || 0) + mir * (c.rotation || 0), xScale: (c.xScale || 1) * psx, yScale: (c.yScale || 1) * psy, layer: c.layer, nestedIn: ins.name });
        return flatten(child, depth + 1);
      });
    };
    const inserts = (dxf.entities || []).filter((e) => e.type === "INSERT").flatMap((e) => flatten(e, 0));
    const specials = [], fixtures = [], others = [], countedSpecials = [];
    for (const ins of inserts) {
      const blk = blocks[ins.name]; if (!blk) continue;
      const lb = bboxOf(blk.entities || []) || nestedBBox(blk, blocks, 0); if (!lb) continue;
      const base = blk.position || { x: 0, y: 0 };
      const corners = [{ x: lb.x0, y: lb.y0 }, { x: lb.x1, y: lb.y0 }, { x: lb.x1, y: lb.y1 }, { x: lb.x0, y: lb.y1 }].map((p) => xf(ins, base, p));
      const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
      const wb = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      const sr = specialRule(ins.name, blk, wb);
      if (sr) { countedSpecials.push({ block: ins.name, name: sr.name, cat: sr.cat, n: sr.n, group: sr.group || "특화집기", round: !!sr.round, wb, outline: outlineOf(ins, blk) }); specials.push({ name: ins.name, wb, counted: true }); continue; }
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
      const isRound = (e) => e.type === "CIRCLE" && /곤도라/.test(e.layer || "") && e.radius > 170 && e.radius < 210;
      const cs = (dxf.entities || []).filter(isRound);
      // the same round displays drawn inside a block (e.g. RGRE at 하나로마트 농소농협점): take them out in drawing coordinates
      for (const ins of (dxf.entities || []).filter((e) => e.type === "INSERT")) {
        const blk = blocks[ins.name]; if (!blk || CODE_RE.test(String(ins.name).replace(/\s/g, ""))) continue;
        const base = blk.position || { x: 0, y: 0 };
        for (const e of blk.entities || []) if (isRound(e)) cs.push({ type: "CIRCLE", layer: e.layer, radius: e.radius * Math.abs(ins.xScale || 1), center: xf(ins, base, e.center) });
      }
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
        const ot = OTHER_TEXT_RULES.find((r) => r.re.test(t));
        // a 평대 written as text with the same name as a mapped block (e.g. "내추럴평대 2100*1200", NC강서 12-18): use that block's rule
        const tk = t.replace(/\s/g, ""), byName = ot || !/평대/.test(tk) ? null : SPECIAL_RULES.filter((x) => !x.exact && tk.includes(x.key)).sort((p, q) => q.key.length - p.key.length)[0];
        const st = ot ? null : byName ? { name: byName.name, cat: byName.cat, n: byName.n } : SPECIAL_TEXT_RULES.find((r) => r.re.test(t));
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
    // the same gondola drawn twice on top of itself (e.g. a copy turned the other way): count it once
    const sameBox = (a, b) => a.code === b.code && Math.abs(a.wb.x0 - b.wb.x0) < 30 && Math.abs(a.wb.x1 - b.wb.x1) < 30 && Math.abs(a.wb.y0 - b.wb.y0) < 30 && Math.abs(a.wb.y1 - b.wb.y1) < 30;
    for (let i = kept.length - 1; i >= 0; i--) if (kept.slice(0, i).some((o) => sameBox(o, kept[i]))) { excluded.push({ code: kept[i].code, reason: "같은 자리에 겹친 블록" }); kept.splice(i, 1); }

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
      const single = f.ge || f.height >= 1800; // 12-21: 벽면 기준 2100 → 1800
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
    // "후면X" marks the back of a gondola that is not used: not a product name, so it must not pull a 벽면 face to that side
    const labels = collectLabels(dxf.entities || []).filter((L) => !kept.some((o) => inRect(L, o)) && !/^\s*후면\s*[Xx×✕]\s*$|후면\s*(없음|미사용|사용\s*안)/.test(L.t || "") && !/시공|바닥\s*타일|기둥|^\s*Py\s*:/i.test(L.t || "")); // 시공 메모·기둥 표시 are not product names
    // a 패션 특화집기 stand (920 x 1200) exploded into lines on a 특화 layer (하나로마트 농소농협점): counted like the block
    {
      const rs = [];
      for (const e of dxf.entities || []) {
        if ((e.type !== "LWPOLYLINE" && e.type !== "POLYLINE") || !e.vertices || e.vertices.length < 2 || !/특화/.test(e.layer || "")) continue;
        const xs = e.vertices.map((v) => v.x), ys = e.vertices.map((v) => v.y);
        rs.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
      }
      const touch = (a, b) => a.x0 <= b.x1 + 5 && b.x0 <= a.x1 + 5 && a.y0 <= b.y1 + 5 && b.y0 <= a.y1 + 5;
      const grp = [];
      for (const r of rs) { const hit = grp.filter((g) => touch(g, r)); const g = hit.reduce((m, o) => ({ x0: Math.min(m.x0, o.x0), y0: Math.min(m.y0, o.y0), x1: Math.max(m.x1, o.x1), y1: Math.max(m.y1, o.y1) }), { ...r }); for (const o of hit) grp.splice(grp.indexOf(o), 1); grp.push(g); }
      const ovl = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
      for (const g of grp) {
        const w = g.x1 - g.x0, h = g.y1 - g.y0;
        if (Math.abs(Math.min(w, h) - 920) > 60 || Math.abs(Math.max(w, h) - 1200) > 60) continue;
        if (countedSpecials.some((c) => ovl(c.wb, g)) || specials.some((c) => ovl(c.wb, g)) || fixtures.some((f) => ovl(f.wb, g))) continue;
        countedSpecials.push({ block: "선으로 그린 패션 특화집기", ...SPECIAL_FASHION_STAND, group: "특화집기", wb: g, fromText: true });
      }
    }
    // a table drawn as loose lines (block broken, no name) in front of the 반려동물 corner: taken as a 반려 평대 (6면),
    // marked guess so the page puts it in 확인 필요. Only when nothing else explains the shape.
    {
      const PET = /반려|애견|강아지|고양이|펫|PET/i;
      const rects = [];
      for (const e of dxf.entities || []) {
        if (e.type !== "LWPOLYLINE" && e.type !== "POLYLINE") continue;
        if (!e.vertices || e.vertices.length < 4 || /카테고리|글씨|text|txt|dim|치수|wall|벽|win|창/i.test(e.layer || "")) continue;
        const xs = e.vertices.map((v) => v.x), ys = e.vertices.map((v) => v.y);
        const b = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
        const w = b.x1 - b.x0, h = b.y1 - b.y0; if (w < 300 || h < 300 || w > 3000 || h > 3000) continue; // thin frames / rails are not table parts
        rects.push(b);
      }
      // touching / overlapping pieces make one table
      const near = (a, b) => {
        if (!(a.x0 <= b.x1 + 30 && b.x0 <= a.x1 + 30 && a.y0 <= b.y1 + 30 && b.y0 <= a.y1 + 30)) return false;
        const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        return ox >= 0.8 * Math.min(a.x1 - a.x0, b.x1 - b.x0) || oy >= 0.8 * Math.min(a.y1 - a.y0, b.y1 - b.y0); // side by side along a whole side, or one inside the other
      };
      const groups = [];
      for (const r of rects) {
        const hit = groups.filter((g) => near(g, r));
        const g = hit.reduce((m, o) => ({ x0: Math.min(m.x0, o.x0), y0: Math.min(m.y0, o.y0), x1: Math.max(m.x1, o.x1), y1: Math.max(m.y1, o.y1) }), { ...r });
        for (const o of hit) groups.splice(groups.indexOf(o), 1);
        groups.push(g);
      }
      const ovl = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
      for (const g of groups) {
        const w = g.x1 - g.x0, h = g.y1 - g.y0, L = Math.max(w, h), S = Math.min(w, h);
        if (L < 1800 || L > 3000 || S < 900 || S > 1500) continue;
        if (fixtures.some((f) => ovl(f.wb, g)) || countedSpecials.some((c) => ovl(c.wb, g)) || specials.some((c) => ovl(c.wb, g)) || others.some((c) => ovl(c.wb, g))) continue;
        const cx = (g.x0 + g.x1) / 2, cy = (g.y0 + g.y1) / 2;
        const around = labels.filter((Lb) => Math.hypot(Lb.x - cx, Lb.y - cy) < 3000);
        const pet = around.filter((Lb) => PET.test(Lb.t || ""));
        if (pet.length < 2 || pet.length * 2 < around.length) continue;
        countedSpecials.push({ block: "선으로 그린 평대 (블록 없음)", name: "반려 평대", cat: "반려동물", n: 6, group: "특화집기", wb: g, fromText: true, guess: "반려동물 코너 앞 평대로 추정" });
      }
    }
    // a fixture with no fixed category takes the nearest label (the page maps it with its mapping table)
    for (const sp of countedSpecials) {
      if (sp.cat) continue;
      const b = sp.wb; let bd = 2500;
      for (const L of labels) { const d = Math.hypot(Math.max(0, b.x0 - L.x, L.x - b.x1), Math.max(0, b.y0 - L.y, L.y - b.y1)); if (d < bd) { bd = d; sp.near = L.t; } }
      // all labels within 2.5m, nearest first: the page takes the first one its mapping knows (a note like "추가" is skipped)
      const dB = (L) => Math.hypot(Math.max(0, b.x0 - L.x, L.x - b.x1), Math.max(0, b.y0 - L.y, L.y - b.y1));
      sp.nearList = labels.filter((L) => dB(L) < 2500).sort((p, q) => dB(p) - dB(q)).slice(0, 8).map((L) => L.t);
      sp.nearDist = labels.filter((L) => dB(L) < 2500).sort((p, q) => dB(p) - dB(q)).slice(0, 8).map((L) => Math.round(dB(L)));
      // and the category of a special fixture it touches (e.g. a 2단벌크 against the 캠핑 평대)
      const touch = countedSpecials.filter((o) => o !== sp && o.cat && o.wb.x0 <= b.x1 + 300 && b.x0 <= o.wb.x1 + 300 && o.wb.y0 <= b.y1 + 300 && b.y0 <= o.wb.y1 + 300);
      if (touch.length) sp.touchCat = touch[0].cat;
    }
    // assign each label to the closest face side in front of it
    // 곤돌라를 감싸는 묶음 블록(테두리만 있는 그룹)은 다른 집기가 아니에요 (수색역 여행 섬, 12-22)
    const othersSolo = others.filter((o) => !kept.some((f) => { const cx = (f.wb.x0 + f.wb.x1) / 2, cy = (f.wb.y0 + f.wb.y1) / 2; return cx > o.wb.x0 && cx < o.wb.x1 && cy > o.wb.y0 && cy < o.wb.y1; }));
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
      const dOther = Math.min(Infinity, ...othersSolo.map((o) => {
        const dx = Math.max(o.wb.x0 - L.x, 0, L.x - o.wb.x1), dy = Math.max(o.wb.y0 - L.y, 0, L.y - o.wb.y1);
        return Math.hypot(dx, dy);
      }));
      if (dOther < best.d) continue;
      const key = kept.indexOf(best.f) + best.s.side;
      if (!hits.has(key)) hits.set(key, []);
      hits.get(key).push({ t: L.t, d: best.d });
    }
    // a straight run of touching gondolas that has a 벽면-height piece is a 벽면 run: every piece in it shows one face,
    // and all of them face the same way (the side most of the run's labels are on; no labels → the store side) (12-18)
    {
      const tb = (a, b) => a.x0 <= b.x1 + 30 && b.x0 <= a.x1 + 30 && a.y0 <= b.y1 + 30 && b.y0 <= a.y1 + 30;
      const dir = (f) => (f.sides[0] ? [f.sides[0].ux, f.sides[0].uy] : [1, 0]);
      const cen = (f) => ({ x: (f.wb.x0 + f.wb.x1) / 2, y: (f.wb.y0 + f.wb.y1) / 2 });
      const inLine = (a, b) => { const d = dir(a), q = dir(b); if (Math.abs(d[0] * q[0] + d[1] * q[1]) < 0.99) return false;
        const ca = cen(a), cb = cen(b); return Math.abs((cb.x - ca.x) * -d[1] + (cb.y - ca.y) * d[0]) < 150; };
      const par = kept.map((_, i) => i), fd = (i) => (par[i] === i ? i : (par[i] = fd(par[i])));
      for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) if (!kept[i].ge && !kept[j].ge && tb(kept[i].wb, kept[j].wb) && inLine(kept[i], kept[j])) par[fd(i)] = fd(j);
      const runs = new Map(); kept.forEach((f, i) => { if (f.ge) return; const r = fd(i); if (!runs.has(r)) runs.set(r, []); runs.get(r).push(i); });
      const mX = kept.reduce((t, f) => t + cen(f).x, 0) / Math.max(1, kept.length), mY = kept.reduce((t, f) => t + cen(f).y, 0) / Math.max(1, kept.length);
      for (const ids of runs.values()) {
        if (ids.length < 2 || !ids.some((i) => kept[i].height >= 1800)) continue;
        const votes = new Map(), key = (sd) => `${Math.round(sd.nx)},${Math.round(sd.ny)}`;
        for (const i of ids) for (const sd of kept[i].sides) { const n = (hits.get(i + sd.side) || []).length; if (n) votes.set(key(sd), (votes.get(key(sd)) || 0) + n); }
        let k = null, kn = 0; for (const [kk, n] of votes) if (n > kn) { k = kk; kn = n; }
        if (!k) { const sd = kept[ids[0]].sides.slice().sort((p, q) => ((mX - p.A.x) * q.nx + (mY - p.A.y) * q.ny) - ((mX - p.A.x) * p.nx + (mY - p.A.y) * p.ny))[0]; k = key(sd); }
        for (const i of ids) { kept[i].single = true; kept[i].faceKey = k; }
      }
    }
    // build face list
    const midX = kept.reduce((t, f) => t + (f.wb.x0 + f.wb.x1) / 2, 0) / Math.max(1, kept.length);
    const midY = kept.reduce((t, f) => t + (f.wb.y0 + f.wb.y1) / 2, 0) / Math.max(1, kept.length);
    kept.forEach((f, i) => {
      const la = hits.get(i + "a") || [], lb = hits.get(i + "b") || [];
      const txt = (arr) => arr.sort((x, y) => x.d - y.d).map((x) => x.t).join(" / ");

      if (f.single) {
        // no label on either side: face the store (the side looking toward the middle of all fixtures), not the wall
        const openSides = f.sides.filter((s) => !s.blocked);
        const toMid = (sd) => (midX - (sd.A.x + sd.ux * sd.w / 2)) * sd.nx + (midY - (sd.A.y + sd.uy * sd.w / 2)) * sd.ny;
        const open = openSides.length > 1 ? openSides.slice().sort((p, q) => toMid(q) - toMid(p))[0] : openSides[0] || f.sides[0];
        let pick = la.length >= lb.length && la.length ? ["a", la] : lb.length ? ["b", lb] : [open.side, []];
        if (f.faceKey) { const sd = f.sides.find((x) => `${Math.round(x.nx)},${Math.round(x.ny)}` === f.faceKey); if (sd) pick = [sd.side, sd.side === "a" ? la : lb]; }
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
    // a run is the gondolas touching in the same direction: a row meeting another row at a corner is a different run
    const dirOf = (f) => f.sides[0] ? [f.sides[0].ux, f.sides[0].uy] : [1, 0];
    const sameDir = (a, b) => { const p = dirOf(a), q = dirOf(b); return Math.abs(p[0] * q[0] + p[1] * q[1]) > 0.99; };
    for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) if (touchB(kept[i].wb, kept[j].wb) && (sameDir(kept[i], kept[j]) || /^GE/.test(kept[i].code) || /^GE/.test(kept[j].code))) grp[gf(i)] = gf(j);
    const labeled = new Set();
    faces.forEach((fc) => { if (fc.label) labeled.add(gf(fc.fi)); });
    faces.forEach((fc) => { if (!labeled.has(gf(fc.fi))) { fc.forceCat = "시즌"; fc.src = "빈 곤돌라"; } });
    const sideOf = (fc) => fc.f.sides.find((s) => s.side === fc.side);
    // 빈 면이 한 줄로 3면 이상 이어지면 시즌 (user 12-22): 옆 칸이나 뒤쪽(붙은 집기) 품목명을 물려받지 않아요.
    // 같은 방향을 보고 한 줄로 붙어 있는 품목명 없는 면끼리 묶어서 센다.
    {
      const SEASON_RUN = 3;
      const empty = faces.filter((fc) => !fc.label && !fc.forceCat);
      const par = empty.map((_, i) => i), fd = (i) => (par[i] === i ? i : (par[i] = fd(par[i])));
      for (let i = 0; i < empty.length; i++) for (let j = i + 1; j < empty.length; j++) {
        const s = sideOf(empty[i]), t = sideOf(empty[j]);
        if (s.nx * t.nx + s.ny * t.ny < 0.99) continue;
        const dx = t.A.x - s.A.x, dy = t.A.y - s.A.y;
        if (Math.abs(dx * s.nx + dy * s.ny) > 80) continue;
        const u = dx * s.ux + dy * s.uy, gap = u >= 0 ? u - s.w : -u - t.w;
        if (gap <= 120) par[fd(i)] = fd(j);
      }
      const n = new Map(); empty.forEach((_, i) => n.set(fd(i), (n.get(fd(i)) || 0) + 1));
      empty.forEach((fc, i) => { if (n.get(fd(i)) >= SEASON_RUN) { fc.forceCat = "시즌"; fc.src = "빈 곤돌라"; } });
    }
    // inherit labels from adjacent collinear faces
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
    const runSize = new Map(); kept.forEach((_, i) => runSize.set(gf(i), (runSize.get(gf(i)) || 0) + 1));
    const touch = (a, b) => a.x0 <= b.x1 + 30 && b.x0 <= a.x1 + 30 && a.y0 <= b.y1 + 30 && b.y0 <= a.y1 + 30;
    const mid = (fc) => { const s = sideOf(fc); return { x: s.A.x + s.ux * s.w / 2, y: s.A.y + s.uy * s.w / 2 }; };
    for (const fc of faces) {
      if (fc.label || fc.forceCat) continue;
      const m = mid(fc); let best = null;
      for (const o of faces) {
        if (!o.label || o.src === "붙은 집기" || o.f === fc.f || !touch(fc.f.wb, o.f.wb)) continue;
        // a gondola does not take the name of a row it only meets at a corner (부산장림역 600밑판 ← 목욕바구니); GE ends still do
        if (!/^GE/.test(fc.f.code) && runSize.get(gf(fc.fi)) >= 3) { const s1 = sideOf(fc), s2 = sideOf(o); if (Math.abs(s1.nx * s2.nx + s1.ny * s2.ny) < 0.3) continue; } // only a row met at a right angle
        const n = mid(o), dist = Math.hypot(n.x - m.x, n.y - m.y);
        if (!best || dist < best.dist) best = { o, dist };
      }
      if (best) { fc.label = best.o.label; fc.src = "붙은 집기"; }
    }
    faces.forEach((fc) => {
      const s = sideOf(fc); fc.cx = s.A.x + s.ux * s.w / 2 + s.nx * 300; fc.cy = s.A.y + s.uy * s.w / 2 + s.ny * 300;
      fc.code = fc.f.code; fc.height = fc.f.height;
    });
    // 벽면 = 벽에 세운 단면 곤돌라 (12-21): 한쪽 면만 쓰는 곤돌라(GE 엔드 제외). 높이 1800 이상이거나,
    // 높은 곤돌라와 한 줄로 이어져 벽에 붙은 낮은 곤돌라(계단하부 등)도 포함. 양면 곤돌라·GE 엔드는 중앙.
    // (뒤에 다른 집기가 붙었는지로 빼는 방법은 시험 도면 3곳 모두 벽 모서리를 잘못 빼서 쓰지 않음)
    {
      const used = new Map(); faces.forEach((fc) => { if (!used.has(fc.f)) used.set(fc.f, new Set()); used.get(fc.f).add(fc.side); });
      kept.forEach((f) => { const u = used.get(f); f.wallFix = !f.ge && !!f.single && !!u && u.size === 1; });
      faces.forEach((fc) => { fc.wall = !!fc.f.wallFix; });
    }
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
    // island of a 평대: the gondolas it stands against, and every gondola touching those (any direction).
    // The page gives a 평대 with no fixed category the category most of that island's faces have (12-18).
    {
      const par = kept.map((_, i) => i), fnd = (i) => (par[i] === i ? i : (par[i] = fnd(par[i])));
      for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) if (touchB(kept[i].wb, kept[j].wb)) par[fnd(i)] = fnd(j);
      const near = (a, b, d) => a.x0 <= b.x1 + d && b.x0 <= a.x1 + d && a.y0 <= b.y1 + d && b.y0 <= a.y1 + d;
      for (const sp of countedSpecials) {
        if (!/평대/.test(sp.name || "")) continue;
        const roots = new Set(kept.map((f, i) => (near(f.wb, sp.wb, 300) ? fnd(i) : -1)).filter((r) => r >= 0));
        if (roots.size) sp.island = kept.map((_, i) => i).filter((i) => roots.has(fnd(i)));
      }
    }
    return { faces, excluded, specials, labels, chains, countedSpecials };
  }

  // 세부레이아웃 워딩 기준 매핑표 (2026-12-17): table wording -> category. Used when a label (or one ' / ' part) is that
  // wording, or holds it as most of its text (60%+). Wins over single keywords; a user's own exact mapping still wins.
  // Left out: wordings the table puts under two categories (차,커피 / 티스푼 티포크 / 빨대 / 아이스트레이) and 이지픽업 (no category here).
  const WORDING_MAP = [["3M", "문구"], ["3M테이프", "문구"], ["3M포스트잇", "문구"], ["BODYCARE바디보습바세린", "화장품/미용"], ["BODYCARE바디보습부케가르니", "화장품/미용"], ["BODYCARE바디워시해피바스", "화장품/미용"], ["BODYCARE입욕제배쓰프로젝트", "화장품/미용"], ["BODYCARE풋케어온더바디", "화장품/미용"], ["BODYCARE핸드워시랩신", "화장품/미용"], ["BODYCARE향수데일리콤마", "화장품/미용"], ["CLEANSING클렌징", "화장품/미용"], ["COSMETICCASE미용공병", "화장품/미용"], ["COSMETICCASE미용수납함", "화장품/미용"], ["EVA매트", "홈데코"], ["EVA슬리퍼", "욕실"], ["EYETOOLS뷰러눈썹", "화장품/미용"], ["FACIALPADS화장솜", "화장품/미용"], ["HAIRBRUSH헤어브러쉬", "화장품/미용"], ["HAIRCARE샴푸TS", "화장품/미용"], ["HAIRCARE샴푸린스미장센", "화장품/미용"], ["HAIRCARE에센스스타일링JUSTASIAM", "화장품/미용"], ["HAIRCARE염모제모다모다", "화장품/미용"], ["HAIRCARE트린트먼트실크테라피", "화장품/미용"], ["HAIRCARE트린트먼트헤어플러스", "화장품/미용"], ["HAIRCARE헤어미스트헤어영양", "화장품/미용"], ["HAIRCARE헤어스타일링", "화장품/미용"], ["HAIRCOMB빗헤어용품헤어가위", "화장품/미용"], ["HAIRROLL당고머리", "화장품/미용"], ["HAIRROLL헤어컬", "화장품/미용"], ["LED", "인테리어"], ["MAKEUPBRUSH브러쉬", "화장품/미용"], ["MAKEUPPUFF퍼프", "화장품/미용"], ["MAKEUP색조", "화장품/미용"], ["MANICURE메니큐어", "화장품/미용"], ["MASKPACK마스크팩", "화장품/미용"], ["MASKPACK마스크팩바세린", "화장품/미용"], ["MASKPACK마스크팩아로셀", "화장품/미용"], ["MASKPACK팩패드", "화장품/미용"], ["MASKPACK팩패드메디필", "화장품/미용"], ["MENSCARE남성화장품", "화장품/미용"], ["MENSCARE남성화장품면도", "화장품/미용"], ["MIRROR거울", "화장품/미용"], ["NAILART네일케어장식", "화장품/미용"], ["NAILCARE네일케어도구", "화장품/미용"], ["PC용품마우스키보드", "디지털"], ["PC용품마우스패드장패드", "디지털"], ["PC용품멕스틸", "디지털"], ["PC용품정리", "디지털"], ["PC용품케이블", "디지털"], ["SKINCAREECPERTCARE마데카", "화장품/미용"], ["SKINCAREECPERTCARE후시덤", "화장품/미용"], ["SKINCARETOOLS미용도구귀이개족집게", "화장품/미용"], ["SKINCARETOOLS미용도구손톱깎기네일버퍼", "화장품/미용"], ["SKINCARE스킨케어", "화장품/미용"], ["SLOWAHING슬로우에이징AHC", "화장품/미용"], ["SLOWAHING슬로우에이징VT", "화장품/미용"], ["SLOWAHING슬로우에이징본셉", "화장품/미용"], ["가글", "욕실"], ["가드스티커", "홈데코"], ["가열일회", "주방 위생/일회"], ["가정상비", "건강코너"], ["각과자", "식품"], ["거실화", "홈데코"], ["거치대", "디지털"], ["건강용품", "홈트/스포츠"], ["건식욕실", "욕실"], ["건전지", "디지털"], ["걸레리필", "청소"], ["걸이형방향제", "인테리어"], ["겔방향제", "인테리어"], ["고무나무청소도구", "청소"], ["고무장갑", "주방 위생/일회"], ["골프용품", "홈트/스포츠"], ["공구DIY", "공구/차량"], ["공구재료", "공구/차량"], ["공구함장갑", "공구/차량"], ["공룡완구", "완구/인형/디즈니/캐릭터"], ["과도식도", "주방 조리/테이블"], ["구기스포츠용품", "홈트/스포츠"], ["기타디즈니", "완구/인형/디즈니/캐릭터"], ["기타식품", "식품"], ["김장백장독대망", "주방 위생/일회"], ["꾸밈놀이완구", "완구/인형/디즈니/캐릭터"], ["나무젓가락", "주방 위생/일회"], ["낚시용품", "원예/조화"], ["남성양말", "패션"], ["남성언더웨어", "패션"], ["남성패션", "패션"], ["내추럴수납요품", "내추럴"], ["내추럴인테리어용품", "내추럴"], ["내추럴조리도구", "내추럴"], ["내추럴주방용품", "내추럴"], ["냄비받침", "주방 조리/테이블"], ["냉장고정리", "밀폐"], ["네트망", "수납"], ["네트바구니", "수납"], ["노트", "문구"], ["놀이완구", "완구/인형/디즈니/캐릭터"], ["다림질용품", "세탁"], ["다시망보자기필터", "주방 위생/일회"], ["다이소ACC", "ACC"], ["다이어리스케쥴러", "문구"], ["단프라박스", "택배/폴꾸/포장/파티"], ["담요", "홈데코"], ["대야바가지", "욕실"], ["대웅", "건강코너"], ["대형가방", "패션"], ["대형시트지", "공구/차량"], ["덧버선", "패션"], ["데스크테리어정리", "문구"], ["데일리케어미네랄비타민", "건강코너"], ["데일리케어유산균면역", "건강코너"], ["덴탈스틱펫밀크세정제샴부대야장갑브러시", "반려동물"], ["도기저장", "밀폐"], ["도기화분", "원예/조화"], ["도라에몽", "완구/인형/디즈니/캐릭터"], ["도마", "주방 조리/테이블"], ["도시락", "밀폐"], ["도시락가방", "밀폐"], ["도시락일회", "주방 위생/일회"], ["독서대북홀더", "문구"], ["동국제약", "건강코너"], ["동화약품", "건강코너"], ["득템천원의행복", "국민득템"], ["디즈니애니멀즈", "완구/인형/디즈니/캐릭터"], ["디즈니푸우", "완구/인형/디즈니/캐릭터"], ["디즈니프린세스", "완구/인형/디즈니/캐릭터"], ["딘토", "화장품/미용"], ["때타올", "욕실"], ["뚝배기돌냄비", "주방 조리/테이블"], ["뜨개용품", "뜨개/수예/신발관리"], ["라면", "식품"], ["라탄스티치", "수납"], ["랩호일기름종이", "주방 위생/일회"], ["레토르트", "식품"], ["로봇완구", "완구/인형/디즈니/캐릭터"], ["록타이트셀프보수", "공구/차량"], ["롤클리너", "청소"], ["롤클리너리필", "청소"], ["롱스푼머들러", "주방 조리/테이블"], ["루니툰즈", "완구/인형/디즈니/캐릭터"], ["르카프양말", "패션"], ["리스조화걸이조화", "원예/조화"], ["리틀트윈", "완구/인형/디즈니/캐릭터"], ["리폼시트지", "공구/차량"], ["리필정리", "욕실"], ["리필파일L홀더", "문구"], ["마사지안마기", "홈트/스포츠"], ["마스크", "건강코너"], ["마스킹테이프", "택배/폴꾸/포장/파티"], ["마시멜로", "식품"], ["마이멜로디", "완구/인형/디즈니/캐릭터"], ["마이오ACC", "ACC"], ["마이오쥬얼리", "ACC"], ["마쪼ACC", "ACC"], ["말랑핏알알이쏙", "밀폐"], ["맥세이프", "디지털"], ["머그컵", "홈카페"], ["먼지털이", "청소"], ["멀티탭", "공구/차량"], ["멜라민식기", "주방 조리/테이블"], ["명찰카드스탠드", "문구"], ["모나미앤드", "문구"], ["모노톤벌크", "수납"], ["모바일파우치", "디지털"], ["모서리보호", "홈데코"], ["모자", "패션"], ["모형과일", "원예/조화"], ["모형잔디", "원예/조화"], ["목욕바구니", "욕실"], ["목욕의자", "욕실"], ["묶음노트", "문구"], ["문구수납", "문구"], ["문닫힘방지잠금장치충격방지", "홈데코"], ["문풍지방한", "홈데코"], ["물놀이완구", "완구/인형/디즈니/캐릭터"], ["물병", "밀폐"], ["물컵", "밀폐"], ["물티슈", "건강코너"], ["미끄럼방지", "홈데코"], ["미술그리기", "문구"], ["미술만들기", "문구"], ["미용소품미니멀", "화장품/미용"], ["미용소품브러시팔레트17", "화장품/미용"], ["미용소품속눈썹꽁래쉬", "화장품/미용"], ["미키미니프랜즈", "완구/인형/디즈니/캐릭터"], ["믹싱볼", "주방 위생/일회"], ["바베큐용품", "캠핑"], ["바스용품", "욕실"], ["바인더섹션파일", "문구"], ["바지걸이", "세탁"], ["반려견산책", "반려동물"], ["반려견식품간식", "반려동물"], ["반려견의류", "반려동물"], ["반려견장난감", "반려동물"], ["반려동물산책", "반려동물"], ["반려동물위생관리", "반려동물"], ["반려동물의류", "반려동물"], ["반려동물쿠션방석침장", "반려동물"], ["반려묘식품간식", "반려동물"], ["반려묘장난감", "반려동물"], ["발매트", "홈데코"], ["배변패드", "반려동물"], ["배수구용품", "욕실"], ["백팩", "패션"], ["밴딩스트레쳐", "홈트/스포츠"], ["버블완구", "완구/인형/디즈니/캐릭터"], ["베게솜커버", "홈데코"], ["변기세정", "욕실"], ["변기솔", "욕실"], ["변기용품", "욕실"], ["변기커버", "욕실"], ["별사탕달고나", "식품"], ["병솔", "밀폐"], ["보드게임", "완구/인형/디즈니/캐릭터"], ["보드용품", "문구"], ["보브", "화장품/미용"], ["보온병", "밀폐"], ["보호대", "홈트/스포츠"], ["본셉", "화장품/미용"], ["봉걸레", "청소"], ["봉지과자", "식품"], ["봉투", "문구"], ["부직포걸레", "청소"], ["부직포걸레리필", "청소"], ["부직포수납", "수납"], ["분갈이", "원예/조화"], ["분리수거", "청소"], ["분무기물조루", "원예/조화"], ["분사형방향제", "인테리어"], ["브랜드양말", "패션"], ["블라인드", "홈데코"], ["블럭완구", "완구/인형/디즈니/캐릭터"], ["비닐봉투", "청소"], ["빗브러시면봉칫솔발톱가위", "반려동물"], ["빗자루방비세트", "청소"], ["빨래바구니", "세탁"], ["뽀로로", "완구/인형/디즈니/캐릭터"], ["사탕", "식품"], ["산리오", "완구/인형/디즈니/캐릭터"], ["산적꼬지과일꽂이이쑤시개", "주방 위생/일회"], ["살충방충", "청소"], ["색조화장앤드메뉴얼", "화장품/미용"], ["색지색종이", "문구"], ["생일파티", "택배/폴꾸/포장/파티"], ["샤워기용품", "욕실"], ["샤워볼", "욕실"], ["샤워용품", "욕실"], ["샤워커튼", "욕실"], ["샤워타올", "욕실"], ["샤프샤프심", "문구"], ["서랍장정리함적재", "수납"], ["선글라스", "패션"], ["선물상자", "택배/폴꾸/포장/파티"], ["선물상자훅", "택배/폴꾸/포장/파티"], ["섬유유연제", "세탁"], ["섬유탈취", "청소"], ["세차용품", "공구/차량"], ["세탁건조", "세탁"], ["세탁망", "세탁"], ["세탁세제", "세탁"], ["세탁소품", "세탁"], ["세탁용품", "세탁"], ["세탁조크리너", "세탁"], ["소꿉역할놀이", "완구/인형/디즈니/캐릭터"], ["소품정리함", "수납"], ["소형가전", "디지털"], ["속옷정리함", "패션"], ["쇼핑백", "택배/폴꾸/포장/파티"], ["수건", "욕실"], ["수납정리함", "수납"], ["수납함펠리컨박스리빙박스적재", "수납"], ["수세미", "주방 위생/일회"], ["수영용품", "홈트/스포츠"], ["수예용품", "뜨개/수예/신발관리"], ["수입식품", "식품"], ["수저세트", "주방 조리/테이블"], ["수저통", "주방 조리/테이블"], ["수첩", "문구"], ["스누피", "완구/인형/디즈니/캐릭터"], ["스카치브라이트", "주방 위생/일회"], ["스카프", "패션"], ["스케치북", "문구"], ["스크레처캣타워방석모래", "반려동물"], ["스킨케어앤드메뉴얼", "화장품/미용"], ["스타킹레깅스", "패션"], ["스테플러가위칼", "문구"], ["스텐믹싱볼", "주방 조리/테이블"], ["스텐찬기찬통", "주방 조리/테이블"], ["스텐채반찜기망", "주방 조리/테이블"], ["스트링가방", "패션"], ["스포츠양말", "패션"], ["스포츠웨어", "패션"], ["시계", "인테리어"], ["시리즈도자기", "도자기/유리"], ["시리즈밀폐", "밀폐"], ["시리즈욕실", "욕실"], ["시즌", "시즌"], ["시트지롤", "공구/차량"], ["식기건조대", "주방 위생/일회"], ["식물재배용품", "원예/조화"], ["식사대체", "식품"], ["식자재", "식품"], ["신발관리용품", "뜨개/수예/신발관리"], ["신발정리용품", "뜨개/수예/신발관리"], ["신축봉", "홈데코"], ["실내화", "욕실"], ["실리콘주방", "주방 조리/테이블"], ["씨앗", "원예/조화"], ["씽크용품", "주방 위생/일회"], ["씽크정리", "주방 위생/일회"], ["아기상어", "완구/인형/디즈니/캐릭터"], ["아동서적", "완구/인형/디즈니/캐릭터"], ["아동서적신세계", "완구/인형/디즈니/캐릭터"], ["아동서적워터북퍼즐", "완구/인형/디즈니/캐릭터"], ["아동스케치북", "문구"], ["아동의류", "패션"], ["아동패션잡화", "패션"], ["아로마디퓨저", "인테리어"], ["안전용품", "홈데코"], ["안주", "식품"], ["압축팩", "세탁"], ["액세서리", "ACC"], ["액자", "인테리어"], ["야외삼선슬리퍼", "욕실"], ["약통", "건강코너"], ["양념소스류", "식품"], ["양념소스병", "주방 조리/테이블"], ["양동이", "청소"], ["양수편수냄비", "주방 조리/테이블"], ["양식기", "주방 조리/테이블"], ["양은냄비", "주방 조리/테이블"], ["어항용품", "반려동물"], ["에너지부스트단백질부스트수분전해질", "건강코너"], ["에너지부스트휴식수변", "건강코너"], ["에뛰드", "화장품/미용"], ["에어캡완충용품", "택배/폴꾸/포장/파티"], ["에어프라이어", "주방 위생/일회"], ["에코백가방", "패션"], ["여성양말", "패션"], ["여성언더웨어", "패션"], ["여성케어슬리밍체지방", "건강코너"], ["여성케어이너뷰티", "건강코너"], ["여성패션", "패션"], ["여행수납", "여행"], ["여행압축팩커버", "여행"], ["여행용기내용품", "여행"], ["여행용디지털용품", "여행"], ["여행용미용위생", "여행"], ["여행용소모품", "여행"], ["여행용품", "여행"], ["여행의류관리", "여행"], ["연계식품건견과류단백질과자저당저칼로리등", "건강코너"], ["연필지우개", "문구"], ["영양제", "원예/조화"], ["오뚜기", "식품"], ["옥스포드", "완구/인형/디즈니/캐릭터"], ["옷걸이", "세탁"], ["옷장정리", "세탁"], ["옷커버", "세탁"], ["와이퍼", "공구/차량"], ["와인용품", "도자기/유리"], ["와인잔", "도자기/유리"], ["와풍도자기", "도자기/유리"], ["요가용품", "홈트/스포츠"], ["욕실매트", "욕실"], ["욕실벌크적재", "욕실"], ["욕실화", "욕실"], ["용돈박스", "택배/폴꾸/포장/파티"], ["용지", "디지털"], ["우천용품", "여행"], ["운반카트", "택배/폴꾸/포장/파티"], ["울타리", "원예/조화"], ["워셔액적재", "공구/차량"], ["워치용품", "디지털"], ["원예공구", "원예/조화"], ["위생백롤백", "주방 위생/일회"], ["위생용품면봉", "화장품/미용"], ["위생용품미용티슈", "화장품/미용"], ["위생용품생리대", "화장품/미용"], ["위생장갑", "주방 위생/일회"], ["윈도우시트지", "공구/차량"], ["유리밀폐찬통", "밀폐"], ["유리식기", "도자기/유리"], ["유리저장용기", "밀폐"], ["유리청소", "청소"], ["유리컵", "도자기/유리"], ["유한", "건강코너"], ["의자다리커버", "홈데코"], ["이너웨어", "패션"], ["이어폰헤드셋", "디지털"], ["이젤액자장식", "인테리어"], ["이지웜", "패션"], ["이지웨어", "패션"], ["이지쿨", "패션"], ["인덕션", "주방 조리/테이블"], ["인덱스견출지", "문구"], ["인주스탬프스테플러", "문구"], ["인테리어바구니", "수납"], ["인테리어장식", "인테리어"], ["인형", "완구/인형/디즈니/캐릭터"], ["인형놀이", "완구/인형/디즈니/캐릭터"], ["일본상품레져취미", "일본상품"], ["일본상품문구용품", "일본상품"], ["일본상품미용위생", "일본상품"], ["일본상품세탁용품", "일본상품"], ["일본상품식기", "일본상품"], ["일본상품저장용기", "일본상품"], ["일본상품정리용품", "일본상품"], ["일본상품조리도구", "일본상품"], ["일본상품주방정리", "일본상품"], ["일본상품청소용품", "일본상품"], ["일본상품커피용품", "일본상품"], ["일본상품쿠킹용품", "일본상품"], ["일본주방용품", "일본상품"], ["일회용수저", "주방 위생/일회"], ["일회용식기", "주방 위생/일회"], ["일회용접시", "주방 위생/일회"], ["일회용컵디저트컵플라스틱컵", "주방 위생/일회"], ["일회용품", "주방 위생/일회"], ["자동차완구", "완구/인형/디즈니/캐릭터"], ["자석고무밴드", "문구"], ["자석행거", "수납"], ["자수용품", "뜨개/수예/신발관리"], ["자연소재바구니", "내추럴"], ["자전거용품", "홈트/스포츠"], ["자제도", "문구"], ["장갑형타월목욕가운일체형수건극세사타월", "반려동물"], ["재덕ACC", "ACC"], ["쟁반", "주방 조리/테이블"], ["저금통", "완구/인형/디즈니/캐릭터"], ["전구", "공구/차량"], ["전기용품", "공구/차량"], ["전선보호", "공구/차량"], ["전자렌지용품", "밀폐"], ["전통과자", "식품"], ["전통놀이완구", "완구/인형/디즈니/캐릭터"], ["점착메모", "문구"], ["점착벽지", "공구/차량"], ["접착제", "공구/차량"], ["정샘물", "화장품/미용"], ["제습", "청소"], ["젤리", "식품"], ["조리도구", "주방 조리/테이블"], ["조리도구걸이정리", "주방 조리/테이블"], ["종근당", "건강코너"], ["종이컵키친타올적재", "주방 위생/일회"], ["종이호일", "주방 위생/일회"], ["주걱싹쓸", "주방 조리/테이블"], ["주방걸이", "주방 위생/일회"], ["주방벌크", "주방 위생/일회"], ["주방세제", "주방 위생/일회"], ["주방시트지", "공구/차량"], ["주방아이디어상품", "주방 조리/테이블"], ["주방와이어", "주방 위생/일회"], ["주방정리", "주방 위생/일회"], ["주방행거", "주방 위생/일회"], ["줄자자물쇠", "공구/차량"], ["즉석밥", "식품"], ["즉석식품", "식품"], ["지능개발완구", "완구/인형/디즈니/캐릭터"], ["지퍼백", "주방 위생/일회"], ["집게가위", "주방 조리/테이블"], ["집중케어눈간", "건강코너"], ["집중케어혈행혈관혈당", "건강코너"], ["짱구", "완구/인형/디즈니/캐릭터"], ["찜기", "주방 조리/테이블"], ["차량내부", "공구/차량"], ["차량방향제", "공구/차량"], ["차량보호안전", "공구/차량"], ["차량외부", "공구/차량"], ["차량정리", "공구/차량"], ["차량쿠션방석", "공구/차량"], ["차박용품", "캠핑"], ["채반", "주방 위생/일회"], ["채칼강판", "주방 조리/테이블"], ["청소걸레", "청소"], ["청소도구정리", "청소"], ["청소세제", "청소"], ["청소솔", "청소"], ["청소솔정리용품", "청소"], ["청소스펀지", "청소"], ["청소포", "청소"], ["초강력청소", "청소"], ["초등노트", "문구"], ["초코", "식품"], ["촉각놀이끈끈이푸시팝", "완구/인형/디즈니/캐릭터"], ["촉감놀이왁뿌볼슬라임", "문구"], ["촉감놀이테이프볼슬라임", "완구/인형/디즈니/캐릭터"], ["총놀이완구", "완구/인형/디즈니/캐릭터"], ["충격방지용품", "택배/폴꾸/포장/파티"], ["충전기케이블", "디지털"], ["치실칫솔걸이", "욕실"], ["치약", "욕실"], ["침구시리즈", "홈데코"], ["칩앤데일", "완구/인형/디즈니/캐릭터"], ["칫솔치간칫솔", "욕실"], ["카드", "문구"], ["카렉스", "공구/차량"], ["카카오프렌즈", "완구/인형/디즈니/캐릭터"], ["캐릭터수저", "주방 조리/테이블"], ["캐릭터수저집", "주방 조리/테이블"], ["캔들홀더", "인테리어"], ["캔버스", "문구"], ["캘리그라피", "문구"], ["캠핑램프전구", "캠핑"], ["캠핑매트의자", "캠핑"], ["캠핑매트타프", "캠핑"], ["캠핑보온보냉", "캠핑"], ["캠핑수납", "캠핑"], ["캠핑식사용품", "캠핑"], ["캠핑야외용품", "캠핑"], ["캠핑용품", "캠핑"], ["캠핑조리수납", "캠핑"], ["캠핑취사용품", "캠핑"], ["캠핑텐트용품", "캠핑"], ["캡슐커피", "홈카페"], ["커튼용품", "홈데코"], ["커팅용품", "문구"], ["커피일회", "홈카페"], ["커피잔티포트", "홈카페"], ["커피정리", "홈카페"], ["컬러도자기", "도자기/유리"], ["컬러벌크", "수납"], ["케리어용품", "여행"], ["케어베어", "완구/인형/디즈니/캐릭터"], ["케이스강화유리", "디지털"], ["코스타컵받침", "홈카페"], ["쿠션방석", "홈데코"], ["쿠킹용품", "주방 조리/테이블"], ["크레파스색연필사인펜", "문구"], ["클레이", "문구"], ["클리어파일", "문구"], ["클립보드", "문구"], ["클립압정집개", "문구"], ["키링", "ACC"], ["키즈ACC", "ACC"], ["키친타올", "주방 위생/일회"], ["타일시트지", "공구/차량"], ["타포린백", "택배/폴꾸/포장/파티"], ["탁시리즈", "밀폐"], ["탈취", "청소"], ["태그", "화장품/미용"], ["택배소품", "택배/폴꾸/포장/파티"], ["택배포장용품", "택배/폴꾸/포장/파티"], ["텀블러보온병", "홈카페"], ["텀블러쉐이커", "밀폐"], ["테이블의자세탁바구니적재", "수납"], ["테이프", "공구/차량"], ["템바보드", "수납"], ["토트백", "패션"], ["톰과제리", "완구/인형/디즈니/캐릭터"], ["통조림", "식품"], ["특수청소", "청소"], ["티니핑", "완구/인형/디즈니/캐릭터"], ["파우치", "패션"], ["파일정리", "문구"], ["파티신변", "택배/폴꾸/포장/파티"], ["파티완구", "택배/폴꾸/포장/파티"], ["파티용품", "택배/폴꾸/포장/파티"], ["파티장식", "택배/폴꾸/포장/파티"], ["파티풍선", "택배/폴꾸/포장/파티"], ["퍼즐", "완구/인형/디즈니/캐릭터"], ["펜꾸미기", "문구"], ["펜트리", "수납"], ["편지", "문구"], ["포장리본", "택배/폴꾸/포장/파티"], ["포장봉투", "택배/폴꾸/포장/파티"], ["포장소품", "택배/폴꾸/포장/파티"], ["포장지", "택배/폴꾸/포장/파티"], ["포장지퍼백", "택배/폴꾸/포장/파티"], ["폴꾸용품", "택배/폴꾸/포장/파티"], ["폼블럭", "공구/차량"], ["풀테이프", "문구"], ["풍경", "인테리어"], ["프로모션색조", "화장품/미용"], ["프로모션스킨케어", "화장품/미용"], ["플라스틱화분", "원예/조화"], ["피규어완구", "완구/인형/디즈니/캐릭터"], ["피규어케이스정리", "완구/인형/디즈니/캐릭터"], ["피너츠", "완구/인형/디즈니/캐릭터"], ["픽사토이스토리", "완구/인형/디즈니/캐릭터"], ["필기구마카매직", "문구"], ["필기구볼펜", "문구"], ["필기구수정펜", "문구"], ["필기구초점도젤펜", "문구"], ["필기구펜꽂이", "문구"], ["필름방수팩", "디지털"], ["필통", "문구"], ["학습완구", "완구/인형/디즈니/캐릭터"], ["해외여행", "여행"], ["핸들에어컨필터외", "공구/차량"], ["햇빛머버", "공구/차량"], ["행거", "수납"], ["행주", "주방 위생/일회"], ["향초", "인테리어"], ["헤어밴드헤어캡", "욕실"], ["헬로키티", "완구/인형/디즈니/캐릭터"], ["형광펜", "문구"], ["호스지주용품", "원예/조화"], ["홀앤홀", "수납"], ["홀이불시즌", "홈데코"], ["홈기어", "공구/차량"], ["홈웨어", "패션"], ["홈카페용품", "홈카페"], ["홈트용품", "홈트/스포츠"], ["화병", "원예/조화"], ["화분받침", "원예/조화"], ["화분조화", "원예/조화"], ["화이트도자기", "도자기/유리"], ["화이트바구니", "수납"], ["후라이팬", "주방 조리/테이블"], ["후라이팬뚜껑손잡이", "주방 조리/테이블"], ["후라이팬정리", "주방 조리/테이블"], ["휴대용물병", "밀폐"], ["휴대폰액세서리", "디지털"], ["휴대폰주변기기", "디지털"], ["휴지적재", "욕실"], ["휴지통", "청소"], ["휴지통적재", "청소"], ["흡착행거", "수납"]];
  // words that usually mean cosmetics but also show up elsewhere (hand tools, car body …):
  // far from the cosmetics zone they are sent to 확인 필요
  const COSMETIC_WORDS = ["바디", "핸드", "스킨케어", "슬로우에이징", "더마", "마스크팩", "헤어케어", "BODY", "HAND", "SKINCARE", "SLOWAGING", "SLOWAHING", "DERMA", "MASKPACK", "HAIRCARE"];
  const hasCosmeticWord = (label) => { const s = (label || "").replace(/\s/g, "").toUpperCase(); return COSMETIC_WORDS.some((w) => s.includes(w)); };

  const wNorm = (t) => String(t || "").replace(/[\s'’‘`,.·/()\-]/g, "").toUpperCase();
  const WORDING_IDX = new Map(WORDING_MAP.map(([k, c]) => [wNorm(k), c]));
  function wordingCat(label) {
    const s = wNorm(label); if (!s) return "";
    if (WORDING_IDX.has(s)) return WORDING_IDX.get(s);
    let best = null;
    for (const [k, c] of WORDING_IDX) if (k.length >= 3 && k.length >= 0.6 * s.length && s.includes(k) && (!best || k.length > best[0].length)) best = [k, c];
    return best ? best[1] : "";
  }
  function categorize(label, map) {
    const s = (label || "").replace(/[\s'’‘`]/g, "").toUpperCase(); // any case, spaces and apostrophes ignored (MEN'S CARE = MENSCARE)
    if (!s) return "";
    for (const [k, c] of map) if (k.replace(/[\s'’‘`]/g, "").toUpperCase() === s) return c; // the user's own mapping of this exact label
    const fx = fixedCat(label); if (fx) return fx;
    const w = wordingCat(label); if (w) return w;
    let best = null;
    for (const [k, c] of map) {
      const kk = k.replace(/[\s'’‘`]/g, "").toUpperCase();
      if (kk && s.includes(kk) && (!best || kk.length > best[0].length)) best = [kk, c];
    }
    return best ? best[1] : "";
  }

  // category + whether a merged label points to more than one category
  // fixed rules: these words decide the category outright and need no check (12-18)
  const FIXED = [
    [/시즌/, "시즌"],
    [/^목욕바구니/, "욕실"], [/시트지/, "홈데코"],
    [/^(?=.*국민)(?=.*득템)/, "국민득템"], [/여행/, "여행"], [/화분|조화/, "원예/조화"],
    [/반려견|반려묘/, "반려동물"], [/건강기능연계식품/, "건강코너"],
    [/건전지/, "디지털"], // 12-21: 건전지는 따로 빼지 않고 무조건 디지털
    // 12-21: 배수용품 → 욕실, 홈데코 → 홈데코, 캐리어/케리어 → 여행, 도자기 → 도자기/유리, 밀폐 → 밀폐
    [/^(?!.*득템).*천원의행복/, "천원의 행복"], // 12-21: 천원의 행복 카테고리 (득템 천원의 행복은 기존대로 국민득템)
    [/배수용품/, "욕실"], [/홈데코/, "홈데코"], [/캐리어|케리어/, "여행"], [/도자기/, "도자기/유리"], [/밀폐/, "밀폐"],
  ];
  function fixedCat(label) {
    const s = String(label || "").replace(/\s/g, "");
    if (!s) return "";
    for (const [re, c] of FIXED) if (re.test(s)) return c;
    return "";
  }
  function judge(label, map) {
    const fx = fixedCat(label);
    if (fx) { // the user's own exact mapping of this label still wins
      const s = String(label || "").replace(/[\s'’‘`]/g, "").toUpperCase();
      const own = (map || []).find(([k]) => k.replace(/[\s'’‘`]/g, "").toUpperCase() === s);
      return { cat: own ? own[1] : fx, mixed: false, alts: [own ? own[1] : fx], fixed: !own || own[1] === fx };
    }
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

  const api = { analyze, categorize, judge, smooth, detectFloors, floorOf, floorWord, hasCosmeticWord, COSMETIC_WORDS, SPECIAL_RULES, OTHER_TEXT_RULES, SPECIAL_TEXT_RULES, DEFAULT_MAP, DEFAULT_CATS, WORDING_MAP, wordingCat, fixedCat, cleanMText };
  if (typeof module !== "undefined") module.exports = api; else root.GFC = api;
})(this);
