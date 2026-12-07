import asyncio, base64
from playwright.async_api import async_playwright
MOCK="""window.claude={use:async(n)=>{ if(n==='downloads') return {save:async({filename,data})=>{const b=await data.arrayBuffer(); window.__saved={filename, b64:(()=>{let s='';const u=new Uint8Array(b);for(let i=0;i<u.length;i++)s+=String.fromCharCode(u[i]);return btoa(s)})()}; return {status:'saved'}}}; return null; }};"""
async def main(page_file, mock, dxf):
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1300,'height':1100})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type=='error' and errs.append(m.text))
        async def route(r):
            u=r.request.url
            if 'dxf-parser' in u and not u.startswith('file:'): await r.fulfill(path='node_modules/dxf-parser/dist/dxf-parser.js', content_type='application/javascript')
            elif u.startswith('file:'): await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        if mock: await pg.add_init_script(MOCK)
        await pg.goto('file://'+page_file)
        await pg.set_input_files('#file', dxf)
        await pg.wait_for_function("document.getElementById('status').textContent.includes('완료')||document.getElementById('status').classList.contains('err')", timeout=60000)
        print(await pg.inner_text('#status'))
        print('total', await pg.inner_text('#tTotal'), await pg.inner_text('#tWall'), await pg.inner_text('#tCenter'), await pg.inner_text('#tCo'))
        await pg.screenshot(path='/tmp/pp1.png', full_page=True)
        # change entrance by clicking near bottom middle of plan
        await pg.click('#mEnt')
        box = await pg.locator('#plan svg').bounding_box()
        await pg.mouse.click(box['x']+box['width']*0.6, box['y']+box['height']*0.85)
        await pg.wait_for_timeout(1500)
        print('after entrance', await pg.inner_text('#status'), await pg.inner_text('#tTotal'), await pg.inner_text('#tCo'))
        await pg.screenshot(path='/tmp/pp2.png')
        await pg.select_option('#oOrient','h'); await pg.wait_for_timeout(1500)
        print('horizontal', await pg.inner_text('#tTotal'))
        await pg.click('#dl'); await pg.wait_for_timeout(800)
        sv=await pg.evaluate('window.__saved||null')
        if sv: open('/tmp/dl.zip','wb').write(base64.b64decode(sv['b64'])); print('saved', sv['filename'])
        print(await pg.inner_text('#dlNote'))
        print('errors', errs)
        await b.close()
import sys
asyncio.run(main(sys.argv[1], sys.argv[2]=='1', sys.argv[3]))
