import json,sys
DATE=sys.argv[1] if len(sys.argv)>1 else '2026-12-03'
t=open('template.html').read(); core=open('core.js').read()
open('index.html','w').write(t.replace('/*CORE*/',core))
seed=json.load(open('seed.json'))
dxf=open('node_modules/dxf-parser/dist/dxf-parser.js').read()
xl=open('node_modules/xlsx-js-style/dist/xlsx.bundle.js').read()
s=t.replace('<script src="https://cdn.jsdelivr.net/npm/dxf-parser@1.1.2/dist/dxf-parser.js"></script>','<script>'+dxf+'</script>')
s=s.replace('<script src="https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js"></script>','<script>'+xl+'</script>')
s=s.replace('/*CORE*/','window.GFC_STANDALONE=true;window.GFC_MAPDATE='+json.dumps(DATE)+';window.GFC_SEED='+json.dumps(seed,ensure_ascii=False).replace('<','\\u003c')+';\n'+core)
s=s.replace('<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet">','<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet" media="print" onload="this.media=\'all\'">')
s=s.replace('font:16px/1.55 "IBM Plex Sans KR",system-ui,sans-serif','font:16px/1.55 "IBM Plex Sans KR","Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif')
s=s.replace('이 화면에서는 내려받기를 쓸 수 없어요. claude.ai에서 열어주세요.','')
assert 'cdn.jsdelivr' not in s and 'cdnjs' not in s
open('/home/claude/out/곤돌라_면수_집계.html','w').write(s)
