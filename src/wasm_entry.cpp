// wasm_entry.cpp — 队长副驾 v3 引擎的 WebAssembly 入口（M1 手机网页用）
// 编译：emcc -O2 -std=c++17 --no-entry src/wasm_entry.cpp -o captain.js -sMODULARIZE=1 -sEXPORTED_FUNCTIONS=cc_free,_malloc,_free -sEXPORTED_RUNTIME_METHODS=ccall,cwrap
#ifdef __EMSCRIPTEN__
#include "captain_engine.hpp"
#include <emscripten.h>
using namespace cc;
static Engine* g_engine = nullptr;
extern "C" {

EMSCRIPTEN_KEEPALIVE
int cc_init(const char* kb_json) {
  try { json kb = json::parse(kb_json); delete g_engine; g_engine = new Engine(std::move(kb)); return 0; } catch (...) { return 1; }
}
// cmd: {"op":"today|tomorrow|ask|chain|script|handover","profile":{...},"state":{...},"q":"...","code":"..."}
// 返回 malloc 的字符串；调用方用 cc_free 释放。出错返回 JSON {"error":"..."}。
EMSCRIPTEN_KEEPALIVE
const char* cc_run(const char* cmd_json) {
  std::string out;
  try {
    if (!g_engine) throw std::runtime_error("engine not initialised");
    json cmd = json::parse(cmd_json); std::string op = getv<std::string>(cmd, "op", "today");
    json profile = getv<json>(cmd, "profile", json::object()), state = getv<json>(cmd, "state", json::object());
    json r;
    if (op == "cross") r = g_engine->cross(profile, state);
    else if (op == "effects") r = g_engine->effects(profile, state);
    else if (op == "tune") r = g_engine->tune(profile, state);
    else if (op == "cards") r = g_engine->cards(profile, state, getv<std::string>(cmd, "code", ""));
    else if (op == "today") r = g_engine->todayCard(profile, state);
    else if (op == "tomorrow") r = g_engine->tomorrow(profile, state);
    else if (op == "script") r = g_engine->morningScript(profile, state);
    else if (op == "handover") r = g_engine->handover(profile, state);
    else if (op == "chain") r = g_engine->chain(profile, state, getv<std::string>(cmd, "code", ""));
    else if (op == "respond") r = g_engine->respond(state, getv<std::string>(cmd, "code", ""), getv<std::string>(cmd, "row", ""), getv<std::string>(cmd, "item", ""), getv<std::string>(cmd, "result", "ok"), getv<std::string>(cmd, "note", ""));
    else if (op == "complete") r = g_engine->complete(state, getv<std::string>(cmd, "code", ""));
    else if (op == "ask") { Brain* b = makeBrain(profile); r = g_engine->ask(profile, state, getv<std::string>(cmd, "q", ""), *b, getv<json>(cmd, "hint", json())); delete b; }
    else throw std::runtime_error("unknown op " + op);
    r["text"] = render(r); out = r.dump();
  } catch (const std::exception& ex) { out = json({{"error", ex.what()}}).dump(); }
  char* buf = (char*)malloc(out.size() + 1); memcpy(buf, out.c_str(), out.size() + 1); return buf;
}
EMSCRIPTEN_KEEPALIVE
void cc_free(char* p) { free(p); }
}
#endif
