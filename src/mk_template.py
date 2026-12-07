import ezdxf, json, re
from ezdxf import recover
from ezdxf.addons.importer import Importer
lib,_=recover.readfile('/home/claude/dxf2/d2.dxf')
s1,_=recover.readfile('/home/claude/dxf/d.dxf')
doc=ezdxf.new('R2013'); doc.header['$INSUNITS']=4
names=[b.name for b in lib.blocks if re.match(r'^(GE?)-(6|7|9)-\d+$',b.name)]
imp=Importer(lib,doc); imp.import_blocks(names); imp.finalize()
imp2=Importer(s1,doc); imp2.import_blocks(['H-092']); imp2.finalize()
for n,c in [('배치-계산대',1),('배치-먹통',8),('배치-글씨',7),('배치-주동선',30)]:
    if n not in doc.layers: doc.layers.add(n,color=c)
# text style used by the library blocks
sty=[s.dxf.name for s in doc.styles]
print(len(names),'blocks', 'styles',sty)
doc.saveas('/tmp/tpl.dxf')
txt=open('/tmp/tpl.dxf',encoding='utf-8').read()
json.dump({'dxf':txt,'codes':sorted(names)},open('template.json','w'),ensure_ascii=False)
print(len(txt))

# ---- checkout blocks from 따미's 계산대_학습.dxf ----
co,_=recover.readfile('/home/claude/dxf10/c.dxf')
doc=ezdxf.readfile('/tmp/tpl.dxf')
imp3=Importer(co,doc); imp3.import_blocks(['pos700','사람']); imp3.finalize()
# self checkout = the user's kiosk drawing (counter + basket holder + person), base at the counter's back-left corner
base=(2864.088052228667,1269.844621900939)
blk=doc.blocks.new('셀프계산대1200', base_point=(0,0))
for h in ['389','38A','38B','38C','38D']:
    e=co.entitydb[h]
    c=e.copy()
    c.translate(-base[0],-base[1],0)
    if c.dxf.hasattr('style') and c.dxf.style not in doc.styles: c.dxf.style='Standard'
    if c.dxf.layer not in doc.layers: doc.layers.add(c.dxf.layer)
    blk.add_entity(c)
doc.saveas('/tmp/tpl.dxf')
txt=open('/tmp/tpl.dxf',encoding='utf-8').read()
json.dump({'dxf':txt,'codes':sorted(names)},open('template.json','w'),ensure_ascii=False)
print('checkout blocks ok', len(txt))
