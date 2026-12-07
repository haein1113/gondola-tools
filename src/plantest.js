const P=require('dxf-parser'),fs=require('fs'),GP=require('./plan.js');
const f=process.argv[2], out=process.argv[3]||'/tmp/plan_out.dxf';
let txt=fs.readFileSync(f,'utf8').replace(/(-?\d+\.\d+)\*+/g,'$1');
const d=new P().parseSync(txt);
if(process.argv[4]==='strip'){ // remove gondola + special inserts to simulate empty plan
  const C=require('./core.js'); const a=C.analyze(d); const names=new Set(a.faces.map(f=>f.f.ins)); (a.specials||[]).forEach(s=>names.add(s.name));
  const before=d.entities.length;
  d.entities=d.entities.filter(e=>!(e.type==='INSERT'&&(names.has(e.name)||/평대|엔드|집기/.test(e.layer||''))));
  console.log('stripped',before-d.entities.length);
}
if(process.argv[4]==='walls'){ const before=d.entities.length; d.entities=d.entities.filter(e=>!/집기|카테고리|^dim$|특화|전열|발주|^ss$|간섭|글씨|로고|칫수|매장개선|^BLOCK$|^FUR$|^HAT$/.test(e.layer||'') && !(process.env.NO0 && e.layer==='0')); console.log('kept',d.entities.length,'of',before); }
const t0=Date.now();
const r=GP.plan(d,JSON.parse(process.argv[5]||'{}'));
console.log('ms',Date.now()-t0,'area m2',r.area.toFixed(0),'orient',r.orient,'entrance',Math.round(r.entrance.x),Math.round(r.entrance.y),r.entranceAuto,'doors',r.doors.length,'checkout',!!r.checkout,r.notes);
console.log(JSON.stringify(r.totals));
const c={};r.units.forEach(u=>c[u.code]=(c[u.code]||0)+1);console.log(JSON.stringify(c));
fs.writeFileSync(out,GP.toDXF(r));
