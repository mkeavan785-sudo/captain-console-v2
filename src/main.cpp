// main.cpp — 队长副驾 v3 引擎命令行入口（M0 文本核验用）
#include "captain_engine.hpp"
#include <filesystem>
#include <fstream>
#include <iostream>
#ifdef _WIN32
#include <windows.h>
#endif
using namespace cc;
using json = nlohmann::json;

static json load(const std::string& p) { std::ifstream f(p); if (!f) { std::cerr << "无法打开 " << p << "\n"; exit(2); } json j; f >> j; return j; }
static std::string slurp(std::istream& in) { std::string s, l; while (std::getline(in, l)) s += l + "\n"; return s; }

static int selftest(Engine& e, const json& profile, const json& state) {
  int pass = 0, fail = 0; RuleBrain rb; Brain* remote = new RemoteBrain("http://placeholder");
  auto check = [&](const std::string& name, bool ok) { std::cout << (ok ? "  PASS " : "  FAIL ") << name << "\n"; ok ? ++pass : ++fail; };
  std::cout << "[selftest]\n";
  { json s = state; s["weatherToday"]["windForce"] = 6; auto t = e.todayCard(profile, s); std::string txt = render(t);
    check("S1 六级风 → 默认只“留意”不卡住，引用 JGJ 276-2012 作为参考", contains(txt, "留意") && !contains(txt, "卡住") && contains(txt, "JGJ 276-2012") && contains(txt, "风力 6 级") && t["nodes"][0]["canStart"] == true);
    json sp = profile; sp["rules"]["mode"] = "strict"; auto ts = e.todayCard(sp, s); std::string txts = render(ts);
    check("S1b 严格模式 → 同样天气判为卡住、不可开工", contains(txts, "卡住") && ts["nodes"][0]["canStart"] == false); }
  { json p = profile; p["crew"]["certs"]["登高"] = 2; auto t = e.todayCard(p, state); std::string txt = render(t);
    check("S2 登高证不足 → 留意并说明建议 4 人现有 2 人", contains(txt, "留意") && contains(txt, "持证「登高」人员指导书建议 4 人，现有 2 人")); }
  { json s = state; s["current"] = "5.23"; s["status"]["5.22"] = "done"; s["completedAt"]["5.22"] = "2026-12-28T21:00"; s["weatherToday"]["tempC"] = {3, 9};
    auto tm = e.tomorrow(profile, s); std::string txt = render(tm); auto gates = e.cureGate(profile, s, "5.25");
    bool ok = !gates.empty() && !gates[0]["open"].get<bool>() && gates[0]["needHours"] == 72 && contains(txt, "养护");
    check("S3 灌浆后 10h、8℃ → 提示参考等待 72h 且可实测强度判断", ok && contains(txt, "参考还要等约 62 小时") && contains(txt, "实测强度")); }
  { auto a = e.ask(profile, state, "垫片怎么调", rb); std::string txt = render(a);
    check("S4 问“垫片怎么调” → 命中 5.9 水平调整，意图=调整", !a["outOfFrame"].get<bool>() && a["understand"]["code"] == "5.9" && a["understand"]["intent"] == "adjust" && contains(txt, "调节螺母或垫片")); }
  { auto a = e.ask(profile, state, "Y向垂直度允许多少", rb); std::string txt = render(a);
    check("S5 问“Y向垂直度允许多少” → 5.10，意图=核验，给出 ±15mm 与口径冲突", a["understand"]["code"] == "5.10" && a["understand"]["intent"] == "verify" && contains(txt, "±15mm") && contains(txt, "口径")); }
  { auto a = e.ask(profile, state, "明天要准备什么", rb); std::string txt = render(a);
    check("S6 问“明天要准备什么” → 输出明日准备（含 5.9 垫片备料）", a.contains("tomorrow") && contains(txt, "货架水平调整") && contains(txt, "柱脚调节垫片")); }
  { auto a = e.ask(profile, state, "海外签证怎么办", rb);
    check("S7 框架外问题 → 明确标记 outOfFrame", a["outOfFrame"].get<bool>()); }
  { json p = profile; p["standards"]["system"] = "EN"; auto c = e.chain(p, state, "5.10");
    check("S8 标准体系=EN → 验收口径提示待补充", contains(c["acceptanceNote"].get<std::string>(), "待补充") && c["acceptance"].empty()); }
  { auto a = e.ask(profile, state, "吊装", *remote);
    check("S9 远程大脑未接通 → 自动回退规则大脑并标注", contains(a["brain"].get<std::string>(), "回退") && !a["outOfFrame"].get<bool>()); }
  { auto t = e.todayCard(profile, state); json back = json::parse(t.dump()); auto sc = e.morningScript(profile, state); auto h = e.handover(profile, state);
    check("S10 今日卡/早会脚本/交接棒 JSON 可序列化且非空", back["say"].size() > 0 && sc["parts"].size() == 6 && h["lines"].size() > 0 && render(sc).size() > 200); }
  { auto t = e.todayCard(profile, state); std::string txt = render(t);
    check("S11 默认画像 → 吊装可开工，时间节点含晨会与明日准备", t["nodes"][0]["canStart"] == true && contains(txt, "进场 · 晨会") && contains(txt, "明日准备核对") && contains(txt, "07:00")); }
  { auto c = e.cross(profile, state); std::string txt = render(c); json back = json::parse(c.dump());
    bool mainCell = false, nowOk = c["now"]["x"] == "5.8" && c["now"]["y"] == "meet";
    for (auto& cl : c["cells"]) if (cl["x"] == "5.8" && cl["y"] == "meet" && cl["tier"] == 2) mainCell = true;
    bool ordOk = c["x"].size() == 30 && c["x"][0]["key"] == "5.1" && c["x"][0]["short"] == "踏勘" && c["x"][4]["key"] == "5.14" && c["x"][4]["short"] == "轨墨" && c["x"][9]["key"] == "5.8" && c["x"][9]["state"] == "current" && c["x"][0]["cat"] == "基础放线";
    check("S12 十字轴横轴 = V1 施工时间轴 30 道工序（5.14 提前、5.8 当前），纵轴 = 时间行，晨会格为主要格", ordOk && c["y"].size() >= 6 && mainCell && nowOk && c["cells"].size() >= 6 && back["cells"].size() == c["cells"].size());
    check("S12b 十字轴文本：含 V1 时间轴表头与格子详情", contains(txt, "V1 施工时间轴（30 道工序") && contains(txt, "格子详情") && contains(txt, "宣导 · 货架片吊装")); }
  { auto a = e.ask(profile, state, "Y向垂直度允许多少", rb); auto m = a["map"];
    check("S13 问答附带图谱落点：核验问题 → 内圈 检查/复检，外圈扇区 4，并带思维导图路径", m["sec"] == 4 && m["inner"][0] == "s3" && m["inner"][1] == "s4" && a["chain"]["mindPath"].size() >= 3); }
  { auto c = e.cross(profile, state); int tier2 = 0, chk = 0; bool w1 = false;
    for (auto& cl : c["cells"]) if (cl["tier"] == 2) { tier2++; if (!cl["checks"].empty()) chk++; if (cl["y"] == "work1" && cl["checks"].size() >= 2) w1 = true; }
    check("S14 十字轴每个主要格都带“主动询问”清单（是 / 否 / 异常）", tier2 >= 5 && chk == tier2 && w1); }
  { std::string code = getv<std::string>(state, "current", ""); std::string row = "work1";
    json r1 = e.respond(state, code, row, "0", "ok", ""); auto c2 = e.cross(profile, r1["state"]); bool ok = false;
    for (auto& cl : c2["cells"]) if (cl["code"] == code && cl["y"] == row && cl["tier"] == 2) ok = cl["checks"][0]["state"] == "ok" && cl["state"] == "partial";
    json r2 = e.respond(r1["state"], code, row, "1", "abn", "横梁层高实测超出，等复核"); auto c3 = e.cross(profile, r2["state"]); bool abn = false;
    for (auto& cl : c3["cells"]) if (cl["code"] == code && cl["y"] == row && cl["tier"] == 2) abn = cl["state"] == "abn";
    auto h = e.handover(profile, r2["state"]); std::string ht = render(h);
    check("S15 点 是/异常 → 格子状态变化；异常进未闭环并出现在交接棒", ok && abn && r2["openExceptions"] == 1 && contains(ht, "等复核"));
    json a0 = e.respond(r1["state"], code, row, "1", "abn", ""); json a1 = e.respond(a0["state"], code, row, "1", "abn", "复核后已整改");
    json a2 = e.respond(a1["state"], code, row, "1", "ok", ""); std::string h1 = render(e.handover(profile, a1["state"]));
    check("S15b 异常先空后补备注不重复；改回“是”自动撤掉未闭环", a0["openExceptions"] == 1 && a1["openExceptions"] == 1 && !contains(h1, "work1") && a2["openExceptions"] == 0); }
  { auto r = e.complete(state, ""); std::string sc = getv<std::string>(r, "code", ""), nx = getv<std::string>(r["state"], "current", "");
    check("S16 完成当前工序 → 状态 done，当前工序推到下一道", sc == "5.8" && nx == "5.9" && r["state"]["status"]["5.8"] == "done" && contains(render(r), "货架水平调整")); }
  { auto ef = e.effects(profile, state); std::string t = render(ef);
    json p2 = profile; p2["geo"]["country"] = "SA"; p2["geo"]["timezone"] = 3; json s2 = state; s2["now"] = "2026-12-25T09:00"; std::string t2 = render(e.effects(p2, s2));
    check("S17 项目底账：画像变量落到规则；沙特周五判休息日、时差晚 5 小时",
          ef["items"].size() >= 8 && contains(t, "标准体系") && contains(t, "当地周末") && contains(t, "今日天气") && contains(t, "班组与当地语言") && contains(t2, "休息日") && contains(t2, "晚 5 小时") && contains(t2, "沙特")); }
  { RuleBrain rb0; auto a1 = e.ask(profile, state, "早会要说什么", rb0); auto a2 = e.ask(profile, state, "写个交接棒", rb0); auto a3 = e.ask(profile, state, "今天干什么", rb0); auto a4 = e.ask(profile, state, "吊装有什么风险", rb0);
    check("S18 新意图：早会脚本 / 交接棒 / 今天安排 / 风险安全", a1.contains("script") && a2.contains("handover") && a3.contains("today") && !a4["outOfFrame"].get<bool>() && a4["focus"] == "risk" && a4["chain"]["node"].contains("code")); }
  { RuleBrain rb0; json hint = {{"intent", "verify"}, {"code", "5.10"}, {"say", "你想知道垂直度允许多少"}}; std::string q = "这个怎么弄得合格"; auto a = e.ask(profile, state, q, rb0, hint);
    json bad = {{"intent", "unknown"}}; auto b = e.ask(profile, state, q, rb0, bad);
    check("S19 联网大脑给的意图/编号 → 引擎照此取数并标注 remote；答不了 → 框架外", a["brain"] == "remote" && a["chain"]["node"]["code"] == "5.10" && a["brainSay"] == "你想知道垂直度允许多少" && b["outOfFrame"].get<bool>()); }
  { json p = profile; p["crew"]["languages"] = {"zh"}; p["geo"]["country"] = "AE"; std::string t = render(e.effects(p, state));
    check("S20 阿联酋 + 中文班组 → 提醒配翻译 / 双语，并给出电压与插头", (contains(t, "翻译") || contains(t, "双语")) && (contains(t, "230V") || contains(t, "插头"))); }
  { json s = state; s["tuneBase"] = {{"wind", 4}, {"temp", 18}, {"rain", 0}, {"fog", 0}, {"crew", 12}, {"gd", 5}};
    s["weatherToday"]["tempC"] = {18, 18};
    json t0 = e.tune(profile, s); std::string txt0 = render(t0);
    s["weatherToday"]["windForce"] = 6; s["weatherToday"]["rain"] = 1; s["weatherToday"]["tempC"] = {2, 2}; s["weatherToday"]["fog"] = 1;
    json p2 = profile; p2["crew"]["size"] = 5; p2["crew"]["certs"]["登高"] = 0;
    json t1 = e.tune(p2, s); std::string txt1 = render(t1);
    auto findIt = [](const json& t, const std::string& k) { for (auto& it : t["items"]) if (it["key"] == k) return it; return json(); };
    auto iw = findIt(t1, "wind"), it = findIt(t1, "temp"), ic = findIt(t1, "crew"), ig = findIt(t1, "gd");
    check("S21 现场旋钮：示例 4 级→实际 6 级 / 示例 18℃→实际 2℃ / 人数 5 / 登高 0 各自给出不同留意项",
      t1["diffCount"].get<int>() >= 4 && iw["value"] == 6 && iw["base"] == 4 && contains(iw.dump(), "JGJ 276-2012") && contains(iw.dump(), "比开场示例 4 级高 2 级") &&
      it["value"] == 2 && contains(it.dump(), "低温") && contains(ic.dump(), "人手偏紧") && ic["tone"] == "info" && ig["tone"] == "warn" && contains(ig.dump(), "没有登高证") &&
      t0["diffCount"].get<int>() == 0 && contains(txt0, "现场旋钮") && contains(txt1, "大雨") == false && contains(txt1, "小雨")); }
  { json c5 = e.cards(profile, state, "5.6"); std::string txt = render(c5);
    json s2 = state; s2["current"] = "5.29"; json c29 = e.cards(profile, s2, "");
    bool rich = c5["toolsV1"] == true && c5["tools"].size() == 2 && c5["tools"][0].contains("zh") && c5["tools"][0].contains("specs") && !c5["tools"][0]["use"].get<std::string>().empty() && !c5["tools"][0]["warn"].get<std::string>().empty() && c5["tools"][0]["specs"].size() >= 3;
    check("S22 工具卡 / 检测卡：5.6 用 V1 工具卡（自动安平水准仪 + 植筋胶枪，带用途/提醒/规格）与拉拔检测卡；5.29 空验收用步骤兜底", rich && c5["tests"].size() >= 2 && contains(txt, "V1 资产") && contains(txt, "立库螺栓检查记录表") && contains(txt, "拉拔") && c29["tests"].size() >= 1 && c29["code"] == "5.29"); }
  { json c8 = e.cards(profile, state, "5.8"); bool v1ok = c8["tools"].size() == 9 && c8["toolsV1"] == true; bool hasCrane = false, hasSling = false;
    for (auto& t : c8["tools"]) { if (contains(t["name"].get<std::string>(), "Truck Crane") && t["zh"].get<std::string>().find("汽车吊") != std::string::npos && t["specs"].size() >= 3) hasCrane = true; if (contains(t["name"].get<std::string>(), "Webbing Sling")) hasSling = true; }
    json c26 = e.cards(profile, state, "5.26"); bool fb = c26["tools"].size() >= 1 && c26["toolsV1"] == true;
    const json& kb = e.kb(); bool assets = kb.contains("mindtree") && kb["mindtree"]["branches"].size() == 10 && kb["v1_tools"].size() == 46 && kb["step_tools"].size() == 29 && kb.contains("v1_cats");
    bool imgok = c8["tools"].size() > 0 && c8["tools"][0].contains("img") && getv<std::string>(c8["tools"][0], "img", "").rfind("data:image/jpeg;base64,", 0) == 0;
    check("S23 吸收 V1 资产：5.8 九张工具卡（汽车吊/吊装带带中英/规格/配图）；5.26 无映射时按分类兜底；导图 10 大分支 46 张卡入库", v1ok && hasCrane && hasSling && fb && assets && imgok); }
  { json ef = e.effects(profile, state); json dell; for (auto& it : ef["items"]) if (it["tag"] == "交付") dell = it;
    json s2 = state; s2["now"] = "2027-04-05T09:00"; json ef2 = e.effects(profile, s2);
    json dl2; for (auto& it : ef2["items"]) if (it["tag"] == "交付") dl2 = it;
    std::string v = getv<std::string>(dell, "value", ""), im = getv<std::string>(dell, "impact", ""), v2 = getv<std::string>(dl2, "value", "");
    check("S24 交付倒计时：距交付 N 天 + 工作日/剩余工序/日均节奏；过交付日 → 已逾期并标留意",
          contains(v, "距交付") && contains(im, "工作日") && contains(im, "道工序") && contains(im, "平均每个工作日") && contains(v2, "已逾期") && dl2["tone"] == "warn"); }
  { auto c = e.cross(profile, state); json gMeet, gCheck, gW1, gW2, gVer, gPrep, gHand; int guided = 0, tier2 = 0;
    for (auto& cl : c["cells"]) if (cl["tier"] == 2) { tier2++; if (cl.contains("guide") && cl["guide"].contains("q") && !cl["guide"]["cut"].empty() && cl["guide"].contains("src")) guided++;
      if (cl["y"] == "meet") gMeet = cl["guide"]; if (cl["y"] == "check") gCheck = cl["guide"]; if (cl["y"] == "work1") gW1 = cl["guide"]; if (cl["y"] == "work2") gW2 = cl["guide"]; if (cl["y"] == "verify") gVer = cl["guide"]; if (cl["y"] == "prep") gPrep = cl["guide"]; if (cl["y"] == "hand") gHand = cl["guide"]; }
    json sLate = state; sLate["now"] = "2026-12-29T23:30"; json cLate = e.cross(profile, sLate);
    json sEarly = state; sEarly["now"] = "2026-12-29T05:00"; json cEarly = e.cross(profile, sEarly);
    auto G = [](const json& g, const char* k) { return getv<std::string>(g, k, ""); };
    bool okRows = contains(G(gMeet, "q"), "先问") && contains(G(gW1, "q"), "第一片") && contains(G(gW2, "q"), "午后") && contains(G(gVer, "q"), "参考") && contains(G(gVer, "src"), "验收表") && contains(G(gPrep, "q"), "订的料");
    check("S25 时段引导：每个主要格带“先问 / 该干的事 / 知识截取 / 截取来源 / 口径”；时间超出班制时此刻落在首行或末行",
          tier2 >= 6 && guided == tier2 && okRows && cLate["now"]["y"] == "hand" && cEarly["now"]["y"] == "meet"); }
  delete remote;
  std::cout << "RESULT " << (fail ? "FAIL" : "OK") << " " << pass << "/" << (pass + fail) << "\n";
  return fail ? 1 : 0;
}

static int run(const std::vector<std::string>& args) {
  std::string kb, pf, st, ask, chain, out, jsonOut; bool self = false, all = false, cross = false;
  for (size_t i = 1; i < args.size(); ++i) {
    std::string a = args[i];
    auto next = [&]() -> std::string { return i + 1 < args.size() ? args[++i] : std::string(); };
    if (a == "--kb") kb = next(); else if (a == "--profile") pf = next(); else if (a == "--state") st = next();
    else if (a == "--ask") ask = next(); else if (a == "--chain") chain = next(); else if (a == "--out") out = next(); else if (a == "--cross") cross = true;
    else if (a == "--selftest") self = true; else if (a == "--all") all = true; else if (a == "--json") jsonOut = "1";
    else if (a == "--ask-stdin") { ask = slurp(std::cin); }
  }
  if (kb.empty()) { std::cout << "用法: captain --kb knowledge.json --profile profile.json --state state.json [--all|--cross|--ask 问题|--chain 编号|--selftest] [--out 目录] [--json]\n"; return 0; }
  Engine e(load(kb));
  if (self) { json p = pf.empty() ? json::object() : load(pf), s = st.empty() ? json::object() : load(st); return selftest(e, p, s); }
  json profile = load(pf), state = load(st);
  auto emit = [&](const json& j) { if (jsonOut.empty()) std::cout << render(j) << "\n"; else std::cout << j.dump(1) << "\n"; };
  if (!ask.empty()) { Brain* b = makeBrain(profile); emit(e.ask(profile, state, ask, *b)); delete b; return 0; }
  if (cross) { emit(e.cross(profile, state)); return 0; }
  if (!chain.empty()) { emit(e.chain(profile, state, chain)); return 0; }
  if (all || !out.empty()) {
    std::vector<std::pair<std::string, json>> outs = {{"十字轴", e.cross(profile, state)}, {"今日卡", e.todayCard(profile, state)}, {"明日准备", e.tomorrow(profile, state)}, {"早会脚本", e.morningScript(profile, state)}, {"交接棒", e.handover(profile, state)}};
    if (!out.empty()) {
      for (auto& [name, j] : outs) { std::filesystem::create_directories(std::filesystem::u8path(out)); std::ofstream(std::filesystem::u8path(out + "/" + name + ".txt"), std::ios::binary) << render(j); std::ofstream(std::filesystem::u8path(out + "/" + name + ".json"), std::ios::binary) << j.dump(1); std::cout << "写出 " << name << "\n"; }
    } else for (auto& [name, j] : outs) { std::cout << "==== " << name << " ====\n"; emit(j); }
    return 0;
  }
  emit(e.todayCard(profile, state));
  return 0;
}
#ifdef _WIN32
static std::string utf8(const wchar_t* w) {
  int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
  std::string s(n > 0 ? n - 1 : 0, '\0');
  if (n > 1) WideCharToMultiByte(CP_UTF8, 0, w, -1, &s[0], n, nullptr, nullptr);
  return s;
}
int wmain(int argc, wchar_t** argv) {
  SetConsoleOutputCP(CP_UTF8);
  std::vector<std::string> args; for (int i = 0; i < argc; ++i) args.push_back(utf8(argv[i]));
  return run(args);
}
#else
int main(int argc, char** argv) { std::vector<std::string> args; for (int i = 0; i < argc; ++i) args.push_back(argv[i]); return run(args); }
#endif
