// captain_engine.hpp — 队长副驾 v3 规则引擎（C++17，header-only）
// 原则：规则引擎为主，大模型为辅。所有结论都由这里算出；大模型只能通过 Brain 接口把问题翻译成 {intent, code}。
#pragma once
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <vector>

namespace cc {
using json = nlohmann::json;

// ---------- 小工具 ----------
template <class T>
inline T getv(const json& j, const char* k, T def) {
  if (j.is_object() && j.contains(k) && !j.at(k).is_null()) { try { return j.at(k).get<T>(); } catch (...) {} }
  return def;
}
inline bool has(const json& j, const char* k) { return j.is_object() && j.contains(k) && !j.at(k).is_null(); }
inline std::vector<std::string> strs(const json& j, const char* k) {
  std::vector<std::string> v;
  if (has(j, k) && j.at(k).is_array()) for (auto& x : j.at(k)) if (x.is_string()) v.push_back(x.get<std::string>());
  return v;
}
inline int daysFromCivil(int y, int m, int d) {  // Howard Hinnant 的算法
  y -= m <= 2; int era = (y >= 0 ? y : y - 399) / 400; int yoe = y - era * 400;
  int doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1; int doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + doe - 719468;
}
struct DT { int y = 1970, m = 1, d = 1, hh = 0, mm = 0; };
inline bool parseDT(const std::string& s, DT& t) {
  if (s.size() < 10) return false;
  try { t.y = std::stoi(s.substr(0, 4)); t.m = std::stoi(s.substr(5, 2)); t.d = std::stoi(s.substr(8, 2));
        t.hh = s.size() >= 16 ? std::stoi(s.substr(11, 2)) : 0; t.mm = s.size() >= 16 ? std::stoi(s.substr(14, 2)) : 0; }
  catch (...) { return false; }
  return true;
}
inline double hoursBetween(const DT& a, const DT& b) {
  return (daysFromCivil(b.y, b.m, b.d) - daysFromCivil(a.y, a.m, a.d)) * 24.0 + (b.hh - a.hh) + (b.mm - a.mm) / 60.0;
}
inline int hhmm(const std::string& s, int def) { DT t; if (!parseDT("2000-01-01T" + s, t)) return def; return t.hh * 60 + t.mm; }
inline std::string fmt(int minutes) { char b[8]; snprintf(b, 8, "%02d:%02d", minutes / 60, minutes % 60); return b; }
inline std::string join(const std::vector<std::string>& v, const std::string& sep) {
  std::string s; for (size_t i = 0; i < v.size(); ++i) { if (i) s += sep; s += v[i]; } return s;
}
inline bool contains(const std::string& hay, const std::string& needle) { return !needle.empty() && hay.find(needle) != std::string::npos; }
// 按字符（不切断 UTF-8 多字节）截断
inline std::string clipStr(const std::string& t, size_t n) {
  if (t.size() <= n) return t; size_t k = n; while (k > 0 && ((unsigned char)t[k] & 0xC0) == 0x80) --k; if (k > 0 && ((unsigned char)t[k - 1] & 0x80)) { while (k > 0 && ((unsigned char)t[k] & 0xC0) == 0x80) --k; }
  return t.substr(0, k) + "…";
}

// ---------- Brain：把问题翻译成意图。当前为规则实现；远程接口已预留 ----------
class Brain {
 public:
  virtual ~Brain() = default;
  virtual std::string name() const = 0;
  // 返回 {"intent": "how|verify|adjust|prep|when|why|unknown", "code": "5.10", "score": 3, "terms": [...]}；返回空对象表示无法处理
  virtual json understand(const std::string& q, const json& kb) const = 0;
};

class RuleBrain : public Brain {
 public:
  std::string name() const override { return "rule"; }
  static const std::map<std::string, std::vector<std::string>>& synonyms() {
    static const std::map<std::string, std::vector<std::string>> m = {
        {"垂直", {"垂直度", "垂直", "Y向", "y向", "X向", "x向", "立柱"}}, {"螺丝", {"螺栓", "螺母", "螺丝"}},
        {"吊车", {"吊车", "吊机", "起重机", "吊装"}}, {"垫片", {"垫片", "调节螺母", "螺母"}},
        {"早会", {"早会", "晨会", "宣导", "交底"}}, {"安全带", {"安全带", "保险带", "母索"}}};
    return m;
  }
  json understand(const std::string& q, const json& kb) const override {
    std::string intent = "how";
    if (contains(q, "早会") || contains(q, "晨会") || contains(q, "宣导稿") || contains(q, "交底稿")) intent = "script";
    else if (contains(q, "交接") || contains(q, "交班")) intent = "handover";
    else if (!contains(q, "明天") && !contains(q, "明日") && (contains(q, "今天") || contains(q, "今日")) &&
             (contains(q, "干什么") || contains(q, "做什么") || contains(q, "安排") || contains(q, "计划") || contains(q, "任务"))) intent = "today";
    else if (contains(q, "风险") || contains(q, "安全") || contains(q, "危险") || contains(q, "注意什么") || contains(q, "注意啥") || contains(q, "防护")) intent = "risk";
    else if (contains(q, "为什么") || contains(q, "原因") || contains(q, "为何")) intent = "why";
    else if (contains(q, "标准") || contains(q, "偏差") || contains(q, "允许") || contains(q, "多少") || contains(q, "验") || contains(q, "检测") || contains(q, "规范") || contains(q, "国标") || contains(q, "合格") || contains(q, "公差")) intent = "verify";
    else if (contains(q, "准备") || contains(q, "物料") || contains(q, "材料") || contains(q, "工具") || contains(q, "机具") || contains(q, "人员") || contains(q, "带什么") || contains(q, "明天") || contains(q, "明日")) intent = "prep";
    else if (contains(q, "几点") || contains(q, "什么时候") || contains(q, "工期")) intent = "when";
    else if (contains(q, "调") || contains(q, "怎么弄") || contains(q, "怎么办")) intent = "adjust";
    std::string best; int bestScore = 0; std::vector<std::string> terms;
    for (auto& n : kb.at("nodes")) {
      int score = 0; std::string name = getv<std::string>(n, "name", "");
      if (contains(q, name)) { score += 6; terms.push_back(name); }
      for (auto& k : n.at("askKeywords")) {
        std::string kw = k.get<std::string>();
        if (contains(q, kw)) { score += (int)kw.size() * 2; terms.push_back(kw); }
      }
      for (auto& syn : synonyms()) {
        bool qhas = false; for (auto& s : syn.second) if (contains(q, s)) { qhas = true; break; }
        if (!qhas) continue;
        for (auto& k : n.at("askKeywords")) { std::string kw = k.get<std::string>();
          if (kw == syn.first || syn.second.end() != std::find(syn.second.begin(), syn.second.end(), kw)) { score += 2; terms.push_back(kw); break; } }
      }
      if (score > bestScore) { bestScore = score; best = getv<std::string>(n, "code", ""); }
    }
    json r = {{"intent", intent}, {"code", best}, {"score", bestScore}, {"terms", terms}};
    return r;
  }
};

// 预留：远程大模型。契约：POST {question, kb_version, candidate_nodes:[{code,name,keywords}]} → {intent, code, confidence}
// 当前不实现网络调用；返回空对象，引擎自动回退到 RuleBrain，并在结果里标注 fallback。
class RemoteBrain : public Brain {
 public:
  explicit RemoteBrain(std::string endpoint) : endpoint_(std::move(endpoint)) {}
  std::string name() const override { return "remote(" + endpoint_ + ")"; }
  json understand(const std::string&, const json&) const override { return json::object(); }
 private:
  std::string endpoint_;
};

inline Brain* makeBrain(const json& profile) {
  std::string mode = getv<std::string>(getv<json>(profile, "brain", json::object()), "mode", "rule");
  std::string ep = getv<std::string>(getv<json>(profile, "brain", json::object()), "endpoint", "");
  if (mode == "remote" && !ep.empty()) return new RemoteBrain(ep);
  return new RuleBrain();
}

// ---------- 引擎 ----------
// 规则松紧：soft（默认）= 国标/指导书数值只是参考项，命中后只“留意”，决定权在队长；strict = 命中即卡住。
inline bool soft(const json& profile) { return getv<std::string>(getv<json>(profile, "rules", json::object()), "mode", "soft") != "strict"; }

struct PreEval {
  std::string text, who, status /* ok | caution | blocked(仅 strict) | confirm */, reason, std;
};

class Engine {
 public:
  explicit Engine(json kb) : kb_(std::move(kb)) {
    int i = 0; for (auto& n : kb_["nodes"]) idx_[getv<std::string>(n, "code", "")] = i++;
  }
  const json& kb() const { return kb_; }
  const json* node(const std::string& code) const {
    auto it = idx_.find(code); return (it == idx_.end() || code.empty()) ? nullptr : &kb_["nodes"][it->second];
  }
  const json* nextOf(const json& n) const { return node(getv<std::string>(n, "nextCode", "")); }
  const json* prevOf(const json& n) const { return node(getv<std::string>(n, "prevCode", "")); }

  // 前置条件逐条判定
  std::vector<PreEval> evalPre(const json& n, const json& profile, const json& state) const {
    std::vector<PreEval> out;
    const json& st = getv<json>(state, "status", json::object());
    const json& certs = getv<json>(getv<json>(profile, "crew", json::object()), "certs", json::object());
    const json& w = getv<json>(state, "weatherToday", json::object());
    int wind = getv<int>(w, "windForce", 0);
    for (auto& p : getv<json>(n, "preconditions", json::array())) {
      PreEval e; e.text = getv<std::string>(p, "text", ""); e.who = getv<std::string>(p, "who", ""); e.std = getv<std::string>(p, "std", "");
      e.status = "ok"; std::string c = getv<std::string>(p, "check", "manual");
      const bool sf = soft(profile); const std::string bad = sf ? "caution" : "blocked";
      auto caution = [&](const std::string& softReason, const std::string& strictReason) { e.status = bad; e.reason = sf ? softReason : strictReason; };
      if (c == "manual" || has(p, "flag")) { e.status = "confirm"; e.reason = has(p, "flag") ? "口径需先确认" : "需现场确认"; }
      else if (c.rfind("status:", 0) == 0) {
        std::string rest = c.substr(7); size_t eq = rest.find('='); size_t ne = rest.find("!=");
        if (ne != std::string::npos) { std::string code = rest.substr(0, ne); if (getv<std::string>(st, code.c_str(), "todo") == rest.substr(ne + 2)) caution("记录里工序 " + code + " 还没满足——先核对实际进度，确实没到位就别急着上这一步", rest.substr(ne + 2) + " 的工序 " + code + " 尚未满足"); }
        else if (eq != std::string::npos) { std::string code = rest.substr(0, eq); std::string want = rest.substr(eq + 1);
          if (getv<std::string>(st, code.c_str(), "todo") != want) caution("记录里工序 " + code + " 还" + (want == "done" ? "没完成" : "没开始") + "——先核对实际进度，再决定今天的安排", "工序 " + code + " 尚未" + (want == "done" ? "完成" : "开始")); }
      } else if (c.rfind("cert:", 0) == 0) {
        std::string rest = c.substr(5); size_t ge = rest.find(">="); std::string cert = rest.substr(0, ge); int need = ge == std::string::npos ? 1 : std::atoi(rest.substr(ge + 2).c_str());
        int have = getv<int>(certs, cert.c_str(), 0);
        if (have < need) caution("持证「" + cert + "」人员指导书建议 " + std::to_string(need) + " 人，现有 " + std::to_string(have) + " 人——人手由你安排，不够就调人或错开这道工序", "持证「" + cert + "」人员不足：需 " + std::to_string(need) + " 人，现 " + std::to_string(have) + " 人");
      } else if (c.rfind("wind<", 0) == 0) {
        int lim = std::atoi(c.substr(5).c_str());
        if (wind >= lim) caution("今日风力 " + std::to_string(wind) + " 级，到了参考值 " + std::to_string(lim) + " 级——国标只是参考，室内或有遮挡按现场实况定，露天高处建议停", "今日风力 " + std::to_string(wind) + " 级，达到 " + std::to_string(lim) + " 级上限");
      }
      out.push_back(e);
    }
    return out;
  }

  // 气候规则命中
  json climateHits(const json& n, const json& state, const json& profile) const {
    json hits = json::array(); const json& w = getv<json>(state, "weatherToday", json::object());
    int wind = getv<int>(w, "windForce", 0), rain = getv<int>(w, "rain", 0), fog = getv<int>(w, "fog", 0);
    double temp = 0; { auto t = getv<std::vector<double>>(w, "tempC", {}); if (!t.empty()) { for (double x : t) temp += x; temp /= (double)t.size(); } }
    for (auto& r : getv<json>(n, "climate", json::array())) {
      std::string f = getv<std::string>(r, "factor", ""), op = getv<std::string>(r, "op", ""); bool hit = false; std::string cur;
      if (f == "wind") { hit = op == ">=" && wind >= getv<int>(r, "value", 99); cur = std::to_string(wind) + " 级"; }
      else if (f == "rain") { hit = op == ">=" && rain >= getv<int>(r, "value", 99); cur = rain == 0 ? "无雨" : (rain == 1 ? "小雨" : "大雨"); }
      else if (f == "fog") { hit = op == ">=" && fog >= getv<int>(r, "value", 99); cur = fog ? "有雾" : "无雾"; }
      else if (f == "tempC") {
        if (op == ">") hit = temp > getv<double>(r, "value", 1e9); else if (op == "<") hit = temp < getv<double>(r, "value", -1e9);
        else if (op == "between") { auto v = r.at("value"); hit = temp >= v[0].get<double>() && temp <= v[1].get<double>(); }
        cur = "约 " + std::to_string((int)std::lround(temp)) + "℃";
      }
      json hj = {{"action", getv<std::string>(r, "action", "info")}, {"text", getv<std::string>(r, "text", "")}, {"std", getv<std::string>(r, "std", "")}, {"current", cur}};
      if (hj["action"] == "stop" && soft(profile)) { hj["action"] = "caution"; hj["hint"] = "国标只是参考项：由队长按现场实况决定，室内 / 有遮挡可继续，露天建议停"; }
      if (hit) hits.push_back(hj);
    }
    return hits;
  }

  // 养护门：某个带 cure 的工序完成后，其 blocks 列表里的工序在时间到之前不能进入
  json cureGate(const json& profile, const json& state, const std::string& targetCode) const {
    json out = json::array(); DT now; parseDT(getv<std::string>(state, "now", "1970-01-01"), now);
    for (auto& n : kb_["nodes"]) {
      if (!has(n, "cure")) continue; const json& cure = n.at("cure"); std::string code = getv<std::string>(n, "code", "");
      if (getv<std::string>(getv<json>(state, "status", json::object()), code.c_str(), "todo") != "done") continue;
      for (auto& b : cure.at("blocks")) if (b.get<std::string>() == targetCode) {
        DT done; parseDT(getv<std::string>(getv<json>(state, "completedAt", json::object()), code.c_str(), ""), done);
        double temp = 0; { auto t = getv<std::vector<double>>(getv<json>(state, "weatherToday", json::object()), "tempC", {}); if (!t.empty()) { for (double x : t) temp += x; temp /= (double)t.size(); } }
        const json& h = cure.at("hoursByTemp"); double hours = temp > 28 ? getv<double>(h, "gt28", 24) : (temp >= 10 ? getv<double>(h, "10to28", 36) : getv<double>(h, "lt10", 48));
        hours += getv<double>(cure, "extraHours", 0);
        double elapsed = hoursBetween(done, now); double left = hours - elapsed;
        out.push_back({{"from", code}, {"needHours", hours}, {"elapsedHours", std::round(elapsed * 10) / 10}, {"leftHours", std::max(0.0, std::round(left * 10) / 10)},
                       {"open", left <= 0}, {"note", getv<std::string>(cure, "note", "")},
                       {"softNote", soft(profile) ? "时长只是参考：现场可用回弹、敲击或试撬实测强度，达标即可提前进入下一步" : ""}});
      }
    }
    return out;
  }

  json certGap(const json& n, const json& profile) const {
    json gaps = json::array(); const json& certs = getv<json>(getv<json>(profile, "crew", json::object()), "certs", json::object());
    for (auto& c : strs(n, "certs")) { std::string k = c; int have = getv<int>(certs, k.c_str(), 0); if (have == 0) gaps.push_back({{"cert", c}, {"have", have}}); }
    return gaps;
  }

  // 今天的节点：当前工序 + （前置条件全部满足时的）下一道
  std::vector<const json*> activeNodes(const json& profile, const json& state) const {
    std::vector<const json*> v; const json* cur = node(getv<std::string>(state, "current", ""));
    if (!cur) return v; v.push_back(cur);
    if (getv<std::string>(getv<json>(state, "status", json::object()), getv<std::string>(*cur, "code", "").c_str(), "todo") == "done") {
      const json* nx = nextOf(*cur); if (nx) v.push_back(nx);
    }
    return v;
  }

  json nodeBrief(const json& n, const json& profile, const json& state) const {
    json j; j["code"] = getv<std::string>(n, "code", ""); j["name"] = getv<std::string>(n, "name", ""); j["depth"] = getv<std::string>(n, "depth", "base");
    j["focus"] = getv<std::string>(n, "focus", ""); j["standard"] = getv<std::string>(getv<json>(n, "standard", json::object()), "brief", "");
    json pre = json::array(); int blocked = 0, confirm = 0, caution = 0;
    for (auto& e : evalPre(n, profile, state)) { pre.push_back({{"text", e.text}, {"who", e.who}, {"status", e.status}, {"reason", e.reason}, {"std", e.std}}); if (e.status == "blocked") blocked++; if (e.status == "caution") caution++; if (e.status == "confirm") confirm++; }
    j["preconditions"] = pre; j["blocked"] = blocked; j["caution"] = caution; j["toConfirm"] = confirm;
    j["climate"] = climateHits(n, state, profile); j["certGap"] = certGap(n, profile);
    j["materials"] = getv<json>(n, "materials", json::array()); j["tools"] = strs(n, "tools"); j["crew"] = strs(n, "crew");
    json risks = getv<json>(getv<json>(n, "safety", json::object()), "risks", json::array()); j["risks"] = risks;
    j["attention"] = caution + confirm + (int)j["certGap"].size() + (int)j["climate"].size();
    j["canStart"] = blocked == 0 && (soft(profile) || j["certGap"].empty());
    j["rules"] = soft(profile) ? "soft" : "strict";
    return j;
  }

  json schedule(const json& profile, const json& state, const std::vector<const json*>& act) const {
    json out = json::array();
    const json& sh = getv<json>(getv<json>(profile, "schedule", json::object()), "shift", json::array());
    int start = 7 * 60, end = 17 * 60 + 30;
    if (!sh.empty()) { start = hhmm(getv<std::string>(sh.front(), "from", "07:00"), start); end = hhmm(getv<std::string>(sh.back(), "to", "17:30"), end); }
    std::vector<std::string> names; for (auto* n : act) names.push_back(getv<std::string>(*n, "name", ""));
    for (auto& r : kb_["routine"]) {
      std::string at = getv<std::string>(r, "at", ""); int m = start;
      if (at.rfind("shiftStart+", 0) == 0) m = start + std::atoi(at.substr(11).c_str());
      else if (at.rfind("shiftEnd-", 0) == 0) m = end - std::atoi(at.substr(9).c_str());
      out.push_back({{"time", fmt(m)}, {"name", getv<std::string>(r, "name", "")}, {"detail", getv<std::string>(r, "detail", "")}});
    }
    out.push_back({{"time", fmt(start + 25) + "–" + fmt(end - 30)}, {"name", "作业窗口"}, {"detail", names.empty() ? "今日无排定工序" : join(names, " → ")}});
    std::sort(out.begin(), out.end(), [](const json& a, const json& b) { return a["time"].get<std::string>() < b["time"].get<std::string>(); });
    return out;
  }

  json todayCard(const json& profile, const json& state) const {
    json j; j["kind"] = "today"; j["date"] = getv<std::string>(state, "now", "").substr(0, 10);
    auto act = activeNodes(profile, state); json nodes = json::array();
    for (auto* n : act) nodes.push_back(nodeBrief(*n, profile, state));
    j["nodes"] = nodes; j["schedule"] = schedule(profile, state, act);
    json say = json::array();
    for (auto& n : nodes) {
      std::string line = getv<std::string>(n, "name", "") + "：";
      if (!getv<bool>(n, "canStart", false)) line += "先别开工，";
      int b = 0, c = 0, q = 0; const bool sf = getv<std::string>(n, "rules", "soft") == "soft";
      for (auto& p : n["preconditions"]) {
        if (p["status"] == "blocked" || p["status"] == "caution") { b++; say.push_back(std::string(sf ? "留意｜" : "卡住｜") + getv<std::string>(n, "name", "") + "：" + p["reason"].get<std::string>() + (p["who"].get<std::string>().empty() ? "" : " → 可找 " + p["who"].get<std::string>()) + (p["std"].get<std::string>().empty() ? "" : (sf ? "（参考 " : "（依据 ") + p["std"].get<std::string>() + "）")); }
        if (p["status"] == "confirm") c++; }
      if (b == 0) line += "前置条件已满足"; else line += "有 " + std::to_string(b) + (sf ? " 项留意" : " 项卡住");
      if (c) { line += "，" + std::to_string(c) + " 项需现场确认"; std::string items; for (auto& p : n["preconditions"]) if (p["status"] == "confirm") items += (items.empty() ? "" : "；") + p["text"].get<std::string>(); say.push_back("开工前确认｜" + items); }
      if (!getv<json>(n, "certGap", json::array()).empty()) line += "，持证人员不足";
      say.push_back(line);
      for (auto& h : n["climate"]) say.push_back(std::string("天气｜") + h["text"].get<std::string>() + "（今日 " + h["current"].get<std::string>() + "）" + (h["std"].get<std::string>().empty() ? "" : (h["action"] == "caution" ? " · 参考 " : " · 依据 ") + h["std"].get<std::string>()) + (getv<std::string>(h, "hint", "").empty() ? "" : " · " + h["hint"].get<std::string>()));
      if (!getv<std::string>(n, "focus", "").empty()) say.push_back("盯住｜" + getv<std::string>(n, "focus", ""));
    }
    j["say"] = say; return j;
  }

  json tomorrow(const json& profile, const json& state) const {
    json j; j["kind"] = "tomorrow";
    const json* cur = node(getv<std::string>(state, "current", "")); if (!cur) { j["nodes"] = json::array(); return j; }
    std::vector<const json*> ups; const json* nx = nextOf(*cur); if (nx) ups.push_back(nx);
    const json* nx2 = nx ? nextOf(*nx) : nullptr; if (nx2) ups.push_back(nx2);
    json nodes = json::array(); json say = json::array();
    for (auto* n : ups) {
      json b = nodeBrief(*n, profile, state); b["cureGate"] = cureGate(profile, state, getv<std::string>(*n, "code", "")); nodes.push_back(b);
      std::string name = getv<std::string>(*n, "name", "");
      say.push_back("明天｜" + name + (getv<std::string>(*n, "depth", "") == "base" ? "（基础结构，细节待补）" : ""));
      for (auto& m : b["materials"]) { int lead = getv<int>(m, "lead", 0); say.push_back("  备料｜" + m["name"].get<std::string>() + " " + m["qty"].get<std::string>() + (lead > 0 ? "（需提前 " + std::to_string(lead) + " 天订货）" : "")); }
      for (auto& p : b["preconditions"]) if (p["status"] != "ok") say.push_back(std::string(p["status"] == "confirm" ? "  确认｜" : "  留意｜") + p["text"].get<std::string>() + (p["reason"].get<std::string>().empty() ? "" : " — " + p["reason"].get<std::string>()) + (p["who"].get<std::string>().empty() ? "" : " → " + p["who"].get<std::string>()));
      for (auto& g : b["certGap"]) say.push_back("  人员｜缺持证「" + g["cert"].get<std::string>() + "」人员");
      for (auto& cg : b["cureGate"]) if (!cg["open"].get<bool>()) say.push_back("  养护｜" + name + " 参考还要等约 " + std::to_string((int)std::ceil(cg["leftHours"].get<double>())) + " 小时（" + cg["note"].get<std::string>() + "）" + (getv<std::string>(cg, "softNote", "").empty() ? "" : "；" + cg["softNote"].get<std::string>()));
    }
    j["nodes"] = nodes; j["say"] = say; return j;
  }

  json chain(const json& profile, const json& state, const std::string& code) const {
    const json* n = node(code); json j; j["kind"] = "chain"; if (!n) { j["error"] = "未知工序 " + code; return j; }
    j["node"] = nodeBrief(*n, profile, state);
    if (prevOf(*n)) j["prev"] = getv<std::string>(*prevOf(*n), "name", ""); if (nextOf(*n)) j["next"] = getv<std::string>(*nextOf(*n), "name", "");
    j["guide"] = {{"title", getv<std::string>(*n, "guideTitle", "")}, {"bullets", getv<std::vector<std::string>>(getv<json>(*n, "standard", json::object()), "bullets", {})}, {"crucial", getv<std::string>(getv<json>(*n, "standard", json::object()), "crucial", "")}};
    j["steps"] = getv<json>(*n, "steps", json::array());
    std::string sys = getv<std::string>(getv<json>(profile, "standards", json::object()), "system", "GB"); json acc = json::array(); bool missing = false;
    for (auto& a : getv<json>(*n, "acceptance", json::array())) { if (getv<std::string>(a, "system", "GB") == sys) acc.push_back(a); else missing = true; }
    j["acceptance"] = acc; j["acceptanceNote"] = missing ? "验收口径当前只有 GB 版本，" + sys + " 口径待补充" : "";
    j["gbRefs"] = getv<json>(*n, "gbRefs", json::array()); j["issues"] = getv<json>(*n, "issues", json::array());
    j["mindPath"] = getv<std::vector<std::string>>(*n, "mindPath", {});
    j["standardNote"] = soft(profile) ? "以下数值来自指导书与国标，作为参考和考虑项；以现场实际、项目合同和队长判断为准。" : "";
    j["safety"] = getv<json>(*n, "safety", json::object()); j["site"] = strs(*n, "site");
    return j;
  }

  // hint = 联网大脑给出的 {intent, code, say}；为空或无效时由 RuleBrain 兜底。数值与结论一律仍由本引擎给出。
  json ask(const json& profile, const json& state, const std::string& q, const Brain& brain, const json& hint = json()) const {
    json u; std::string used = brain.name();
    bool fromHint = hint.is_object() && hint.contains("intent") && hint["intent"].is_string() && !hint["intent"].get<std::string>().empty();
    if (fromHint) { u = hint; used = "remote"; }
    else {
      u = brain.understand(q, kb_);
      if (u.is_null() || u.empty() || !u.contains("code") || u["code"].get<std::string>().empty()) { const RuleBrain rb; u = rb.understand(q, kb_); used = brain.name() + "→rule 回退"; }
      else if (used != "rule") used = brain.name() + "→rule 回退";
    }
    json j; j["kind"] = "ask"; j["question"] = q; j["brain"] = used; j["understand"] = u;
    std::string intent = getv<std::string>(u, "intent", "how"), code = getv<std::string>(u, "code", "");
    int score = fromHint ? 9 : getv<int>(u, "score", 0);
    if (fromHint && intent == "unknown") { score = 0; code.clear(); }
    if (fromHint) { j["brainSay"] = getv<std::string>(hint, "say", ""); }
    static const std::map<std::string, std::string> intentName = {{"how", "怎么做"}, {"verify", "怎么验 / 标准"}, {"adjust", "怎么调整"}, {"prep", "要准备什么"}, {"when", "什么时候做"}, {"why", "为什么 / 前提"}, {"risk", "风险与安全"}, {"script", "早会宣导脚本"}, {"handover", "交接棒"}, {"today", "今天的安排"}};
    auto pref = [&](const std::string& s) { return contains(q, s); };
    if (intent == "script") { j["outOfFrame"] = false; j["focus"] = "script"; j["intentName"] = intentName.at("script"); j["script"] = morningScript(profile, state); j["map"] = mapFocus("script", ""); return j; }
    if (intent == "handover") { j["outOfFrame"] = false; j["focus"] = "handover"; j["intentName"] = intentName.at("handover"); j["handover"] = handover(profile, state); j["map"] = mapFocus("handover", ""); return j; }
    if (intent == "today") { j["outOfFrame"] = false; j["focus"] = "today"; j["intentName"] = intentName.at("today"); j["today"] = todayCard(profile, state); j["cross"] = cross(profile, state); j["map"] = mapFocus("today", getv<std::string>(state, "current", "")); return j; }
    bool prepTomorrow = intent == "prep" && (pref("明天") || pref("明日"));
    if (intent == "prep" && code.empty()) prepTomorrow = true;
    if (prepTomorrow) { j["focus"] = "prep"; j["intentName"] = intentName.at("prep"); j["tomorrow"] = tomorrow(profile, state); j["outOfFrame"] = false; j["map"] = mapFocus("prep", ""); return j; }
    if (intent == "risk" && code.empty()) code = getv<std::string>(state, "current", "");
    if (score < 2 || code.empty() || !node(code)) { j["outOfFrame"] = true; j["focus"] = intent; j["nearest"] = nearest(q); j["map"] = mapFocus("today", ""); return j; }
    j["outOfFrame"] = false; j["focus"] = intent; j["intentName"] = intentName.count(intent) ? intentName.at(intent) : intentName.at("how");
    j["chain"] = chain(profile, state, code); j["map"] = mapFocus(intent, code); return j;
  }

  // 阶段一「队长图谱 · 磨盘」的落点：内圈 = 队长日循环步骤，外圈 = 6 个扇区。按问题意图给出要点亮的路径。
  static json mapFocus(const std::string& intent, const std::string& code) {
    static const std::map<std::string, std::vector<std::string>> inner = {
      {"how", {"s2", "s3"}}, {"verify", {"s3", "s4"}}, {"adjust", {"s3", "j1", "abn"}}, {"prep", {"s7", "s1"}},
      {"when", {"s1", "s8"}}, {"why", {"s1"}}, {"risk", {"s2", "s3"}}, {"script", {"s2"}}, {"handover", {"s6", "s8"}}, {"today", {"s1"}}};
    static const std::map<std::string, int> sec = {{"how", 2}, {"verify", 4}, {"adjust", 3}, {"prep", 5}, {"when", 1}, {"why", 0}, {"risk", 2}, {"script", 2}, {"handover", 4}, {"today", 1}};
    static const std::map<std::string, std::string> label = {
      {"how", "早会宣导 · 技术标准随工序"}, {"verify", "检查 → 复检 · 验收数据表"}, {"adjust", "现场五问 · 及时纠偏"}, {"prep", "物料供应与准备 · 关键节点"},
      {"when", "计划链 · 总→周→日→人"}, {"why", "即时目标 · 现在该干什么"}, {"risk", "早会宣导 · 风险交底与防护"}, {"script", "早会宣导 · 四主题九要素"}, {"handover", "统计达成 · 明日安排"}, {"today", "锚定日计划 · 层层保证"}};
    std::string k = inner.count(intent) ? intent : "how";
    json j; j["intent"] = k; j["inner"] = inner.at(k); j["sec"] = sec.at(k); j["label"] = label.at(k); j["code"] = code; return j;
  }
  std::vector<std::string> nearest(const std::string& q) const {
    std::vector<std::pair<int, std::string>> v; for (auto& n : kb_["nodes"]) { int s = 0; for (auto& k : n.at("askKeywords")) if (contains(q, k.get<std::string>())) s++; if (s) v.push_back({-s, getv<std::string>(n, "name", "")}); }
    std::sort(v.begin(), v.end()); std::vector<std::string> out; for (size_t i = 0; i < v.size() && i < 3; ++i) out.push_back(v[i].second); return out;
  }

  // ---------- 十字轴：横轴 = V1 施工时间轴（30 道工序），纵轴 = 今日时间节点 ----------
  struct Phase { std::string key, name, brief, cat; std::vector<std::string> codes; };
  std::vector<Phase> phasesX() const {
    std::vector<Phase> out;
    std::vector<std::string> ord = getv<std::vector<std::string>>(kb_, "order", {});
    if (ord.empty()) for (auto& n : kb_["nodes"]) ord.push_back(getv<std::string>(n, "code", ""));
    for (auto& c : ord) {
      const json* n = node(c); if (!n) continue;
      Phase p; p.key = c; p.name = getv<std::string>(*n, "name", c); p.brief = getv<std::string>(*n, "short", p.name);
      p.cat = getv<std::string>(*n, "category", ""); p.codes.push_back(c); out.push_back(p);
    }
    return out;
  }
  int routineMinute(const std::string& at, int start, int end) const {
    if (at.rfind("shiftStart+", 0) == 0) return start + std::atoi(at.substr(11).c_str());
    if (at == "shiftStart") return start;
    if (at.rfind("shiftEnd-", 0) == 0) return end - std::atoi(at.substr(9).c_str());
    if (at == "shiftEnd") return end;
    return hhmm(at, start);
  }

  // 纵轴：今日时间节点（工作时间为主）
  json dayRows(const json& profile) const {
    const json& sh = getv<json>(getv<json>(profile, "schedule", json::object()), "shift", json::array());
    int start = 7 * 60, end = 17 * 60 + 30, amEnd = 11 * 60 + 30, pmStart = 12 * 60 + 30;
    if (!sh.empty()) { start = hhmm(getv<std::string>(sh.front(), "from", "07:00"), start); end = hhmm(getv<std::string>(sh.back(), "to", "17:30"), end);
      if (sh.size() > 1) { amEnd = hhmm(getv<std::string>(sh[0], "to", "11:30"), amEnd); pmStart = hhmm(getv<std::string>(sh[1], "from", "12:30"), pmStart); } }
    std::vector<int> rt; std::vector<std::string> rn; int r0 = start, r1 = start + 15, r2 = end - 30, r3 = end - 10; std::string n0 = "进场 · 晨会", n1 = "点检交底", n2 = "明日准备", n3 = "交接棒";
    const json& rou = getv<json>(kb_, "routine", json::array());
    for (size_t i = 0; i < rou.size() && i < 4; ++i) { int m = routineMinute(getv<std::string>(rou[i], "at", ""), start, end); std::string nm = getv<std::string>(rou[i], "name", "");
      if (i == 0) { r0 = m; n0 = nm; } else if (i == 1) { r1 = m; n1 = nm; } else if (i == 2) { r2 = m; n2 = nm; } else { r3 = m; n3 = nm; } }
    json rows = json::array();
    auto add = [&](const char* id, int t, int e, const std::string& name, const char* inner, int sec) { if (e <= t) return; rows.push_back({{"id", id}, {"t", fmt(t)}, {"end", fmt(e)}, {"name", name}, {"inner", inner}, {"sec", sec}}); };
    add("meet", r0, r1, n0, "s2", 2); add("check", r1, start + 25, n1, "s3", 3);
    add("work1", start + 25, amEnd, "上午作业", "s3", 3);
    add("noon", amEnd, pmStart, "午休", "", -1);
    int verify = std::max(pmStart, r2 - 60);
    if (r2 - pmStart >= 150) { add("work2", pmStart, verify, "午后作业", "s3", 3); add("verify", verify, r2, "完工抽检", "s4", 4); } else add("work2", pmStart, r2, "午后作业", "s3", 3);
    add("prep", r2, r3, n2, "s7", 5); add("hand", r3, end, n3, "s6", 4);
    std::sort(rows.begin(), rows.end(), [](const json& a, const json& b) { return a["t"].get<std::string>() < b["t"].get<std::string>(); });
    return rows;
  }

  // 时间节点的逻辑引导 + 知识截取（不甩整篇文本：先问 → 该干的事 → 截取依据与口径）
  json cellGuide(const std::string& row, const json& n, const json& profile, const json& state) const {
    json g; g["cut"] = json::array();
    std::string code = getv<std::string>(n, "code", ""), name = getv<std::string>(n, "name", "");
    std::string brief = getv<std::string>(getv<json>(n, "standard", json::object()), "brief", "");
    auto steps = getv<json>(n, "steps", json::array());
    auto risks = getv<json>(getv<json>(n, "safety", json::object()), "risks", json::array());
    auto tools = strs(n, "tools"); auto crew = strs(n, "crew");
    auto add = [&](const std::string& x) { if (!x.empty() && x != "—") g["cut"].push_back(x); };
    if (row == "meet") {
      g["q"] = "开工前先问自己：今天干什么、最大的风险在哪、谁负责哪一块？";
      g["act"] = "把今日任务、风险与分工向班组交底，确认每个人都听明白";
      add(clipStr(getv<std::string>(n, "focus", ""), 44));
      if (!risks.empty()) add("风险：" + clipStr(risks[0].get<std::string>(), 44));
      if (!crew.empty()) add("分工：" + clipStr(crew[0], 40));
      g["src"] = code + " " + name + " · 早会交底";
    } else if (row == "check") {
      g["q"] = "开工前先问：今天的天况、工具和作业条件都过一遍了吗？";
      g["act"] = "机具点检 + 作业条件确认；不满足的先处理，别硬上";
      if (!tools.empty()) { std::vector<std::string> tt(tools.begin(), tools.begin() + std::min<size_t>(2, tools.size())); add("机具：" + clipStr(join(tt, "、"), 44)); }
      auto cl = climateHits(n, state, profile); if (!cl.empty()) add(clipStr(cl[0]["text"].get<std::string>(), 44));
      for (auto& e : evalPre(n, profile, state)) if (e.status != "ok") { add(clipStr(e.text + (e.reason.empty() ? "" : " — " + e.reason), 44)); break; }
      g["src"] = code + " " + name + " · 开工前确认";
    } else if (row == "work1" || row == "work2") {
      int start = 0, cnt = 2; if (row == "work2" && steps.size() > 2) start = (int)steps.size() - 2;
      g["q"] = row == "work1" ? "动手先问：第一片（第一处）复核过了吗？" : "午后先问：剩余步骤走到哪了，收工数据记了吗？";
      g["act"] = row == "work1" ? "先做首件，复核合格再批量；按步骤走，每步记下实测数据" : "按指导书做完剩余步骤；收工前把今天实测数据记下，准备明天复测";
      for (int i = start; i < (int)steps.size() && i < start + cnt; i++) add(clipStr("步骤 " + std::to_string(i + 1) + "：" + getv<std::string>(steps[i], "name", ""), 40));
      if (row == "work2") { auto iss = getv<json>(n, "issues", json::array()); if (!iss.empty()) add("常见：" + clipStr(getv<std::string>(iss[0], "sign", ""), 26) + " → " + clipStr(getv<std::string>(iss[0], "fix", ""), 26)); }
      g["src"] = code + " " + name + " · 作业指导书 " + std::to_string((int)steps.size()) + " 步";
    } else if (row == "verify") {
      g["q"] = "抽检前先问：抽哪几项、用什么量、数值是参考还是合同口径？";
      g["act"] = "按验收口径抽检并记录；超差项整改后复测，数据进台账";
      auto acc = getv<json>(n, "acceptance", json::array());
      if (!acc.empty()) { for (auto& z : acc[0]["std"]) { add(clipStr(z.get<std::string>(), 48)); break; } g["src"] = "验收表：" + getv<std::string>(acc[0], "table", ""); }
      else g["src"] = code + " " + name + " · 验收口径";
      if (!brief.empty()) add("口径（参考）：" + clipStr(brief, 44));
    } else if (row == "prep") {
      g["q"] = "收工前先问：明天要订的料今天下单了吗，人、证、条件都齐了吗？";
      g["act"] = "核对明日物料、前置条件、持证与养护；缺的今天补，订料看提前期";
      auto mats = getv<json>(n, "materials", json::array()); int k = 0;
      for (auto& m : mats) { if (k++ >= 2) break; int lead = getv<int>(m, "lead", 0); add(clipStr(getv<std::string>(m, "name", "") + " " + getv<std::string>(m, "qty", "") + (lead > 0 ? "（提前 " + std::to_string(lead) + " 天订）" : ""), 46)); }
      for (auto& e : evalPre(n, profile, state)) if (e.status != "ok") { add(clipStr(e.text + (e.reason.empty() ? "" : " — " + e.reason), 44)); break; }
      g["src"] = code + " " + name + " · 明日准备";
    } else if (row == "hand") {
      g["q"] = "交班前先问：还有哪件事没闭环，下一班真的知道了吗？";
      g["act"] = "把做到哪、没闭环的异常与处置进度、明天先干什么说清楚";
      int open = 0; std::string last;
      for (auto& e : getv<json>(state, "exceptions", json::array())) if (getv<bool>(e, "open", false)) { open++; last = getv<std::string>(e, "note", ""); }
      add(open ? ("未闭环异常 " + std::to_string(open) + " 条：" + clipStr(last, 40)) : std::string("今天没有未闭环异常：把进度和明天安排交代清"));
      g["src"] = code + " " + name + " · 交接棒";
    }
    if (!brief.empty() && !g.contains("ver")) g["ver"] = brief;
    if (!g.contains("q")) { g["q"] = "先问自己：这一格该干什么、干到什么程度算合格？"; g["act"] = "按十字轴安排执行"; g["src"] = code + " " + name; }
    return g;
  }

  json cross(const json& profile, const json& state) const {
    json j; j["kind"] = "cross"; j["date"] = getv<std::string>(state, "now", "").substr(0, 10);
    const json& st = getv<json>(state, "status", json::object()); const std::string cur = getv<std::string>(state, "current", "");
    auto phs = phasesX();
    int curPos = -1;
    for (size_t i = 0; i < phs.size(); ++i) for (auto& c : phs[i].codes) if (c == cur) curPos = (int)i;
    json x = json::array();
    for (size_t i = 0; i < phs.size(); ++i) {
      const Phase& ph = phs[i]; bool done = true;
      for (auto& c : ph.codes) if (getv<std::string>(st, c.c_str(), "todo") != "done") done = false;
      bool hasCur = (int)i == curPos;
      std::string focus = hasCur ? cur : ph.codes.front();
      std::string ps = done ? "done" : (hasCur ? "current" : ((int)i < curPos ? "pending" : "todo"));
      x.push_back({{"key", ph.key}, {"name", ph.name}, {"short", ph.brief}, {"cat", ph.cat}, {"idx", (int)i + 1}, {"total", (int)phs.size()},
                   {"codes", ph.codes}, {"done", done ? 1 : 0}, {"state", ps},
                   {"focusCode", focus}, {"focusName", node(focus) ? getv<std::string>(*node(focus), "name", "") : focus}});
    }
    int curIdx = curPos >= 0 ? curPos : -1, nextIdx = (curPos >= 0 && curPos + 1 < (int)phs.size()) ? curPos + 1 : -1, prevIdx = curPos > 0 ? curPos - 1 : -1;
    if (curIdx >= 0) x[curIdx]["state"] = "current";
    if (nextIdx >= 0 && x[nextIdx]["state"] != "done") x[nextIdx]["state"] = "next";
    const json* curN = curIdx >= 0 ? node(x[curIdx]["focusCode"].get<std::string>()) : nullptr;
    const json* nxtN = nextIdx >= 0 ? node(x[nextIdx]["focusCode"].get<std::string>()) : nullptr;
    const json* prevN = prevIdx >= 0 ? node(x[prevIdx]["focusCode"].get<std::string>()) : nullptr;
    j["x"] = x; j["y"] = dayRows(profile);
    auto stOf = [&](const json& n) { std::string sn = getv<std::string>(n, "focus", ""); return sn.empty() ? std::string("按作业指导书执行，先确认基准与口径") : std::string("队长第一问：") + sn; };
    auto weatherLine = [&]() { const json& w = getv<json>(state, "weatherToday", json::object()); std::string s = "今日风力 " + std::to_string(getv<int>(w, "windForce", 0)) + " 级";
      if (getv<int>(w, "rain", 0)) s += "，有雨"; if (getv<int>(w, "fog", 0)) s += "，有雾"; auto t = getv<std::vector<double>>(w, "tempC", {}); if (!t.empty()) s += "，" + std::to_string((int)t[0]) + "～" + std::to_string((int)t.back()) + "℃"; return s; };
    auto matLines = [&](const json& n, json& out) { for (auto& m : getv<json>(n, "materials", json::array())) { std::string l = getv<std::string>(m, "name", "") + " " + getv<std::string>(m, "qty", ""); int lead = getv<int>(m, "lead", 0); if (lead > 0) l += "（提前 " + std::to_string(lead) + " 天订货）"; out.push_back(l); } };
    auto stepLines = [&](const json& n, json& out, int part /* 0=全部 1=上午 2=午后 */) { auto steps = getv<json>(n, "steps", json::array());
      if (!steps.empty()) {
        size_t from = part == 2 ? (steps.size() + 1) / 2 : 0, to = part == 1 ? (steps.size() + 1) / 2 : steps.size(); int k = (int)from + 1;
        for (size_t i = from; i < to && k <= (int)from + 6; ++i, ++k) out.push_back(std::to_string(k) + ". " + getv<std::string>(steps[i], "name", "") + " — 核验：" + getv<std::string>(getv<json>(steps[i], "verify", json::object()), "std", ""));
        if (part == 1) out.push_back("· 首件（第一片 / 第一处）完成后先停下来一起看一眼，再批量干");
        if (part == 2) { int q = 0; for (auto& iz : getv<json>(n, "issues", json::array())) { if (q++ >= 2) break; out.push_back("常见异常：" + clipStr(iz["sign"].get<std::string>(), 30) + " → " + clipStr(iz["fix"].get<std::string>(), 30)); } out.push_back("· 收工前把今天的实测数据记下来，明天复测要用"); }
      }
      else { int k = 0; for (auto& b : getv<std::vector<std::string>>(getv<json>(n, "standard", json::object()), "bullets", {})) { if (k++ >= 3) break; out.push_back("· " + clipStr(b, 46)); } }
      if (out.empty()) out.push_back("这道工序的细化内容还在补，先按作业指导书执行"); };
    json cells = json::array();
    // 每个主要格自带“主动询问”清单（是 / 否 / 异常），回答记进 state.answers，格子状态随之变化
    static const std::map<std::string, std::vector<std::string>> rowChecks = {
      {"meet", {"人员到齐、PPE 穿戴齐全", "今日任务、风险、分工已向班组交底"}},
      {"check", {"机具点检完成", "作业条件现场确认"}},
      {"work1", {"首件完成，复核合格后再批量", "按步骤执行并记下实测数据"}},
      {"work2", {"剩余步骤按指导书完成", "收工前把今天的实测数据记下"}},
      {"verify", {"按验收口径抽检并记录", "超差项已整改并复测"}},
      {"prep", {"明日物料已确认到位", "明日人员与持证已确认"}},
      {"hand", {"未闭环异常已交接", "明日计划已告知下一班"}}};
    const json& allAns = getv<json>(state, "answers", json::array());
    auto cellState = [](const json& checks) { int ok = 0, abn = 0, open = 0; for (auto& c : checks) { std::string s = c["state"].get<std::string>(); if (s == "ok") ok++; else if (s == "abn") abn++; else open++; }
      if (abn) return std::string("abn"); if (open == 0 && !checks.empty()) return std::string("ok"); if (ok) return std::string("partial"); return std::string("open"); };
    auto cell = [&](const char* row, int i, int tier, const std::string& title, json lines, const json& r, const json* owner) {
      if (i < 0 || i >= (int)x.size()) return; if (lines.empty()) return;
      std::string code = owner ? getv<std::string>(*owner, "code", "") : "";
      json checks = json::array();
      if (tier == 2) {
        int n = 0;
        auto addc = [&](const std::string& t) {
          std::string id = std::to_string(n++), stt = "open";
          for (auto& a : allAns) if (getv<std::string>(a, "code", "") == code && getv<std::string>(a, "row", "") == row && getv<std::string>(a, "item", "") == id) stt = getv<std::string>(a, "result", "open");
          checks.push_back({{"id", id}, {"text", t}, {"state", stt}, {"note", [&] { for (auto& a : allAns) if (getv<std::string>(a, "code", "") == code && getv<std::string>(a, "row", "") == row && getv<std::string>(a, "item", "") == id) return getv<std::string>(a, "note", ""); return std::string(); }()}});
        };
        for (auto& l : lines) { std::string t = l.get<std::string>(); if (t.rfind("□ ", 0) == 0) addc(t.substr(std::string("□ ").size())); }
        if (checks.empty()) { auto it = rowChecks.find(row); if (it != rowChecks.end()) for (auto& t : it->second) addc(t); }
      }
      json gd = (tier == 2 && owner) ? cellGuide(row, *owner, profile, state) : json();
      cells.push_back({{"x", x[i]["key"]}, {"y", row}, {"tier", tier}, {"title", title}, {"lines", lines}, {"code", code}, {"checks", checks}, {"state", cellState(checks)}, {"guide", gd}, {"map", {{"inner", r["inner"]}, {"sec", r["sec"]}}}});
    };
    for (auto& r : j["y"]) {
      std::string id = r["id"].get<std::string>(); if (id == "noon") continue;
      json lines;
      if (id == "meet") {
        if (curN) { lines = json::array(); lines.push_back(stOf(*curN)); auto rk = getv<json>(getv<json>(*curN, "safety", json::object()), "risks", json::array()); int k = 0; for (auto& z : rk) { if (k++ >= 2) break; lines.push_back("风险：" + clipStr(z.get<std::string>(), 40)); }
          lines.push_back(weatherLine()); auto cr = strs(*curN, "crew"); if (!cr.empty()) lines.push_back("分工：" + clipStr(cr[0], 44)); cell("meet", curIdx, 2, "宣导 · " + getv<std::string>(*curN, "name", ""), lines, r, curN); }
        if (nxtN) { cell("meet", nextIdx, 1, "预告 · " + getv<std::string>(*nxtN, "name", ""), json({"明天进入这道工序，先让班组心里有数"}), r, nxtN); }
      } else if (id == "check") {
        if (curN) { lines = json::array(); auto pre = evalPre(*curN, profile, state);
          for (auto& e : pre) if (e.status == "confirm") lines.push_back("□ " + e.text);
          for (auto& e : pre) if (e.status == "caution" || e.status == "blocked") lines.push_back("！ " + e.reason);
          for (auto& h : climateHits(*curN, state, profile)) lines.push_back(std::string(h["action"] == "caution" ? "！ " : "· ") + h["text"].get<std::string>() + "（" + h["current"].get<std::string>() + "）" + (h["std"].get<std::string>().empty() ? "" : " 参考 " + h["std"].get<std::string>()));
          auto tl = strs(*curN, "tools"); if (!tl.empty()) lines.push_back("机具：" + clipStr(join(tl, "、"), 44));
          for (auto& g : certGap(*curN, profile)) lines.push_back("持证：「" + g["cert"].get<std::string>() + "」暂无记录，安排人手时留意");
          cell("check", curIdx, 2, "开工前确认 · " + getv<std::string>(*curN, "name", ""), lines, r, curN); }
      } else if (id.rfind("work", 0) == 0) {
        if (curN) { bool two = false; for (auto& rr : j["y"]) if (rr["id"] == "verify") two = true; lines = json::array(); stepLines(*curN, lines, two ? (id == "work1" ? 1 : 2) : 0); cell(id.c_str(), curIdx, 2, getv<std::string>(*curN, "name", "") + (id == "work1" ? " · 上午" : " · 午后"), lines, r, curN); }
        if (nxtN) { lines = json::array(); matLines(*nxtN, lines); cell(id.c_str(), nextIdx, 1, "顺手备料 · " + getv<std::string>(*nxtN, "name", ""), lines, r, nxtN); }
      } else if (id == "verify") {
        if (curN) { lines = json::array(); std::string b = getv<std::string>(getv<json>(*curN, "standard", json::object()), "brief", ""); if (!b.empty()) lines.push_back("口径（参考）：" + b);
          auto acc = getv<json>(*curN, "acceptance", json::array()); if (!acc.empty()) for (auto& z : acc[0]["std"]) { lines.push_back("· " + z.get<std::string>()); if (lines.size() >= 3) break; }
          int k = 0; for (auto& iz : getv<json>(*curN, "issues", json::array())) { if (k++ >= 2) break; lines.push_back("常见：" + clipStr(iz["sign"].get<std::string>(), 36)); }
          cell("verify", curIdx, 2, "完工抽检 · " + getv<std::string>(*curN, "name", ""), lines, r, curN); }
        if (prevN && has(*prevN, "cure")) { auto g = cureGate(profile, state, x[nextIdx >= 0 ? nextIdx : curIdx]["focusCode"].get<std::string>()); if (!g.empty()) { std::string l = g[0]["open"].get<bool>() ? "参考等待时间已到，可实测强度后进入下一步" : "参考还需等约 " + std::to_string((int)std::ceil(g[0]["leftHours"].get<double>())) + " 小时，也可实测强度判断"; cell("verify", prevIdx, 1, "养护 · " + getv<std::string>(*prevN, "name", ""), json({l}), r, prevN); } }
      } else if (id == "prep") {
        if (nxtN) { lines = json::array(); matLines(*nxtN, lines);
          for (auto& e : evalPre(*nxtN, profile, state)) if (e.status != "ok") lines.push_back(std::string(e.status == "confirm" ? "□ " : "！ ") + e.text + (e.reason.empty() ? "" : " — " + clipStr(e.reason, 40)));
          for (auto& g : certGap(*nxtN, profile)) lines.push_back("人员：持证「" + g["cert"].get<std::string>() + "」暂无记录");
          for (auto& cg : cureGate(profile, state, getv<std::string>(*nxtN, "code", ""))) lines.push_back(std::string("养护：") + (cg["open"].get<bool>() ? "参考时间已到" : "参考还需约 " + std::to_string((int)std::ceil(cg["leftHours"].get<double>())) + " 小时") + "，可实测强度判断");
          cell("prep", nextIdx, 2, "明日准备 · " + getv<std::string>(*nxtN, "name", ""), lines, r, nxtN); }
        if (curN) cell("prep", curIdx, 1, "收尾 · " + getv<std::string>(*curN, "name", ""), json({"工完场清、成品保护", "记下今日完成量，明天早会要用"}), r, curN);
      } else if (id == "hand") {
        if (curN) cell("hand", curIdx, 1, "交接棒", json({"今日完成到哪里、还有什么没收尾", "未闭环的异常写给下一班"}), r, curN);
        if (nxtN) { std::string l; auto pre = evalPre(*nxtN, profile, state); if (!pre.empty()) l = "明日前置：" + pre.front().text; cell("hand", nextIdx, 1, "明日前置 · " + getv<std::string>(*nxtN, "name", ""), json({l}), r, nxtN); }
      }
    }
    j["cells"] = cells;
    int nowM = hhmm(getv<std::string>(state, "now", "").substr(11, 5), 7 * 60); std::string nowRow = j["y"].empty() ? "" : j["y"][0]["id"].get<std::string>();
    { std::string curT = fmt(nowM); bool hit = false; for (auto& r : j["y"]) if (r["t"].get<std::string>() <= curT && curT < r["end"].get<std::string>()) { nowRow = r["id"].get<std::string>(); hit = true; }
      if (!hit && !j["y"].empty()) { if (curT < j["y"][0]["t"].get<std::string>()) nowRow = j["y"][0]["id"].get<std::string>(); else nowRow = j["y"].back()["id"].get<std::string>(); } }
    j["now"] = {{"x", curIdx >= 0 ? x[curIdx]["key"] : ""}, {"y", nowRow}};
    json say = json::array();
    if (curN) { say.push_back("今天的大节点：" + (curIdx >= 0 ? x[curIdx]["name"].get<std::string>() : "") + " · " + getv<std::string>(*curN, "name", "") + (nxtN ? "（下一个：" + x[nextIdx]["name"].get<std::string>() + " · " + getv<std::string>(*nxtN, "name", "") + "）" : ""));
      auto pre = evalPre(*curN, profile, state); int q = 0; for (auto& e : pre) if (e.status != "ok") q++; if (q) say.push_back("需要你拿主意的：" + std::to_string(q) + " 项（见开工前确认）"); }
    for (auto& c : cells) if (c["y"] == nowRow && c["tier"] == 2) { say.push_back("这个时间点：" + c["title"].get<std::string>()); for (auto& l : c["lines"]) say.push_back("    " + l.get<std::string>()); }
    j["say"] = say; j["map"] = mapFocus("today", cur); return j;
  }

  json morningScript(const json& profile, const json& state) const {
    json j; j["kind"] = "script"; json parts = json::array();
    const json& w = getv<json>(state, "weatherToday", json::object());
    std::string weather = "今天风力 " + std::to_string(getv<int>(w, "windForce", 0)) + " 级" + (getv<int>(w, "rain", 0) ? "，有雨" : "") + (getv<int>(w, "fog", 0) ? "，有雾" : "");
    { auto t = getv<std::vector<double>>(w, "tempC", {}); if (!t.empty()) weather += "，气温 " + std::to_string((int)t[0]) + "～" + std::to_string((int)t.back()) + "℃"; }
    json open = json::array(); for (auto& e : getv<json>(state, "exceptions", json::array())) if (getv<bool>(e, "open", false)) open.push_back(e);
    parts.push_back({{"title", "一、昨日回顾"}, {"lines", open.empty() ? json({"昨天没有未闭环的异常。"}) : [&] { json l = json::array(); for (auto& e : open) l.push_back(getv<std::string>(e, "note", "")); return l; }()}});
    auto act = activeNodes(profile, state); json tasks = json::array(); json risks = json::array(); json quality = json::array(); json mats = json::array();
    for (auto* n : act) {
      std::string name = getv<std::string>(*n, "name", ""); auto pre = evalPre(*n, profile, state); int b = 0; for (auto& e : pre) if (e.status == "blocked") b++;
      tasks.push_back(name + (b ? (soft(profile) ? "（有条件需要先留意）" : "（先解决卡住的条件再开工）") : "") + "：" + join(strs(*n, "crew"), "；"));
      for (auto& h : climateHits(*n, state, profile)) risks.push_back(h["text"].get<std::string>() + "（今日 " + h["current"].get<std::string>() + "）" + (h["std"].get<std::string>().empty() ? "" : (h["action"] == "caution" ? "，国标仅供参考，按现场实况定" : "，依据 " + h["std"].get<std::string>())));
      for (auto& r : getv<std::vector<std::string>>(getv<json>(*n, "safety", json::object()), "risks", {})) risks.push_back(r);
      for (auto& r : getv<std::vector<std::string>>(getv<json>(*n, "safety", json::object()), "ppe", {})) if ((contains(r, "保险带") || contains(r, "安全母索")) && r.size() <= 60) risks.push_back(r);
      { std::set<std::string> seen; json uniq = json::array(); for (auto& x : risks) if (seen.insert(x.get<std::string>()).second) uniq.push_back(x); risks = uniq; }
      if (!getv<std::string>(*n, "focus", "").empty()) quality.push_back(getv<std::string>(*n, "focus", "") + "  验收：" + getv<std::string>(getv<json>(*n, "standard", json::object()), "brief", ""));
      for (auto& m : getv<json>(*n, "materials", json::array())) mats.push_back(m["name"].get<std::string>() + " " + m["qty"].get<std::string>());
    }
    parts.push_back({{"title", "二、今日任务与分工"}, {"lines", tasks.empty() ? json({"今日无排定工序，按计划休整并核对明日准备。"}) : tasks}});
    parts.push_back({{"title", "三、天气与安全"}, {"lines", [&] { json l = json::array(); l.push_back(weather); for (auto& x : risks) l.push_back(x); if (l.size() == 1) l.push_back("按常规 PPE 要求执行，安全帽、工作服、劳保鞋齐全。"); return l; }()}});
    parts.push_back({{"title", "四、质量关注"}, {"lines", quality}});
    parts.push_back({{"title", "五、物料与机具确认"}, {"lines", mats.empty() ? json({"按工具清单点检。"}) : mats}});
    auto tm = tomorrow(profile, state); json preview = json::array(); for (auto& n : tm["nodes"]) preview.push_back(getv<std::string>(n, "name", ""));
    parts.push_back({{"title", "六、明日预告"}, {"lines", preview.empty() ? json({"待定"}) : preview}});
    j["parts"] = parts; return j;
  }

  // ---------- 项目底账：画像里每个变量落到哪条规则（捏脸结束与“底账”里展示） ----------
  json localeOf(const json& profile) const {
    std::string c = getv<std::string>(getv<json>(profile, "geo", json::object()), "country", "CN");
    for (auto& l : getv<json>(kb_, "locales", json::array())) if (getv<std::string>(l, "code", "") == c) return l;
    json d; d["code"] = c; d["name"] = c; return d;
  }
  static int weekday(int y, int m, int d) { int w = (daysFromCivil(y, m, d) + 4) % 7; return w < 0 ? w + 7 : w; }  // 0=周日
  static std::string langName(const std::string& c) {
    static const std::map<std::string, std::string> m = {{"zh", "中文"}, {"en", "英语"}, {"ar", "阿拉伯语"}, {"de", "德语"}, {"ja", "日语"}, {"vi", "越南语"}, {"ms", "马来语"}, {"id", "印尼语"}, {"fr", "法语"}, {"es", "西班牙语"}};
    auto it = m.find(c); return it == m.end() ? c : it->second;
  }
  json effects(const json& profile, const json& state) const {
    json out = json::array(); json loc = localeOf(profile);
    auto add = [&](const std::string& tag, const std::string& label, const std::string& value, const std::string& impact, const std::string& tone) {
      out.push_back({{"tag", tag}, {"label", label}, {"value", value}, {"impact", impact}, {"tone", tone}}); };
    static const std::string wdName[7] = {"周日", "周一", "周二", "周三", "周四", "周五", "周六"};
    json project = getv<json>(profile, "project", json::object()), geo = getv<json>(profile, "geo", json::object());
    json stds = getv<json>(profile, "standards", json::object()), crew = getv<json>(profile, "crew", json::object());
    json sched = getv<json>(profile, "schedule", json::object()), mats = getv<json>(profile, "materials", json::object());
    json cli = getv<json>(profile, "climate", json::object()), w = getv<json>(state, "weatherToday", json::object());

    // 1 标准体系
    std::string sys = getv<std::string>(stds, "system", "GB");
    std::string sysName = sys == "GB" ? "中国国标（GB）" : sys == "EN" ? "欧标（EN）" : sys == "US" ? "美标（AISC / OSHA，参考）" : sys == "JIS" ? "日本（JIS，参考）" : sys;
    std::string sysImpact = sys == "GB" ? "验收数值按指导书与国标 GB 口径给出，默认只作参考；以现场实测、项目合同和你的判断为准"
                                        : "现有验收表是 GB 口径；按 " + sysName + " 执行时，系统只把 GB 数值列为参考，正式口径以合同约定与当地规范原文为准";
    add("标准", "标准体系", sysName, sysImpact, sys == "GB" ? "info" : "warn");

    // 2 语言
    { std::vector<std::string> cl = strs(crew, "languages"); std::string ls;
      for (size_t i = 0; i < cl.size(); ++i) ls += (i ? " / " : "") + langName(cl[i]);
      if (ls.empty()) ls = getv<std::string>(loc, "langName", "中文");
      std::string local = getv<std::string>(loc, "langName", "");
      bool hasLocal = false; for (auto& c : cl) if (local.find(langName(c)) != std::string::npos) hasLocal = true;
      std::string impact = hasLocal ? "早会脚本、交底与卡片用语按班组语言生成" : "班组语言与当地通用语不一致：交底要配翻译或双语稿；联网大脑可把早会脚本一键译成" + (local.empty() ? std::string("当地语言") : local);
      add("语言", "班组与当地语言", "班组 " + ls + (local.empty() ? "" : " · 当地 " + local), impact, hasLocal ? "info" : "warn"); }

    // 3 当地周末 / 日历
    { DT now; bool hasNow = parseDT(getv<std::string>(state, "now", ""), now); int wd = hasNow ? weekday(now.y, now.m, now.d) : -1;
      bool rest = false; json wk = getv<json>(loc, "weekend", json::array()); if (hasNow) for (auto& x : wk) if (x.get<int>() == wd) rest = true;
      std::string wkName; for (auto& x : wk) wkName += (wkName.empty() ? "" : "、") + wdName[x.get<int>()];
      std::string impact = rest ? "按当地作息今天是" + wdName[wd] + "（休息日）；若项目照常施工，按当地加班与工时规定安排，并先确认班组意愿"
                                : (hasNow ? "今天是" + wdName[wd] + "，当地工作日；收工前 30 分钟核对明日准备" : "按当地公休 " + wkName);
      add("日历", "当地周末", wkName + (hasNow ? " · 今天" + wdName[wd] : ""), impact, rest ? "warn" : "info"); }

    // 4 节假日
    { DT now; bool hasNow = parseDT(getv<std::string>(state, "now", ""), now); std::string today = getv<std::string>(state, "now", "").substr(0, 10);
      std::string hit; for (auto& h : getv<json>(sched, "holidays", json::array())) {
        if (h.is_string()) { if (h.get<std::string>().substr(0, 10) == today) hit = h.get<std::string>(); }
        else { if (getv<std::string>(h, "date", "").substr(0, 10) == today) hit = getv<std::string>(h, "name", getv<std::string>(h, "date", "")); } }
      if (!hit.empty() && hasNow) add("日历", "今日节假日", hit, "今天登记为假日（" + hit + "）；若照常施工，按加班/调休处理并提前告知班组", "warn"); }

    // 5 当地法规与规定（参考）
    { std::string laws; for (auto& l : getv<json>(loc, "laws", json::array())) if (l.is_string()) laws += (laws.empty() ? "" : "；") + l.get<std::string>();
      if (!laws.empty()) add("法规", "当地法规与规定（参考）", getv<std::string>(loc, "name", ""), laws + "。均为参考项，以当地最新规定和项目经理确认的合同要求为准", "warn"); }

    // 6 气候与季节
    { int wind = getv<int>(w, "windForce", 0), rain = getv<int>(w, "rain", 0), fog = getv<int>(w, "fog", 0);
      auto t = getv<std::vector<double>>(w, "tempC", {}); std::string tl = t.empty() ? "" : ((int)t.front() == (int)t.back() ? std::to_string((int)t.front()) + "℃" : (std::to_string((int)t.front()) + "～" + std::to_string((int)t.back()) + "℃"));
      double avg = 0; if (!t.empty()) { for (double x : t) avg += x; avg /= (double)t.size(); }
      std::string v = "风 " + std::to_string(wind) + " 级" + (rain ? " · 有雨" : "") + (fog ? " · 有雾" : "") + (tl.empty() ? "" : " · " + tl);
      std::string im;
      if (wind >= 6) im += "风力到参考值 6 级：露天吊装与登高建议停，室内或有遮挡按实况定（参考 JGJ 276-2012）；";
      if (rain) im += "雨天：吊装、焊接、化锚与灌浆受影响，露天工序往后排（参考 JGJ 276-2012）；";
      if (fog) im += "雾天：吊装视线不足，露天暂停；";
      if (avg > 0 && avg < 5) im += "低温：化锚固化与灌浆养护会拉长，时间只是参考，可用实测强度判断；";
      if (avg > 30) im += "高温：避开正午，备足饮水与防暑；";
      if (im.empty()) im = "按今天天气正常安排；作业前复核现场实况";
      add("气候", "今日天气", v, im, (wind >= 6 || rain || fog) ? "warn" : "info"); }

    // 7 物料来源
    { std::string src = getv<std::string>(mats, "sourcing", "local"); int cd = getv<int>(mats, "customsDays", 0);
      if (src == "import" || cd > 0) add("物料", "物料来源", "进口 · 清关约 " + std::to_string(cd) + " 天", "带“提前 N 天订货”的物料要再留出清关时间：今天就把到港日与延误预案跟项目经理确认", "warn");
      else add("物料", "物料来源", "本地采购 / 租赁", "明日准备按物料清单提前一天备齐；当地租不到的机具，出发前确认调拨周期", "info"); }

    // 7b 交付倒计时与节奏
    { DT nd; bool hasNow = parseDT(getv<std::string>(state, "now", ""), nd); std::string endS = getv<std::string>(sched, "end", "");
      if (hasNow && !endS.empty()) {
        DT ed; if (parseDT(endS, ed)) {
          int dcNow = daysFromCivil(nd.y, nd.m, nd.d), dcEnd = daysFromCivil(ed.y, ed.m, ed.d);
          int daysLeft = dcEnd - dcNow;
          int remain = 0, total = 0; const json& stt = getv<json>(state, "status", json::object());
          for (auto& n : getv<json>(kb_, "nodes", json::array())) { total++; if (getv<std::string>(stt, getv<std::string>(n, "code", "").c_str(), "todo") != "done") remain++; }
          json wk = getv<json>(loc, "weekend", json::array()); int workdays = 0;
          for (int dc = dcNow; dc <= dcEnd; ++dc) { int wd = ((dc % 7) + 4) % 7; bool rest = false; for (auto& x : wk) if (x.get<int>() == wd) rest = true; if (!rest) workdays++; }
          std::string val, im; std::string tone = "info";
          if (daysLeft < 0) { val = "已逾期 " + std::to_string(-daysLeft) + " 天"; im = "项目交付日 " + endS + " 已过 " + std::to_string(-daysLeft) + " 天：剩余工序要赶工，或尽快与客户/项目经理确认新的交付口径与合同责任"; tone = "warn"; }
          else if (daysLeft == 0) { val = "今天交付"; im = "今天就是交付日 " + endS + "：把收尾、报检与资料清完，未闭环异常必须今天闭环；哪一项还没闭环，先写进交接"; tone = "warn"; }
          else {
            val = "距交付 " + std::to_string(daysLeft) + " 天";
            int per = workdays > 0 ? (remain + workdays - 1) / workdays : remain;
            im = "距交付 " + endS + " 还有 " + std::to_string(daysLeft) + " 天（可施工工作日 " + std::to_string(workdays) + " 天）；还剩 " + std::to_string(remain) + "/" + std::to_string(total) + " 道工序未完成，平均每个工作日约推进 " + std::to_string(per) + " 道";
            if (remain > workdays || daysLeft <= 3) { im += "；节奏偏紧：优先保关键线路，今天先盯 " + getv<std::string>(getv<json>(state, "current", "") == "" ? json::object() : (node(getv<std::string>(state, "current", "")) ? *node(getv<std::string>(state, "current", "")) : json::object()), "name", "当前工序") + "，别把问题留到明天"; tone = "warn"; }
            else im += "；节奏在控：按今天的时间节点稳稳走，收工前把明天要订的料确认掉";
          }
          add("交付", "交付倒计时", val, im, tone);
        }
      } }

    // 8 我方角色
    { std::string role = getv<std::string>(project, "role", "分包（安装）");
      std::string im = role.find("总包") != std::string::npos ? "总包：报验由我方组织，客户方安全规定与报验流程直接对我方生效" : "分包：报验经总包 / 客户方，验收提前一天预约；客户方安全规定优先于公司习惯";
      add("角色", "我方角色", role, im, "info"); }

    // 9 时区 / 电压
    { int tz = getv<int>(geo, "timezone", getv<int>(loc, "timezone", 8)), diff = tz - 8;
      if (diff != 0) add("时区", "与北京时间差", std::string(diff > 0 ? "早 " : "晚 ") + std::to_string(diff > 0 ? diff : -diff) + " 小时", "比北京时间" + std::string(diff > 0 ? "早 " : "晚 ") + std::to_string(diff > 0 ? diff : -diff) + " 小时：和国内调人、订料、开会时先对一下时间；今日时间轴一律按当地时间排", "info"); }
    { std::string tzV = getv<std::string>(geo, "voltage", getv<std::string>(loc, "voltage", "")), lv = getv<std::string>(loc, "voltage", "");
      if (!lv.empty()) { std::string pre = (!tzV.empty() && tzV != lv) ? "与项目登记电压不一致：" : "";
        add("机具", "当地电压", lv + (getv<std::string>(loc, "plug", "").empty() ? "" : " · 插头 " + getv<std::string>(loc, "plug", "")),
            pre + "电动机具、充电工具、焊机按当地电压与插头配变压器 / 转接头，出发前核对", (!tzV.empty() && tzV != lv) ? "warn" : "info"); } }
    json r; r["kind"] = "effects"; r["items"] = out; return r;
  }

  // ---------- 现场旋钮（滚轴）：实际与示例不同时，重新给出要考虑的问题 ----------
  json tune(const json& profile, const json& state) const {
    json j; j["kind"] = "tune"; json items = json::array();
    const json& w = getv<json>(state, "weatherToday", json::object());
    const json& base = getv<json>(state, "tuneBase", json::object());
    const json& crew = getv<json>(profile, "crew", json::object());
    const json& certs = getv<json>(crew, "certs", json::object());
    int wind = getv<int>(w, "windForce", 4), rain = getv<int>(w, "rain", 0), fog = getv<int>(w, "fog", 0);
    std::vector<double> tv = getv<std::vector<double>>(w, "tempC", {});
    double temp = 18; if (!tv.empty()) { double s = 0; for (double x : tv) s += x; temp = s / (double)tv.size(); }
    int tempI = (int)std::lround(temp), crewN = getv<int>(crew, "size", 12), gd = getv<int>(certs, "登高", 0);
    int bWind = getv<int>(base, "wind", wind), bTemp = getv<int>(base, "temp", tempI), bRain = getv<int>(base, "rain", rain), bFog = getv<int>(base, "fog", fog);
    int bCrew = getv<int>(base, "crew", crewN), bGd = getv<int>(base, "gd", gd);
    const json* curN = node(getv<std::string>(state, "current", ""));

    auto W = [](json& arr, const std::string& tone, const std::string& text) { arr.push_back({{"tone", tone}, {"text", text}}); };
    // 1 风力
    { json it = {{"key", "wind"}, {"label", "风力"}, {"unit", "级"}, {"min", 0}, {"max", 10}, {"step", 1}, {"value", wind}, {"base", bWind}, {"example", "示例 " + std::to_string(bWind) + " 级"}};
      json wt = json::array();
      if (wind != bWind) W(wt, "note", "实际 " + std::to_string(wind) + " 级，比开场示例 " + std::to_string(bWind) + " 级" + (wind > bWind ? "高 " : "低 ") + std::to_string(std::abs(wind - bWind)) + " 级");
      if (wind >= 6) { W(wt, "warn", "6 级及以上：露天吊装与登高建议停一停——国标参考值 6 级（JGJ 276-2012 参考），室内或有遮挡按现场实况定"); W(wt, "warn", "今天若还要吊装：先试吊、拴溜绳控向，片架与板材迎风面大；改到背风侧或午后"); }
      else if (wind == 5) { W(wt, "warn", "5 级：起吊前先试吊，绳索拉稳，片架与板材迎风面大；高处作业多留一人监护"); }
      else if (wind >= 3) W(wt, "info", "3–4 级：对吊装影响不大，照常按方案干");
      else W(wt, "info", "2 级及以下：风不是今天的麻烦");
      it["watch"] = wt; it["tone"] = (wind >= 5) ? "warn" : "info"; items.push_back(it); }
    // 2 气温
    { json it = {{"key", "temp"}, {"label", "气温"}, {"unit", "℃"}, {"min", -10}, {"max", 45}, {"step", 1}, {"value", tempI}, {"base", bTemp}, {"example", "示例 " + std::to_string(bTemp) + "℃"}};
      json wt = json::array();
      if (tempI != bTemp) W(wt, "note", "实际 " + std::to_string(tempI) + "℃，开场示例是 " + std::to_string(bTemp) + "℃");
      if (tempI < 0) W(wt, "warn", "0℃ 以下：植筋胶与灌浆要保温或停工，先问技术；人员防冻、路面结冰防滑");
      else if (tempI < 5) W(wt, "warn", "低温（<5℃）：化学锚栓固化与灌浆养护都会拉长——等待时间只是参考，可用回弹、实测强度判断能否提前");
      if (tempI > 35) W(wt, "warn", "35℃ 以上：控制连续作业时长，轮换休息、备足饮水与防暑药；露天避开正午");
      else if (tempI > 30) { W(wt, "warn", "高温（>30℃）：避开正午，备足饮水与防暑；灌浆与胶固化变快，可提前试块"); }
      if (tempI >= 5 && tempI <= 30) W(wt, "info", "5–30℃：常规施工，按今天的计划排");
      it["watch"] = wt; it["tone"] = (tempI < 5 || tempI > 30) ? "warn" : "info"; items.push_back(it); }
    // 3 降雨
    { json it = {{"key", "rain"}, {"label", "降雨"}, {"unit", ""}, {"min", 0}, {"max", 2}, {"step", 1}, {"value", rain}, {"base", bRain}, {"example", "示例 " + std::string(bRain == 0 ? "无雨" : (bRain == 1 ? "小雨" : "大雨"))}, {"labels", json::array({"无雨", "小雨", "大雨"})}};
      json wt = json::array();
      if (rain != bRain) W(wt, "note", "实际 " + std::string(rain == 0 ? "无雨" : (rain == 1 ? "小雨" : "大雨")) + "，开场示例是 " + std::string(bRain == 0 ? "无雨" : (bRain == 1 ? "小雨" : "大雨")));
      if (rain == 0) W(wt, "info", "无雨：按计划干");
      else if (rain == 1) { W(wt, "warn", "小雨：露天焊接、化学锚栓、灌浆要搭棚或避开；电源线架空防浸水；吊装留意绳索湿滑"); }
      else { W(wt, "warn", "大雨：露天工序停，转室内（预装、清点、下料）；地面积水时钻孔与化锚停"); }
      it["watch"] = wt; it["tone"] = rain ? "warn" : "info"; items.push_back(it); }
    // 4 雾
    { json it = {{"key", "fog"}, {"label", "雾"}, {"unit", ""}, {"min", 0}, {"max", 1}, {"step", 1}, {"value", fog}, {"base", bFog}, {"example", std::string("示例 ") + (bFog ? "有雾" : "无雾")}, {"labels", json::array({"无雾", "有雾"})}};
      json wt = json::array();
      if (fog != bFog) W(wt, "note", "实际" + std::string(fog ? "有雾" : "无雾") + "，开场示例是" + std::string(bFog ? "有雾" : "无雾"));
      if (fog) { W(wt, "warn", "雾天：吊装指挥视线不足，露天吊装暂停或设专人引导；场内车辆减速开灯"); }
      else W(wt, "info", "无雾：视线正常");
      it["watch"] = wt; it["tone"] = fog ? "warn" : "info"; items.push_back(it); }
    // 5 班组人数
    { json it = {{"key", "crew"}, {"label", "班组人数"}, {"unit", "人"}, {"min", 1}, {"max", 40}, {"step", 1}, {"value", crewN}, {"base", bCrew}, {"example", "示例 " + std::to_string(bCrew) + " 人"}};
      json wt = json::array();
      if (crewN != bCrew) W(wt, "note", "实际 " + std::to_string(crewN) + " 人，比开场示例 " + std::to_string(bCrew) + " 人" + (crewN > bCrew ? "多 " : "少 ") + std::to_string(std::abs(crewN - bCrew)) + " 人");
      if (crewN < 3) W(wt, "warn", "不足 3 人：多数工序凑不成组，先调人再谈进度");
      else if (crewN < 8) W(wt, "info", "人手偏紧：吊装 / 调整至少 3 人一组，还要留一人监护与记录");
      else W(wt, "info", "人手够排班：可以分组轮换，留一人监护");
      if (curN) { for (auto& c : strs(*curN, "certs")) { int have = getv<int>(certs, c.c_str(), 0); if (have == 0) W(wt, "warn", "当前工序「" + getv<std::string>(*curN, "name", "") + "」需要持证「" + c + "」，现有 0 人：先调剂或换人"); } }
      it["watch"] = wt; it["tone"] = (crewN < 3) ? "warn" : "info"; items.push_back(it); }
    // 6 登高持证
    { json it = {{"key", "gd"}, {"label", "登高持证"}, {"unit", "人"}, {"min", 0}, {"max", 20}, {"step", 1}, {"value", gd}, {"base", bGd}, {"example", "示例 " + std::to_string(bGd) + " 人"}};
      json wt = json::array();
      if (gd != bGd) W(wt, "note", "实际 " + std::to_string(gd) + " 人，比开场示例 " + std::to_string(bGd) + " 人" + (gd > bGd ? "多 " : "少 ") + std::to_string(std::abs(gd - bGd)) + " 人");
      bool needGd = false; if (curN) { std::vector<std::string> nc = strs(*curN, "certs"); for (auto& x : nc) if (x == "登高") needGd = true; }
      if (gd == 0) W(wt, "warn", "没有登高证：吊装、调整、天轨这些登高工序不能安排");
      else if (gd < 2) W(wt, needGd ? "warn" : "info", std::string(needGd ? "当前工序要登高：" : "登高作业：") + "只有 " + std::to_string(gd) + " 人有证，至少凑 2 人一组，人手紧");
      else W(wt, "info", "登高证 " + std::to_string(gd) + " 人：够排班");
      it["watch"] = wt; it["tone"] = (gd == 0) ? "warn" : "info"; items.push_back(it); }
    j["items"] = items;
    int diff = 0, warn = 0; for (auto& it : items) { if (it["value"] != it["base"]) diff++; if (it["tone"] == "warn") warn++; }
    j["diffCount"] = diff; j["warnCount"] = warn; return j;
  }

  // ---------- 工具卡 / 检测卡：优先用 V1 的 46 张双语工具卡（用途/提醒/规格），按工序映射 ----------
  static std::string normText(const std::string& raw) {
    std::string out; bool sp = false; size_t i = 0;
    while (i < raw.size() && (raw[i] == '!' || raw[i] == ' ' || raw[i] == '\n' || raw[i] == '\r' || raw[i] == '\t')) ++i;
    for (; i < raw.size(); ++i) { unsigned char c = raw[i]; if (c == '\n' || c == '\r' || c == '\t' || c == ' ') { sp = true; continue; } if (sp && !out.empty()) out += ' '; sp = false; out += (char)c; }
    return out;
  }
  static std::string zhOf(const json& t) {
    std::string d = getv<std::string>(t, "desc", ""); size_t p = d.find("·"); std::string z = p == std::string::npos ? d : d.substr(0, p);
    return normText(z);
  }

  json cards(const json& profile, const json& state, const std::string& code) const {
    std::string c = code.empty() ? getv<std::string>(state, "current", "") : code;
    const json* n = node(c); json j; j["kind"] = "cards";
    if (!n) { return j; }
    j["code"] = c; j["name"] = getv<std::string>(*n, "name", "");
    auto toolNote = [](const std::string& t) -> std::string {
      auto has = [&](const char* k) { return t.find(k) != std::string::npos; };
      if (has("经纬仪") || has("全站仪")) return "用前校准，架稳后旁人别碰；用完装箱防震防潮";
      if (has("水平仪")) return "贴墙或架稳，开机等气泡稳定再读数；用完擦净装箱";
      if (has("冲击钻") || has("电锤") || has("手枪钻") || has("电钻")) return "先确认钻头直径与图纸一致；检查电源线与漏保，戴护目镜";
      if (has("扳手") || has("套筒")) return "规格要与螺母 / 螺栓匹配，不用加长杆硬拧";
      if (has("胶枪")) return "与植筋胶型号匹配；注胶前先弃用前 15cm";
      if (has("吸尘器") || has("扫把")) return "钻孔后先清孔再注胶，孔内无灰无水";
      if (has("卷尺") || has("标尺")) return "拉直拉平再读数，钢尺别折；每次复测用同一把";
      if (has("墨斗") || has("墨汁")) return "线拉紧再弹，墨量适中；弹完复核两端基准点";
      if (has("角磨机") || has("切割")) return "装好防护罩，配接火斗，周围清掉可燃物";
      if (has("拉拔")) return "按批次抽检，加载缓慢看表，读数即时记录";
      if (has("对讲")) return "进场先试呼，统一频道";
      if (has("安全帽") || has("保险带") || has("母索")) return "用前查外观与有效期，系挂点要牢";
      if (has("电源线")) return "架空走线、防碾压浸水，接漏电保护";
      if (has("水平")) return "用前校准，读数前等气泡稳定";
      if (has("吊带") || has("钢丝绳") || has("卸扣") || has("吊索") || has("吊具")) return "看标签与额定载荷，破皮、断股、变形就换；棱角处加护角";
      if (has("吊车") || has("叉车")) return "进场查证照与操作证，作业前试吊 / 试刹，听指挥手势";
      if (has("手拉葫芦") || has("葫芦") || has("千斤顶")) return "查铭牌载荷与链条，试吊离地先看刹车";
      if (has("焊机") || has("焊条") || has("焊枪")) return "查接地与二次线，戴面罩手套，周围清可燃物配接火斗";
      if (has("气瓶") || has("氧气") || has("乙炔")) return "直立固定、防倾倒，氧乙炔间距与回火装置要到位";
      if (has("滑轮") || has("绳子") || has("麻绳")) return "查磨损与绳结，受力方向顺直，别打死结";
      if (has("梯") || has("登高") || has("平台")) return "查外观、防滑脚与限位；登高先挂保险带、有人监护人";
      if (has("钻头") || has("螺杆") || has("螺栓") || has("锚栓")) return "规格与图纸一致，逐件核对，别混用";
      return "带齐、点检完好、用完归位";
    };
    json tools = json::array(); int k = 0; bool fromV1 = false;
    const json& v1 = getv<json>(kb_, "v1_tools", json::array());
    const json& stmap = getv<json>(kb_, "step_tools", json::object());
    std::vector<int> ids;
    if (stmap.contains(c)) { for (auto& z : stmap[c]) ids.push_back(z.is_number() ? z.get<int>() : std::atoi(z.dump().c_str())); }
    else { const json& ct = getv<json>(kb_, "cat_tools", json::object()); std::string cat = getv<std::string>(*n, "category", ""); if (ct.contains(cat)) for (auto& z : ct[cat]) ids.push_back(z.get<int>()); }
    for (int id : ids) {
      for (auto& t : v1) if (getv<int>(t, "n", -1) == id) {
        std::string warn = normText(getv<std::string>(t, "warn", "")), use = normText(getv<std::string>(t, "use", ""));
        tools.push_back({{"id", ++k}, {"n", id}, {"name", getv<std::string>(t, "name", "")}, {"zh", zhOf(t)}, {"desc", getv<std::string>(t, "desc", "")},
                         {"cls", getv<std::string>(t, "cls", "")}, {"tool", getv<bool>(t, "tool", false)}, {"use", use}, {"warn", warn}, {"note", warn},
                         {"specs", getv<json>(t, "specs", json::array())}, {"img", getv<std::string>(t, "img", "")}, {"src", "V1"}});
        fromV1 = true; break;
      }
    }
    if (tools.empty()) { for (auto& t : strs(*n, "tools")) { std::string s = t; tools.push_back({{"id", ++k}, {"name", s}, {"zh", s}, {"note", toolNote(s)}, {"src", "kb"}}); } }
    j["toolsV1"] = fromV1;
    json tests = json::array(); k = 0;
    for (auto& a : getv<json>(*n, "acceptance", json::array())) {
      tests.push_back({{"id", ++k}, {"table", getv<std::string>(a, "table", "")}, {"items", getv<json>(a, "std", json::array())}, {"inst", getv<std::string>(a, "inst", "")}, {"note", getv<std::string>(a, "note", "")}, {"system", getv<std::string>(a, "system", "GB")}});
    }
    if (tests.empty()) {
      std::set<std::string> seen;
      for (auto& s : getv<json>(*n, "steps", json::array())) {
        json v = getv<json>(s, "verify", json::object()); std::string sd = getv<std::string>(v, "std", ""), inst = getv<std::string>(v, "inst", "");
        if (sd.empty() || sd == "—" || !seen.insert(sd).second) continue;
        tests.push_back({{"id", ++k}, {"table", getv<std::string>(v, "source", "步骤核验")}, {"items", json::array({sd})}, {"inst", inst}, {"note", ""}, {"system", "GB"}});
      }
    }
    j["tools"] = tools; j["tests"] = tests;
    json mats = json::array();
    for (auto& m : getv<json>(*n, "materials", json::array())) mats.push_back({{"name", getv<std::string>(m, "name", "")}, {"qty", getv<std::string>(m, "qty", "")}, {"lead", getv<int>(m, "lead", 0)}});
    j["materials"] = mats;
    return j;
  }

  // ---------- 应答：队长对“主动询问”点 是 / 否 / 异常 ----------
  json respond(const json& state, const std::string& code, const std::string& row, const std::string& item, const std::string& result, const std::string& note) const {
    json st = state; json ans = getv<json>(st, "answers", json::array()); std::string now = getv<std::string>(st, "now", "");
    std::string oldNote, oldRes; bool had = false;
    for (auto& a : ans) if (getv<std::string>(a, "code", "") == code && getv<std::string>(a, "row", "") == row && getv<std::string>(a, "item", "") == item) { oldNote = getv<std::string>(a, "note", ""); oldRes = getv<std::string>(a, "result", ""); had = true; a["result"] = result; a["note"] = note; a["at"] = now; }
    if (!had) ans.push_back({{"code", code}, {"row", row}, {"item", item}, {"result", result}, {"note", note}, {"at", now}});
    st["answers"] = ans;
    // 同步未闭环异常：同一条回答的旧异常（含自动占位句）先清掉，再按最新结果决定是否保留
    const std::string autoDefault = "工序 " + code + " 报异常（" + row + "）";
    const std::string nn = note.empty() ? autoDefault : note;
    json ex = getv<json>(st, "exceptions", json::array()), kept = json::array();
    for (auto& e : ex) {
      bool stale = false;
      if (getv<bool>(e, "open", false) && getv<std::string>(e, "code", "") == code) {
        std::string en = getv<std::string>(e, "note", "");
        if (en == autoDefault) stale = true;
        if (had && oldRes == "abn" && !oldNote.empty() && en == oldNote) stale = true;
      }
      if (!stale) kept.push_back(e);
    }
    ex = kept;
    std::string say;
    if (result == "abn") {
      bool has = false; for (auto& e : ex) if (getv<bool>(e, "open", false) && getv<std::string>(e, "note", "") == nn) has = true;
      if (!has) ex.push_back({{"code", code}, {"note", nn}, {"open", true}, {"at", now}});
      say = note.empty() ? "记下了：这一项报异常。它已经写进今天的未闭环异常，早会回顾和交接棒都会带上；处理完回来说一声，或交接时写明结果。"
                         : "记下了：异常已写入未闭环异常，交接棒会带上这条。";
    } else if (result == "ok") say = "好，这一项记成已确认。";
    else say = "记成还没确认，稍后再点。";
    st["exceptions"] = ex;
    json r; r["kind"] = "respond"; r["state"] = st; r["say"] = json::array({say});
    int open = 0; for (auto& e : ex) if (getv<bool>(e, "open", false)) open++;
    r["openExceptions"] = open; return r;
  }

  // ---------- 完成当前工序，推进到下一道 ----------
  json complete(const json& state, const std::string& code) const {
    json st = state; std::string c = code.empty() ? getv<std::string>(st, "current", "") : code; const json* n = node(c);
    json stt = getv<json>(st, "status", json::object()), ca = getv<json>(st, "completedAt", json::object());
    stt[c] = "done"; ca[c] = getv<std::string>(st, "now", ""); st["status"] = stt; st["completedAt"] = ca;
    std::string nextName, nextCode;
    if (n) { nextCode = getv<std::string>(*n, "nextCode", ""); if (!nextCode.empty()) { st["current"] = nextCode; if (getv<std::string>(stt, nextCode.c_str(), "todo") == "todo") stt[nextCode] = "doing"; st["status"] = stt; if (node(nextCode)) nextName = getv<std::string>(*node(nextCode), "name", ""); } else st["current"] = ""; }
    if (n) { activeNodes(json::object(), st); }
    json r; r["kind"] = "complete"; r["state"] = st; r["code"] = c;
    r["say"] = json::array({std::string("已把「") + (n ? getv<std::string>(*n, "name", c) : c) + "」记成完成" + (nextCode.empty() ? "，三十道工序都走完了。" : "；当前工序切到「" + nextName + "」，十字轴和接下来的格子已跟着换。")});
    return r;
  }

  json handover(const json& profile, const json& state) const {
    json j; j["kind"] = "handover"; json lines = json::array();
    const json& st = getv<json>(state, "status", json::object());
    for (auto& n : kb_["nodes"]) { std::string c = getv<std::string>(n, "code", ""), s = getv<std::string>(st, c.c_str(), "todo"); if (s == "doing") lines.push_back("进行中：" + getv<std::string>(n, "name", "")); }
    for (auto& e : getv<json>(state, "exceptions", json::array())) if (getv<bool>(e, "open", false)) lines.push_back("未闭环异常：" + getv<std::string>(e, "note", ""));
    auto tm = tomorrow(profile, state); for (auto& s : tm["say"]) { std::string t = s.get<std::string>(); if (!contains(t, "确认｜")) lines.push_back(t); }
    j["lines"] = lines; return j;
  }

 private:
  json kb_; std::map<std::string, int> idx_;
};

// ---------- 文本渲染 ----------
inline void renderLines(std::ostringstream& o, const json& lines, const std::string& indent) {
  if (!lines.is_array()) return; for (auto& l : lines) { std::string t = l.is_string() ? l.get<std::string>() : l.dump(); o << indent << (t.rfind("· ", 0) == 0 || t.rfind("□ ", 0) == 0 || t.rfind("！ ", 0) == 0 ? "" : "· ") << t << "\n"; }
}
inline std::string renderTo(std::ostringstream& o, const json& j);
inline std::string render(const json& j) {
  std::ostringstream o;
  return renderTo(o, j);
}
inline std::string renderTo(std::ostringstream& o, const json& j) {
  std::string kind = getv<std::string>(j, "kind", "");
  if (kind == "today") {
    o << "【今日卡 " << getv<std::string>(j, "date", "") << "】\n"; renderLines(o, j.at("say"), "");
    o << "\n时间节点：\n"; for (auto& s : j.at("schedule")) o << "  " << s["time"].get<std::string>() << "  " << s["name"].get<std::string>() << "  — " << s["detail"].get<std::string>() << "\n";
  } else if (kind == "cross") {
    o << "【十字轴 " << getv<std::string>(j, "date", "") << "】\n"; renderLines(o, j.at("say"), "");
    const json& x = j.at("x"); const json& y = j.at("y");
    std::map<std::string, int> xi; for (size_t i = 0; i < x.size(); ++i) xi[x[i]["key"].get<std::string>()] = (int)i;
    auto mark = [&](const std::string& row, int i) { for (auto& c : j.at("cells")) if (c["y"] == row && xi[c["x"].get<std::string>()] == i) return c["tier"] == 2 ? " ● " : " ◦ "; return " · "; };
    o << "\n横轴＝V1 施工时间轴（30 道工序，● 主要 ◦ 顺手 · 无）  纵轴＝今日时间\n      ";
    for (auto& p : x) o << (p["state"] == "current" ? "[" + p["short"].get<std::string>() + "]" : " " + p["short"].get<std::string>() + " ");
    o << "\n";
    auto dwidth = [](const std::string& t) { int w = 0; for (unsigned char c : t) if ((c & 0xC0) != 0x80) ++w; return (int)t.size() - w + w * 2 / 2 * 2 - w; };  // 每个字符按 1 个汉字位宽估算（ASCII 也占 1 位，保证不为负）
    auto padName = [&](const std::string& t) { std::string x = clipStr(t, 12); int w = 0; for (unsigned char c : x) if ((c & 0xC0) != 0x80) ++w; return x + std::string(w >= 8 ? 1 : (size_t)(8 - w) + 1, ' '); };
    for (auto& r : y) { o << "  " << r["t"].get<std::string>() << " " << padName(r["name"].get<std::string>());
      for (size_t i = 0; i < x.size(); ++i) o << mark(r["id"].get<std::string>(), (int)i); o << (r["id"] == j["now"]["y"] ? "  ← 现在" : "") << "\n"; }
    o << "\n格子详情（● 主要）：\n";
    for (auto& r : y) for (auto& c : j.at("cells")) if (c["y"] == r["id"] && c["tier"] == 2) { o << "  " << r["t"].get<std::string>() << " × " << x[xi[c["x"].get<std::string>()]]["short"].get<std::string>() << "  " << c["title"].get<std::string>() << "\n"; renderLines(o, c["lines"], "      "); }
  } else if (kind == "tomorrow") {
    o << "【明日准备】\n"; renderLines(o, j.at("say"), "");
  } else if (kind == "chain") {
    if (has(j, "error")) { o << j["error"].get<std::string>() << "\n"; return o.str(); }
    const json& n = j.at("node");
    o << "【链条 · " << n["name"].get<std::string>() << "】\n";
    if (has(j, "prev")) o << "  前一步：" << j.at("prev").get<std::string>() << " ｜ 这一步：" << n["name"].get<std::string>() << " ｜ 下一步：" << j.at("next").get<std::string>() << "\n";
    o << "  队长第一问：" << getv<std::string>(n, "focus", "") << "\n";
    o << "  前置条件：\n"; for (auto& p : n["preconditions"]) o << "    [" << (p["status"] == "ok" ? "满足" : (p["status"] == "blocked" ? "卡住" : (p["status"] == "caution" ? "留意" : "待确认"))) << "] " << p["text"].get<std::string>() << (p["reason"].get<std::string>().empty() ? "" : " — " + p["reason"].get<std::string>()) << "  → " << p["who"].get<std::string>() << "\n";
    o << "  指导书：" << j["guide"]["title"].get<std::string>() << "\n"; renderLines(o, j["guide"]["bullets"], "    "); if (!j["guide"]["crucial"].get<std::string>().empty()) o << "    " << j["guide"]["crucial"].get<std::string>() << "\n";
    o << "  怎么做：\n"; { int i = 1; for (auto& s : j.at("steps")) { o << "    " << i++ << ") " << s["name"].get<std::string>() << "：" << s["how"].get<std::string>() << "\n       调整：" << s["adjust"].get<std::string>() << "\n       核验：" << s["verify"]["std"].get<std::string>() << "（" << s["verify"]["inst"].get<std::string>() << "）\n"; } }
    o << "  怎么验（参考）：\n"; for (auto& a : j.at("acceptance")) { o << "    表｜" << a["table"].get<std::string>() << "\n"; for (auto& s : a["std"]) o << "      · " << s.get<std::string>() << "\n"; o << "      仪器：" << a["inst"].get<std::string>() << "\n"; }
    if (!getv<std::string>(j, "standardNote", "").empty()) o << "  " << j["standardNote"].get<std::string>() << "\n";
    for (auto& g : j.at("gbRefs")) o << "    参考｜" << g["std"].get<std::string>() << "：" << g["text"].get<std::string>() << "（来源可信度：" << (g["confidence"] == "verified" ? "已核对原文" : "二手转述，待核") << "）\n" << (getv<std::string>(g, "conflict", "").empty() ? "" : "    ⚠ " + getv<std::string>(g, "conflict", "") + "\n");
    if (!j["acceptanceNote"].get<std::string>().empty()) o << "    " << j["acceptanceNote"].get<std::string>() << "\n";
    o << "  常见异常：\n"; for (auto& i : j.at("issues")) o << "    · " << i["sign"].get<std::string>() << " → " << i["fix"].get<std::string>() << "\n";
    o << "  相关：\n"; o << "    人员："; { auto c = n["crew"]; for (size_t i = 0; i < c.size(); ++i) o << (i ? "；" : "") << c[i].get<std::string>(); o << "\n"; }
    o << "    机具："; { auto t = n["tools"]; for (size_t i = 0; i < t.size(); ++i) o << (i ? "；" : "") << t[i].get<std::string>(); o << "\n"; }
    o << "    物料："; { auto m = n["materials"]; for (size_t i = 0; i < m.size(); ++i) o << (i ? "；" : "") << m[i]["name"].get<std::string>() << " " << m[i]["qty"].get<std::string>(); o << "\n"; }
    o << "    风险：\n"; renderLines(o, n["risks"], "      ");
  } else if (kind == "ask") {
    o << "你问的是：" << getv<std::string>(j, "question", "") << "\n";
    if (getv<bool>(j, "outOfFrame", false)) { o << "→ 框架外：现有知识包里没有能直接回答的内容，已记入待补充清单。\n"; auto n = getv<std::vector<std::string>>(j, "nearest", {}); if (!n.empty()) { o << "  可能相关：" << join(n, "、") << "\n"; } return o.str(); }
    o << "你想知道：" << getv<std::string>(j, "intentName", getv<std::string>(j, "focus", "")) << "\n";
    if (j.contains("script")) { o << "\n" << render(j["script"]); return o.str(); }
    if (j.contains("handover")) { o << "\n" << render(j["handover"]); return o.str(); }
    if (j.contains("today")) { o << "\n" << render(j["today"]); return o.str(); }
    if (j.contains("tomorrow")) { o << "\n" << render(j["tomorrow"]); return o.str(); }
    o << "\n" << render(j["chain"]);
    if (j.contains("map")) { const json& m = j["map"]; o << "\n图谱落点：内圈 "; for (auto& i : m["inner"]) o << i.get<std::string>() << " "; o << "→ 外圈扇区 " << m["sec"].get<int>() << "（" << m["label"].get<std::string>() << "）\n"; }
    o << "（大脑：" << getv<std::string>(j, "brain", "") << "）\n";
  } else if (kind == "script") {
    o << "【早会宣导脚本】\n"; for (auto& p : j.at("parts")) { o << p["title"].get<std::string>() << "\n"; renderLines(o, p["lines"], "  "); }
  } else if (kind == "handover") {
    o << "【交接棒】\n"; renderLines(o, j.at("lines"), "");
  } else if (kind == "respond" || kind == "complete") {
    renderLines(o, j.at("say"), "");
  } else if (kind == "tune") {
    o << "【现场旋钮】\n";
    for (auto& it : j.at("items")) {
      o << it["label"].get<std::string>() << "：" << it["value"].dump() << (getv<std::string>(it, "unit", "").empty() ? "" : " " + getv<std::string>(it, "unit", "")) << "（" << it["example"].get<std::string>() << "）\n";
      for (auto& w : it["watch"]) { o << "    " << (w["tone"] == "warn" ? "！" : (w["tone"] == "note" ? "≠" : "·")) << " " << w["text"].get<std::string>() << "\n"; }
    }
  } else if (kind == "cards") {
    o << "【工具卡 / 检测卡 · " << getv<std::string>(j, "name", "") << "】\n";
    for (auto& t : j.at("tools")) o << "  工具卡 " << t["id"].get<int>() << "｜" << getv<std::string>(t, "zh", getv<std::string>(t, "name", "")) << " " << getv<std::string>(t, "name", "") << " — " << getv<std::string>(t, "note", "") << (getv<std::string>(t, "src", "") == "V1" ? "（V1 资产）" : "") << "\n";
    for (auto& t : j.at("tests")) { o << "  检测卡 " << t["id"].get<int>() << "｜" << t["table"].get<std::string>() << "（" << t["system"].get<std::string>() << " 口径）\n"; for (auto& s : t["items"]) o << "      · " << s.get<std::string>() << "\n"; if (!t["inst"].get<std::string>().empty()) o << "      仪器：" << t["inst"].get<std::string>() << "\n"; }
  } else if (kind == "effects") {
    o << "【项目底账】\n";
    for (auto& e : j.at("items")) o << "[" << e["tag"].get<std::string>() << "] " << e["label"].get<std::string>() << "：" << e["value"].get<std::string>() << "\n    " << e["impact"].get<std::string>() << "\n";
  }
  return o.str();
}
}  // namespace cc
