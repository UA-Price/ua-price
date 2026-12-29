/* 查價之境 — 網站主程式 */
(() => {
  "use strict";

  /* ======================= 基本設定 ======================= */
  const SHOPS = {
    yuyu: { name: "遊々亭", short: "遊々亭" },
    hs: { name: "Hobby Station", short: "ホビステ" },
    dora: { name: "ドラゴンスター", short: "ドラスタ" },
    meru: { name: "メルカード", short: "メルカード" },
    kpp: { name: "卡拍拍", short: "卡拍拍", twd: true }, // 台灣的玩家交易平台，價格是台幣
  };
  const SHOP_BASE = {
    yuyu: "https://yuyu-tei.jp",
    hs: "https://www.hobbystation-single.jp",
    dora: "https://dorasuta.jp",
    meru: "https://www.merucarduniari.jp",
    kpp: "https://trade.kapaipai.tw",
  };
  const IMPORT_SHOPS = ["yuyu", "hs", "dora", "meru", "kpp"];
  const JPY_SHOPS = Object.keys(SHOPS).filter((s) => !SHOPS[s].twd); // 用日幣比價的店
  const DATA_KEYS = [...IMPORT_SHOPS, "colors", "detail"]; // 匯入資料的種類：各家價格 + 官方卡表的卡片顏色 + 官方卡片效果
  const SOURCE_NAME = (k) => (k === "colors" ? "官方卡表（卡片資料）" : k === "detail" ? "官方卡片效果" : k === "up" ? "UPTCG（蓋到 Hobby Station）" : SHOPS[k].name);
  const ENERGY_CHIPS = [0, 1, 2, 3, 4, 5, 6, 7]; // 7 代表 7 以上
  const AP_CHIPS = [1, 2, 3];
  const COLOR_LIST = [
    { key: "赤", label: "紅", hex: "#ff4d5e" },
    { key: "青", label: "藍", hex: "#3f8cff" },
    { key: "黄", label: "黃", hex: "#ffd23f" },
    { key: "緑", label: "綠", hex: "#3ed07a" },
    { key: "紫", label: "紫", hex: "#a86bff" },
  ];
  const COLOR_INFO = Object.fromEntries(COLOR_LIST.map((c) => [c.key, c]));
  const SHOP_ORIGINS = {
    "https://yuyu-tei.jp": "yuyu",
    "https://www.hobbystation-single.jp": "hs",
    "https://dorasuta.jp": "dora",
    "https://www.merucarduniari.jp": "meru",
    "https://trade.kapaipai.tw": "kpp",
    "https://uptcg.app": "up", // UPTCG：價格直接蓋到 Hobby Station（Hobby Station 被擋時的替代來源）
    "https://www.unionarena-tcg.com": "colors",
  };
  const OLD_DAYS = 14;          // 匯入超過 14 天的價格標示為「舊」
  const PAGE_SIZE = 50;
  const DECK_SIZE = 50;
  const MAX_COPIES = Infinity; // 卡組改成買賣清單用：張數沒有上限
  const LS = { decks: "ua.decks", current: "ua.current", imports: "ua.imports", gh: "ua.gh", mode: "ua.totalMode", admin: "ua.admin", help: "ua.helpSeen" };
  const TOTAL_MODES = [["low", "全部取最低"], ["high", "全部取最高"], ["shop", "各店分開算"]];

  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
    return n;
  };
  /* ---------- 日幣價格換算台幣（看的人自己切換） ---------- */
  const RATE_URL = "https://open.er-api.com/v6/latest/JPY"; // 免費匯率，每天更新一次，要標示來源
  const RATE_FALLBACK = 0.21;
  let showTwd = false, rate = { r: RATE_FALLBACK, t: 0, ok: false };
  try {
    showTwd = localStorage.getItem("ua.currency") === "twd";
    const saved = JSON.parse(localStorage.getItem("ua.rate") || "null");
    if (saved && saved.r > 0) rate = { ...saved, ok: true };
  } catch (e) {}
  const yenRaw = (n) => "¥" + Math.round(n).toLocaleString("ja-JP");
  // 有開換算時，日幣價格都顯示成「≈NT$」（≈ 表示是換算的，不是店家標價）
  const yen = (n) => (showTwd ? "≈NT$" + Math.round(n * rate.r).toLocaleString("zh-TW") : yenRaw(n));
  const ntd = (n) => "NT$" + Math.round(n).toLocaleString("zh-TW");
  const money = (shop, n) => (SHOPS[shop] && SHOPS[shop].twd ? ntd(n) : yen(n)); // 卡拍拍顯示台幣
  const imgUrl = (c) => (c.set && c.id && !c.noimg ? `https://card.yuyu-tei.jp/ua/100_140/${c.set}/${c.id}.jpg` : "");
  /* ---------- 卡圖：全部用官方卡表 ----------
     官方的平行卡依序編成 _p1、_p2…，跟星星數不一定一致（例如 ★、★★★ 兩種平行卡會是 _p1、_p2），
     所以先看「同一張卡總共有哪幾種星數」，用排第幾個來對應；對不到時再往下找，最後才用遊々亭的小圖。 */
  const OFFICIAL_IMG = "https://www.unionarena-tcg.com/jp/images/cardlist/card/";
  const NUM_RE = /^[A-Z0-9]+\/[A-Z0-9]+-(?:\d+|P)-(AP)?\d+$/;
  let VARIANTS = new Map(); // 卡號 → 這張卡有哪些星數（由小到大）
  function officialList(c) {
    if (!NUM_RE.test(c.num)) return [];
    const file = OFFICIAL_IMG + c.num.replace("/", "_");
    const stars = VARIANTS.get(c.num) || [c.stars || 0];
    const rank = Math.max(0, stars.indexOf(c.stars || 0));
    const order = [rank];
    for (let k = Math.min(Math.max(c.stars || 0, rank), 6); k >= 0; k--) if (!order.includes(k)) order.push(k);
    return order.slice(0, 4).map((k) => file + (k ? `_p${k}` : "") + ".png");
  }
  // 列表用的小圖：透過免費縮圖服務縮小（官網原圖每張約 200KB，手機會很吃流量）
  const thumbOf = (url, w) => `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=${w}&output=webp&q=82`;
  let proxyBroken = false; // 縮圖服務掛掉時改直接用官網原圖
  function imgCandidates(c, size) {
    const off = officialList(c);
    const list = [];
    // 大圖（size 0）也先走縮圖服務的 800px 版本：官網現在常常擋掉直接從別的網站讀圖
    if (!proxyBroken) off.forEach((u) => list.push({ src: thumbOf(u, size || 800), proxied: true, orig: u }));
    off.forEach((u) => list.push({ src: u }));
    const y = imgUrl(c);
    if (y) list.push({ src: y });
    return list;
  }
  // 依序嘗試，直到有一張載入成功
  function setImgChain(img, list, onFail) {
    let i = 0;
    const failed = new Set();
    const tryNext = () => {
      while (i < list.length && proxyBroken && list[i].proxied) i++;
      if (i >= list.length) return onFail();
      img.src = list[i].src;
    };
    img.addEventListener("error", () => { if (list[i] && list[i].proxied) failed.add(list[i].orig); i++; tryNext(); });
    img.addEventListener("load", () => {
      const cur = list[i];
      if (cur && !cur.proxied && failed.has(cur.src)) proxyBroken = true; // 原圖可以、縮圖不行 → 縮圖服務有問題
    });
    tryNext();
  }
  const yuyuUrl = (c) => `https://yuyu-tei.jp/sell/ua/card/${c.set}/${c.id}`;
  const starsOf = (s) => (String(s || "").match(/[★☆]/g) || []).length;
  const baseOf = (num) => String(num).split("/").pop();
  const titleOf = (num) => baseOf(num).split("-")[0];
  const isAP = (num) => /-AP\d+$/i.test(baseOf(num));
  const keyOf = (num, stars) => `${num}|${stars}`;

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); return true; }
      catch (e) { toast("瀏覽器儲存空間已滿，請先清除部分匯入資料"); return false; }
    },
  };

  // 匯入的價格資料量大，存在 IndexedDB（容量比 localStorage 大很多）
  const idb = {
    db: null,
    open() {
      return this.db || (this.db = new Promise((res, rej) => {
        const r = indexedDB.open("ua-price", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      }));
    },
    async get(k) {
      try {
        const db = await this.open();
        return await new Promise((res) => {
          const q = db.transaction("kv").objectStore("kv").get(k);
          q.onsuccess = () => res(q.result);
          q.onerror = () => res(undefined);
        });
      } catch (e) { return undefined; }
    },
    async set(k, v) {
      try {
        const db = await this.open();
        return await new Promise((res) => {
          const tx = db.transaction("kv", "readwrite");
          tx.objectStore("kv").put(v, k);
          tx.oncomplete = () => res(true);
          tx.onerror = () => res(false);
        });
      } catch (e) { return false; }
    },
  };
  // 每家分開存（imp:yuyu、imp:hs、imp:dora、imp:meru），同時匯入時才不會互相蓋掉
  async function readLocalImports() {
    const v = {};
    for (const shop of DATA_KEYS) {
      const x = await idb.get("imp:" + shop);
      if (x && x.items) v[shop] = x;
    }
    return v;
  }
  async function loadLocalImports() {
    let v = await readLocalImports();
    const legacy = await idb.get("imports"); // 前一版整包存在一起
    if (legacy && typeof legacy === "object") {
      v = mergeImportSets(v, legacy);
      for (const shop of DATA_KEYS) if (v[shop]) await idb.set("imp:" + shop, v[shop]);
      await idb.set("imports", null);
    }
    const old = store.get(LS.imports, null); // 舊版存在 localStorage，搬過來
    if (old) {
      v = mergeImportSets(v || {}, old);
      for (const shop of DATA_KEYS) if (v[shop]) await idb.set("imp:" + shop, v[shop]);
      try { localStorage.removeItem(LS.imports); } catch (e) {}
    }
    imports = v || {};
  }
  // 通知同一台電腦上其他開著的網站分頁：匯入資料變了
  const channel = "BroadcastChannel" in window ? new BroadcastChannel("ua-price") : null;
  async function saveImports(only) {
    const shops = only ? [only] : DATA_KEYS;
    let ok = true;
    for (const shop of shops) ok = (await idb.set("imp:" + shop, imports[shop] || null)) && ok;
    if (!ok) toast("價格資料儲存失敗");
    else if (channel) channel.postMessage({ type: "imports-changed", shops, cleared: shops.filter((x) => !imports[x]) });
    return ok;
  }

  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms);
  }

  function ask(title, value = "") {
    return new Promise((resolve) => {
      const d = $("#dialog"), inp = $("#dialogInput");
      $("#dialogTitle").textContent = title;
      inp.value = value;
      d.hidden = false;
      setTimeout(() => inp.focus(), 30);
      const done = (v) => { d.hidden = true; ok.onclick = cancel.onclick = null; resolve(v); };
      const ok = $("#dialogOk"), cancel = $("#dialogCancel");
      ok.onclick = () => done(inp.value.trim());
      cancel.onclick = () => done(null);
    });
  }
  function confirmBox(title) {
    return new Promise((resolve) => {
      const d = $("#dialog"), inp = $("#dialogInput");
      $("#dialogTitle").textContent = title;
      inp.style.display = "none";
      d.hidden = false;
      const ok = $("#dialogOk"), cancel = $("#dialogCancel");
      const done = (v) => { d.hidden = true; inp.style.display = ""; ok.onclick = cancel.onclick = null; resolve(v); };
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
    });
  }

  /* ======================= 資料 ======================= */
  let DATA = { updated: null, sets: {}, cards: [] };
  let HS_LINKS = {}; // Hobby Station 商品頁網址備份：卡片 key → 網址路徑
  let CARDS = [];          // 合併後的卡片
  let BYKEY = new Map();
  let imports = {};                           // 這台裝置自己匯入的（啟動時從 IndexedDB 載入）
  let remoteImports = {};                     // GitHub 上共用的（data/imports.json）

  // 合併兩份匯入資料：每筆以時間較新的為準；replaceShop 指定的店直接用 b 的
  function mergeImportSets(a, b, replaceShop) {
    const out = {};
    for (const shop of DATA_KEYS) {
      if (replaceShop === shop) { if (b[shop]) out[shop] = b[shop]; continue; }
      const x = (a && a[shop]) || null, y = (b && b[shop]) || null;
      if (!x && !y) continue;
      const ti = shop === "colors" ? 1 : shop === "detail" ? 6 : 4; // 每筆資料記錄時間的位置
      const items = { ...((x && x.items) || {}) };
      for (const [k, it] of Object.entries((y && y.items) || {})) {
        if (!items[k] || (it[ti] || 0) >= (items[k][ti] || 0)) items[k] = it;
      }
      out[shop] = { items, t: Math.max((x && x.t) || 0, (y && y.t) || 0) };
      const sets = { ...((x && x.sets) || {}), ...((y && y.sets) || {}) };
      if (Object.keys(sets).length) out[shop].sets = sets;
      const titles = { ...((x && x.titles) || {}), ...((y && y.titles) || {}) }; // 官方卡表已抓完的作品
      if (Object.keys(titles).length) out[shop].titles = titles;
      const bp = { ...((x && x.bp) || {}), ...((y && y.bp) || {}) }; // 卡拍拍附帶的 BP
      if (Object.keys(bp).length) out[shop].bp = bp;
    }
    return out;
  }
  const effImports = () => mergeImportSets(remoteImports, imports);

  // 發生能源：「[黄黄]」「[青][黄]」→ { 黄: 2 } 這樣的數量
  function parseGen(t) {
    if (!t || t === "-") return null;
    const g = {};
    for (const ch of String(t)) if ("赤青黄緑紫".includes(ch)) g[ch] = (g[ch] || 0) + 1;
    const m = String(t).match(/虹|全色/g);
    if (m) g.虹 = m.length;
    return Object.keys(g).length ? g : null;
  }
  function offerFrom(item, shop) {
    // item: [價格, 庫存, 網址路徑, 卡名, 時間, (遊々亭) 稀有度, 系列代碼, 商品編號]
    let url = item[2] || "";
    if (url && !/^https?:/.test(url)) url = SHOP_BASE[shop] + url;
    if (!url && shop === "yuyu" && item[6] && item[7]) url = `https://yuyu-tei.jp/sell/ua/card/${item[6]}/${item[7]}`;
    if (shop === "kpp") return { shop, p: item[0], s: item[1], url, t: item[4] || 0, rarK: item[5] || "", avg: item[6] || 0 };
    // 這筆是從 UPTCG 抓來蓋上的：連結仍然指向 Hobby Station（沒有商品頁就用 Hobby Station 搜尋）
    if (shop === "hs" && item[5] === "up") return { shop, p: item[0], s: item[1], url: /^https:\/\/uptcg\.app/.test(url) ? "" : url, t: item[4] || 0, via: "UPTCG" };
    return { shop, p: item[0], s: item[1], url, t: item[4] || 0 };
  }
  // 卡拍拍的卡片頁網址（從卡號和稀有度組出來，不另外存）
  const kppUrl = (num, rar) => {
    const [pack, card] = String(num).split("/");
    const q = new URLSearchParams({ cardkey: card, rare: rar, pack, packcard: card });
    return "https://trade.kapaipai.tw/cardredirect/uajp?" + q.toString();
  };
  let TITLE_NAMES = {}; // 作品代碼 → 作品名（系列選單用）
  const allSets = () => ({ ...(DATA.sets || {}), ...((effImports().yuyu || {}).sets || {}) });

  function buildCards() {
    BYKEY = new Map();
    CARDS = [];
    for (const r of DATA.cards || []) {
      const [num, rar, name, price, stock, set, id] = r;
      const stars = starsOf(rar);
      const k = keyOf(num, stars);
      const offer = { shop: "yuyu", p: price, s: stock, url: set && id ? `https://yuyu-tei.jp/sell/ua/card/${set}/${id}` : "", t: 0 };
      let c = BYKEY.get(k);
      if (c) {
        // 同一卡號同版本出現兩次：保留有庫存且較便宜的
        const cur = c.offers.yuyu;
        const better = (offer.s !== 0 && cur.s === 0) || ((offer.s !== 0) === (cur.s !== 0) && offer.p < cur.p);
        if (better) { c.offers.yuyu = offer; c.set = set; c.id = id; }
        continue;
      }
      c = { k, num, base: baseOf(num), title: titleOf(num), rar, stars, name, set, id, offers: { yuyu: offer } };
      BYKEY.set(k, c);
      CARDS.push(c);
    }
    const eff = effImports();
    let byBaseStar = new Map();
    for (const shop of IMPORT_SHOPS) {
      if (shop === "kpp") { // 其他店都整理完，才建「卡號後半段＋星數」的索引
        byBaseStar = new Map();
        for (const c of CARDS) { const bk = c.base + "|" + (c.stars || 0); (byBaseStar.get(bk) || byBaseStar.set(bk, []).get(bk)).push(c); }
      }
      const items = (eff[shop] && eff[shop].items) || {};
      for (const [k, item] of Object.entries(items)) {
        let c = BYKEY.get(k);
        if (shop === "yuyu") {
          // 遊々亭匯入的資料帶有稀有度、卡圖，當作卡片清單的主要來源
          const [num, st] = k.split("|");
          if (!c) {
            c = { k, num, base: baseOf(num), title: titleOf(num), rar: item[5] || "", stars: +st || 0, name: item[3] || num, set: item[6] || "", id: item[7] || "", noimg: !!item[8], offers: {} };
            BYKEY.set(k, c);
            CARDS.push(c);
          } else {
            if (item[5]) c.rar = item[5];
            if (item[3]) c.name = item[3];
            if (item[6] && item[7]) { c.set = item[6]; c.id = item[7]; c.noimg = !!item[8]; }
          }
          const prev = c.offers.yuyu;
          if (!prev || (item[4] || 0) >= (prev.t || 0)) c.offers.yuyu = offerFrom(item, "yuyu");
          continue;
        }
        if (shop === "kpp") {
          // 卡拍拍只補價格、不新增卡片；卡號對不上時，用「卡號後半段＋星數」找唯一的那張
          if (!c) {
            const [num, st] = k.split("|");
            const same = byBaseStar.get(baseOf(num) + "|" + st) || [];
            if (same.length === 1) c = same[0];
          }
          if (!c) continue;
          const o = offerFrom(item, "kpp");
          o.url = kppUrl(k.split("|")[0], o.rarK);
          if (!c.offers.kpp || o.p < c.offers.kpp.p) c.offers.kpp = o;
          continue;
        }
        if (!c) {
          const [num, st] = k.split("|");
          const stars = +st;
          c = {
            k, num, base: baseOf(num), title: titleOf(num), rar: stars ? "★".repeat(stars) : "",
            stars, name: item[3] || num, set: "", id: "", offers: {},
          };
          BYKEY.set(k, c);
          CARDS.push(c);
        }
        // メルカード 還沒開賣的卡會標 ¥9,999,999：當作沒有價格
        if (!(item[0] >= 9999999)) c.offers[shop] = offerFrom(item, shop);
        if (shop === "hs" && c.offers.hs && !c.offers.hs.url && HS_LINKS[k]) c.offers.hs.url = SHOP_BASE.hs + HS_LINKS[k];
      }
    }
    // 店家還沒上架、但官方卡表已經有的新卡：先用官方資料建立（沒有價格）
    const dtAll = (eff.detail && eff.detail.items) || {};
    const haveNum = new Set(CARDS.map((c) => c.num));
    for (const [num, dt] of Object.entries(dtAll)) {
      if (!dt[9] || haveNum.has(num)) continue;
      const k = keyOf(num, 0);
      const c = { k, num, base: baseOf(num), title: titleOf(num), rar: dt[10] || "", stars: 0, name: dt[9], set: "", id: "", noimg: false, offers: {}, official: true };
      BYKEY.set(k, c);
      CARDS.push(c);
    }
    // 系列選單用官方的「作品」分類（同作品的 Vol.1、Vol.2、PR、AP 卡都在一起）
    // 作品名：官方卡片效果存的作品名 → 遊々亭的系列名（去掉 Vol.N 等字）→ 作品代碼
    const ySets = (eff.yuyu && eff.yuyu.sets) || {};
    const fromYuyu = {};
    for (const c of CARDS) if (c.set && ySets[c.set] && c.set !== "other" && !fromYuyu[c.title]) fromYuyu[c.title] = ySets[c.set].replace(/^(NEW CARD SELECTION|プレシャスブースターパック|アドバンスドデッキ|スタートデッキ)\s*/, "").replace(/\s*Vol\.\d+$/, "");
    const fromDetail = {};
    for (const [num, dt] of Object.entries(dtAll)) if (dt[11] && !fromDetail[titleOf(num)]) fromDetail[titleOf(num)] = dt[11];
    TITLE_NAMES = {};
    const cnt = {};
    for (const c of CARDS) cnt[c.title] = (cnt[c.title] || 0) + 1;
    // 不知道作品名、卡又很少的（多半是店家卡號打錯）不放進選單，「全部系列」裡還是看得到
    // 資料裡還沒有作品名的新作品，先手動補上（官方資料或遊々亭有名稱時以它們為準）
    const KNOWN_TITLES = { UPD: "ウマ娘 プリティーダービー" };
    for (const c of CARDS) if (c.title && c.title !== "UAPR" && !TITLE_NAMES[c.title] && (fromDetail[c.title] || fromYuyu[c.title] || KNOWN_TITLES[c.title] || cnt[c.title] >= 10)) TITLE_NAMES[c.title] = fromDetail[c.title] || fromYuyu[c.title] || KNOWN_TITLES[c.title] || c.title;
    VARIANTS = new Map();
    const colorItems = (eff.colors && eff.colors.items) || {};
    const bpMap = (eff.kpp && eff.kpp.bp) || {};
    const dtItems = (eff.detail && eff.detail.items) || {};
    for (const c of CARDS) {
      c.bp = Number.isInteger(bpMap[c.base]) ? bpMap[c.base] : null; // BP（卡拍拍資料）
      const dt = dtItems[c.num];
      if (dt) { // 官方卡片效果
        c.type = dt[0];
        const b = parseInt(dt[1], 10);
        if (Number.isInteger(b)) c.bp = b;
        c.traits = dt[2] && dt[2] !== "-" ? dt[2] : "";
        c.gen = parseGen(dt[3]);
        c.genText = dt[3] && dt[3] !== "-" ? dt[3] : "";
        c.effect = dt[4] && dt[4] !== "-" ? dt[4] : "";
        c.trigger = dt[5] && dt[5] !== "-" ? dt[5] : "";
      } else { c.type = ""; c.traits = ""; c.gen = null; c.genText = ""; c.effect = ""; c.trigger = ""; }
      const ci = colorItems[c.num];
      c.color = ci && COLOR_INFO[ci[0]] ? ci[0] : "";
      c.energy = ci && Number.isInteger(ci[2]) ? ci[2] : null; // 必要エナジー
      c.ap = ci && Number.isInteger(ci[3]) ? ci[3] : null;     // 消費 AP
      // 官方卡表（顏色・費用）沒有這張卡時，用官方卡片效果裡的必要エナジー、消費 AP 補上（例如舊作品出續作）
      if (!ci && dt && dt[7]) {
        const nm = String(dt[7]).match(/(赤|青|黄|緑|紫)\s*(\d+|[-－ー])?/);
        if (nm && COLOR_INFO[nm[1]]) {
          c.color = nm[1];
          c.energy = nm[2] && /\d/.test(nm[2]) ? +nm[2] : 0;
        }
        const a = parseInt(dt[8], 10);
        if (Number.isInteger(a)) c.ap = a;
      }
      c.search = (c.name + " " + c.num + " " + c.rar).toLowerCase();
      c.best = bestOffer(c);
      const v = VARIANTS.get(c.num) || [];
      if (!v.includes(c.stars || 0)) v.push(c.stars || 0);
      VARIANTS.set(c.num, v);
    }
    for (const v of VARIANTS.values()) v.sort((a, b) => a - b);
  }

  // 最貴的店（有庫存的優先；全部售完時才看售完的價格）
  function worstOffer(c) {
    const all = Object.values(c.offers).filter((o) => o && o.p > 0 && !SHOPS[o.shop].twd);
    if (!all.length) return null;
    const inStock = all.filter((o) => o.s !== 0);
    const pool = inStock.length ? inStock : all;
    return pool.reduce((a, b) => (b.p > a.p ? b : a));
  }
  function bestOffer(c) {
    const all = Object.values(c.offers).filter((o) => o && o.p > 0 && !SHOPS[o.shop].twd);
    if (!all.length) return null;
    const inStock = all.filter((o) => o.s !== 0);
    const pool = inStock.length ? inStock : all;
    return pool.reduce((a, b) => (b.p < a.p ? b : a));
  }

  const numCmp = (a, b) => {
    const pa = a.base.split("-"), pb = b.base.split("-");
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || "", y = pb[i] || "";
      if (x === y) continue;
      const nx = parseInt(x.replace(/\D/g, ""), 10), ny = parseInt(y.replace(/\D/g, ""), 10);
      if (/^AP/.test(x) !== /^AP/.test(y)) return /^AP/.test(x) ? 1 : -1;
      if (!isNaN(nx) && !isNaN(ny) && nx !== ny) return nx - ny;
      return x < y ? -1 : 1;
    }
    return a.stars - b.stars || (a.num < b.num ? -1 : a.num > b.num ? 1 : 0);
  };

  /* ======================= 卡組 ======================= */
  let totalMode = store.get(LS.mode, "low");
  if (!TOTAL_MODES.some(([m]) => m === totalMode)) totalMode = "low";
  let decks = store.get(LS.decks, []);
  let currentId = store.get(LS.current, null);
  if (!decks.length) decks = [newDeck("我的卡組")];
  if (!decks.find((d) => d.id === currentId)) currentId = decks[0].id;

  function newDeck(name) {
    return { id: "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, cards: {}, meta: {}, t: Date.now() };
  }
  const deck = () => decks.find((d) => d.id === currentId);
  function saveDecks() {
    deck().t = Date.now();
    store.set(LS.decks, decks);
    store.set(LS.current, currentId);
  }
  function cardFor(k) {
    const c = BYKEY.get(k);
    if (c) return c;
    const m = deck().meta[k] || [];
    const [num, st] = k.split("|");
    return {
      k, num, base: baseOf(num), title: titleOf(num), rar: m[1] || "", stars: +st || 0,
      name: m[2] || num, set: m[3] || "", id: m[4] || "", offers: {}, best: null, missing: true,
    };
  }
  function setQty(k, q) {
    const d = deck();
    const c = BYKEY.get(k);
    if (q <= 0) { delete d.cards[k]; delete d.meta[k]; }
    else {
      d.cards[k] = q;
      if (c) d.meta[k] = [c.num, c.rar, c.name, c.set, c.id];
    }
    saveDecks();
    renderDeck();
    renderResultsCounts();
    renderModal();
  }
  const copiesOfBase = (base) => {
    let n = 0;
    for (const [k, q] of Object.entries(deck().cards)) if (baseOf(k.split("|")[0]) === base) n += q;
    return n;
  };

  /* ======================= 找卡 ======================= */
  let filtered = [];
  const selectedColors = new Set();
  function renderColorChips() {
    const box = $("#fColors");
    box.textContent = "";
    const has = CARDS.some((c) => c.color);
    box.append(el("span", { class: "cc-label", text: "顏色" }));
    for (const c of COLOR_LIST) {
      box.append(el("button", {
        class: "cc" + (selectedColors.has(c.key) ? " on" : ""), style: `--cc: ${c.hex}`, type: "button",
        "aria-pressed": selectedColors.has(c.key) ? "true" : "false", disabled: !has || null,
        title: has ? `只看${c.label}色（可以多選）` : "還沒匯入卡片顏色",
        onclick: () => {
          selectedColors.has(c.key) ? selectedColors.delete(c.key) : selectedColors.add(c.key);
          renderColorChips();
          runSearch();
        },
      }, c.label));
    }
    // 該系列的 AP 卡（AP 卡沒有顏色，卡號是 -AP01 這種）
    box.append(el("button", {
      class: "cc cc-ap" + (selectedColors.has("AP") ? " on" : ""), type: "button",
      "aria-pressed": selectedColors.has("AP") ? "true" : "false", title: "只看 AP 卡（可以和顏色一起選）",
      onclick: () => { selectedColors.has("AP") ? selectedColors.delete("AP") : selectedColors.add("AP"); renderColorChips(); runSearch(); },
    }, "AP"));
    if (!has) box.append(el("span", { class: "cc-hint", text: isAdmin() ? "（要先到「匯入・設定」匯入卡片顏色）" : "（還沒有顏色資料）" }));
    if (selectedColors.size) box.append(el("button", { class: "cc-clear", type: "button", onclick: () => { selectedColors.clear(); renderColorChips(); runSearch(); } }, "清除"));
  }
  const selectedEnergy = new Set(), selectedAP = new Set();
  function renderCostChips() {
    const box = $("#fCost");
    box.textContent = "";
    const has = CARDS.some((c) => c.energy != null);
    const chip = (set, v, label, title) => el("button", {
      class: "cc cost-chip" + (set.has(v) ? " on" : ""), type: "button", "aria-pressed": set.has(v) ? "true" : "false",
      disabled: !has || null, title: has ? title : "還沒匯入官方卡表的卡片資料",
      onclick: () => { set.has(v) ? set.delete(v) : set.add(v); renderCostChips(); runSearch(); },
    }, label);
    box.append(el("span", { class: "cc-label", text: "費用" }));
    ENERGY_CHIPS.forEach((v) => box.append(chip(selectedEnergy, v, v === 7 ? "7+" : String(v), `必要エナジー ${v === 7 ? "7 以上" : v}`)));
    box.append(el("span", { class: "cc-label ap-label", text: "AP" }));
    AP_CHIPS.forEach((v) => box.append(chip(selectedAP, v, String(v), `消費 AP ${v}`)));
    if (!has) box.append(el("span", { class: "cc-hint", text: isAdmin() ? "（要先匯入官方卡表的卡片資料）" : "（還沒有費用資料）" }));
    else if (selectedEnergy.size || selectedAP.size) box.append(el("button", {
      class: "cc-clear", type: "button", onclick: () => { selectedEnergy.clear(); selectedAP.clear(); renderCostChips(); runSearch(); },
    }, "清除"));
  }
  const costBadge = (c) => (c.energy != null
    ? el("span", { class: "cost", title: `必要エナジー ${c.energy}${c.ap ? `・消費 AP ${c.ap}` : ""}` }, String(c.energy), c.ap > 1 ? el("small", { text: `AP${c.ap}` }) : null)
    : null);
  const colorDot = (c) => (c.color ? el("span", { class: "cdot", style: `--cc: ${COLOR_INFO[c.color].hex}`, title: COLOR_INFO[c.color].label + "色" }) : null);
  let SETNAMES = {};
  let shown = 0;

  // 第幾彈：卡號中間的數字（MGS-2-015 → 2）；PR 專用卡號（-P-）沒有彈數
  const genOf = (c) => { const m = String(c.base || "").match(/^[A-Z0-9]+-(\d+)-/); return m ? +m[1] : 0; };
  function fillFilters() {
    const fSet = $("#fSet");
    const keep = fSet.value;
    fSet.length = 1;
    // 照作品分（官方分類），依發售順序排（作品最早的卡盒編號：UA01BT → UA02BT…；只有 EX 盒的排在後面）
    const first = {};
    for (const c of CARDS) {
      const m = c.num.match(/^(UA|EX)(\d+)(BT|ST)\//);
      if (!m) continue;
      const v = (m[1] === "UA" ? 0 : 1000) + +m[2];
      if (first[c.title] == null || v < first[c.title]) first[c.title] = v;
    }
    const newest = store.get("ua.setOrder", "new") !== "old"; // 預設最新的在上面
    const list = Object.entries(TITLE_NAMES).sort((x, y) => ((first[x[0]] ?? 9999) - (first[y[0]] ?? 9999)) * (newest ? -1 : 1) || x[1].localeCompare(y[1], "ja"));
    // 同作品有好幾彈（卡號中間的數字：MGS-1-…、MGS-2-…）就再列出各彈
    const gens = {};
    const packCnt = {}; // 作品|彈 → 各卡盒張數（用來認出閃卡包：プレシャスブースターパック，卡號 PC01BT…）
    for (const c of CARDS) {
      const g = genOf(c);
      if (!g) continue;
      (gens[c.title] = gens[c.title] || new Set()).add(g);
      const pk = c.num.split("/")[0];
      if (/PR$|^UAPB$/.test(pk)) continue;
      const key = c.title + "|" + g;
      (packCnt[key] = packCnt[key] || {})[pk] = (packCnt[key][pk] || 0) + 1;
    }
    // 這一彈主要來自哪種卡盒：PC01BT…＝閃卡包、UA04NC…＝書卡（NEW CARD SELECTION），其他是一般補充包
    const genKind = (code, g) => {
      const pc = packCnt[code + "|" + g] || {};
      const main = Object.keys(pc).sort((a, b) => pc[b] - pc[a])[0] || "";
      return /^PC\d+/.test(main) ? "pc" : /^UA\d+NC$/.test(main) ? "nc" : "";
    };
    // Vol. 編號只數一般補充包（書卡、閃卡包不佔編號）：BLEACH 的 BLC-4 才是 Vol.3
    const genLabel = (code, g) => {
      const k = genKind(code, g);
      if (k === "pc") return "閃卡包（プレシャスブースターパック）";
      if (k === "nc") return "書卡（NEW CARD SELECTION）";
      const regular = [...(gens[code] || [])].filter((x) => !genKind(code, x)).sort((a, b) => a - b);
      return `Vol.${regular.indexOf(g) + 1}`;
    };
    for (const [code, name] of list) {
      fSet.append(el("option", { value: code, text: name }));
      const gs = [...(gens[code] || [])].sort((a, b) => (newest ? b - a : a - b));
      if (gs.length > 1) for (const g of gs) fSet.append(el("option", { value: `${code}|${g}`, text: `　└ ${name} ${genLabel(code, g)}` }));
    }
    if (keep && [...fSet.options].some((o) => o.value === keep)) fSet.value = keep;
    const ob = $("#fSetOrder");
    if (ob) { ob.textContent = newest ? "最新在上" : "最舊在上"; ob.title = "系列選單的排列順序（點一下切換）"; }
    // 只有星星、沒有稀有度的（只在其他店出現的卡）不列進選單
    const rars = [...new Set(CARDS.map((c) => c.rar).filter((r) => r && !/^[★☆]+$/.test(r)))].sort((a, b) =>
      a.replace(/[★☆]/g, "") === b.replace(/[★☆]/g, "") ? starsOf(a) - starsOf(b) : a < b ? -1 : 1);
    const fRar = $("#fRar");
    fRar.length = 1;
    for (const r of rars) fRar.append(el("option", { value: r, text: r }));
  }

  function runSearch() {
    SETNAMES = allSets();
    const q = $("#q").value.trim().toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    const set = $("#fSet").value, rar = $("#fRar").value, onlyStock = $("#fStock").checked, sort = $("#fSort").value;
    const colors = selectedColors;
    filtered = CARDS.filter((c) => {
      if (set) {
        const [t, g] = set.split("|");
        if (c.title !== t) return false;
        if (g && String(genOf(c)) !== g) return false;
      }
      if (rar && c.rar !== rar) return false;
      if (onlyStock && !(c.best && c.best.s !== 0) && !c.offers.kpp) return false;
      if (colors.size && !(colors.has(c.color) || (colors.has("AP") && isAP(c.num)))) return false;
      if (selectedEnergy.size && !(c.energy != null && selectedEnergy.has(Math.min(c.energy, 7)))) return false;
      if (selectedAP.size && !(c.ap != null && selectedAP.has(c.ap))) return false;
      for (const t of terms) if (!c.search.includes(t)) return false;
      return true;
    });
    const price = (c) => (c.best ? c.best.p : Infinity);
    const cost = (c) => (c.energy == null ? 99 : c.energy);
    if (sort === "cost") filtered.sort((a, b) => cost(a) - cost(b) || numCmp(a, b));
    else if (sort === "low") filtered.sort((a, b) => price(a) - price(b) || numCmp(a, b));
    else if (sort === "high") filtered.sort((a, b) => (b.best ? b.best.p : -1) - (a.best ? a.best.p : -1) || numCmp(a, b));
    else filtered.sort(numCmp);
    shown = 0;
    $("#results").textContent = "";
    $("#resultInfo").textContent = CARDS.length
      ? `找到 ${filtered.length.toLocaleString()} 張` + (filtered.length > PAGE_SIZE ? `，先顯示 ${PAGE_SIZE} 張` : "")
      : "";
    const full = $("#btnFullSet");
    const nFull = filtered.filter(fullSetOk).length;
    if (full) { full.hidden = !nFull; full.textContent = `一鍵大全（${nFull.toLocaleString()} 種各 4 張，只算 C／U／R／SR）`; }
    showMore();
  }

  // 一鍵大全只算一般版：稀有度剛好是 C、U、R、SR（閃卡包的 PcC、PcR、PcSR 也算；不含星卡、PR、UR、AP 卡），卡號也不能是 PR（UAPR/…、-P-）
  const fullSetOk = (c) => /^(Pc)?(C|U|R|SR)$/.test(String(c.rar || "").trim()) && !(c.stars > 0) && !isAP(c.num) && !/^UAPR\//.test(c.num) && !/-P-/.test(c.num);
  // 一鍵大全：目前篩選出來的卡（不只畫面上顯示的 50 張）每種各加 4 張到卡組
  async function addFullSet() {
    const list = filtered.filter(fullSetOk); // AP 卡、星卡（平行版）不算在大全裡
    if (!list.length) return toast("篩選結果裡沒有可以加入的卡（只算 C、U、R、SR）");
    const set = $("#fSet").value;
    const what = set ? `「${$("#fSet").selectedOptions[0].textContent.replace(/^[\s　└]+/, "")}」` : "目前篩選出來的";
    if (!(await confirmBox(`把${what} ${list.length.toLocaleString()} 種卡（只算 C、U、R、SR），每種各加 4 張到「${deck().name}」？`))) return;
    const d = deck();
    for (const c of list) {
      d.cards[c.k] = (d.cards[c.k] || 0) + 4;
      d.meta[c.k] = [c.num, c.rar, c.name, c.set, c.id];
    }
    saveDecks();
    renderDeck();
    renderResultsCounts();
    toast(`已加入 ${list.length.toLocaleString()} 種，共 ${(list.length * 4).toLocaleString()} 張`);
  }
  function showMore() {
    const ul = $("#results");
    const next = filtered.slice(shown, shown + PAGE_SIZE);
    for (const c of next) ul.append(cardRow(c));
    shown += next.length;
    $("#more").hidden = shown >= filtered.length;
  }

  function thumbEl(c, cls = "thumb") {
    const list = imgCandidates(c, 160);
    if (!list.length) return el("div", { class: cls + " none", text: "無圖" });
    const img = el("img", { class: cls, alt: "", loading: "lazy", referrerpolicy: "no-referrer", decoding: "async" });
    setImgChain(img, list, () => img.replaceWith(el("div", { class: cls + " none", text: "無圖" })));
    return img;
  }

  /* ---------- 放大視窗 ---------- */
  const SEARCH_URL = {
    yuyu: (q) => `https://yuyu-tei.jp/sell/ua/s/search?search_word=${encodeURIComponent(q)}`,
    hs: (q) => `https://www.hobbystation-single.jp/ua/product/list?match_type=1&search_word=${encodeURIComponent(q)}`,
    dora: (q) => `https://dorasuta.jp/union-arena/product-list?kw=${encodeURIComponent(q)}`,
    meru: () => "https://www.merucarduniari.jp/page/pack", // 搜尋網址還沒確認，先開「パック別」
    kpp: () => "https://trade.kapaipai.tw/trade",
  };
  let modalKey = null;
  function openCard(k) {
    const c = BYKEY.get(k) || cardFor(k);
    if (!c) return;
    const wasOpen = !!modalKey;
    modalKey = k;
    renderModal();
    $("#cardModal").hidden = false;
    document.body.classList.add("modal-open");
    if (!wasOpen) { try { history.pushState({ uaModal: 1 }, ""); } catch (e) {} }
    setTimeout(() => $("#cmClose").focus(), 30);
  }
  /* ---------- 卡圖全螢幕放大 ---------- */
  let zoomOpen = false, zoomPopSkip = false;
  function openZoom(src, name) {
    if (!src) return;
    let z = $("#cardZoom");
    if (!z) {
      z = el("div", { id: "cardZoom", class: "card-zoom", role: "dialog", "aria-label": "卡圖放大", onclick: () => closeZoom() },
        el("img", { alt: "", referrerpolicy: "no-referrer" }),
        el("button", { class: "cm-close", type: "button", "aria-label": "關閉" }, "×"),
        el("div", { class: "cz-hint", text: "點任何地方關閉" }));
      document.body.append(z);
    }
    const img = z.querySelector("img");
    img.alt = name || "";
    img.src = src;
    z.hidden = false;
    if (!zoomOpen) { zoomOpen = true; try { history.pushState({ uaZoom: 1 }, ""); } catch (e) {} }
  }
  function closeZoom(fromHistory) {
    if (!zoomOpen) return;
    zoomOpen = false;
    const z = $("#cardZoom");
    if (z) z.hidden = true;
    // 自己關掉時退一步歷史紀錄；退回來觸發的 popstate 不要順便把卡片視窗也關掉
    if (!fromHistory && history.state && history.state.uaZoom) { zoomPopSkip = true; try { history.back(); } catch (e) { zoomPopSkip = false; } }
  }
  /* ---------- 測試起手：洗牌後抽 7 張 ---------- */
  const HAND_SIZE = 7;
  const hand = { open: false, deck: [], cards: [], mulled: false };
  function shuffle(a) { // Fisher–Yates，用瀏覽器的安全亂數
    const r = new Uint32Array(1);
    for (let i = a.length - 1; i > 0; i--) {
      crypto.getRandomValues(r);
      const j = r[0] % (i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function handNewGame() {
    const pile = [];
    for (const { c, q } of deckEntries()) if (!isAP(c.num)) for (let i = 0; i < q; i++) pile.push(c);
    hand.deck = shuffle(pile);
    hand.cards = hand.deck.splice(0, HAND_SIZE);
    hand.mulled = false;
    renderHand();
  }
  function handMulligan() {
    if (hand.mulled) return;
    // 規則：手牌先放旁邊 → 再抽 7 張 → 放旁邊的放回卡組洗牌
    const aside = hand.cards;
    hand.cards = hand.deck.splice(0, HAND_SIZE);
    hand.deck = shuffle(hand.deck.concat(aside));
    hand.mulled = true;
    renderHand();
  }
  function handDraw() {
    if (!hand.deck.length) return;
    hand.cards.push(hand.deck.shift());
    renderHand();
  }
  function renderHand() {
    const total = hand.cards.length + hand.deck.length;
    $("#handInfo").textContent = `主卡組 ${total} 張・手牌 ${hand.cards.length} 張・牌庫剩 ${hand.deck.length} 張` + (hand.mulled ? "・已換過手牌" : "");
    const ul = $("#handCards");
    ul.textContent = "";
    hand.cards.forEach((c, i) => {
      const li = el("li", { class: "hand-card" + (i >= HAND_SIZE ? " drawn" : ""), title: c.name, tabindex: "0" });
      const list = imgCandidates(c, 240);
      if (list.length) {
        const img = el("img", { alt: c.name, loading: "lazy", referrerpolicy: "no-referrer", decoding: "async" });
        setImgChain(img, list, () => img.replaceWith(el("div", { class: "hand-noimg", text: c.name })));
        li.append(img);
      } else li.append(el("div", { class: "hand-noimg", text: c.name }));
      li.append(el("span", { class: "hand-name", text: c.name }));
      const zoom = () => { const full = officialList(c)[0]; if (full) openZoom(full, c.name); };
      li.addEventListener("click", zoom);
      li.addEventListener("keydown", (e) => { if (e.key === "Enter") zoom(); });
      ul.append(li);
    });
    $("#handMull").disabled = hand.mulled;
    $("#handDraw").disabled = !hand.deck.length;
  }
  function openHand() {
    const main = deckEntries().filter(({ c }) => !isAP(c.num)).reduce((n, { q }) => n + q, 0);
    if (main < HAND_SIZE) { toast(`主卡組至少要 ${HAND_SIZE} 張才能測試起手`); return; }
    handNewGame();
    $("#handModal").hidden = false;
    document.body.classList.add("modal-open");
    if (!hand.open) { hand.open = true; try { history.pushState({ uaHand: 1 }, ""); } catch (e) {} }
    setTimeout(() => $("#handNew").focus(), 30);
  }
  function closeHand(fromHistory) {
    if (!hand.open) return;
    hand.open = false;
    $("#handModal").hidden = true;
    document.body.classList.remove("modal-open");
    if (!fromHistory && history.state && history.state.uaHand) { try { history.back(); } catch (e) {} }
  }
  function closeCard(fromHistory) {
    if (!modalKey) return;
    modalKey = null;
    $("#cardModal").hidden = true;
    document.body.classList.remove("modal-open");
    if (!fromHistory && history.state && history.state.uaModal) { try { history.back(); } catch (e) {} }
  }
  function renderModal() {
    if (!modalKey) return;
    const c = BYKEY.get(modalKey) || cardFor(modalKey);
    // 圖
    const box = $("#cmImage");
    box.textContent = "";
    const list = imgCandidates(c, 0);
    if (list.length) {
      const img = el("img", { alt: c.name, referrerpolicy: "no-referrer", decoding: "async", class: "zoomable", title: "點一下放大" });
      setImgChain(img, list, () => img.replaceWith(el("div", { class: "cm-noimg", text: "無圖" })));
      img.addEventListener("click", () => openZoom(img.currentSrc || img.src, c.name));
      box.append(img, el("div", { class: "cm-zoom-hint", text: "點卡圖可以放大" }));
    } else box.append(el("div", { class: "cm-noimg", text: "無圖" }));
    // 名稱
    $("#cmName").textContent = c.name;
    const meta = $("#cmMeta");
    meta.textContent = "";
    meta.append(
      c.color ? el("span", { class: "cm-color", style: `--cc: ${COLOR_INFO[c.color].hex}`, text: COLOR_INFO[c.color].label + "色" }) : "",
      c.energy != null ? el("span", { class: "cm-cost", text: `必要エナジー ${c.energy}` }) : "",
      c.ap != null ? el("span", { class: "cm-cost", text: `消費 AP ${c.ap}` }) : "",
      c.bp != null ? el("span", { class: "cm-cost", text: `BP ${c.bp}` }) : "",
      c.genText ? el("span", { class: "cm-cost", text: `發生能源 ${c.genText.replace(/[\[\]]/g, "")}` }) : "",
      c.rar ? el("span", { class: "rar", text: c.rar }) : "", c.num, (SETNAMES[c.set] || TITLE_NAMES[c.title]) ? el("span", { class: "cm-set", text: SETNAMES[c.set] || TITLE_NAMES[c.title] }) : "");
    // 官方卡片效果
    let fx = $("#cmFx");
    if (!fx) { fx = el("div", { id: "cmFx", class: "cm-fx" }); meta.after(fx); }
    fx.textContent = "";
    const fxText = (t) => String(t).split(/(\[[^\]]{1,20}\])/).map((part) => /^\[.*\]$/.test(part) ? el("span", { class: "fx-tag", text: part.slice(1, -1) }) : part);
    if (c.type || c.traits) fx.append(el("div", { class: "fx-row fx-sub" }, [c.type, c.traits ? `特徵：${c.traits}` : ""].filter(Boolean).join("・")));
    if (c.effect) fx.append(el("div", { class: "fx-row" }, el("b", { text: "效果" }), el("p", {}, ...fxText(c.effect))));
    if (c.trigger) fx.append(el("div", { class: "fx-row" }, el("b", { text: "觸發" }), el("p", {}, ...fxText(c.trigger))));
    fx.hidden = !fx.childNodes.length;
    // 三家價格（由上到下）
    const shops = $("#cmShops");
    shops.textContent = "";
    for (const shop of Object.keys(SHOPS)) {
      const o = c.offers[shop];
      const isBest = o && c.best === o && o.s !== 0;
      const stockTxt = !o ? "" : shop === "kpp" ? (o.avg ? `平均 ${ntd(o.avg)}・最低價` : "目前最低價") : o.s === 0 ? "售完" : o.s > 0 && o.s < 99 ? `剩 ${o.s} 張` : o.s === 99 ? "有庫存" : "";
      const when = o && o.t ? `${new Date(o.t).toLocaleDateString()} 匯入` + (ageText(o.t) ? "・舊" : "") : "";
      const link = o && o.url
        ? el("a", { class: "btn small cm-go", href: o.url, target: "_blank", rel: "noopener" }, `前往${SHOPS[shop].short} ↗`)
        : el("a", { class: "btn small ghost cm-go", href: SEARCH_URL[shop](c.base), target: "_blank", rel: "noopener" }, shop === "meru" || shop === "kpp" ? `前往${SHOPS[shop].short} ↗` : `在${SHOPS[shop].short}搜尋 ↗`);
      shops.append(el("div", { class: `cm-shop ${shop}${isBest ? " best" : ""}${o && o.s === 0 ? " sold" : ""}${o ? "" : " none"}` },
        el("div", { class: "cm-shop-head" },
          el("span", { class: "cm-shop-name", text: SHOPS[shop].name }),
          isBest ? el("span", { class: "cm-best", text: "最便宜" }) : null),
        el("div", { class: "cm-price", text: o ? money(shop, o.p) : "沒有資料" }),
        el("div", { class: "cm-stock" }, stockTxt, stockTxt && when ? " ・ " : "", when),
        link));
    }
    // 卡組
    const q = deck().cards[c.k] || 0;
    const full = !isAP(c.num) && copiesOfBase(c.base) >= MAX_COPIES;
    const dk = $("#cmDeck");
    dk.textContent = "";
    dk.append(
      el("span", { class: "cm-deck-label", text: `「${deck().name}」裡有` }),
      el("div", { class: "qty" },
        el("button", { class: "icon-btn", "aria-label": "減少", disabled: !q || null, onclick: () => setQty(c.k, q - 1) }, "−"),
        el("span", { text: q }),
        el("button", { class: "icon-btn add", "aria-label": "增加", disabled: full || null, title: full ? `同卡號最多 ${MAX_COPIES} 張` : "", onclick: () => setQty(c.k, q + 1) }, "＋")));
  }

  function ageText(t) {
    if (!t) return "";
    const d = Math.floor((Date.now() - t) / 86400000);
    return d >= OLD_DAYS ? `${d}天前` : "";
  }

  function offersEl(c) {
    const wrap = el("div", { class: "offers" });
    for (const shop of Object.keys(SHOPS)) {
      const o = c.offers[shop];
      if (!o) continue;
      const isBest = c.best && c.best === o && o.s !== 0;
      const old = ageText(o.t);
      const stockTxt = o.s === 0 ? "售完" : o.s > 0 && o.s < 99 ? `剩${o.s}` : "";
      wrap.append(el("a", {
        class: `offer ${shop}${isBest ? " best" : ""}${o.s === 0 ? " sold" : ""}`,
        href: o.url || "#", target: "_blank", rel: "noopener",
        title: `${SHOPS[shop].name}${o.t ? "（匯入於 " + new Date(o.t).toLocaleDateString() + "）" : ""}`,
      }, SHOPS[shop].short, " ", el("b", { text: money(shop, o.p) }), stockTxt ? " " + stockTxt : "", old ? el("span", { class: "old", text: " 舊" }) : null));
    }
    if (!wrap.childNodes.length) wrap.append(el("span", { class: "c-meta", text: "目前沒有價格" }));
    return wrap;
  }

  function cardRow(c) {
    const inDeck = deck().cards[c.k] || 0;
    const full = copiesOfBase(c.base) >= MAX_COPIES && !isAP(c.num);
    return el("li", { class: "card-row", "data-k": c.k, tabindex: "0", title: "點一下看大圖和三家價格" },
      thumbEl(c),
      el("div", {},
        el("div", { class: "c-name", text: c.name }),
        el("div", { class: "c-meta" }, colorDot(c), costBadge(c), c.rar ? el("span", { class: "rar", text: c.rar }) : null, c.num, (SETNAMES[c.set] || TITLE_NAMES[c.title]) ? " · " + (SETNAMES[c.set] || TITLE_NAMES[c.title]) : ""),
        offersEl(c)),
      el("div", { class: "add-col" },
        el("button", {
          class: "icon-btn add", "aria-label": "加入卡組", disabled: full || null,
          title: full ? `同卡號最多 ${MAX_COPIES} 張` : "加入卡組",
          onclick: () => setQty(c.k, (deck().cards[c.k] || 0) + 1),
        }, "＋"),
        el("span", { class: "in-deck", text: inDeck ? `×${inDeck}` : "" })));
  }

  function renderResultsCounts() {
    document.querySelectorAll("#results .card-row").forEach((row) => {
      const k = row.dataset.k;
      const c = BYKEY.get(k);
      if (!c) return;
      const q = deck().cards[k] || 0;
      row.querySelector(".in-deck").textContent = q ? `×${q}` : "";
      const full = copiesOfBase(c.base) >= MAX_COPIES && !isAP(c.num);
      row.querySelector(".icon-btn.add").disabled = full;
    });
  }

  /* ======================= 卡組畫面 ======================= */
  function deckEntries() {
    return Object.entries(deck().cards).map(([k, q]) => ({ c: cardFor(k), q })).sort((a, b) => {
      const ap = isAP(a.c.num) - isAP(b.c.num);
      return ap || numCmp(a.c, b.c);
    });
  }

  function analyze(entries) {
    let main = 0, ap = 0;
    const perBase = {}, titles = new Set();
    for (const { c, q } of entries) {
      if (isAP(c.num)) { ap += q; continue; }
      main += q;
      perBase[c.base] = (perBase[c.base] || 0) + q;
      titles.add(c.title);
    }
    const over = Object.entries(perBase).filter(([, n]) => n > MAX_COPIES);
    let best = 0, worst = 0, noPrice = 0, short = 0;
    const shopTotals = {}; // 只算有庫存的
    const shopAll = {};    // 整副都在這家買：有價格的都算（含售完），另外記沒資料、售完幾種
    for (const s of Object.keys(SHOPS)) { shopTotals[s] = { sum: 0, miss: 0 }; shopAll[s] = { sum: 0, none: 0, sold: 0 }; }
    for (const { c, q } of entries) {
      if (c.best) {
        best += c.best.p * q;
        if (c.best.s === 0 || (c.best.s > 0 && c.best.s < 99 && c.best.s < q)) short++;
      } else noPrice++;
      const w = worstOffer(c);
      if (w) worst += w.p * q;
      for (const s of Object.keys(SHOPS)) {
        const o = c.offers[s];
        if (o && o.s !== 0) shopTotals[s].sum += o.p * q;
        else shopTotals[s].miss += 1;
        if (!o) shopAll[s].none += 1;
        else {
          shopAll[s].sum += o.p * q;
          if (o.s === 0) shopAll[s].sold += 1;
        }
      }
    }
    return { main, ap, over, titles: [...titles], best, worst, noPrice, short, shopTotals, shopAll };
  }

  function renderDeck() {
    const sel = $("#deckSelect");
    sel.textContent = "";
    for (const d of decks) sel.append(el("option", { value: d.id, text: d.name, selected: d.id === currentId || null }));

    const entries = deckEntries();
    const a = analyze(entries);
    $("#deckBadge").textContent = a.main + a.ap;

    // 規則檢查
    const rules = $("#rules");
    rules.textContent = "";
    const rule = (cls, big, label, small) => rules.append(el("div", { class: "rule " + cls }, el("b", { text: big }), label, small ? el("small", { text: small }) : null));
    // 買賣清單：只顯示數量，不檢查對戰規則
    rule("", (a.main + a.ap).toLocaleString(), "總張數", a.ap ? `含 AP 卡 ${a.ap} 張` : "");
    rule("", entries.length.toLocaleString(), "種類", "不同版本分開算");
    rule("", a.titles.length > 2 ? `${a.titles.length} 個作品` : a.titles.map((t) => TITLE_NAMES[t] || t).join("、") || "—", "作品", "");

    // 價格
    const tot = $("#totals");
    tot.textContent = "";
    tot.append(el("div", { class: "tmode", role: "tablist" }, TOTAL_MODES.map(([m, label]) =>
      el("button", {
        type: "button", class: "tm" + (totalMode === m ? " on" : ""), role: "tab", "aria-selected": totalMode === m ? "true" : "false",
        onclick: () => { totalMode = m; store.set(LS.mode, m); renderDeck(); },
      }, label))));
    const shopBoxes = () => el("div", { class: "shops" }, Object.entries(SHOPS).map(([s, info]) =>
      el("div", { class: "shop" }, info.short,
        el("b", { text: a.shopTotals[s].sum ? money(s, a.shopTotals[s].sum) : "—" }),
        a.shopTotals[s].miss && entries.length ? el("span", { class: "miss", text: `缺 ${a.shopTotals[s].miss} 種` }) : "整副買得到")));
    if (totalMode === "high") {
      tot.append(
        el("div", { class: "lbl", text: "每張挑最貴的店，最多大約要" }),
        el("div", { class: "big", text: yen(a.worst) }),
        el("div", { class: "sublbl", text: `最便宜的組合是 ${yen(a.best)}，差 ${yen(a.worst - a.best)}` }),
        shopBoxes());
    } else if (totalMode === "shop") {
      const complete = JPY_SHOPS.filter((s) => !a.shopAll[s].none && a.shopAll[s].sum > 0); // 台幣的卡拍拍不跟日幣比
      const cheapestShop = complete.reduce((x, s) => (!x || a.shopAll[s].sum < a.shopAll[x].sum ? s : x), null);
      tot.append(
        el("div", { class: "lbl", text: "整副都在同一家買，各要多少" }),
        el("div", { class: "shop-rows" }, Object.entries(SHOPS).map(([s, info]) => {
          const t = a.shopAll[s];
          const notes = [];
          if (t.none) notes.push(`${t.none} 種沒有資料（沒算進去）`);
          if (t.sold) notes.push(`${t.sold} 種售完`);
          return el("div", { class: `shop-row ${s}${s === cheapestShop ? " cheapest" : ""}` },
            el("div", { class: "sr-head" },
              el("span", { class: "sr-name", text: info.name }),
              s === cheapestShop ? el("span", { class: "cm-best", text: complete.length === 1 ? "只有這家有齊" : "有齊的裡面最便宜" }) : null),
            el("div", { class: "sr-price", text: t.sum ? money(s, t.sum) : "—" }),
            el("div", { class: "sr-note" + (notes.length ? " warn" : ""), text: notes.length ? notes.join("・") : "整副都有價格" }));
        })));
    } else {
      tot.append(
        el("div", { class: "lbl", text: "每張挑最便宜的店，湊齊整副約" }),
        el("div", { class: "big", text: yen(a.best) }),
        shopBoxes());
    }
    const warns = [];
    if (a.noPrice) warns.push(`${a.noPrice} 種卡目前沒有任何價格`);
    if (a.short && totalMode === "low") warns.push(`${a.short} 種卡最便宜的那家售完或庫存不足`);
    if (warns.length) tot.append(el("div", { class: "warnline", text: "⚠ " + warns.join("；") }));
    tot.hidden = !entries.length;

    // 清單
    const ul = $("#deckList");
    ul.textContent = "";
    let lastGroup = null;
    for (const { c, q } of entries) {
      const g = isAP(c.num) ? "AP 卡" : "主卡組";
      if (g !== lastGroup && entries.some((e) => isAP(e.c.num))) { ul.append(el("li", { class: "group-title", text: g })); lastGroup = g; }
      const b = totalMode === "high" ? worstOffer(c) : c.best;
      const stockShort = b && (b.s === 0 || (b.s > 0 && b.s < 99 && b.s < q));
      ul.append(el("li", { class: "card-row", "data-k": c.k, tabindex: "0" },
        thumbEl(c),
        el("div", {},
          el("div", { class: "c-name", text: c.name }),
          el("div", { class: "c-meta" }, colorDot(c), costBadge(c), c.rar ? el("span", { class: "rar", text: c.rar }) : null, c.num),
          el("div", { class: "sub" },
            b ? [`${totalMode === "high" ? "最貴" : "最便宜"}：${SHOPS[b.shop].short} ${yen(b.p)} × ${q} = `, el("b", { text: yen(b.p * q) })] : "目前沒有價格",
            stockShort ? el("span", { class: "short", text: b.s === 0 ? "（售完）" : `（只剩 ${b.s} 張）` }) : null),
          offersEl(c)),
        el("div", { class: "qty" },
          el("button", { class: "icon-btn", "aria-label": "減少", onclick: () => setQty(c.k, q - 1) }, "−"),
          el("span", { text: q }),
          el("button", {
            class: "icon-btn", "aria-label": "增加",
            disabled: (!isAP(c.num) && copiesOfBase(c.base) >= MAX_COPIES) || null,
            onclick: () => setQty(c.k, q + 1),
          }, "＋"))));
    }
    $("#deckEmpty").hidden = entries.length > 0;
  }

  /* 全部換成最便宜／最貴版本（同卡號不同稀有度中挑最便宜／最貴且有庫存的；價格用各版本的最低售價比） */
  function swapToCheapest() { swapVersions(false); }
  function swapToPriciest() { swapVersions(true); }
  function swapVersions(high) {
    const d = deck();
    const byBase = {};
    for (const c of CARDS) if (c.best) (byBase[c.base] = byBase[c.base] || []).push(c);
    let changed = 0;
    const next = {};
    for (const [k, q] of Object.entries(d.cards)) {
      const c = cardFor(k);
      const cands = (byBase[c.base] || []).filter((x) => isAP(x.num) === isAP(c.num));
      const stocked = cands.filter((x) => x.best.s !== 0);
      const pool = stocked.length ? stocked : cands;
      const pick = pool.reduce((a, b) => (!a || (high ? b.best.p > a.best.p : b.best.p < a.best.p) ? b : a), null);
      const target = pick && (!c.best || (high ? pick.best.p > c.best.p : pick.best.p < c.best.p)) ? pick : c;
      if (target.k !== k) changed++;
      next[target.k] = (next[target.k] || 0) + q;
      if (BYKEY.get(target.k)) d.meta[target.k] = [target.num, target.rar, target.name, target.set, target.id];
    }
    d.cards = next;
    for (const k of Object.keys(d.meta)) if (!next[k]) delete d.meta[k];
    saveDecks();
    renderDeck();
    renderResultsCounts();
    toast(changed ? `已換掉 ${changed} 種卡` : high ? "已經是最貴的版本了" : "已經是最便宜的版本了");
  }

  /* ======================= 匯出 ======================= */
  // 依目前選的算法，產生合計的文字
  function totalLines(a) {
    const kppLine = a.shopAll.kpp && a.shopAll.kpp.sum ? [`卡拍拍（台幣）整副：${ntd(a.shopAll.kpp.sum)}${a.shopAll.kpp.none ? `（缺 ${a.shopAll.kpp.none} 種）` : ""}`] : [];
    if (totalMode === "high") return [`合計（每張取最高價）：${yen(a.worst)}`, ...kppLine];
    if (totalMode === "shop") return Object.entries(SHOPS).map(([s, info]) => {
      const t = a.shopAll[s];
      const notes = [t.none ? `缺 ${t.none} 種` : "", t.sold ? `售完 ${t.sold} 種` : ""].filter(Boolean).join("、");
      return `${info.name} 整副：${t.sum ? money(s, t.sum) : "—"}${notes ? `（${notes}）` : ""}`;
    });
    return [`合計（每張挑最便宜）：${yen(a.best)}`, ...kppLine];
  }
  function deckText() {
    const entries = deckEntries();
    const a = analyze(entries);
    const lines = [`【${deck().name}】主卡組 ${a.main} 張${a.ap ? `／AP ${a.ap} 張` : ""}`];
    for (const { c, q } of entries) {
      const b = c.best;
      lines.push(`${c.num} ${c.name}${c.rar ? " " + c.rar : ""} ×${q}` + (b ? `　${SHOPS[b.shop].short} ${yen(b.p)}` : "　無價格"));
    }
    lines.push(...totalLines(a));
    return lines.join("\n");
  }

  async function copyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); }
    catch (e) { await ask("請手動複製下面的內容：", text); }
  }

  function encodeDeck() {
    const d = deck();
    const json = JSON.stringify({ n: d.name, c: Object.entries(d.cards) });
    return "UA1:" + btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodeDeck(code) {
    const m = code.trim().match(/UA1:([A-Za-z0-9_-]+)/);
    if (!m) throw new Error("bad");
    let b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const obj = JSON.parse(decodeURIComponent(escape(atob(b64))));
    if (!obj || !Array.isArray(obj.c)) throw new Error("bad");
    return obj;
  }

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), 8000);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); resolve(null); };
      img.src = src;
    });
  }

  // 新分頁裡顯示的頁面（標題、圖片、下載按鈕）
  const escHtml = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  function imagePageHtml(title, body) {
    return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title><style>
html,body{margin:0;min-height:100%;background:#050822;color:#b9c4ec;font:14px/1.6 system-ui,-apple-system,"PingFang TC","Microsoft JhengHei",sans-serif}
main{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;box-sizing:border-box}
img{display:block;max-width:100%;max-height:calc(100vh - 110px);height:auto;border-radius:10px;box-shadow:0 0 0 1px #7fb3e8,0 0 30px rgba(91,108,242,.45)}
a{display:inline-block;padding:9px 18px;border-radius:10px;background:linear-gradient(160deg,#ff7a3d,#e5262c);color:#fff;font-weight:700;text-decoration:none}
p{margin:0;font-size:12px;color:#8593c7}
</style></head><body><main>${body}</main></body></html>`;
  }

  async function exportImage() {
    const entries = deckEntries();
    if (!entries.length) return toast("卡組是空的");
    // 手機（特別是加到主畫面的 App 模式）開新分頁會退不回來，所以手機改成在本頁顯示
    const inPage = isMobileLike();
    // 電腦：先開好新分頁（要在按下的當下開，瀏覽器才不會擋），圖片產生好再放進去
    let win = null;
    if (!inPage) { try { win = window.open("", "_blank"); } catch (e) { win = null; } }
    if (win) {
      try {
        win.document.open();
        win.document.write(imagePageHtml(deck().name, "<p>產生圖片中…</p>"));
        win.document.close();
      } catch (e) { win = null; }
    }
    toast("產生圖片中…", 8000);
    const a = analyze(entries);
    // 手機螢幕窄，一排 5 張圖才不會太小；電腦一排最多 10 張
    const maxCols = window.innerWidth < 700 ? 5 : 10;
    const cols = Math.min(maxCols, Math.max(Math.min(5, maxCols), entries.length));
    const footLines = totalLines(a);
    const W = 100, H = 140, G = 8, PAD = 20, HEAD = 70, FOOT = 30 + footLines.length * 22;
    const rows = Math.ceil(entries.length / cols);
    const cw = PAD * 2 + cols * W + (cols - 1) * G;
    const ch = HEAD + rows * (H + G) - G + FOOT + PAD;
    // 縮圖服務允許跨網站讀取，畫進圖片裡才不會出錯
    const loadFirst = async (c) => {
      for (const u of officialList(c)) { const im = await loadImage(thumbOf(u, 300)); if (im) return im; }
      return null;
    };
    const imgs = await Promise.all(entries.map((e) => loadFirst(e.c)));

    const draw = (withImages) => {
      const cv = document.createElement("canvas");
      cv.width = cw * 2; cv.height = ch * 2;
      const g = cv.getContext("2d");
      g.scale(2, 2);
      g.fillStyle = "#0a1036"; g.fillRect(0, 0, cw, ch);
      g.strokeStyle = "#7fb3e8"; g.lineWidth = 4; g.strokeRect(2, 2, cw - 4, ch - 4);
      g.fillStyle = "#ffffff"; g.font = "bold 22px sans-serif"; g.textBaseline = "top";
      g.fillText(deck().name, PAD, 18);
      g.fillStyle = "#b9c4ec"; g.font = "14px sans-serif";
      g.fillText(`主卡組 ${a.main} 張${a.ap ? `　AP ${a.ap} 張` : ""}`, PAD, 46);
      entries.forEach((e, i) => {
        const x = PAD + (i % cols) * (W + G), y = HEAD + Math.floor(i / cols) * (H + G);
        const im = withImages ? imgs[i] : null;
        if (im) g.drawImage(im, x, y, W, H);
        else {
          g.fillStyle = "#142060"; g.fillRect(x, y, W, H);
          g.fillStyle = "#ecebf1"; g.font = "bold 12px sans-serif";
          wrapText(g, e.c.name, x + 6, y + 8, W - 12, 15, 5);
          g.fillStyle = "#a9a6b4"; g.font = "10px sans-serif";
          g.fillText(e.c.base, x + 6, y + H - 30);
          g.fillText(e.c.rar || "", x + 6, y + H - 17);
        }
        g.fillStyle = "#f04b26";
        g.beginPath(); g.arc(x + W - 14, y + H - 14, 13, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#fff"; g.font = "bold 14px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(String(e.q), x + W - 14, y + H - 13);
        g.textAlign = "left"; g.textBaseline = "top";
      });
      g.fillStyle = "#ffffff";
      footLines.forEach((t, i) => { g.font = (footLines.length > 1 ? "bold 15px" : "bold 18px") + " sans-serif"; g.fillText(t, PAD, ch - FOOT + i * 22); });
      g.fillStyle = "#7f7c8a"; g.font = "12px sans-serif";
      g.fillText(new Date().toLocaleDateString(), PAD, ch - FOOT + footLines.length * 22 + 4);
      return cv;
    };

    let cv = draw(true);
    let blob;
    try { blob = await new Promise((r) => cv.toBlob(r, "image/png")); }
    catch (e) { cv = draw(false); blob = await new Promise((r) => cv.toBlob(r, "image/png")); }
    if (!blob) {
      if (win) win.close();
      return toast("圖片產生失敗");
    }
    const fileName = `${deck().name}.png`;
    if (inPage) { openImageView(blob, fileName); return; }
    // 新分頁：整頁只顯示這張圖，下面附下載按鈕
    if (win && !win.closed) {
      const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      try {
        win.document.open();
        win.document.write(imagePageHtml(deck().name,
          `<img src="${dataUrl}" alt="${escHtml(deck().name)}"><div><a href="${dataUrl}" download="${escHtml(fileName)}">下載圖片</a> <a href="#" onclick="window.close();return false" style="background:#1a2470">關閉</a></div><p>也可以直接關掉這個分頁</p>`));
        win.document.close();
        toast("已在新分頁開啟圖片");
        return;
      } catch (e) { /* 寫不進去就改成直接下載 */ }
    }
    // 瀏覽器擋了新分頁：改成直接下載
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: fileName });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast("瀏覽器擋了新分頁，已改成直接下載");
  }
  /* ---------- 手機：卡組圖片在本頁顯示（有關閉鍵、返回鍵也能關） ---------- */
  function isMobileLike() {
    const standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
    const touch = window.matchMedia && matchMedia("(pointer: coarse)").matches;
    return standalone || (touch && window.innerWidth < 900);
  }
  let imgViewOpen = false, imgViewUrl = "";
  function openImageView(blob, fileName) {
    let v = $("#imgView");
    if (!v) {
      v = el("div", { id: "imgView", class: "img-view", role: "dialog", "aria-label": "卡組圖片" },
        el("button", { class: "cm-close", type: "button", "aria-label": "關閉", onclick: () => closeImageView() }, "×"),
        el("div", { class: "iv-scroll" }, el("img", { alt: "" })),
        el("div", { class: "iv-btns" },
          el("button", { class: "btn primary iv-save", type: "button" }, "儲存圖片"),
          el("button", { class: "btn", type: "button", onclick: () => closeImageView() }, "關閉")),
        el("p", { class: "hint iv-hint", text: "也可以長按圖片儲存到相簿" }));
      document.body.append(v);
    }
    if (imgViewUrl) URL.revokeObjectURL(imgViewUrl);
    imgViewUrl = URL.createObjectURL(blob);
    const img = v.querySelector("img");
    img.src = imgViewUrl;
    img.alt = fileName;
    const file = new File([blob], fileName, { type: "image/png" });
    const canShare = navigator.canShare && navigator.canShare({ files: [file] });
    v.querySelector(".iv-save").onclick = async () => {
      if (canShare) { // iPhone：叫出分享選單，可以選「儲存影像」
        try { await navigator.share({ files: [file] }); } catch (e) {}
        return;
      }
      const a = el("a", { href: imgViewUrl, download: fileName });
      document.body.append(a); a.click(); a.remove();
    };
    v.hidden = false;
    document.body.classList.add("modal-open");
    toast("圖片好了");
    if (!imgViewOpen) { imgViewOpen = true; try { history.pushState({ uaImg: 1 }, ""); } catch (e) {} }
  }
  function closeImageView(fromHistory) {
    if (!imgViewOpen) return;
    imgViewOpen = false;
    const v = $("#imgView");
    if (v) v.hidden = true;
    document.body.classList.remove("modal-open");
    if (!fromHistory && history.state && history.state.uaImg) { zoomPopSkip = true; try { history.back(); } catch (e) { zoomPopSkip = false; } }
  }

  function wrapText(g, text, x, y, maxW, lh, maxLines) {
    let line = "", n = 0;
    for (const ch of text) {
      if (g.measureText(line + ch).width > maxW) {
        g.fillText(line, x, y + n * lh); line = ch; n++;
        if (n >= maxLines) return;
      } else line += ch;
    }
    if (line) g.fillText(line, x, y + n * lh);
  }

  /* ======================= 匯入（書籤） ======================= */
  // 官方卡表：每張卡存 [顏色, 時間, 必要エナジー, 消費 AP]
  function mergeColors(items, titles) {
    const now = Date.now();
    const box = (imports.colors = imports.colors || { items: {} });
    let count = 0;
    const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
    for (const it of items) {
      if (!Array.isArray(it) || !NUM_RE.test(String(it[0])) || !COLOR_INFO[it[1]]) continue;
      box.items[it[0]] = [it[1], now, int(it[2], 30), int(it[3], 9)];
      count++;
    }
    if (Array.isArray(titles) && titles.length) {
      box.titles = box.titles || {};
      for (const t of titles) if (typeof t === "string" && t.length < 100) box.titles[t] = now;
    }
    box.t = now;
    saveImports("colors");
    return count;
  }
  // 官方卡片效果：每張卡存 [種類, BP, 特徵, 發生能源, 效果, 觸發, 時間]
  function mergeDetail(items) {
    const now = Date.now();
    const box = (imports.detail = imports.detail || { items: {} });
    const str = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
    let count = 0;
    for (const it of items) {
      if (!Array.isArray(it) || !NUM_RE.test(String(it[0]))) continue;
      // [種類, BP, 特徵, 發生能源, 效果, 觸發, 時間, 必要エナジー, 消費AP, 卡名, 稀有度, 作品名]
      box.items[it[0]] = [str(it[1], 20), str(it[2], 12), str(it[3], 80), str(it[4], 20), str(it[5], 1500), str(it[6], 600), now, str(it[7], 20), str(it[8], 6), str(it[9], 80), str(it[10], 12), str(it[11], 60)];
      count++;
    }
    box.t = now;
    saveImports("detail");
    return count;
  }
  // UPTCG 的價格：直接寫進 Hobby Station 的資料（標記來源 "up"），之後 Hobby Station 自己匯入時會再蓋回去
  function mergeUp(items) {
    const now = Date.now();
    const box = (imports.hs = imports.hs || { items: {} });
    let count = 0;
    for (const it of items) {
      if (!Array.isArray(it) || it.length < 5) continue;
      const [num, stars, name, price, , url] = it;
      if (!/^[A-Z0-9]+\/[A-Z0-9]+-(?:\d+|P)-(AP)?\d+$/.test(String(num)) || !(price > 0) || price > 10000000) continue;
      const k = keyOf(num, +stars || 0);
      const prev = box.items[k];
      // 連結保留 Hobby Station 原本的商品頁（沒有的話卡片視窗會改成在 Hobby Station 搜尋）
      const link = prev && prev[2] && !/^https:\/\/uptcg\.app/.test(prev[2]) ? prev[2] : HS_LINKS[k] || "";
      if (prev && prev[4] === now && prev[5] === "up" && price >= prev[0]) continue; // 同一批同版本：留便宜的
      box.items[k] = [Math.round(price), -1, link, String(name || "").slice(0, 80), now, "up"];
      count++;
    }
    box.t = now;
    saveImports("hs");
    return count;
  }
  function mergeImport(shop, items, sets, titles, bp) {
    if (shop === "colors") return mergeColors(items, titles);
    if (shop === "detail") return mergeDetail(items);
    if (shop === "up") return mergeUp(items);
    const now = Date.now();
    const box = (imports[shop] = imports[shop] || { items: {} });
    if (shop === "kpp" && bp && typeof bp === "object") { // 卡拍拍附帶的 BP：卡號後半段 → BP
      const clean = {};
      for (const [k, v] of Object.entries(bp)) if (/^[A-Z0-9]+-(?:\d+|P)-(AP)?\d+$/.test(k) && Number.isInteger(v) && v >= 0 && v < 100000) clean[k] = v;
      if (Object.keys(clean).length) box.bp = clean;
    }
    if (shop === "yuyu" && sets && typeof sets === "object") {
      box.sets = box.sets || {};
      for (const [code, name] of Object.entries(sets)) {
        if (/^[a-z0-9]{2,12}$/.test(code)) box.sets[code] = String(name).slice(0, 60);
      }
    }
    let count = 0;
    for (const it of items) {
      if (!Array.isArray(it) || it.length < 5) continue;
      const [num, stars, name, price, stock, url] = it;
      if (!/^[A-Z0-9]+\/[A-Z0-9]+-(?:\d+|P)-(AP)?\d+$/.test(String(num)) || !(price > 0)) continue;
      const k = keyOf(num, +stars || 0);
      const prev = box.items[k];
      // 同一批資料裡同版本出現多次時，保留有庫存且較便宜的
      if (prev && prev[4] === now) {
        const better = (stock !== 0 && prev[1] === 0) || ((stock !== 0) === (prev[1] !== 0) && price < prev[0]);
        if (!better) continue;
      }
      // 網址只存路徑部分（省空間），而且只接受該店自己的網址
      let path = "";
      try {
        const u = new URL(url);
        if (u.origin === SHOP_BASE[shop]) path = u.pathname + u.search;
      } catch (e) {}
      const row = [price, stock, path, String(name || "").slice(0, 80), now];
      if (shop === "yuyu") {
        const [, , , , , , rar, set, id] = it; // it[9]：遊々亭沒有圖
        const okSet = /^[a-z0-9]{2,12}$/.test(set || "") && /^\d{1,8}$/.test(id || "");
        if (okSet && path === `/sell/ua/card/${set}/${id}`) row[2] = ""; // 可以從系列代碼和編號還原
        row.push(String(rar || "").slice(0, 12), okSet ? set : "", okSet ? id : "", it[9] ? 1 : 0);
      }
      if (shop === "kpp") { // 卡拍拍：網址用卡號和稀有度組，不存；另外記稀有度原文和平均價
        row[2] = "";
        row.push(String(it[6] || "").slice(0, 12), Math.max(0, Math.round(+it[7] || 0)));
      }
      box.items[k] = row;
      count++;
    }
    box.t = now;
    saveImports(shop);
    return count;
  }

  /* 書籤送來的資料：一律接收（不管網址有沒有 #import），分批確認、最後一批完成後同步到 GitHub */
  const seenBatches = new Set();
  const importCounts = {}; // 每家這一輪匯入了幾筆（三家可以同時進行）
  let refreshTimer, overlayTimer;
  function showImportOverlay(text, spinning = true) {
    $("#importOverlay").hidden = false;
    $("#importOverlay .spinner").style.visibility = spinning ? "visible" : "hidden";
    $("#importMsg").textContent = text;
    clearTimeout(overlayTimer);
  }
  function hideImportOverlay(ms) {
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => { $("#importOverlay").hidden = true; }, ms);
  }
  function clearHash() {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }

  async function onImportMessage(e) {
    // 擴充功能轉送來的資料（從這個網站分頁自己送進來，裡面標明是哪一家）
    if (e.source === window && e.data && e.data.__ua_ext_import) {
      const d = e.data.__ua_ext_import;
      const shop = d && (Object.values(SHOP_ORIGINS).includes(d.shop) || d.shop === "detail") ? d.shop : null;
      if (!shop) return;
      const reply = (m) => window.postMessage({ __ua_ext_out: true, shop, batch: d.batch, m }, location.origin);
      return handleImport(shop, d, reply);
    }
    const shop = SHOP_ORIGINS[e.origin];
    const d = e.data;
    if (shop && d && d.type === "ua-ping") { // 書籤確認網站有沒有在聽
      try { e.source && e.source.postMessage({ type: "ua-ready" }, e.origin); } catch (err) {}
      return;
    }
    if (!shop || !d || (d.type !== "ua-import" && d.type !== "ua-query")) return;
    // 官方卡表網站可以送兩種：卡片資料（colors）和卡片效果（detail）
    const real = d.shop === shop ? shop : shop === "colors" && d.shop === "detail" ? "detail" : null;
    if (!real) return;
    const reply = (m) => { try { e.source && e.source.postMessage(m, e.origin); } catch (err) {} };
    return handleImport(real, d, reply);
  }

  async function handleImport(shop, d, reply) {
    if (!d || typeof d.batch !== "string") return;
    if (d.type === "ua-query" && shop === "detail") {
      // 匯入程式問：哪些卡的效果已經抓過（只抓新的）
      await importsReady;
      // 已經抓過的卡＝有效果資料，而且（有必要エナジー資料，或官方卡表已經有它的顏色・費用）
      // 店家都還沒有的卡，要有卡名才算抓過（舊資料沒存卡名，重抓一次才能在網站先顯示）
      const ef = effImports();
      const dtI = (ef.detail && ef.detail.items) || {}, coI = (ef.colors && ef.colors.items) || {};
      const inShop = new Set(CARDS.filter((c) => Object.keys(c.offers).length).map((c) => c.num));
      return reply({ type: "ua-done", batch: d.batch, known: Object.keys(dtI).filter((k) => ((dtI[k][7] && dtI[k][7] !== "") || coI[k]) && (inShop.has(k) || dtI[k][9])) });
    }
    if (d.type === "ua-query") {
      // 匯入程式問：官方卡表哪些作品已經抓過（這一版起才有費用資料）
      await importsReady;
      const c = effImports().colors;
      return reply({ type: "ua-done", batch: d.batch, known: Object.keys((c && c.titles) || {}) });
    }
    if (d.type !== "ua-import") return;
    await importsReady; // 確保先載入舊資料再合併
    if (seenBatches.has(d.batch)) return reply({ type: "ua-done", batch: d.batch });
    seenBatches.add(d.batch);
    const n = mergeImport(shop, Array.isArray(d.items) ? d.items : [], d.sets, d.titles, d.bp);
    importCounts[shop] = (importCounts[shop] || 0) + n;
    reply({ type: "ua-done", batch: d.batch, count: n });
    clearHash();

    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refreshAll, 400);

    if (!d.final) {
      const lines = Object.entries(importCounts).map(([s, c]) => `${SOURCE_NAME(s)}：已匯入 ${c.toLocaleString()} 筆`);
      showImportOverlay(`正在接收資料…\n${lines.join("\n")}`);
      return;
    }
    const total = importCounts[shop] || 0;
    delete importCounts[shop];
    switchView("settings");
    let msg = `已從 ${SOURCE_NAME(shop)} 匯入 ${total.toLocaleString()} 筆${shop === "colors" ? "卡片資料" : shop === "detail" ? "" : "價格"}`;
    if (gh && gh.token) {
      showImportOverlay(msg + "\n同步到 GitHub 中…");
      const r = await syncToGitHub();
      msg += "\n" + r.msg;
      reply({ type: "ua-synced", ok: r.ok, msg: r.msg });
    } else {
      msg += "\n（尚未設定 GitHub 同步，資料只存在這台電腦）";
      reply({ type: "ua-synced", ok: false, msg: "尚未設定 GitHub 同步，資料只存在這台電腦" });
    }
    showImportOverlay(msg, false);
    hideImportOverlay(4000);
    renderSettings();
  }

  function announceReady() {
    if (!window.opener) return;
    for (const o of Object.keys(SHOP_ORIGINS)) { try { window.opener.postMessage({ type: "ua-ready" }, o); } catch (e) {} }
  }
  function startImportMode() {
    showImportOverlay("等待匯入資料…");
    announceReady();
    overlayTimer = setTimeout(() => {
      if ($("#importMsg").textContent.startsWith("等待")) { $("#importOverlay").hidden = true; clearHash(); }
    }, 30000);
  }

  /* ======================= GitHub 同步 ======================= */
  let gh = store.get(LS.gh, null); // { owner, repo, branch, token }

  // 「管理用電腦」：有設定 GitHub 金鑰，或用 網址#admin 打開過。其他裝置的設定頁只顯示價格資料。
  function isAdmin() {
    return !!(gh && gh.token) || store.get(LS.admin, false) === true;
  }
  function applyAdminMode() {
    if (location.hash === "#admin") {
      store.set(LS.admin, true);
      history.replaceState(null, "", location.pathname + location.search);
    }
    document.body.classList.toggle("admin", isAdmin());
  }

  function guessRepo() {
    const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
    if (!m) return { owner: "", repo: "" };
    const first = location.pathname.split("/").filter(Boolean)[0];
    return { owner: m[1], repo: first && !/\.html?$/.test(first) ? first : `${m[1]}.github.io` };
  }

  async function ghFetch(cfg, path, opts = {}) {
    return fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${path}`, {
      ...opts,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(opts.headers || {}),
      },
    });
  }

  function toBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  /* ---------- T 表連結：data/links.json（管理端在網站上新增、修改，存到 GitHub） ---------- */
  let tierLinks = [], tierDirty = false, tierOpen = false;
  const safeUrl = (u) => { try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (e) { return ""; } };
  async function loadTier() {
    try {
      // 管理端直接讀 GitHub 上最新的檔案：網站本身會暫存最多 10 分鐘，讀到舊的再修改會把剛發布的蓋掉
      let r = null;
      if (gh && gh.token) {
        r = await ghFetch(gh, `/contents/data/links.json?ref=${encodeURIComponent(gh.branch)}`, { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" }).catch(() => null);
        if (r && !r.ok) r = null;
      }
      if (!r) r = await fetch("data/links.json", { cache: "no-cache" });
      const d = r.ok ? await r.json() : null;
      tierLinks = Array.isArray(d && d.tier) ? d.tier.filter((x) => x && x.name && safeUrl(x.url)) : [];
    } catch (e) { tierLinks = []; }
    tierDirty = false;
  }
  // 每次新增、修改、刪除、排序後自動發布（1 秒內連續操作只發布一次），避免忘了按「儲存並發布」
  let tierTimer = null;
  function tierChanged() {
    tierDirty = true;
    renderTier();
    clearTimeout(tierTimer);
    tierTimer = setTimeout(saveTier, 1000);
  }
  window.addEventListener("beforeunload", (e) => { if (tierDirty) { e.preventDefault(); e.returnValue = ""; } });
  function renderTier() {
    const ul = $("#tierList");
    ul.textContent = "";
    const admin = isAdmin();
    tierLinks.forEach((x, i) => {
      const li = el("li", { class: "tier-item" });
      li.append(el("a", { href: safeUrl(x.url), target: "_blank", rel: "noopener noreferrer", class: "tier-link" },
        el("b", { text: x.name }), el("span", { class: "tier-host", text: (() => { try { return new URL(x.url).hostname.replace(/^www\./, ""); } catch (e) { return ""; } })() })));
      if (admin) {
        const act = (label, fn, cls = "") => el("button", { type: "button", class: "btn tiny " + cls, onclick: () => { const before = JSON.stringify(tierLinks); fn(); if (JSON.stringify(tierLinks) !== before) tierChanged(); } }, label);
        li.append(el("div", { class: "tier-ops" },
          act("↑", () => { if (i > 0) [tierLinks[i - 1], tierLinks[i]] = [tierLinks[i], tierLinks[i - 1]]; }),
          act("↓", () => { if (i < tierLinks.length - 1) [tierLinks[i + 1], tierLinks[i]] = [tierLinks[i], tierLinks[i + 1]]; }),
          act("改", () => {
            const n = prompt("顯示名稱", x.name); if (n === null) return;
            const u = prompt("網址", x.url); if (u === null) return;
            if (!n.trim() || !safeUrl(u)) return toast("名稱不能空白，網址要是 http 或 https 開頭");
            tierLinks[i] = { name: n.trim().slice(0, 60), url: safeUrl(u) };
          }),
          act("刪", () => { tierLinks.splice(i, 1); }, "danger")));
      }
      ul.append(li);
    });
    $("#tierEmpty").hidden = tierLinks.length > 0;
    if (tierDirty && !$("#tierMsg").textContent) $("#tierMsg").textContent = "有修改還沒發布";
  }
  async function saveTier() {
    if (!gh || !gh.token) { $("#tierMsg").textContent = "這台電腦沒有設定 GitHub 金鑰，修改沒辦法發布，關掉網頁就會不見。請在有金鑰的電腦上修改。"; return; }
    const btn = $("#tierSave");
    btn.disabled = true;
    $("#tierMsg").textContent = "發布中…";
    try {
      const path = "/contents/data/links.json";
      const ref = `?ref=${encodeURIComponent(gh.branch)}`;
      const cur = await ghFetch(gh, path + ref, { cache: "no-store" });
      const sha = cur.ok ? (await cur.json()).sha : null;
      const body = { message: `更新 T 表連結 ${new Date().toLocaleString("zh-TW", { hour12: false })}`, content: toBase64(JSON.stringify({ tier: tierLinks }, null, 1)), branch: gh.branch };
      if (sha) body.sha = sha;
      const r = await ghFetch(gh, path, { method: "PUT", body: JSON.stringify(body) });
      if (!r.ok) throw new Error("GitHub 回應 " + r.status);
      tierDirty = false;
      $("#tierMsg").textContent = `已發布（共 ${tierLinks.length} 個），大約 1～10 分鐘後所有人都看得到。`;
    } catch (e) {
      $("#tierMsg").textContent = "發布失敗：" + e.message + "。請按「儲存並發布」再試一次。";
    } finally { btn.disabled = false; }
  }
  function initTier() {
    const open = async () => {
      $("#tierModal").hidden = false;
      document.body.classList.add("modal-open");
      if (!tierOpen) { tierOpen = true; try { history.pushState({ uaTier: 1 }, ""); } catch (e) {} }
      if (!tierDirty) { $("#tierEmpty").hidden = true; $("#tierList").textContent = "載入中…"; await loadTier(); }
      renderTier();
    };
    const close = (fromHistory) => {
      if (!tierOpen) return;
      if (tierDirty && !fromHistory && !confirm("T 表有修改還沒發布成功，關掉的話這些修改會在重新整理後不見。確定要關閉嗎？")) return;
      tierOpen = false;
      $("#tierModal").hidden = true;
      if (!modalKey) document.body.classList.remove("modal-open");
      if (!fromHistory && history.state && history.state.uaTier) { try { history.back(); } catch (e) {} }
    };
    $("#tierBtn").addEventListener("click", open);
    $("#tierClose").addEventListener("click", () => close());
    $("#tierModal").addEventListener("click", (e) => { if (e.target.id === "tierModal") close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && tierOpen) close(); });
    window.addEventListener("popstate", () => { if (tierOpen) close(true); });
    $("#tierAdd").addEventListener("click", () => {
      const n = $("#tierName").value.trim(), u = safeUrl($("#tierUrl").value);
      if (!n) return toast("請輸入顯示名稱");
      if (!u) return toast("網址要是 http 或 https 開頭");
      tierLinks.push({ name: n.slice(0, 60), url: u });
      $("#tierName").value = ""; $("#tierUrl").value = "";
      tierChanged();
    });
    $("#tierSave").addEventListener("click", saveTier);
  }

  async function testGitHub(cfg) {
    const r = await ghFetch(cfg, "");
    if (r.status === 401) throw new Error("金鑰無效或已過期");
    if (r.status === 404) throw new Error("找不到這個專案，請確認帳號和專案名稱，以及金鑰有選到這個專案");
    if (!r.ok) throw new Error(`GitHub 回應錯誤（${r.status}）`);
    const info = await r.json();
    if (info.permissions && !info.permissions.push) throw new Error("金鑰沒有寫入權限（Contents 要選 Read and write）");
    return info.default_branch || "main";
  }

  // 同步排隊進行：三家同時完成時，一家一家依序同步，不會跳過
  let syncRunning = null;
  async function syncToGitHub(replaceShop) {
    while (syncRunning) { try { await syncRunning; } catch (e) {} }
    syncRunning = doSync(replaceShop);
    try { return await syncRunning; } finally { syncRunning = null; }
  }
  async function doSync(replaceShop) {
    if (!gh || !gh.token) return { ok: false, msg: "尚未設定 GitHub 同步" };
    try {
      // 把同一台電腦其他分頁剛存的資料也一起帶上
      imports = mergeImportSets(imports, await readLocalImports());
      for (let attempt = 1; attempt <= 3; attempt++) {
        // 1. 取得 GitHub 上目前的檔案（sha 用來避免覆蓋別人剛寫入的內容）
        let sha = null, remote = {};
        const ls = await ghFetch(gh, `/contents/data?ref=${encodeURIComponent(gh.branch)}`, { cache: "no-store" });
        if (ls.status === 401) return { ok: false, msg: "GitHub 金鑰無效或已過期，請到「匯入・設定」重新設定" };
        if (ls.ok) {
          const f = (await ls.clone().json()).find((x) => x.name === "imports.json");
          if (f) {
            sha = f.sha;
            const raw = await ghFetch(gh, `/contents/data/imports.json?ref=${encodeURIComponent(gh.branch)}`,
              { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" });
            if (raw.ok) { try { remote = await raw.json(); } catch (e) { remote = {}; } }
          }
        }
        // 卡片效果另外放在 data/detail.json（約 3MB，網站先載價格、效果之後再補，打開比較快）
        let dsha = null, dremote = {};
        const df = ls.ok ? (await ls.clone().json()).find((x) => x.name === "detail.json") : null;
        if (df) {
          dsha = df.sha;
          const raw = await ghFetch(gh, `/contents/data/detail.json?ref=${encodeURIComponent(gh.branch)}`,
            { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" });
          if (raw.ok) { try { dremote = await raw.json(); } catch (e) { dremote = {}; } }
        }
        if (dremote.detail) remote.detail = remote.detail ? mergeImportSets({ detail: dremote.detail }, { detail: remote.detail }).detail : dremote.detail;
        // 2. 合併後寫回
        const merged = mergeImportSets(remote, imports, replaceShop);
        const detailPart = merged.detail ? { detail: merged.detail } : null;
        const mainPart = { ...merged };
        delete mainPart.detail;
        if (detailPart && JSON.stringify(detailPart) !== JSON.stringify(dremote)) {
          const dbody = { message: `同步卡片效果 ${new Date().toLocaleString("zh-TW", { hour12: false })}`, content: toBase64(JSON.stringify(detailPart)), branch: gh.branch };
          if (dsha) dbody.sha = dsha;
          const dput = await ghFetch(gh, "/contents/data/detail.json", { method: "PUT", body: JSON.stringify(dbody) });
          if (dput.status === 409 || dput.status === 422) continue;
          if (!dput.ok) return { ok: false, msg: `卡片效果同步失敗（GitHub 回應 ${dput.status}）` };
        }
        const body = {
          message: `同步匯入價格 ${new Date().toLocaleString("zh-TW", { hour12: false })}`,
          content: toBase64(JSON.stringify(mainPart)),
          branch: gh.branch,
        };
        if (sha) body.sha = sha;
        const put = await ghFetch(gh, "/contents/data/imports.json", { method: "PUT", body: JSON.stringify(body) });
        if (put.ok) {
          remoteImports = merged;
          return { ok: true, msg: "已同步到 GitHub，手機約 1～2 分鐘後就看得到" };
        }
        if (put.status === 409 || put.status === 422) continue; // 剛好有人同時寫入，重試
        if (put.status === 401) return { ok: false, msg: "GitHub 金鑰無效或已過期，請重新設定" };
        if (put.status === 403 || put.status === 404) return { ok: false, msg: "金鑰沒有這個專案的寫入權限" };
        return { ok: false, msg: `同步失敗（GitHub 回應 ${put.status}）` };
      }
      return { ok: false, msg: "同步失敗，請稍後在「匯入・設定」按「立即同步」" };
    } catch (e) {
      return { ok: false, msg: "連不到 GitHub，請確認網路後按「立即同步」" };
    }
  }

  function renderGitHub() {
    const g = gh || {};
    const guess = guessRepo();
    const editing = ["ghOwner", "ghRepo", "ghToken"].includes(document.activeElement && document.activeElement.id);
    if (!editing) {
      $("#ghOwner").value = g.owner || guess.owner;
      $("#ghRepo").value = g.repo || guess.repo;
    }
    $("#ghToken").placeholder = g.token ? "已儲存（要更換才需要重新貼上）" : "github_pat_ 開頭的金鑰";
    $("#ghState").textContent = g.token ? `✅ 已設定：${g.owner}/${g.repo}（${g.branch}）` : "尚未設定";
    $("#ghSync").hidden = !g.token;
    $("#ghRemove").hidden = !g.token;
  }

  async function saveGitHub() {
    // 全形英數字轉半形、去掉空白和看不見的字元（中文輸入法或複製時常混進來）
    const clean = (v) => String(v || "")
      .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/[\s\u200B-\u200D\u2060\uFEFF\u3000]/g, "");
    const owner = clean($("#ghOwner").value), repo = clean($("#ghRepo").value);
    const typed = clean($("#ghToken").value);
    const token = typed || (gh && gh.token) || "";
    if (!owner || !repo || !token) return toast("請填好帳號、專案名稱和金鑰");
    const badField = [["帳號", owner], ["專案名稱", repo], ["金鑰", token]].find(([, v]) => !/^[\x21-\x7E]+$/.test(v));
    if (badField) {
      $("#ghState").textContent = `❌ ${badField[0]}裡有中文或全形字。請把輸入法切成英文，重新複製貼上（只要 github_pat_ 開頭的那一串）。`;
      return;
    }
    if (typed && !/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(typed)) {
      $("#ghState").textContent = "❌ 這看起來不是 GitHub 金鑰。金鑰應該是 github_pat_ 開頭、只有英文數字和底線的一長串。";
      return;
    }
    $("#ghState").textContent = "測試連線中…";
    try {
      const branch = await testGitHub({ owner, repo, token });
      gh = { owner, repo, branch, token };
      store.set(LS.gh, gh);
      applyAdminMode();
      $("#ghToken").value = "";
      renderGitHub();
      toast("連線成功，開始同步…");
      const r = await syncToGitHub();
      toast(r.msg, 4000);
    } catch (e) {
      $("#ghState").textContent = "❌ " + e.message;
    }
  }

  async function loadRemoteImports() {
    try {
      const r = await fetch("data/imports.json", { cache: "no-cache" });
      if (r.ok) remoteImports = (await r.json()) || {};
    } catch (e) { /* 還沒有共用資料 */ }
  }
  // 卡片效果（data/detail.json）比較大，畫面先出來再在背景補上
  async function loadRemoteDetail() {
    try {
      const r = await fetch("data/detail.json", { cache: "no-cache" });
      if (!r.ok) return false;
      const d = await r.json();
      if (!d || !d.detail) return false;
      remoteImports.detail = remoteImports.detail ? mergeImportSets({ detail: d.detail }, { detail: remoteImports.detail }).detail : d.detail;
      return true;
    } catch (e) { return false; }
  }

  /* ======================= 設定畫面 ======================= */
  function renderSettings() {
    const box = $("#shopStatus");
    box.textContent = "";
    const eff = effImports();
    for (const shop of DATA_KEYS) {
      const inf = eff[shop];
      const n = inf ? Object.keys(inf.items || {}).length : 0;
      const canClear = n && isAdmin() && (imports[shop] || (gh && gh.token));
      box.append(el("div", { class: "shop-line" + (shop === "colors" ? " colors" : ""), style: `--c: var(--${shop})` },
        el("div", {}, el("span", { class: "nm", text: SOURCE_NAME(shop) }),
          el("small", { text: n ? `${n.toLocaleString()} 筆・最後匯入 ${new Date(inf.t).toLocaleString()}` : "還沒有匯入" })),
        canClear ? el("button", {
          class: "btn small ghost danger", text: "清除",
          onclick: async () => {
            const both = gh && gh.token;
            if (!(await confirmBox(`確定清除 ${SOURCE_NAME(shop)} 的匯入資料？${both ? "（GitHub 上的共用資料也會一起清除）" : ""}`))) return;
            delete imports[shop];
            await saveImports(shop);
            if (both) {
              const r = await syncToGitHub(shop);
              toast(r.ok ? "已清除，手機稍後也會更新" : r.msg, 4000);
            }
            refreshAll();
          },
        }) : el("span")));
    }
    renderGitHub();
  }

  async function setupBookmarklet() {
    const a = $("#bookmarklet");
    try {
      const src = await fetch("importer.js", { cache: "no-cache" }).then((r) => r.text());
      const site = location.origin + location.pathname.replace(/index\.html$/, "");
      a.href = "javascript:" + encodeURIComponent(src.split("__SITE__").join(site));
      a.addEventListener("click", (e) => { e.preventDefault(); toast("請把這個按鈕「拖曳」到書籤列，不要直接點"); });
    } catch (e) {
      a.removeAttribute("href");
      a.textContent = "書籤載入失敗，請重新整理頁面";
    }
  }

  function backup() {
    const data = { app: "ua-price", v: 1, at: new Date().toISOString(), decks, current: currentId, imports };
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: `UA比價備份_${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function restore(file) {
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== "ua-price") throw new Error("bad");
      if (!(await confirmBox("還原會用備份檔的內容合併目前的卡組與匯入價格，確定嗎？"))) return;
      // 卡組：同 id 以較新的為準
      const map = new Map(decks.map((d) => [d.id, d]));
      for (const d of data.decks || []) {
        const cur = map.get(d.id);
        if (!cur || (d.t || 0) > (cur.t || 0)) map.set(d.id, d);
      }
      decks = [...map.values()];
      // 匯入價格：每筆以較新的為準
      for (const shop of DATA_KEYS) {
        const src = data.imports && data.imports[shop];
        if (!src) continue;
        const ti = shop === "colors" ? 1 : 4;
        const dst = (imports[shop] = imports[shop] || { items: {} });
        for (const [k, it] of Object.entries(src.items || {})) {
          if (!dst.items[k] || (it[ti] || 0) > (dst.items[k][ti] || 0)) dst.items[k] = it;
        }
        dst.t = Math.max(dst.t || 0, src.t || 0);
        if (src.sets) dst.sets = { ...(dst.sets || {}), ...src.sets };
      }
      store.set(LS.decks, decks);
      await saveImports();
      if (!decks.find((d) => d.id === currentId)) currentId = decks[0].id;
      refreshAll();
      toast("還原完成");
    } catch (e) {
      toast("這不是有效的備份檔");
    }
  }

  /* ======================= 畫面切換與事件 ======================= */
  function switchView(v) {
    if (v === "play" && !isAdmin()) v = "search"; // 對戰模擬器目前只開放管理端
    // 只換掉 view-xxx，保留 admin、modal-open 等其他狀態
    document.body.classList.remove("view-search", "view-deck", "view-settings", "view-play");
    if (v === "play") renderPlayPanel();
    document.body.classList.add("view-" + v);
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === v));
    window.scrollTo({ top: 0 });
  }

  function renderPlayPanel() {
    const fill = (sel, keep) => {
      const old = keep || sel.value;
      sel.textContent = "";
      for (const d of decks) sel.append(el("option", { value: d.id, text: d.name }));
      sel.value = decks.some((d) => d.id === old) ? old : currentId;
    };
    fill($("#playDeck"), $("#playDeck").value || currentId);
    fill($("#playDeckB"), $("#playDeckB").value || currentId);
    const info = (id) => {
      const a = analyze(entriesOf(id));
      return { n: a.main, t: `主卡組 ${a.main} 張` + (a.main === 50 ? "（符合規則）" : a.main < 15 ? "，至少要 15 張" : "（正式規則要 50 張，還是可以練習）") };
    };
    const A = info($("#playDeck").value), B = info($("#playDeckB").value);
    $("#playInfo").textContent = `玩家 A：${A.t}`;
    $("#playInfoB").textContent = `玩家 B：${B.t}`;
    $("#btnPlay").disabled = A.n < 15 || B.n < 15;
  }

  async function loadRate(force) {
    if (!force && rate.ok && Date.now() - rate.t < 12 * 3600 * 1000) return true; // 12 小時內抓過就用存的
    try {
      const j = await (await fetch(RATE_URL, { cache: "no-store" })).json();
      const r = j && j.result === "success" && j.rates && +j.rates.TWD;
      if (!(r > 0)) throw new Error("bad");
      rate = { r, t: Date.now(), src: j.time_last_update_utc ? Date.parse(j.time_last_update_utc) : Date.now(), ok: true };
      try { localStorage.setItem("ua.rate", JSON.stringify(rate)); } catch (e) {}
      return true;
    } catch (e) { return false; }
  }
  function renderCurrency() {
    const b = $("#curBtn");
    b.setAttribute("aria-pressed", showTwd ? "true" : "false");
    b.querySelector("em").textContent = "";
    b.querySelector("em").append(el("span", { class: "long", text: showTwd ? "顯示日幣" : "換算台幣" }), el("span", { class: "short", text: showTwd ? "日幣" : "台幣" }));
    const bar = $("#rateBar");
    bar.hidden = !showTwd;
    if (!showTwd) return;
    bar.textContent = "";
    const when = rate.src ? new Date(rate.src).toLocaleDateString() : "";
    bar.append("日幣價格已換算成台幣（標 ≈ 的是換算的，實際以店家日幣標價為準）：",
      el("b", { text: `1 日圓 ≈ ${rate.r.toFixed(4)} 台幣` }),
      rate.ok ? `（${when} 匯率）・` : "（抓不到即時匯率，先用約略值）・",
      el("a", { href: "https://www.exchangerate-api.com", target: "_blank", rel: "noopener" }, "Rates By Exchange Rate API"));
  }
  async function toggleCurrency() {
    showTwd = !showTwd;
    try { localStorage.setItem("ua.currency", showTwd ? "twd" : "jpy"); } catch (e) {}
    if (showTwd) {
      const ok = await loadRate(false);
      if (!ok && !rate.ok) toast("抓不到即時匯率，先用 1 日圓 ≈ 0.21 台幣");
    }
    renderCurrency();
    renderModal();
    runSearch();
    renderDeck();
  }

  function refreshAll() {
    buildCards();
    renderColorChips();
    renderCostChips();
    renderStamp();
    renderModal();
    fillFilters();
    runSearch();
    renderDeck();
    renderSettings();
  }

  function bindEvents() {
    document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => switchView(t.dataset.view)));
    let timer;
    $("#q").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(runSearch, 180); });
    ["#fSet", "#fRar", "#fSort", "#fStock"].forEach((s) => $(s).addEventListener("change", runSearch));
    $("#more").addEventListener("click", showMore);

    $("#deckSelect").addEventListener("change", (e) => {
      currentId = e.target.value;
      store.set(LS.current, currentId);
      renderDeck();
      renderResultsCounts();
    });
    document.querySelector(".deck-actions").addEventListener("click", async (e) => {
      const act = e.target.dataset.act;
      if (!act) return;
      if (act === "new") {
        const name = await ask("新卡組的名稱", `卡組 ${decks.length + 1}`);
        if (!name) return;
        const d = newDeck(name);
        decks.push(d);
        currentId = d.id;
      } else if (act === "rename") {
        const name = await ask("卡組名稱", deck().name);
        if (!name) return;
        deck().name = name;
      } else if (act === "copy") {
        const src = deck();
        const d = newDeck(src.name + "（複製）");
        d.cards = { ...src.cards };
        d.meta = { ...src.meta };
        decks.push(d);
        currentId = d.id;
      } else if (act === "delete") {
        if (!(await confirmBox(`確定刪除「${deck().name}」？`))) return;
        decks = decks.filter((d) => d.id !== currentId);
        if (!decks.length) decks.push(newDeck("我的卡組"));
        currentId = decks[0].id;
      }
      saveDecks();
      renderDeck();
      renderResultsCounts();
    });
    $("#btnCheapest").addEventListener("click", swapToCheapest);
    $("#btnPriciest").addEventListener("click", swapToPriciest);
    $("#btnHand").addEventListener("click", openHand);
    $("#btnPlay").addEventListener("click", () => { if (window.UAPlay) UAPlay.start($("#playDeck").value, $("#playDeckB").value, $("#playAI").checked); });
    $("#playDeck").addEventListener("change", renderPlayPanel);
    $("#playDeckB").addEventListener("change", renderPlayPanel);
    $("#handClose").addEventListener("click", () => closeHand());
    $("#handModal").addEventListener("click", (e) => { if (e.target.id === "handModal") closeHand(); });
    $("#handNew").addEventListener("click", handNewGame);
    $("#handMull").addEventListener("click", handMulligan);
    $("#handDraw").addEventListener("click", handDraw);
    $("#btnClear").addEventListener("click", async () => {
      if (!Object.keys(deck().cards).length) return;
      if (!(await confirmBox(`確定清空「${deck().name}」的所有卡片？`))) return;
      deck().cards = {};
      deck().meta = {};
      saveDecks();
      renderDeck();
      renderResultsCounts();
    });
    $("#btnText").addEventListener("click", () => {
      if (!Object.keys(deck().cards).length) return toast("卡組是空的");
      copyText(deckText(), "已複製卡組清單");
    });
    $("#btnImage").addEventListener("click", exportImage);
    $("#btnCode").addEventListener("click", () => {
      if (!Object.keys(deck().cards).length) return toast("卡組是空的");
      copyText(encodeDeck(), "已複製卡組代碼");
    });
    $("#btnLoadCode").addEventListener("click", async () => {
      const code = await ask("貼上卡組代碼（UA1: 開頭）");
      if (!code) return;
      try {
        const obj = decodeDeck(code);
        const d = newDeck(obj.n || "匯入的卡組");
        for (const [k, q] of obj.c) {
          if (typeof k !== "string" || !(q > 0)) continue;
          d.cards[k] = Math.min(+q, 99);
          const c = BYKEY.get(k);
          if (c) d.meta[k] = [c.num, c.rar, c.name, c.set, c.id];
        }
        decks.push(d);
        currentId = d.id;
        saveDecks();
        renderDeck();
        renderResultsCounts();
        toast(`已匯入「${d.name}」`);
      } catch (e) {
        toast("代碼格式不正確");
      }
    });
    // 點卡片 → 放大視窗（點到按鈕、連結時不算）
    const onRowClick = (e) => {
      if (e.target.closest("button, a, input, select")) return;
      const row = e.target.closest(".card-row[data-k]");
      if (row) openCard(row.dataset.k);
    };
    const onRowKey = (e) => {
      if (e.key !== "Enter" || e.target.closest("button, a")) return;
      const row = e.target.closest(".card-row[data-k]");
      if (row) openCard(row.dataset.k);
    };
    ["#results", "#deckList"].forEach((s) => { $(s).addEventListener("click", onRowClick); $(s).addEventListener("keydown", onRowKey); });
    $("#cmClose").addEventListener("click", () => closeCard());
    $("#cardModal").addEventListener("click", (e) => { if (e.target.id === "cardModal") closeCard(); });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (imgViewOpen) closeImageView();
      else if (zoomOpen) closeZoom(); // 先關放大的卡圖，再按一次才關卡片視窗
      else if (modalKey) closeCard();
      else if (hand.open) closeHand();
      else if (window.UAPlay && UAPlay.isOpen()) UAPlay.esc();
    });
    window.addEventListener("popstate", () => {
      if (zoomPopSkip) { zoomPopSkip = false; return; }
      if (imgViewOpen) closeImageView(true);
      else if (zoomOpen) closeZoom(true);
      else if (modalKey) closeCard(true);
      else if (hand.open) closeHand(true);
      else if (window.UAPlay && UAPlay.isOpen()) UAPlay.back();
    });
    // 使用說明
    let helpOpen = false;
    const openHelp = () => {
      $("#helpHint").hidden = true;
      store.set(LS.help, true);
      $("#helpModal").hidden = false;
      document.body.classList.add("modal-open");
      if (!helpOpen) { helpOpen = true; try { history.pushState({ uaHelp: 1 }, ""); } catch (e) {} }
      setTimeout(() => $("#helpClose").focus(), 30);
    };
    const closeHelp = (fromHistory) => {
      if (!helpOpen) return;
      helpOpen = false;
      $("#helpModal").hidden = true;
      if (!modalKey) document.body.classList.remove("modal-open");
      if (!fromHistory && history.state && history.state.uaHelp) { try { history.back(); } catch (e) {} }
    };
    $("#helpBtn").addEventListener("click", openHelp);
    initTier();
    $("#curBtn").addEventListener("click", toggleCurrency);
    renderCurrency();
    if (showTwd) loadRate(false).then(() => { renderCurrency(); renderModal(); runSearch(); renderDeck(); });
    $("#helpHintOpen").addEventListener("click", openHelp);
    $("#helpHintClose").addEventListener("click", () => { $("#helpHint").hidden = true; store.set(LS.help, true); });
    $("#helpClose").addEventListener("click", () => closeHelp());
    $("#helpModal").addEventListener("click", (e) => { if (e.target.id === "helpModal") closeHelp(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && helpOpen) closeHelp(); });
    window.addEventListener("popstate", () => { if (helpOpen) closeHelp(true); });
    if (!store.get(LS.help, false) && location.hash !== "#import") $("#helpHint").hidden = false;
    $("#ghSave").addEventListener("click", saveGitHub);
    $("#btnFullSet").addEventListener("click", addFullSet);
    $("#fSetOrder").addEventListener("click", () => {
      store.set("ua.setOrder", store.get("ua.setOrder", "new") === "old" ? "new" : "old");
      fillFilters();
    });
    $("#ghSync").addEventListener("click", async () => {
      $("#ghState").textContent = "同步中…";
      const r = await syncToGitHub();
      renderGitHub();
      toast(r.msg, 4000);
    });
    $("#ghRemove").addEventListener("click", async () => {
      if (!(await confirmBox("確定移除這台電腦上的 GitHub 金鑰？（已同步的價格不會被刪除）"))) return;
      gh = null;
      try { localStorage.removeItem(LS.gh); localStorage.removeItem(LS.admin); } catch (e) {}
      applyAdminMode();
      renderSettings();
      if (!isAdmin()) switchView("search");
    });
    $("#btnBackup").addEventListener("click", backup);
    $("#restoreFile").addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (f) restore(f);
      e.target.value = "";
    });
    if (channel) {
      let t;
      channel.onmessage = (e) => {
        if (!e.data || e.data.type !== "imports-changed") return;
        clearTimeout(t);
        const cleared = e.data.cleared || [];
        for (const shop of cleared) delete imports[shop];
        t = setTimeout(async () => {
          // 用「合併」而不是「取代」，這個分頁正在接收的資料才不會被舊版本蓋掉
          imports = mergeImportSets(imports, await readLocalImports());
          refreshAll();
        }, 500);
      };
    }
    // 其他分頁修改了資料時同步
    window.addEventListener("storage", (e) => {
      if (!Object.values(LS).includes(e.key)) return;
      decks = store.get(LS.decks, decks);
      if (!decks.find((d) => d.id === currentId)) currentId = decks[0].id;
      refreshAll();
    });
  }

  /* ======================= 啟動 ======================= */
  let importsReady = Promise.resolve();
  async function init() {
    // 載入過程中出錯：把原因顯示在標題下面（不然只會一直停在「載入中…」）
    const showErr = (msg) => { const st = $("#dataStamp"); if (st && /載入中|下載價格資料中/.test(st.textContent)) st.textContent = "載入失敗：" + msg + "（請關掉重開）"; };
    window.addEventListener("error", (e) => showErr(e.message || "未知錯誤"));
    window.addEventListener("unhandledrejection", (e) => showErr((e.reason && e.reason.message) || String(e.reason)));
    applyAdminMode();
    importsReady = loadLocalImports();
    bindEvents();
    renderDeck();
    setupBookmarklet();
    window.addEventListener("message", onImportMessage);
    window.addEventListener("hashchange", () => {
      if (location.hash === "#import") startImportMode();
      if (location.hash === "#admin") { applyAdminMode(); renderSettings(); switchView("settings"); }
    });
    if (location.hash === "#import") startImportMode();
    // 手機有時候瀏覽器內部資料庫會卡住、或網路很慢：最多等一下就先往下走，不要一直停在「載入中…」
    const within = (p, ms) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);
    $("#dataStamp").textContent = "下載價格資料中…";
    await Promise.all([within(importsReady, 5000), within(loadRemoteImports(), 45000)]);
    try {
      // 舊的伺服器抓價資料（目前遊々亭擋伺服器連線，通常是空的）
      const r = await fetch("data/cards.json", { cache: "no-cache" });
      if (r.ok) DATA = await r.json();
    } catch (e) { /* 沒有也沒關係 */ }
    DATA.sets = DATA.sets || {};
    // 畫面出來之後，背景補上卡片效果，再重畫一次
    setTimeout(async () => {
      const loadLinks = (async () => {
        try {
          // Hobby Station 商品頁網址備份（被 UPTCG 價格蓋掉的卡，連結還是指回 Hobby Station 商品頁）
          const r = await fetch("data/hs-links.json", { cache: "no-cache" });
          if (r.ok) { HS_LINKS = (await r.json()) || {}; return true; }
        } catch (e) { /* 沒有也沒關係 */ }
        return false;
      })();
      const [a, b] = await Promise.all([loadRemoteDetail(), loadLinks]);
      if (a || b) { try { refreshAll(); } catch (e) {} }
    }, 50);
    try {
      refreshAll();
    } catch (e) {
      // 出錯時把原因寫出來，方便回報
      $("#dataStamp").textContent = "載入失敗：" + (e && e.message ? e.message : e);
      $("#notice").hidden = false;
      $("#notice").textContent = "資料載入時出錯了。請把網頁關掉重開；如果還是一樣，請截圖這段文字回報：" + (e && e.stack ? String(e.stack).split("\n").slice(0, 3).join(" / ") : e);
    }
  }

  function renderStamp() {
    const eff = effImports();
    const times = IMPORT_SHOPS.map((s) => (eff[s] && eff[s].t) || 0);
    if (DATA.updated) times.push(new Date(DATA.updated).getTime());
    const latest = Math.max(...times);
    const fmt = (t) => new Date(t).toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    $("#dataStamp").textContent = latest ? `價格最後更新 ${fmt(latest)}` : "還沒有價格資料";
    const empty = !CARDS.length;
    $("#notice").hidden = !empty;
    if (empty) $("#notice").textContent = isAdmin()
      ? "還沒有價格資料。請用電腦到「匯入・設定」分頁設定書籤，先從遊々亭匯入（卡片清單和卡圖也會一起匯入）。"
      : "價格資料還沒準備好，請稍後再來看看。";
  }

  // 給練習對戰桌（play.js）用的共用工具
  const entriesOf = (id) => {
    const d = decks.find((x) => x.id === id) || deck();
    return Object.entries(d.cards).map(([k, q]) => ({ c: cardFor(k), q }));
  };
  window.UA = {
    fxSplit: (t) => String(t).split(/(\[[^\]]{1,20}\])/),
    $, el, toast, deckEntries, isAP, imgCandidates, officialList, setImgChain, openZoom,
    deckName: () => deck().name, entriesOf,
    deckNameOf: (id) => (decks.find((x) => x.id === id) || deck()).name,
  };

  init();
})();
