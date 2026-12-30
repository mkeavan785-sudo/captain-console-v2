/* flow.js — 手机视口走完整流程、断言并截图（v3x+4：星野模块 / V1 30 工序双滑轴 / 旋钮 / V1 工具卡 / 先判断再展开） */
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const HTML = path.join(ROOT, 'out', '队长辅助系统-第二代.html');
const SHOTS = path.join(ROOT, 'shots');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function ok(name, cond, extra) { results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && m.text().indexOf('ERR_CONNECTION') < 0 && m.text().indexOf('Failed to load resource') < 0) errors.push('console: ' + m.text()); });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const url = 'file:///' + HTML.replace(/\\/g, '/');
  const shot = async name => { await page.screenshot({ path: path.join(SHOTS, name) }); };
  const clickSel = async s => { await page.$eval(s, el => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))); };
  const setRange = async (sel, v) => { await page.$eval(sel, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v); };
  const waitToastGone = async () => { await page.waitForFunction(() => !document.querySelector('#toast').classList.contains('on'), { timeout: 5000 }).catch(() => {}); await sleep(320); };
  const stageRect = async () => page.$eval('#xrStage', el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height * 0.47 }; });
  const drag = async (x0, y0, x1, y1, steps) => {
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (let k = 1; k <= steps; k++) { await page.mouse.move(x0 + (x1 - x0) * k / steps, y0 + (y1 - y0) * k / steps, { steps: 1 }); await sleep(18); }
    await page.mouse.up(); await sleep(430);
  };
  const cd = async () => page.$eval('#xrCapX', el => el.textContent);
  const cy = async () => page.$eval('#xrCapY', el => el.textContent);

  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#onboard.show', { timeout: 10000 });
  await sleep(350);
  await shot('01_onboard_1.png');
  ok('首次进入出现捏脸第 1 步', await page.$eval('#obStep', el => el.textContent.trim()) === '1 / 4');
  ok('项目命名「队长辅助系统-第二代」：页面标题与捏脸品牌一致，主题开关是日月简笔画（无文字）', (await page.title()) === '队长辅助系统-第二代' && /队长辅助系统-第二代/.test(await page.$eval('.ob-brand', el => el.textContent)) && await page.$eval('#obTheme', el => el.textContent.trim() === '' && el.querySelectorAll('svg').length === 2 && el.querySelectorAll('.th-sun svg,.th-moon svg').length === 2));

  await page.click('.ob-foot [data-ob="next"]');
  await page.waitForSelector('.ctys');
  await sleep(250);
  await page.click('.cty[data-v="AE"]');
  await sleep(300);
  const derive = await page.$eval('#deriveBox', el => el.textContent);
  ok('选阿联酋 → 一带出标准/语言/电压/时区', /EN/.test(derive) && /230V/.test(derive) && /阿拉伯/.test(derive) && /晚 4 小时/.test(derive), derive.slice(0, 80));
  await shot('02_onboard_2_AE.png');
  await page.evaluate(() => { const c = [...document.querySelectorAll('.cty')].find(x => x.dataset.v === 'CN'); c.click(); });
  await sleep(250);

  await page.click('.ob-j[data-judge="wind"]');
  await sleep(250);
  const wv = await page.$eval('#obv_wind', el => el.textContent.trim());
  ok('点“风很大”判断 → 风力滚轴跳到 6 级', /^6/.test(wv) && await page.$eval('input[data-obroll="wind"]', el => el.value) === '6', 'obv=' + wv);
  await clickSel('.ob-j[data-judge="normal"]');
  await sleep(150);
  await setRange('input[data-obroll="temp"]', 2);
  await sleep(200);
  const onJudge = await page.$$eval('.ob-j.on', els => els.map(e => e.dataset.judge));
  ok('气温滚轴拨到 2℃ → 判断自动切到“低温”', onJudge.length === 1 && onJudge[0] === 'cold', JSON.stringify(onJudge));
  await shot('02b_onboard_2_roll.png');
  await setRange('input[data-obroll="temp"]', 18);
  await setRange('input[data-obroll="rain"]', 1);
  await sleep(150);
  await page.click('.ob-foot [data-ob="next"]');
  await page.waitForSelector('#f_current');
  await sleep(260);
  ok('捏脸第 3 步先问清“现在（日期+时刻）”和“项目交付日”，可切跟随真实时间/固定', await page.$('#f_nowd') !== null && await page.$('#f_nowt') !== null && await page.$('#f_live') !== null && await page.$('#f_end') !== null && await page.$$eval('.ob-now label', e => e.map(x => x.textContent).join('')).then(t => /今天是/.test(t) && /现在几点/.test(t)) && /项目交付日/.test(await page.$eval('#obBody', el => el.textContent)));
  await clickSel('#f_live'); // 取消跟随真实时间，改成固定时刻做可复现测试
  await sleep(300);
  await setRange('#f_nowd', '2026-12-30');
  await setRange('#f_nowt', '09:40');
  await sleep(200);
  ok('固定此刻：现在是 2026-12-30 09:40，开关自动变为“固定时刻”', /固定时刻/.test(await page.$eval('.ob-live-note', el => el.textContent)) && await page.$eval('#f_live', el => el.checked === false));
  await shot('03_onboard_3.png');
  await page.click('.ob-foot [data-ob="next"]');
  await page.waitForSelector('.sum-grid');
  await sleep(300);
  ok('核对页底账默认折叠，只给判断入口', await page.$$eval('.ob-fold', e => e.length) >= 4 && await page.$$eval('#obBody .ob-fdet', e => e.length) === 0);
  await clickSel('.ob-fold[data-obfold="deliver"]');
  await sleep(250);
  const delTxt = await page.$eval('#obBody .ob-fdet', el => el.textContent);
  ok('底账新增“交付与工期”：距交付 N 天 + 工作日 / 剩余工序 / 日均节奏', /交付倒计时/.test(delTxt) && /距交付 \d+ 天/.test(delTxt) && /工作日/.test(delTxt) && /道工序/.test(delTxt), delTxt.slice(0, 64));
  await shot('04_onboard_4_deliver.png');
  await clickSel('.ob-fold[data-obfold="deliver"]');
  await sleep(220);
  await clickSel('.ob-fold[data-obfold="site"]');
  await sleep(250);
  const det = await page.$eval('#obBody .ob-fdet', el => el.textContent);
  ok('点开“天气与物料”才展开细则，且雨已被滚轴带入', /有雨/.test(det) && /天气/.test(det), det.slice(0, 50));
  await shot('04_onboard_4.png');
  await clickSel('.ob-foot [data-ob="finish"]');
  await page.waitForSelector('#xrStage');
  await page.waitForSelector('#tour.on', { timeout: 6000 });
  await sleep(700);
  const t1 = await page.$eval('#tourTip', el => el.textContent);
  const ring1 = await page.evaluate(() => { const a = document.querySelector('#nowStrip').getBoundingClientRect(), b = document.querySelector('#tourRing').getBoundingClientRect(); return { ok: b.left <= a.left + 2 && b.right >= a.right - 2 && b.top <= a.top + 2 && b.bottom >= a.bottom - 2, on: document.querySelector('#tour').classList.contains('on'), id: document.querySelector('.tour-lit') ? (document.querySelector('.tour-lit').id || '') : '' }; });
  ok('首次进入项目：不先甩大段说明，改为按使用顺序点亮按钮（第 1 步点亮「此刻先做」，气泡带 下一步 / 跳过）', ring1.on && ring1.ok && ring1.id === 'nowStrip' && /第 1 \/ 7 步/.test(t1) && /先看此刻/.test(t1) && /此刻先做/.test(t1) && await page.$('#tourTip [data-tour="next"]') !== null && await page.$('#tourTip [data-tour="skip"]') !== null, t1.slice(0, 44));
  await waitToastGone();
  await shot('05a_tour_1.png');
  const seenTour = ['nowStrip'];
  for (let k = 2; k <= 7; k++) {
    await clickSel('#tourTip [data-tour="next"]');
    await sleep(580);
    seenTour.push(await page.$eval('.tour-lit', el => el.id || el.dataset.neb || ''));
    if (k === 2) await shot('05a_tour_2.png');
    if (k === 4) await shot('05a_tour_4.png');
    if (k === 6) await shot('05a_tour_6.png');
  }
  ok('点亮顺序 = 理想使用顺序：此刻先做 → 十字轴 → 现场旋钮 → 工具卡 → 格卡 → 直接说 → 菜单', seenTour.join('>') === 'nowStrip>xrStage>knobs>tools>cellcard>askForm>btnNav', seenTour.join('>'));
  const lastBtnTxt = await page.$eval('#tourTip [data-tour="next"]', el => el.textContent);
  const tip7 = await page.$eval('#tourTip', el => el.textContent);
  await clickSel('#tourTip [data-tour="next"]');
  await sleep(420);
  ok('最后一步按钮是“开始用”；点完收起引导，本机只记一次（tourSeen=true）', /开始用/.test(lastBtnTxt) && /菜单/.test(tip7) && await page.$eval('#tour', el => !el.classList.contains('on')) && await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('cc3.v1')); return !!(s && s.mem && s.mem.tourSeen); }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(600);
  await waitToastGone();
  await shot('05_home.png');


  // 顶栏压缩 + 命名 + 无星云等术语
  ok('顶栏压缩：右侧只剩日月开关 + 菜单按钮，早会/交接/底账/怎么用/改项目都收进下拉菜单', await page.$$eval('.top-r > *', e => e.length) === 2 && await page.$eval('#btnTheme', el => el.textContent.trim() === '' && el.querySelectorAll('svg').length === 2) && await page.$eval('#btnScript', el => el.offsetParent === null) && await page.$$eval('#navPop .navitem', e => e.length) === 5);
  ok('整个界面不再出现“星云/星球/小星体/星空/队长副驾”等内部术语', await page.evaluate(() => !/星云|星球|小星体|星空|队长副驾/.test(document.body.innerText)) && /队长辅助系统-第二代/.test(await page.title()));
  await clickSel('#metaLine');
  await sleep(160);
  const metaOpen = await page.$eval('#metaLine', el => el.classList.contains('open'));
  await clickSel('#metaLine');
  await sleep(160);
  ok('项目摘要默认压成一行，点一下可展开全部（再点收起）', metaOpen && await page.$eval('#metaLine', el => !el.classList.contains('open')));

  // 星野 + 十字双滑轴（横轴 = V1 施工时间轴 30 道工序）
  ok('首页：项目名 + 星野舞台 + 十字双滑轴渲染', (await page.$eval('#projName', el => el.textContent)) === '湖州某立体库项目' && await page.$$eval('#xrStage', e => e.length) === 1 && await page.$$eval('#skyStars i', e => e.length) >= 30, 'skyStars=' + await page.$$eval('#skyStars i', e => e.length));
  const xiN = await page.$$eval('.xr-it.xi', e => e.length), xi0 = await page.$eval('.xr-it.xi[data-i="0"]', el => el.textContent), xi4 = await page.$eval('.xr-it.xi[data-i="4"] span', el => el.textContent);
  ok('横轴抄 V1 施工时间轴：30 道工序、5.14 提到第 5 位、当前 5.8 是第 10 道', xiN === 30 && /踏勘/.test(xi0) && /5\.1/.test(xi0) && xi4 === '5.14' && /工序 10\/30/.test(await cd()) && /5\.8 货架片吊装/.test(await cd()) && /固定 09:40 上午作业/.test(await page.$eval('#axSub', el => el.textContent)), await cd());
  ok('双滑轴：竖轴 8 个时刻跟随固定此刻 09:40 → 读数窗落在 07:25 上午作业（当前行高亮）', await page.$$eval('.xr-it.yi', e => e.length) === 8 && /07:25/.test(await cy()) && /上午作业/.test(await cy()) && await page.$$eval('.xr-it.yi.now', e => e.length) === 1 && await page.$$eval('.xr-it.yi.past', e => e.length) === 2 && /09:40/.test(await page.$eval('#axSub', el => el.textContent)), await cy());
  ok('顶部显示交付倒计时（距交付 N 天）', /距交付 \d+ 天/.test(await page.$eval('#metaLine', el => el.textContent)), await page.$eval('#metaLine', el => el.textContent));
  const nsTxt = await page.$eval('#nowStrip', el => el.textContent);
  ok('首页最上面先给「此刻先做」：09:40 上午作业 + 先问自己什么，不先堆模块', /此刻先做/.test(nsTxt) && /09:40/.test(nsTxt) && /上午作业/.test(nsTxt) && /先问/.test(nsTxt) && /看这条/.test(nsTxt), nsTxt.slice(0, 46));
  await clickSel('#nowStrip');
  await sleep(320);
  ok('点“此刻先做” → 格卡高亮并滚到眼前', await page.$eval('#cellcard', el => el.classList.contains('flash')));
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(550);
  await clickSel('#btnNav');
  await sleep(320);
  ok('点菜单按钮 → 展开 5 项工具菜单（折叠后不再和主屏抢位置）', await page.$eval('#navPop', el => el.classList.contains('open') && el.querySelectorAll('.navitem').length === 5) && await page.$eval('#btnNav', el => el.getAttribute('aria-expanded') === 'true') && await page.$eval('#navPop', el => /早会脚本/.test(el.textContent) && /交接棒/.test(el.textContent) && /项目底账/.test(el.textContent) && /怎么用/.test(el.textContent) && /改项目/.test(el.textContent)));
  await shot('05b_nav_menu.png');
  await clickSel('#btnHow');
  await sleep(350);
  ok('菜单里的“怎么用”可随时重看三步上手（含 带我看此刻 / 工具卡 / 直接说 / 重看引导），菜单自动收起', await page.$eval('#navPop', el => !el.classList.contains('open')) && /三步上手/.test(await page.$eval('#shTitle', el => el.textContent)) && await page.$('#sheet [data-act="howcell"]') !== null && await page.$('#sheet [data-act="howtools"]') !== null && await page.$('#sheet [data-act="howask"]') !== null && await page.$('#sheet [data-act="howtour"]') !== null);
  await clickSel('#sheet [data-act="howtour"]');
  await sleep(1000);
  ok('“看一遍按钮引导”可手动重放点亮引导（第 1 步、sheet 已收起）', await page.$eval('#tour', el => el.classList.contains('on')) && /第 1 \/ 7 步/.test(await page.$eval('#tourTip', el => el.textContent)) && await page.$eval('body', el => !el.classList.contains('sheet-open')));
  await shot('05c_tour_replay.png');
  // 照着点亮亲手点目标按钮 → 自动点亮下一步
  await clickSel('#nowStrip');
  await sleep(1100);
  ok('照着点亮亲手点目标按钮（此刻先做）→ 自动点亮下一步（第 2 / 7 步 · 十字轴）', /第 2 \/ 7 步/.test(await page.$eval('#tourTip', el => el.textContent)) && await page.$eval('.tour-lit', el => el.id === 'xrStage'));
  await shot('05c_tour_next.png');
  await clickSel('#tourTip [data-tour="skip"]');
  await sleep(380);
  ok('点“跳过引导”立即收起，不干扰后续操作', await page.$eval('#tour', el => !el.classList.contains('on')) && await page.$$eval('.tour-lit', e => e.length) === 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(360);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(350);
  ok('旋钮卡 6 个滚轴，示例与实际都在', await page.$$eval('.kn-tab', e => e.length) === 6 && await page.$eval('.kn-read', el => el.textContent).then(t => /实际/.test(t) && /示例/.test(t)));
  ok('四周 8 个模块：上 4（现场旋钮/导图/早会/底账）下 4（格卡/工具卡/检测卡/交接）', await page.$$eval('#nebulaLayer .nebula', e => e.length) === 8 && await page.$$eval('#nebulaLayer .nebula.top', e => e.length) === 4 && await page.$$eval('#nebulaLayer .nebula.bot', e => e.length) === 4, await page.$$eval('#nebulaLayer .nebula .nl', e => e.map(x => x.textContent).join('/')).then(t => /现场旋钮/.test(t) && /工具卡/.test(t) && /检测卡/.test(t)));

  // 横轴拖动：吊装(5.8) → 下一道 5.9 水平调整
  let r = await stageRect();
  await drag(r.cx, r.cy, r.cx - 86, r.cy + 6, 8);
  const capX1 = await cd();
  ok('横轴左拖一格 → 下一道工序（5.8 吊装 → 5.9 货架水平调整）', /5\.9/.test(await cd()) && /调整/.test(capX1) && await page.$eval('#xrNow', el => el.style.display !== 'none'), capX1);
  await shot('06_cross_drag_x.png');
  await clickSel('#xrNow');
  await sleep(450);
  ok('点“回到此刻” → 两条轴一起滑回当前格（5.8 吊装）', /吊装/.test(await cd()) && await page.$eval('#xrNow', el => el.style.display === 'none'));

  // 竖轴拖动：上拖两格（午后作业 → 17:00 明日准备）
  r = await stageRect();
  await drag(r.cx - 30, r.cy, r.cx - 30, r.cy - 122, 10);
  const capY1 = await cy();
  ok('竖轴上拖两格 → 把后面的时刻拨进来（上午作业 → 12:30 午后作业）', /12:30/.test(capY1) && /午后作业/.test(capY1), capY1);
  await shot('07_cross_drag_y.png');

  // 点项直达 + 箭头步进（V1 顺序前两道）
  await clickSel('.xr-it.xi[data-i="0"]');
  await sleep(420);
  ok('点横轴第 1 项 → 直接滑到 5.1 现场踏勘', /踏勘/.test(await cd()) && /5\.1/.test(await cd()), await cd());
  await clickSel('#axis3d [data-step="x+"]');
  await sleep(380);
  ok('点“›”步进 → 5.2 进场前准备', /进场前准备/.test(await cd()), await cd());
  await clickSel('#axis3d [data-step="y-"]');
  await sleep(380);
  ok('点“˄”步进 → 时刻回拨一档（午后作业 → 11:30 午休）', /11:30/.test(await cy()) && /午休/.test(await cy()), await cy());
  await clickSel('#xrNow');
  await sleep(450);

  // 格卡与应答
  ok('滑到哪一格，下方格卡就是哪一格', /货架片吊装/.test(await page.$eval('#cellcard .cc-title', el => el.textContent)), await page.$eval('#cellcard .cc-title', el => el.textContent));
  const gcQ = await page.$eval('#cellcard .gc-q', el => el.textContent), gcBody = await page.$eval('#cellcard .gc', el => el.textContent);
  ok('时段格卡是逻辑引导：先问自己 → 该干的事 → 知识截取（出自作业指导书）→ 核验口径，不是甩文本', /先问自己/.test(gcQ) && /第一片/.test(gcQ) && /该干的事/.test(gcBody) && /知识截取/.test(gcBody) && /截取自 5\.8/.test(gcBody) && /核验口径/.test(gcBody), gcQ.slice(0, 34));
  await page.$eval('#cellcard', el => el.scrollIntoView({ block: 'start' }));
  await sleep(350);
  await shot('08_cell.png');
  await page.$eval('#cellcard [data-act="chk"][data-i="0"][data-r="ok"]', el => el.click());
  await sleep(250);
  await page.$eval('#cellcard [data-act="chk"][data-i="1"][data-r="abn"]', el => el.click());
  await sleep(300);
  ok('检查清单：点“是”保留、“异常”变红并出备注框', await page.$$eval('#cellcard .chk.abn', e => e.length) === 1 && await page.$eval('#cellcard [data-act="chk"][data-i="0"][data-r="ok"]', el => el.classList.contains('on')));
  const st1 = await page.$eval('#xrCross', el => el.getAttribute('data-st'));
  ok('格卡记成异常 → 中心准星同步变红“!”', st1 === 'abn' && (await page.$eval('#xrGlyph', el => el.textContent)) === '!', 'st=' + st1);
  await page.type('#cellcard input[data-note]', '上午吊装比计划慢约 30 分钟');
  await page.click('#cellcard [data-act="note"]');
  await sleep(350);
  ok('异常进未闭环并出现在交接棒', await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('cc3.v1')); return s.state.exceptions.some(e => e.open && e.note.indexOf('30 分钟') >= 0); }));
  await waitToastGone();
  await shot('09_cell_abn.png');

  // 模块 1 级：状态与提醒（先回到星野顶部，方便看模块与面板）
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(350);
  const nbCell = await page.$eval('.nebula[data-neb="cell"]', el => el.className + '|' + (el.querySelector('.nb') ? el.querySelector('.nb').textContent : ''));
  const nbHand = await page.$eval('.nebula[data-neb="hand"]', el => el.className + '|' + (el.querySelector('.nb') ? el.querySelector('.nb').textContent : ''));
  ok('记异常后：格卡与交接变红、交接挂未闭环数', /red/.test(nbCell) && /!$/.test(nbCell) && /red/.test(nbHand) && /1$/.test(nbHand), nbCell + ' / ' + nbHand);
  const remTxt = await page.$eval('#skyRem', el => el.textContent);
  ok('提醒条只在有事时出现：先给一条「先处理」（本格异常），其余折叠', /先处理/.test(remTxt) && /本格有异常/.test(remTxt) && /还有 \d+ 条提醒/.test(remTxt) && await page.$$eval('#skyRem .sr-chip', e => e.length) === 0, remTxt.slice(0, 64));
  await clickSel('#skyRem .sr-toggle');
  await sleep(320);
  const remTxt2 = await page.$eval('#skyRem', el => el.textContent);
  ok('展开其余提醒 → 未闭环 / 待确认各自指向对应模块', await page.$$eval('#skyRem .sr-chip', e => e.length) >= 1 && /交接/.test(remTxt2), remTxt2.slice(0, 70));

  // 全屏知识视图：工具卡（V1 工具卡 + 配图）
  await clickSel('.nebula[data-neb="tools"]');
  await page.waitForSelector('#focus.open');
  await page.waitForSelector('#skyPanel.open');
  await sleep(350);
  ok('点模块 → 整屏切换到知识视图（十字轴主屏退到幕后，知识视图占满整屏）', await page.$eval('#focus', el => el.classList.contains('open') && Math.abs(el.getBoundingClientRect().width - window.innerWidth) < 2 && Math.abs(el.getBoundingClientRect().height - window.innerHeight) < 2) && await page.$eval('.fxhero h2', el => el.textContent) === '工具卡' && await page.$eval('body', el => el.classList.contains('fx-open')));
  const toolStars = await page.$$eval('#skyPanel .fxcard', e => e.length);
  const toolImgs = await page.$$eval('#skyPanel .fxcard .fxc-img img', e => e.length);
  ok('2 级：9 个 V1 工具节点，全部带工具卡配图', toolStars === 9 && toolImgs === 9 && /9 个节点/.test(await page.$eval('.fx-eyebrow', el => el.textContent)), 'cards=' + toolStars + ' imgs=' + toolImgs);
  const lv2Think = await page.$eval('#skyPanel .fxthink', el => el.textContent);
  ok('知识视图 2 级先给「我的思考」：你在哪一格 → 为什么是这 9 张 → 先看哪组', /我的思考/.test(lv2Think) && /你在十字轴看着/.test(lv2Think) && /引用了 9 张工具卡/.test(lv2Think) && /先看「吊装索具」/.test(lv2Think), lv2Think.slice(0, 72));
  await shot('10_nebula_tools.png');

  // 排列组合：组合（分组）→ 矩阵（平铺）→ 清单（列表）→ 组合
  const grpN = await page.$$eval('#skyPanel .fxgroup', e => e.length), chipN0 = await page.$$eval('#skyPanel .fxchips .fxcard', e => e.length);
  await clickSel('.fxlay button[data-layout="grid"]');
  await sleep(320);
  const gridN = await page.$$eval('#skyPanel .fxgrid .fxcard', e => e.length);
  await shot('10_1_layout_grid.png');
  await clickSel('.fxlay button[data-layout="list"]');
  await sleep(320);
  const listN = await page.$$eval('#skyPanel .fxlist .fxcard', e => e.length);
  await shot('10_2_layout_list.png');
  await clickSel('.fxlay button[data-layout="board"]');
  await sleep(320);
  ok('排列组合：组合（按 V1 分类分组）/ 矩阵（平铺）/ 清单（列表）三种排法整屏重排，9 个节点不丢', grpN >= 3 && chipN0 === 9 && gridN === 9 && listN === 9 && await page.$eval('#skyPanel .fxcontent', el => el.dataset.layout) === 'board' && await page.$eval('.fxlay button[data-layout="board"]', el => el.classList.contains('on')), 'groups=' + grpN);

  await clickSel('#skyPanel .fxcard[data-id="0"]');
  await sleep(460);
  const briefTxt = await page.$eval('#skyPanel .sd', el => el.textContent);
  const hasThumb = await page.$eval('#skyPanel .sd-thumb img', el => el.getAttribute('src').indexOf('data:image/jpeg;base64,') === 0 && el.naturalWidth >= 100 && el.getBoundingClientRect().height > 60);
  const detThink = await page.$eval('#skyPanel .fxthink', el => el.textContent);
  ok('3 级先亮「我的思考」+「先看重点 3 条」，完整规格默认收起（不一次倒完）', /我的思考/.test(detThink) && /你点开的是「工具卡」第 01 \/ 9 项/.test(detThink) && /先抓三件事/.test(detThink) && /先看重点/.test(briefTxt) && await page.$$eval('#skyPanel .kp-list li', e => e.length) === 3 && /做什么用：/.test(briefTxt) && /用前最要紧：/.test(briefTxt) && /一个关键规格：/.test(briefTxt) && hasThumb && !(await page.$eval('#skyPanel .sd-full', el => el.classList.contains('open'))) && await page.$eval('#skyPanel .kp-toggle', el => el.getBoundingClientRect().height >= 30), briefTxt.slice(0, 58));
  await shot('10b_tool_brief.png');
  await clickSel('#skyPanel [data-sky="full"]');
  await sleep(380);
  const sdTxt = await page.$eval('#skyPanel .sd', el => el.textContent);
  const hasImg = await page.$eval('#skyPanel .sd-visual img', el => el.getAttribute('src').indexOf('data:image/jpeg;base64,') === 0 && el.naturalWidth >= 100 && el.getBoundingClientRect().height > 80);
  ok('点“展开完整内容” → 完整中英用途 / 提醒 / 规格表 + 大图都在（V1 资产完整）', await page.$eval('#skyPanel .sd-full', el => el.classList.contains('open')) && /使用前提醒/.test(sdTxt) && /规格与参数/.test(sdTxt) && /EN 1492/.test(sdTxt) && /V1 工具卡 #07/.test(sdTxt) && hasImg && /V1 工具卡配图/.test(sdTxt), sdTxt.slice(0, 46));
  await shot('10b_tool_detail.png');
  await clickSel('.fxlay button[data-layout="grid"]');
  await sleep(320);
  const cols = await page.$eval('#skyPanel .sd-sections', el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  ok('3 级切到矩阵 → 段落排成两列拼贴（整屏重排，不是换皮）', cols === 2 && await page.$eval('#skyPanel .fxdetail', el => el.dataset.layout) === 'grid', 'cols=' + cols);
  await shot('10_3_detail_grid.png');
  await clickSel('.fxlay button[data-layout="list"]');
  await sleep(320);
  const secBg = await page.$eval('#skyPanel .sd-sec', el => getComputedStyle(el).backgroundColor);
  ok('3 级切到清单 → 段落改成单列横线清单（去卡片化）', await page.$eval('#skyPanel .fxdetail', el => el.dataset.layout) === 'list' && (secBg === 'rgba(0, 0, 0, 0)' || secBg === 'transparent'), secBg);
  await clickSel('.fxlay button[data-layout="board"]');
  await sleep(320);
  // 点空白处返回上一级：3 级详情点空白 → 回 2 级节点列表
  await clickSel('#skyPanel .fxdetail');
  await sleep(400);
  ok('3 级详情点空白处 → 返回上一级（回到 2 级节点列表，工具卡 9 个还在）', await page.$$eval('#skyPanel .fxcard', e => e.length) === 9 && await page.$$eval('#skyPanel .fxdetail', e => e.length) === 0 && /工具卡/.test(await page.$eval('.fxhero h2', el => el.textContent)));
  await shot('10_3_blank_up.png');
  await clickSel('#skyPanel .fxcard[data-id="0"]');
  await sleep(380);
  ok('返回后还能再点开节点进 3 级（层级没乱）', await page.$$eval('#skyPanel .fxdetail', e => e.length) === 1);
  await clickSel('#skyPanel [data-sky="back"]');
  await sleep(320);
  ok('“← 回到工具卡” → 回到 2 级节点', await page.$$eval('#skyPanel .fxcard', e => e.length) === 9 && await page.$eval('#skyPanel .fxcontent', el => el.dataset.layout) === 'board');
  await clickSel('#skyPanel .fxneb[data-openneb="tests"]');
  await sleep(360);
  ok('知识视图侧栏可直接切模块（工具卡 → 检测卡），不用退回主屏', /检测卡/.test(await page.$eval('.fxhero h2', el => el.textContent)), await page.$eval('.fxhero h2', el => el.textContent));
  await clickSel('#skyPanel [data-sky="close"]');
  await sleep(350);
  ok('“← 十字轴”关闭整屏知识视图 → 回到十字轴主屏', await page.$eval('#skyPanel', el => !el.classList.contains('open')) && await page.$eval('#focus', el => !el.classList.contains('open')) && await page.$eval('body', el => !el.classList.contains('fx-open')));
  // 2 级点空白 → 直接回主界面（连续点空白：3 级 → 2 级 → 主界面）
  await clickSel('.nebula[data-neb="tools"]');
  await page.waitForSelector('#focus.open');
  await sleep(340);
  await clickSel('#skyPanel');
  await sleep(400);
  ok('2 级点空白处 → 直接回十字轴主界面（连续点空白最多回主界面）', await page.$eval('#skyPanel', el => !el.classList.contains('open')) && await page.$eval('#focus', el => !el.classList.contains('open')) && await page.$eval('body', el => !el.classList.contains('fx-open')));
  await shot('10_4_blank_home.png');

  // 导图：路径 + V1 七图 10 大分支
  await clickSel('.nebula[data-neb="mind"]');
  await page.waitForSelector('#focus.open');
  await sleep(340);
  const mindStars = await page.$$eval('#skyPanel .fxcard', e => e.length);
  ok('点“导图” → 2 级：当前工序导图路径 + V1 导图 10 大分支', mindStars >= 12 && /导图/.test(await page.$eval('.fxhero h2', el => el.textContent)), 'cards=' + mindStars);
  await shot('10c_nebula_mind.png');
  await clickSel('#skyPanel .fxcard[data-id="0"]');
  await sleep(340);
  const mindTxt = await page.$eval('#skyPanel .sd', el => el.textContent);
  ok('点导图路径节点 → 3 级看完整路径与同一节点下的工序', /完整路径/.test(mindTxt) && /一线主管辅助系统/.test(mindTxt) && /货架水平调整|货架片吊装/.test(mindTxt), mindTxt.slice(0, 50));
  await clickSel('#skyPanel [data-sky="back"]');
  await sleep(300);
  await clickSel('#skyPanel .fxcard[data-id="6"]'); // 某一支 V1 导图分支
  await sleep(340);
  const brTxt = await page.$eval('#skyPanel .sd', el => el.textContent);
  ok('点 V1 导图分支节点 → 3 级展开该分支的子节点（V1 思维导图资产）', /分支内容（V1 导图资产）/.test(brTxt) && brTxt.length > 80, brTxt.slice(0, 50));
  await shot('10d_mind_detail.png');
  await clickSel('#skyPanel [data-sky="close"]');
  await sleep(300);

  // 格卡：2 级检查项 → 3 级直接记账
  await clickSel('.nebula[data-neb="cell"]');
  await page.waitForSelector('#focus.open');
  await sleep(340);
  const cellStars = await page.$$eval('#skyPanel .fxcard', e => e.length);
  ok('点“格卡” → 2 级展开本格 2 个检查项节点', cellStars === 2 && /格卡/.test(await page.$eval('.fxhero h2', el => el.textContent)));
  await clickSel('#skyPanel .fxcard[data-id="0"]');
  await sleep(320);
  const sdCheck = await page.$eval('#skyPanel .sd', el => el.textContent);
  ok('点检查项节点 → 3 级可直接选 是 / 否 / 异常（与格卡同一本账）', /是 · 已确认/.test(sdCheck) && /异常 · 记未闭环/.test(sdCheck) && await page.$('#skyPanel [data-act="resp"][data-r="ok"]') !== null);
  await shot('10e_cell_detail.png');
  await clickSel('#skyPanel [data-act="resp"][data-r="no"]');
  await sleep(400);
  ok('在节点详情里点“否” → 记录同步（本项转待确认，模块徽标更新）', await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('cc3.v1')); return s.state.answers.some(a => a.result === 'no'); }) && /还没确认|待确认/.test(await page.$eval('#skyPanel .sd-sub', el => el.textContent)));
  await clickSel('#skyPanel [data-sky="close"]');
  await sleep(300);

  // 现场旋钮：2 级 6 星 → 3 级留意项 → 去拨
  await clickSel('.nebula[data-neb="knob"]');
  await page.waitForSelector('#focus.open');
  await sleep(340);
  ok('点“现场旋钮” → 2 级 6 个旋钮节点', await page.$$eval('#skyPanel .fxcard', e => e.length) === 6 && /现场旋钮/.test(await page.$eval('.fxhero h2', el => el.textContent)));
  await clickSel('#skyPanel .fxcard[data-id="0"]');
  await sleep(320);
  ok('点旋钮节点 → 3 级看该旋钮的留意项', /调到这个数后要考虑的/.test(await page.$eval('#skyPanel .sd', el => el.textContent)));
  await clickSel('#skyPanel [data-act="goknob"]');
  await sleep(520);
  ok('点“去现场旋钮拨这个值” → 关整屏视图、滚到现场旋钮并高亮', await page.$eval('#skyPanel', el => !el.classList.contains('open')) && await page.$eval('#focus', el => !el.classList.contains('open')) && await page.$eval('#knobs', el => el.classList.contains('flash')));

  // 工具卡 / 检测卡抽屉
  const deckBtns = await page.$$eval('#cellcard [data-act="deck"]', els => els.map(e => e.textContent.trim()));
  ok('格卡下方带工具卡 / 检测卡入口', deckBtns.length >= 2, deckBtns.join(' | '));
  await clickSel('#cellcard [data-act="deck"][data-kind="tools"]');
  await page.waitForSelector('#sheet .fcard');
  await sleep(300);
  const toolN = await page.$$eval('#sheet .fcard', e => e.length);
  await clickSel('#sheet .fcard');
  await sleep(500);
  const backTxt = await page.$eval('#sheet .fcard .fcard-b', el => el.textContent);
  ok('工具卡抽屉：9 张 V1 卡（扁平吊装带…带配图缩略图），可翻面看提醒与规格', toolN === 9 && await page.$eval('#sheet .fcard', el => el.classList.contains('flip')) && /用前提醒/.test(backTxt) && /扁平吊装带/.test(await page.$eval('#sheet .fcard .fcard-f', el => el.textContent)) && await page.$$eval('#sheet .fcard .fc-img img', e => e.length) === 9);
  await shot('11_tool_deck.png');
  await clickSel('#sheet .deck-tabs [data-kind="tests"]');
  await sleep(350);
  const testN = await page.$$eval('#sheet .fcard', e => e.length);
  ok('检测卡列出该工序验收表', testN >= 1 && /检测卡/.test(await page.$eval('#sheet .fcard .fc-no', el => el.textContent)), 'n=' + testN);
  await clickSel('#sheet .fcard');
  await sleep(450);
  await shot('11b_test_deck.png');
  await page.click('#shClose');
  await sleep(350);

  // 现场旋钮
  await setRange('#knRange', 6);
  await sleep(300);
  const kn6 = await page.$eval('#knWatch', el => el.textContent);
  ok('风力从示例滚到实际 6 级 → 出现新的留意项（JGJ 276-2012）', /JGJ 276-2012/.test(kn6) && await page.$('.kn-read .ex.diff') !== null && /1 项/.test(await page.$eval('#knSub', el => el.textContent)), kn6.slice(0, 40));
  ok('旋钮改动同步到顶部风级与现场旋钮徽标', /风 6 级/.test(await page.$eval('#metaLine', el => el.textContent)) && (await page.$eval('.nebula[data-neb="knob"]', el => el.className)).indexOf('amber') >= 0);
  await waitToastGone();
  await shot('12_knob_wind6.png');
  await clickSel('.kn-tab[data-kn="temp"]');
  await sleep(200);
  await setRange('#knRange', 2);
  await sleep(300);
  ok('气温滚到 2℃ → 提示低温对化锚/灌浆的影响', /低温/.test(await page.$eval('#knWatch', el => el.textContent)));
  await shot('12b_knob_temp2.png');
  await clickSel('[data-knobreset]');
  await sleep(300);
  ok('“回到示例”把当前旋钮拨回示例值（其它已改旋钮保留）', await page.$$eval('.kn-tab.diff', e => e.length) === 1, 'diff=' + await page.$$eval('.kn-tab.diff', e => e.map(x => x.textContent.trim()).join(',')));

  // 底账（从折叠菜单进入）
  await clickSel('#btnNav');
  await sleep(280);
  await clickSel('#btnBook');
  await page.waitForSelector('#sheet .eff');
  await sleep(200);
  ok('菜单里点“项目底账” → 打开底账，菜单自动收起', await page.$eval('#navPop', el => !el.classList.contains('open')));
  await sleep(300);
  ok('底账含项目底账 + 交付倒计时 + 大脑设置 + 时间控制', /项目底账/.test(await page.$eval('#sheet', el => el.textContent)) && /交付倒计时/.test(await page.$eval('#sheet', el => el.textContent)) && /固定此刻/.test(await page.$eval('#sheet', el => el.textContent)) && await page.$eval('#sheet', el => /离线规则/.test(el.textContent) && /联网大模型/.test(el.textContent)));
  await shot('13_book.png');
  await clickSel('#sheet [data-act="livetoggle"]');
  await sleep(400);
  const liveNow2 = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('cc3.v1')); const d = new Date(); const p = n => String(n).padStart(2, '0'); return { now: s.state.now, live: s.mem.live, expectDate: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), expectH: d.getHours() }; });
  ok('底账点“恢复跟随真实时间” → MEM.live=true，state.now 的日期与小时立刻对齐设备时钟', liveNow2.live === true && liveNow2.now.slice(0, 10) === liveNow2.expectDate && +liveNow2.now.slice(11, 13) === liveNow2.expectH, liveNow2.now);
  await clickSel('#sheet [data-act="livetoggle"]'); // 切回固定时刻，继续后续可复现断言
  await sleep(350);
  await clickSel('#sheet [data-act="brainmode"][data-v="api"]');
  await page.waitForSelector('#b_ep');
  await sleep(250);
  ok('切到联网大模型 → 出现接口地址 / 模型 / 密钥', await page.$('#b_md') !== null && await page.$('#b_key') !== null);
  await shot('13b_book_api.png');
  await clickSel('#sheet [data-act="brainmode"][data-v="rule"]');
  await sleep(250);
  await page.click('#shClose');
  await sleep(350);
  await waitToastGone();

  // 提问：直接说 → 自动分析、自动跳转、自动排列（不再多点一次；不对可“换个情况再看”）
  await page.type('#q', '垫片怎么调');
  await page.click('#btnAsk');
  await page.waitForSelector('#cards .ans-card', { timeout: 8000 });
  await sleep(1700);
  const initCards = await page.$$eval('#cards .ans-card .ac-t', els => els.map(e => e.textContent));
  ok('直接说“垫片怎么调” → 不再停在判断选择，直接展开「怎么调」：只排 3 张相关卡，不先铺全文', initCards.length === 3 && initCards.some(t => /怎么调/.test(t)) && !initCards.some(t => /原文/.test(t)) && await page.$eval('#decide', el => el.style.display === 'none') && await page.$eval('#btnRepick', el => el.style.display !== 'none'), initCards.join(' | '));
  const thinkTxt = await page.$eval('#thinkBox', el => el.textContent);
  ok('先亮出「我的思考」：听懂 → 定位 5.9 → 直接展开 3 张相关卡 → 落点（说明为什么不再让你点选）', /我的思考/.test(thinkTxt) && /听懂你在问/.test(thinkTxt) && /5\.9 货架水平调整/.test(thinkTxt) && /直接展开 3 张相关卡/.test(thinkTxt) && /落点/.test(thinkTxt) && /不再让你点选/.test(thinkTxt) && /换个情况再看/.test(thinkTxt), thinkTxt.slice(0, 76));
  const relTxt = await page.$$eval('#relWrap .relchip', els => els.map(e => e.textContent));
  ok('自动排出「我判断对你有用」排列条：卡内锚点 + 工具卡/检测卡直达 + 十字轴这一列', /我判断对你有用/.test(await page.$eval('#relWrap', el => el.textContent)) && relTxt.length >= 4 && relTxt.some(t => /怎么调/.test(t)) && relTxt.some(t => /工具卡/.test(t)) && relTxt.some(t => /检测卡/.test(t)) && relTxt.some(t => /十字轴这一列/.test(t)), relTxt.join(' / '));
  ok('排列顺序：落点 → 有用清单 → 思维导图 → 我的思考 → 详细卡片（先看思考再看正文）', await page.evaluate(() => { const r = document.querySelector('#relWrap'), m = document.querySelector('#mindWrap'), t = document.querySelector('#thinkWrap'), c = document.querySelector('#cards'); const before = (x, y) => !!(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING); return before(r, m) && before(m, t) && before(t, c); }));
  ok('十字轴同步自动跳转：滑到 5.9 货架水平调整（读数窗显示调整）', /调整/.test(await cd()) && /5\.9/.test(await cd()), await cd());
  await waitToastGone();
  await shot('14_ask_direct.png');
  await shot('15_ask_adjust.png');
  // 点“工具卡 N 张”→ 直接跳到整屏 3 级详细内容
  const toolIdx = relTxt.findIndex(t => /工具卡/.test(t));
  await clickSel('#relWrap .relchip[data-rel="' + toolIdx + '"]');
  await page.waitForSelector('#focus.open');
  await sleep(520);
  ok('点排列条里的“工具卡” → 自动跳进整屏 3 级详细内容（V1 工具卡配图/规格），不用回首页再找', await page.$eval('#focus', el => el.classList.contains('open')) && await page.$eval('#skyPanel .sd-title', el => el.textContent.length > 1) && await page.$$eval('#skyPanel .fxdetail', els => els.length) === 1 && /工具卡/.test(await page.$eval('#skyPanel', el => el.textContent)));
  await shot('15b_ask_tool_jump.png');
  await clickSel('#skyPanel [data-sky="close"]');
  await sleep(420);
  // 点卡内锚点 → 滚到对应卡片并高亮
  const pitIdx = relTxt.findIndex(t => /坑/.test(t));
  await clickSel('#relWrap .relchip[data-rel="' + pitIdx + '"]');
  await sleep(460);
  ok('点排列条里的“常踩的坑” → 页面内自动滚到那张卡并高亮', await page.$eval('#cards .ans-card[data-tag="issues"]', el => el.classList.contains('flash')));
  // 换个情况再看 → 回到判断选择
  await clickSel('#btnRepick');
  await sleep(420);
  ok('“换个情况再看”回到判断选择，卡片与排列条先收起', await page.$eval('#decide', el => el.style.display !== 'none') && await page.$eval('#cards', el => el.classList.contains('cards-off')) && await page.$eval('#relWrap', el => el.classList.contains('cards-off')) && await page.$$eval('.dec-tile', e => e.length) >= 3 && /哪种情况/.test(await page.$eval('.dec-h', el => el.textContent)));
  await shot('14b_ask_repick.png');
  const allIdx = await page.$$eval('.dec-tile', els => els.length - 1);
  await clickSel('.dec-tile[data-i="' + allIdx + '"]');
  await page.waitForSelector('#cards .ans-card');
  await sleep(1300);
  const allCards = await page.$$eval('#cards .ans-card .ac-t', els => els.map(e => e.textContent));
  ok('手动点“全部展开” → 六张卡齐全（链条/原文/步骤/验收/坑/人机料）', allCards.length === 6 && allCards.some(t => /原文/.test(t)) && allCards.some(t => /怎么验/.test(t)) && allCards.some(t => /坑/.test(t)), allCards.join(' | '));
  await waitToastGone();
  await shot('16_ask_all.png');
  // 回答页点空白处 → 回到主界面
  await clickSel('#askpage');
  await sleep(440);
  ok('回答页点空白处 → 返回十字轴主界面', await page.$eval('#askpage', el => !el.classList.contains('open')) && await page.$eval('#sky', el => el.offsetHeight > 0));

  // 风险意图
  await page.type('#q', '吊装要注意什么');
  await page.click('#btnAsk');
  await page.waitForSelector('#cards .ans-card', { timeout: 8000 });
  await sleep(1300);
  ok('问“吊装要注意什么” → 直接判断为安全风险并展开风险卡（不再多点一次）', /先看安全与风险/.test(await page.$eval('#cards .ans-card .ac-t', el => el.textContent)) && await page.$eval('#btnRepick', el => el.style.display !== 'none') && /归到“安全风险”/.test(await page.$eval('#thinkBox', el => el.textContent)));
  await waitToastGone();
  await shot('17_ask_risk.png');
  await page.click('#askClose');
  await sleep(350);

  // 早会脚本：先直接给全稿，不对再按段选
  await page.type('#q', '早会要说什么');
  await page.click('#btnAsk');
  await page.waitForSelector('#cards .script', { timeout: 8000 });
  await sleep(1200);
  ok('问“早会要说什么” → 直接把六段全稿排出来（先讲今日任务、天气与安全）', await page.$$eval('#cards .script h4', e => e.length) === 6 && /直接排出 6 段/.test(await page.$eval('#thinkBox', el => el.textContent)));
  await clickSel('#btnRepick');
  await sleep(380);
  const sTiles = await page.$$eval('.dec-tile .dt-t', els => els.map(e => e.textContent));
  await clickSel('.dec-tile[data-i="2"]');
  await page.waitForSelector('#cards .script');
  await sleep(900);
  ok('点“换个情况再看”仍可按段选：“只讲天气与安全”只展开这一段', sTiles.length === 4 && await page.$$eval('#cards .script h4', e => e.length) === 1 && /天气与安全/.test(await page.$eval('#cards .script h4', el => el.textContent)), sTiles.join(' / '));
  await waitToastGone();
  await shot('18_ask_script.png');
  await page.click('#askClose');
  await sleep(350);

  // 框架外 + 模块提醒联动
  await page.type('#q', '海外签证怎么办');
  await page.click('#btnAsk');
  await page.waitForSelector('#decide .dec-tile', { timeout: 8000 });
  await sleep(300);
  ok('框架外问题不瞎编：只给相近问法，记入待补清单', await page.$$eval('.dec-tile.ghost', e => e.length) >= 1 && await page.$$eval('#cards .ans-card', e => e.length) === 0);
  await shot('19_ask_oof.png');
  await page.click('#askClose');
  await sleep(350);
  ok('框架外后：底账亮紫并挂上待补数（模块实时更新）', /violet/.test(await page.$eval('.nebula[data-neb="book"]', el => el.className)) && (await page.$eval('.nebula[data-neb="book"] .nb', el => el.textContent)) === '1');
  await clickSel('#skyRem .sr-chip.violet');
  await page.waitForSelector('#focus.open');
  await sleep(340);
  const bookTxt = await page.$eval('#skyPanel', el => el.textContent);
  ok('点提醒条 → 整屏展开“底账” 2 级，按“项目底账 / 待补清单”分组，待补条目在场', /底账/.test(await page.$eval('.fxhero h2', el => el.textContent)) && /待补：海外签证怎么办/.test(bookTxt) && /项目底账|待补/.test(bookTxt) && await page.$$eval('#skyPanel .fxgroup', e => e.length) >= 2);
  await shot('19b_nebula_book.png');
  await clickSel('#skyPanel [data-sky="close"]');
  await sleep(300);

  // 持久化 & 小屏 & 桌面
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#xrStage', { timeout: 8000 });
  await sleep(650);
  ok('刷新后仍在首页、数据本机保存、待补角标与模块保留', await page.$eval('#onboard', el => !el.classList.contains('show')) && await page.$eval('#btnBook', el => el.classList.contains('hasdot')) && await page.$$eval('.kn-tab.diff', e => e.length) === 1 && /violet/.test(await page.$eval('.nebula[data-neb="book"]', el => el.className)));
  ok('刷新再进入：点亮引导不再重播（仅项目首次）', await page.$eval('#tour', el => !el.classList.contains('on')) && await page.$eval('#onboard', el => !el.classList.contains('show')));

  // 白天模式：点线面 / 黑白灰，不是单纯换色
  await page.evaluate(() => window.scrollTo(0, 0));
  await clickSel('#btnTheme');
  await sleep(500);
  ok('白天模式切换：body.day + 点阵/几何面/细环/斜线背景，太空星野隐藏', await page.$eval('body', el => el.classList.contains('day')) && await page.$eval('.dayspace', el => getComputedStyle(el).display !== 'none') && await page.$eval('.space', el => getComputedStyle(el).display === 'none') && await page.$$eval('.dayspace .dp', e => e.length) === 3 && await page.$$eval('.dayspace .dring', e => e.length) === 2 && await page.$$eval('.dayspace .dline', e => e.length) === 2);
  ok('白天模式：暖纸底 + 橙红/浅蓝点缀；模块是黑点 + 墨环 + 浅蓝外环 + 橙红短线', await page.evaluate(() => { const q = s => document.querySelector(s), n = q('.nebula[data-neb="tools"] .ncore .b1'), l = q('.nebula[data-neb="tools"] .ncore .b3'), o = q('.nebula[data-neb="tools"] .ncore .b2'), st = q('#xrStage'), ns = getComputedStyle(n), ls = getComputedStyle(l), os = getComputedStyle(o), ss = getComputedStyle(st); return ns.filter === 'none' && parseFloat(ns.borderTopWidth) >= 1 && parseFloat(ls.height) >= 1 && parseFloat(ls.height) <= 2 && ls.borderRadius === '0px' && /255, 255, 255/.test(ss.backgroundImage + ss.backgroundColor) && ls.backgroundColor === 'rgb(255, 90, 54)' && os.borderTopColor === 'rgb(199, 222, 255)' && getComputedStyle(q('.nowstrip')).borderLeftColor === 'rgb(255, 90, 54)' && /214, 231, 255|234, 243, 255/.test(getComputedStyle(q('.dayspace .dp1')).backgroundImage); }));
  const titleFull = await page.evaluate(() => { const sp = document.querySelector('#projName'); return sp.scrollWidth <= sp.clientWidth + 1 && sp.textContent === '湖州某立体库项目'; });
  ok('白天顶栏同样压缩：项目名完整 + 日月简笔画开关（无文字）+ 菜单按钮', titleFull && await page.$$eval('.top-r > *', e => e.length) === 2 && await page.$eval('#btnTheme', el => el.textContent.trim() === '' && el.getAttribute('aria-label') === '切换到夜间模式' && el.querySelectorAll('.th-sun svg,.th-moon svg').length === 2));
  await waitToastGone();
  await shot('22_day_home.png');
  // 白天模式重播一次点亮引导，验证配色与点线面不冲突
  await clickSel('#btnNav');
  await sleep(320);
  await clickSel('#btnHow');
  await sleep(420);
  await clickSel('#sheet [data-act="howtour"]');
  await sleep(1100);
  await shot('22b_day_tour_1.png');
  await clickSel('#tourTip [data-tour="next"]');
  await sleep(760);
  await shot('22c_day_tour_2.png');
  ok('白天模式点亮引导：橙红取景框 + 白卡墨字气泡（不是把夜间配色硬套）', await page.evaluate(() => getComputedStyle(document.querySelector('#tourRing')).borderTopColor === 'rgb(255, 90, 54)' && getComputedStyle(document.querySelector('#tourTip')).backgroundColor === 'rgb(255, 255, 255)' && getComputedStyle(document.querySelector('#tourTip .tt-t')).color === 'rgb(29, 29, 31)'));
  await clickSel('#tourTip [data-tour="skip"]');
  await sleep(420);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(360);
  await clickSel('.nebula[data-neb="tools"]');
  await page.waitForSelector('#focus.open');
  await sleep(400);
  await shot('23_day_focus.png');
  const dayBg = await page.$eval('#focus', el => getComputedStyle(el).backgroundImage + getComputedStyle(el).backgroundColor);
  ok('白天知识视图：暖纸底 + 白卡片 + 浅蓝当前格卡，墨色文字不再死黑', await page.$eval('body', el => el.classList.contains('day')) && /255, 255, 255|251, 250, 248|244, 242, 238/.test(dayBg) && await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.fxcard')); return /255, 255, 255/.test(c.backgroundColor) && getComputedStyle(document.querySelector('.fxcard .fxc-t')).color === 'rgb(35, 37, 42)' && /234, 245, 255|220, 234, 255|238, 245, 255/.test(getComputedStyle(document.querySelector('.fxside-card.fxnow')).backgroundImage); }));
  await clickSel('#skyPanel .fxcard[data-id="0"]');
  await sleep(450);
  await shot('24_day_detail.png');
  ok('白天 3 级详情先看重点：橙红边重点卡 + 墨色字 + 缩略图与思考面板，完整资料默认收起', await page.$eval('#skyPanel .sd-thumb img', el => el.naturalWidth >= 100) && await page.evaluate(() => /255, 255, 255/.test(getComputedStyle(document.querySelector('#skyPanel .kp')).backgroundImage) && getComputedStyle(document.querySelector('#skyPanel .kp-list li')).color === 'rgb(35, 37, 42)' && getComputedStyle(document.querySelector('#skyPanel .kp')).borderLeftColor === 'rgb(255, 90, 54)') && !(await page.$eval('#skyPanel .sd-full', el => el.classList.contains('open'))) && /我的思考/.test(await page.$eval('#skyPanel .fxthink', el => el.textContent)));
  await clickSel('#skyPanel [data-sky="full"]');
  await sleep(380);
  await shot('24b_day_detail_full.png');
  ok('白天展开完整内容：浅蓝/浅橙分节卡片 + 墨色正文 + 大图', await page.$eval('#skyPanel .sd-full', el => el.classList.contains('open')) && await page.$eval('#skyPanel .sd-visual img', el => el.naturalWidth >= 100) && await page.evaluate(() => { const u = getComputedStyle(document.querySelector('#skyPanel .sd-full .sd-sec.sd-use')), w = getComputedStyle(document.querySelector('#skyPanel .sd-full .sd-sec.sd-warn')); return u.backgroundColor === 'rgb(248, 251, 255)' && w.backgroundColor === 'rgb(255, 248, 245)' && /35, 37, 42/.test(getComputedStyle(document.querySelector('#skyPanel .sd-full .sd-sec p')).color); }));
  await clickSel('#skyPanel [data-sky="close"]');
  await sleep(350);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#xrStage', { timeout: 8000 });
  await sleep(600);
  ok('白天模式刷新后保留（本机记忆 theme=day，开关仍指向“切换到夜间模式”）', await page.$eval('body', el => el.classList.contains('day')) && await page.$eval('#btnTheme', el => el.getAttribute('aria-label')) === '切换到夜间模式');
  await clickSel('#btnTheme');
  await sleep(450);
  ok('切回夜间模式：深色星野恢复，白天几何层隐藏，日月开关指向“切换到白天模式”', await page.$eval('body', el => !el.classList.contains('day')) && await page.$eval('.space', el => getComputedStyle(el).display !== 'none') && await page.$eval('.dayspace', el => getComputedStyle(el).display === 'none') && await page.$eval('#btnTheme', el => el.getAttribute('aria-label')) === '切换到白天模式');

  await waitToastGone();
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(520);
  const ovf = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
  ok('360 宽小屏无横向溢出', ovf <= 0, 'overflow=' + ovf);
  await shot('20_small360.png');
  await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 });
  await sleep(520);
  await shot('21_desktop.png');
  ok('桌面宽屏居中显示', await page.evaluate(() => { const r = document.querySelector('.app').getBoundingClientRect(); return r.width <= 482 && r.left > 200; }));
  await clickSel('#btnTheme');
  await sleep(520);
  await waitToastGone();
  await shot('25_day_desktop.png');
  ok('桌面白天模式：整屏几何背景 + 居中单色界面', await page.$eval('body', el => el.classList.contains('day')) && await page.evaluate(() => { const r = document.querySelector('.app').getBoundingClientRect(); return r.width <= 482 && r.left > 200; }));

  await browser.close();
  const fails = results.filter(r => r.indexOf('FAIL') === 0);
  console.log('\n===== SUMMARY =====');
  results.forEach(r => console.log(r));
  console.log('ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
  console.log('FAILS: ' + fails.length);
  process.exit(fails.length || errors.length ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
