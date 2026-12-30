# -*- coding: utf-8 -*-
"""add_locales.py — 往 knowledge.json 注入“国家/地区包”（locales）。可重复运行（覆盖旧值）。
用法: python add_locales.py <knowledge.json>
所有法规条目均为“参考项”，正式执行以合同与当地最新规定为准。
"""
import io, json, sys

LOCALES = [
 {
  "code": "CN", "name": "中国", "standard": "GB", "standardName": "中国国标（GB）",
  "language": "zh", "langName": "中文", "langs": ["zh"],
  "voltage": "220V/50Hz", "plug": "国标两脚 / 三脚", "timezone": 8, "weekend": [6, 0],
  "laws": ["建筑施工高处作业、起重吊装按 JGJ 80 / JGJ 276 等现行规范执行（参考）"]
 },
 {
  "code": "DE", "name": "德国", "standard": "EN", "standardName": "欧标（EN / DIN，参考）",
  "language": "de", "langName": "德语 / 英语", "langs": ["de", "en"],
  "voltage": "230V/50Hz", "plug": "欧标两圆脚（F 型）", "timezone": 1, "weekend": [6, 0],
  "laws": ["周日与法定节假日原则上不得施工，周日施工需特别许可（参考）",
           "高处作业、吊装按 DGUV 规定执行，需持证与作业许可（参考）"]
 },
 {
  "code": "US", "name": "美国", "standard": "US", "standardName": "美标（AISC / OSHA，参考）",
  "language": "en", "langName": "英语", "langs": ["en"],
  "voltage": "120V/60Hz", "plug": "美标两扁一圆（B 型）", "timezone": -5, "weekend": [6, 0],
  "laws": ["OSHA 1926 高处作业与吊装规定；各州规定可能更严（参考）",
           "部分州对工会、工时与作业许可有额外要求（参考）"]
 },
 {
  "code": "AE", "name": "阿联酋", "standard": "EN", "standardName": "欧标（EN）+ 当地市政规定（参考）",
  "language": "ar", "langName": "阿拉伯语 / 英语", "langs": ["ar", "en"],
  "voltage": "230V/50Hz", "plug": "英标三脚（G 型）", "timezone": 4, "weekend": [6, 0],
  "laws": ["联邦与酋长国安全规定；6–9 月高温期正午户外作业限制，以当地官方公告为准（参考）",
           "斋月作息与工效会变化，提前和客户确认（参考）"]
 },
 {
  "code": "SA", "name": "沙特阿拉伯", "standard": "SBC", "standardName": "沙特建筑规范 SBC / 美标（参考）",
  "language": "ar", "langName": "阿拉伯语 / 英语", "langs": ["ar", "en"],
  "voltage": "230V/60Hz", "plug": "英标三脚（G 型）/ 美标", "timezone": 3, "weekend": [5, 6],
  "laws": ["高温期（6–9 月）正午户外作业限制，以当地官方公告为准（参考）",
           "劳工与签证（Iqama）规定由雇主办理（参考）"]
 },
 {
  "code": "SG", "name": "新加坡", "standard": "SS", "standardName": "新加坡标准 SS / 英标（参考）",
  "language": "en", "langName": "英语 / 华语", "langs": ["en", "zh"],
  "voltage": "230V/50Hz", "plug": "英标三脚（G 型）", "timezone": 8, "weekend": [6, 0],
  "laws": ["MOM 工作准证与职场安全规定；高处作业需审批（参考）"]
 },
 {
  "code": "VN", "name": "越南", "standard": "TCVN", "standardName": "越南标准 TCVN / 欧标（参考）",
  "language": "vi", "langName": "越南语", "langs": ["vi"],
  "voltage": "220V/50Hz", "plug": "欧标两圆 / 美标兼容", "timezone": 7, "weekend": [6, 0],
  "laws": ["劳动安全卫生法与高处作业规定（参考）",
           "南部雨季（约 5–10 月）多雨，露天工序看天排（参考）"]
 },
 {
  "code": "JP", "name": "日本", "standard": "JIS", "standardName": "日本 JIS（参考）",
  "language": "ja", "langName": "日语", "langs": ["ja"],
  "voltage": "100V/50Hz（东日本）/ 60Hz（西日本）", "plug": "日标两扁（A 型）", "timezone": 9, "weekend": [6, 0],
  "laws": ["劳动安全卫生法：高处作业、吊装需作业主任与资格（参考）",
           "年末年初、黄金周工期会停，排计划时避开（参考）"]
 },
]

if __name__ == '__main__':
    p = sys.argv[1]
    kb = json.load(io.open(p, encoding='utf-8'))
    kb['locales'] = LOCALES
    kb['schema'] = 'captain-copilot/knowledge@0.2'
    kb['version'] = '0.2.0-v3x'
    json.dump(kb, io.open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('locales injected:', len(LOCALES), '| nodes:', len(kb['nodes']))
