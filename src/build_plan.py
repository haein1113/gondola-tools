import json
t=open('planner.html').read(); core=open('plan.js').read()+'\n;(typeof self!=="undefined"?self:this).GPlan.TEMPLATE='+json.dumps(json.load(open('template.json'))['dxf'],ensure_ascii=False).replace('</','<\\/')+';\n'
open('planner_index.html','w').write(t.replace('/*PLAN*/',core))
dxf=open('node_modules/dxf-parser/dist/dxf-parser.js').read()
s=t.replace('<script src="https://cdn.jsdelivr.net/npm/dxf-parser@1.1.2/dist/dxf-parser.js"></script>','<script>'+dxf+'</script>')
s=s.replace('/*PLAN*/','window.GFC_STANDALONE=true;\n'+core)
s=s.replace('<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet">','<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet" media="print" onload="this.media=\'all\'">')
s=s.replace('font:16px/1.55 "IBM Plex Sans KR",system-ui,sans-serif','font:16px/1.55 "IBM Plex Sans KR","Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif')
assert 'cdn.jsdelivr' not in s
open('/home/claude/out/곤돌라_자동배치.html','w').write(s)
