# -*- coding: utf-8 -*-
"""build_web.py — 把 web 模板 + 引擎 wasm + 知识包 打成单文件 HTML
用法: python tools/build_web.py <out.html>
"""
import base64, io, json, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(sys.argv[1])
tpl = (root / 'web' / 'index.html').read_text(encoding='utf-8')
css = (root / 'web' / 'app.css').read_text(encoding='utf-8')
js  = (root / 'web' / 'app.js').read_text(encoding='utf-8')
kb  = json.loads((root / 'data' / 'knowledge.json').read_text(encoding='utf-8'))
pf  = json.loads((root / 'data' / 'profile.example.json').read_text(encoding='utf-8'))
st  = json.loads((root / 'data' / 'state.example.json').read_text(encoding='utf-8'))
glue = (root / 'bin' / 'wasm' / 'captain.js').read_text(encoding='utf-8')
wasm = base64.b64encode((root / 'bin' / 'wasm' / 'captain.wasm').read_bytes()).decode('ascii')
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
html = (tpl.replace('__CSS__', css)
           .replace('__JS__', js.replace('</script>', '<\\/script>'))
           .replace('__GLUE__', glue.replace('</script>', '<\\/script>'))
           .replace('__KB__', dump(kb)).replace('__PROFILE__', dump(pf)).replace('__STATE__', dump(st))
           .replace('__WASM_B64__', wasm))
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html, encoding='utf-8')
print('written', out, len(html.encode('utf-8')), 'bytes')
