# -*- coding: utf-8 -*-
"""build_v1_assets.py — 吸收 V1（一线主管辅助系统）资产进 knowledge.json：
   - V1 施工时间轴 30 道工序短名（横轴 30 选项）
   - V1 46 张双语工具卡（用途 / 使用前提醒 / 规格）+ 工序→工具卡映射 + 分类兜底
   - V1 思维导图 xmind（七图串联 + 作业指导书 30 节）→ mindtree
"""
import io, json, os, re, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KB = os.path.join(ROOT, 'data', 'knowledge.json')
EX = os.path.join(ROOT, 'tools', 'v1_extract.json')
IMG = os.path.join(ROOT, 'tools', 'v1_tool_images.json')
XMIND = r'D:/AI-Agent-eavan/Mid-area/知识蓝本与策划案/一线主管辅助系统_七图串联与作业指导书_整合思维导图.xmind'

SHORT = {
    '5.1': '踏勘', '5.2': '进场', '5.3': '放样', '5.4': '测平', '5.14': '轨墨', '5.5': '柱钻', '5.15': '轨钻',
    '5.6': '锚栓', '5.7': '组装', '5.8': '吊装', '5.9': '水平', '5.10': 'Y向', '5.11': 'X向', '5.12': '吊梁',
    '5.13': '天轨', '5.16': '轨锚', '5.17': '轨平', '5.18': '轨直', '5.19': '轨焊', '5.20': '坩埚', '5.21': '研磨',
    '5.22': '浇灌', '5.27': '轨调', '5.24': '层板', '5.23': '自检', '5.25': '复测', '5.29': '检测', '5.26': '报检',
    '5.28': '沉降', '5.30': '完工'
}
CATS = {
    '基础放线': {'color': '#4D9CFF', 'bg': 'rgba(77,156,255,.18)'},
    '主体安装': {'color': '#2CC7A2', 'bg': 'rgba(44,199,162,.16)'},
    '轨道与收尾': {'color': '#F2A93B', 'bg': 'rgba(242,169,59,.18)'}
}

def clean_title(t):
    return re.sub(r'\s+', ' ', str(t or '')).strip()

def xmind_tree(path):
    z = zipfile.ZipFile(path)
    d = json.loads(z.read('content.json').decode('utf-8'))
    sheet = d[0] if isinstance(d, list) else d
    root = sheet.get('rootTopic') or sheet.get('root')

    def conv(t, depth=0):
        title = clean_title(t.get('title'))
        kids = [conv(c, depth + 1) for c in t.get('children', {}).get('attached', [])]
        node = {'t': title[:160]}
        if kids and depth < 4:
            node['c'] = kids
        return node

    branches = [conv(c, 0) for c in root.get('children', {}).get('attached', [])]
    return {'root': clean_title(root.get('title')), 'branches': branches}

def main():
    kb = json.load(io.open(KB, encoding='utf-8'))
    ex = json.load(io.open(EX, encoding='utf-8'))
    for n in kb['nodes']:
        if n['code'] in SHORT:
            n['short'] = SHORT[n['code']]
    imgs = {}
    if os.path.exists(IMG):
        imgs = json.load(io.open(IMG, encoding='utf-8'))
    tools = []
    for t in ex['tools']:
        t = dict(t)
        t['img'] = imgs.get(str(t.get('n')), '')
        tools.append(t)
    kb['v1_tools'] = tools
    kb['step_tools'] = ex['stepTools']
    kb['cat_tools'] = ex.get('catFallback', {})
    kb['v1_cats'] = CATS
    kb['mindtree'] = xmind_tree(XMIND)
    kb['x_mode'] = 'v1-timeaxis-30'
    kb['version'] = '0.3.1-v1-images'
    kb['schema'] = 'captain-copilot/knowledge@0.3'
    io.open(KB, 'w', encoding='utf-8').write(json.dumps(kb, ensure_ascii=False, indent=1))
    mt = kb['mindtree']['branches']
    nimg = sum(1 for t in kb['v1_tools'] if t.get('img'))
    print('kb updated: v1_tools=%d (imgs=%d) step_tools=%d cat_tools=%d mind branches=%d size=%.0fKB' % (
        len(kb['v1_tools']), nimg, len(kb['step_tools']), len(kb['cat_tools']), len(mt), os.path.getsize(KB) / 1024.0))
    print('mind branches:', [b['t'][:18] for b in mt])

if __name__ == '__main__':
    main()
