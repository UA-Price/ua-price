/* UA 年度總結：用查價之境的卡片資料，把卡拉進 5×5 的年度總結表格，做好存成圖片 */
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    for (const c of kids) if (c != null) e.append(c);
    return e;
  };
  let toastT = null;
  const toast = (t) => { const x = $("#toast"); x.textContent = t; x.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (x.hidden = true), 2200); };

  const QUESTIONS = [
    "年初玩的牌組", "年底玩的牌組", "最常玩的牌組", "最喜歡的卡/牌組", "最喜歡的combo",
    "卡圖最好看的卡", "最想放寬限制的卡", "最想禁止的卡", "最不想上手的卡", "最不想遇上的卡",
    "最被低估的卡", "最過譽的卡", "買過最貴的卡/牌組", "買/合了但沒用到的卡", "想買但沒買的卡",
    "遇過最奇葩的牌組", "最常遇上的牌組", "最離譜的牌組", "最不喜歡的牌組", "最喜歡的CP",
    "最希望強化哪個牌組", "最希望削弱哪個牌組", "組過最強的牌", "最後悔組的牌", "組過最有趣的牌",
  ];
  const KEY = "ua.recap";
  const defState = () => ({ title: `${new Date().getFullYear()} UA年度總結`, qs: QUESTIONS.slice(), cells: QUESTIONS.map(() => null) });
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)) || defState(); } catch (e) { S = defState(); }
  if (!Array.isArray(S.qs) || S.qs.length !== 25) S.qs = QUESTIONS.slice();
  if (!Array.isArray(S.cells) || S.cells.length !== 25) S.cells = QUESTIONS.map(() => null);
  // 舊存檔是一格一張（card），改成一格最多兩張（cards）
  S.cells = S.cells.map((c) => (c && !Array.isArray(c.cards) ? { cards: c.card ? [c.card] : [], note: c.note || "" } : c));
  const cardsOf = (i) => (S.cells[i] && S.cells[i].cards) || [];
  const MAX_IN_CELL = 2;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

  /* ---------- 卡片資料（跟查價之境同一份） ---------- */
  const OFFICIAL = "https://www.unionarena-tcg.com/jp/images/cardlist/card/";
  const thumb = (u, w) => `https://wsrv.nl/?url=${encodeURIComponent(u)}&w=${w}&output=webp&q=82`;
  const KNOWN_TITLES = { UPD: "ウマ娘 プリティーダービー" };
  let CARDS = [];
  const VARIANTS = new Map();
  const titleOf = (num) => (String(num).split("/")[1] || "").split("-")[0];
  const isAP = (num) => /-AP\d+$/.test(num);

  async function loadData() {
    let imp = {}, det = {};
    try { const r = await fetch("data/imports.json", { cache: "no-cache" }); if (r.ok) imp = await r.json(); } catch (e) {}
    try { const r = await fetch("data/detail.json", { cache: "no-cache" }); if (r.ok) det = ((await r.json()) || {}).detail || {}; } catch (e) {}
    if (!det.items && imp.detail) det = imp.detail;
    const byKey = new Map();
    const ySets = (imp.yuyu && imp.yuyu.sets) || {};
    const tName = {};
    for (const shop of ["yuyu", "hs", "dora", "meru", "kpp"]) {
      const items = (imp[shop] && imp[shop].items) || {};
      for (const [k, v] of Object.entries(items)) {
        const [num, st] = k.split("|");
        if (!/^[A-Z0-9]+\/[A-Z0-9]+-(?:\d+|P)-(?:AP)?\d+$/.test(num)) continue;
        let c = byKey.get(k);
        if (!c) { c = { k, num, stars: +st || 0, name: "", rar: "", title: titleOf(num) }; byKey.set(k, c); }
        if (!c.name && typeof v[3] === "string") c.name = v[3];
        if (shop === "yuyu") {
          if (v[5]) c.rar = v[5];
          if (v[6] && ySets[v[6]] && v[6] !== "other" && !tName[c.title]) tName[c.title] = ySets[v[6]].replace(/^(NEW CARD SELECTION|プレシャスブースターパック|アドバンスドデッキ|スタートデッキ)\s*/, "").replace(/\s*Vol\.\d+$/, "");
        }
      }
    }
    const dItems = det.items || {};
    const dName = {};
    const haveNum = new Set([...byKey.values()].map((c) => c.num));
    for (const [num, dt] of Object.entries(dItems)) {
      if (dt[11] && !dName[titleOf(num)]) dName[titleOf(num)] = dt[11];
      // 店家還沒上架、只有官方資料的新卡
      if (dt[9] && !haveNum.has(num)) byKey.set(num + "|0", { k: num + "|0", num, stars: 0, name: dt[9], rar: dt[10] || "", title: titleOf(num) });
    }
    CARDS = [...byKey.values()].filter((c) => c.name);
    for (const c of CARDS) {
      const a = VARIANTS.get(c.num) || [];
      if (!a.includes(c.stars)) a.push(c.stars);
      VARIANTS.set(c.num, a);
    }
    for (const a of VARIANTS.values()) a.sort((x, y) => x - y);
    CARDS.sort((a, b) => (a.num < b.num ? -1 : a.num > b.num ? 1 : a.stars - b.stars));
    // 作品選單：照發售順序（最新在上）
    const first = {}, names = {};
    for (const c of CARDS) {
      names[c.title] = names[c.title] || dName[c.title] || tName[c.title] || KNOWN_TITLES[c.title];
      const m = c.num.match(/^(UA|EX)(\d+)(BT|ST)\//);
      if (m) { const v = (m[1] === "UA" ? 0 : 1000) + +m[2]; if (first[c.title] == null || v < first[c.title]) first[c.title] = v; }
    }
    const fT = $("#fTitle");
    Object.keys(names).filter((t) => names[t] && t !== "UAPR")
      .sort((a, b) => (first[b] ?? -1) - (first[a] ?? -1))
      .forEach((t) => fT.append(el("option", { value: t, text: names[t] })));
  }
  // 官方卡圖：平行版是 _p1、_p2…（照同卡號的版本順序）
  function imgList(c) {
    const file = OFFICIAL + c.num.replace("/", "_");
    const stars = VARIANTS.get(c.num) || [c.stars];
    const rank = Math.max(0, stars.indexOf(c.stars));
    const order = [rank];
    for (let k = Math.min(Math.max(c.stars, rank), 6); k >= 0; k--) if (!order.includes(k)) order.push(k);
    return order.slice(0, 3).map((k) => file + (k ? `_p${k}` : "") + ".png");
  }
  function setImg(img, c, w) {
    const list = imgList(c).map((u) => thumb(u, w));
    let i = 0;
    img.onerror = () => { i++; if (i < list.length) img.src = list[i]; else img.onerror = null; };
    img.src = list[0];
  }

  /* ---------- 表格 ---------- */
  let selected = null; // 下面點選的卡
  function renderGrid() {
    $("#boardTitle").textContent = S.title;
    const g = $("#grid");
    g.textContent = "";
    S.qs.forEach((q, i) => {
      const qEl = el("div", { class: "rc-q", contenteditable: "true", spellcheck: "false", text: q });
      qEl.addEventListener("input", () => { S.qs[i] = qEl.textContent.trim().slice(0, 30); save(); });
      const slot = el("div", { class: "rc-slot" + (selected ? " target" : ""), "data-i": i, onclick: () => slotClick(i) });
      const cell = S.cells[i];
      if (cell) {
        if (cell.cards.length) {
          const row = el("div", { class: "rc-imgs n" + cell.cards.length });
          cell.cards.forEach((c) => { const img = el("img", { alt: c.name, crossorigin: "anonymous" }); setImg(img, c, 300); row.append(img); });
          slot.append(row);
        }
        if (cell.note) slot.append(el("div", { class: "rc-note", text: cell.note }));
        if (!cell.cards.length) slot.classList.add("only-note");
      }
      g.append(el("div", { class: "rc-cell" }, qEl, slot));
    });
  }
  $("#boardTitle").addEventListener("input", () => { S.title = $("#boardTitle").textContent.trim().slice(0, 40); save(); });
  $("#boardTitle").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } });
  $("#grid").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.classList.contains("rc-q")) { e.preventDefault(); e.target.blur(); } });

  const pack = (c) => ({ k: c.k, num: c.num, stars: c.stars, name: c.name });
  // 放進格子：一格最多兩張；滿了就問要換掉哪一張
  function place(i, c) {
    const cur = cardsOf(i).slice();
    const note = (S.cells[i] && S.cells[i].note) || "";
    const put = (cards) => { S.cells[i] = { cards, note }; save(); renderGrid(); };
    if (cur.length < MAX_IN_CELL) return put([...cur, pack(c)]);
    sheet(`「${S.qs[i]}」已經有兩張了`, (b) => {
      b.append(el("p", { class: "rc-info", text: `要用「${c.name}」換掉哪一張？` }));
      cur.forEach((x, k) => b.append(el("button", { class: "rc-btn", type: "button", onclick: () => { const n = cur.slice(); n[k] = pack(c); put(n); closeSheet(); } }, `換掉 ${x.name}（${x.num}）`)));
      b.append(el("button", { class: "rc-btn ghost", type: "button", onclick: closeSheet }, "取消"));
    });
  }
  function sheet(title, build) {
    $("#sheetTitle").textContent = title;
    const body = $("#sheetBody");
    body.textContent = "";
    build(body);
    $("#sheet").hidden = false;
  }
  const closeSheet = () => { $("#sheet").hidden = true; };
  $("#sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(); });
  function editNote(i) {
    sheet(`「${S.qs[i]}」的文字`, (b) => {
      const ta = el("textarea", { maxlength: "60", placeholder: "例：牌組名稱、combo 說明（可以不填）" });
      ta.value = (S.cells[i] && S.cells[i].note) || "";
      b.append(ta,
        el("button", { class: "rc-btn primary", type: "button", onclick: () => {
          const note = ta.value.trim();
          const cards = cardsOf(i);
          S.cells[i] = cards.length || note ? { cards, note } : null;
          save(); renderGrid(); closeSheet();
        } }, "確定"),
        el("button", { class: "rc-btn ghost", type: "button", onclick: closeSheet }, "取消"));
      setTimeout(() => ta.focus(), 30);
    });
  }
  function slotClick(i) {
    if (selected) { place(i, selected); setSelected(null); return; }
    const cell = S.cells[i];
    sheet(S.qs[i], (b) => {
      const cards = cardsOf(i);
      cards.forEach((c, k) => b.append(el("button", { class: "rc-btn", type: "button", onclick: () => {
        const n = cards.filter((_, j) => j !== k);
        const note = (S.cells[i] && S.cells[i].note) || "";
        S.cells[i] = n.length || note ? { cards: n, note } : null;
        save(); renderGrid(); closeSheet();
      } }, `移除 ${c.name}（${c.num}）`)));
      b.append(el("button", { class: "rc-btn", type: "button", onclick: () => { closeSheet(); editNote(i); } }, cell && cell.note ? "修改文字" : "加文字"));
      if (cell) b.append(el("button", { class: "rc-btn", type: "button", onclick: () => { S.cells[i] = null; save(); renderGrid(); closeSheet(); } }, "清空這格"));
      if (cards.length < MAX_IN_CELL) b.append(el("p", { class: "rc-info", text: `要放卡：在下面點一張卡，再點這格；或直接把卡拖過來（一格最多 ${MAX_IN_CELL} 張）。` }));
      b.append(el("button", { class: "rc-btn ghost", type: "button", onclick: closeSheet }, "關閉"));
    });
  }
  function setSelected(c) {
    selected = c;
    const p = $("#picked");
    if (c) { p.hidden = false; p.textContent = `已選：${c.name}（${c.num}）→ 點上面的格子放進去，再點一次這張卡取消`; }
    else p.hidden = true;
    document.querySelectorAll(".rc-card").forEach((x) => x.classList.toggle("sel", !!c && x.dataset.k === c.k));
    document.querySelectorAll(".rc-slot").forEach((x) => x.classList.toggle("target", !!c));
  }

  /* ---------- 找卡 ---------- */
  let shown = 0, list = [];
  const PAGE = 60;
  function search() {
    const q = $("#q").value.trim().toLowerCase();
    const t = $("#fTitle").value;
    const base = $("#fBase").checked;
    list = CARDS.filter((c) => {
      if (t && c.title !== t) return false;
      if (base && (c.stars > 0 || /★/.test(c.rar) || isAP(c.num))) return false;
      if (q && !(c.name.toLowerCase().includes(q) || c.num.toLowerCase().includes(q))) return false;
      return true;
    });
    shown = 0;
    $("#results").textContent = "";
    more();
  }
  function more() {
    const ul = $("#results");
    for (const c of list.slice(shown, shown + PAGE)) {
      const img = el("img", { alt: "", loading: "lazy" });
      setImg(img, c, 180);
      const li = el("li", { class: "rc-card" + (selected && selected.k === c.k ? " sel" : ""), "data-k": c.k }, img, el("b", { text: c.name }), el("small", { text: `${c.rar ? c.rar + " · " : ""}${c.num}` }));
      li.addEventListener("click", () => { if (dragMoved) return; setSelected(selected && selected.k === c.k ? null : c); });
      li.addEventListener("pointerdown", (e) => startDrag(e, c, img));
      ul.append(li);
    }
    shown = Math.min(shown + PAGE, list.length);
    $("#pickInfo").textContent = `找到 ${list.length.toLocaleString()} 張` + (list.length > shown ? `，先顯示 ${shown} 張` : "");
    $("#more").hidden = shown >= list.length;
  }
  let qT = null;
  $("#q").addEventListener("input", () => { clearTimeout(qT); qT = setTimeout(search, 200); });
  $("#fTitle").addEventListener("change", search);
  $("#fBase").addEventListener("change", search);
  $("#more").addEventListener("click", more);

  /* ---------- 拖曳 ---------- */
  let drag = null, dragMoved = false;
  function startDrag(e, c, img) {
    if (e.button && e.button !== 0) return;
    dragMoved = false;
    drag = { c, x: e.clientX, y: e.clientY, ghost: null, over: null, src: img.currentSrc || img.src, id: e.pointerId };
  }
  window.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
      dragMoved = true;
      drag.ghost = el("img", { class: "rc-ghost", src: drag.src, alt: "" });
      document.body.append(drag.ghost);
    }
    e.preventDefault();
    drag.ghost.style.left = e.clientX + "px";
    drag.ghost.style.top = e.clientY + "px";
    const t = document.elementFromPoint(e.clientX, e.clientY);
    const slot = t && t.closest(".rc-slot");
    if (drag.over && drag.over !== slot) drag.over.classList.remove("drop");
    if (slot) slot.classList.add("drop");
    drag.over = slot;
  }, { passive: false });
  const endDrag = (e) => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    if (drag.ghost) drag.ghost.remove();
    if (drag.over) { drag.over.classList.remove("drop"); if (e && e.type === "pointerup") place(+drag.over.dataset.i, drag.c); }
    drag = null;
    setTimeout(() => (dragMoved = false), 0);
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  /* ---------- 存成圖片 ---------- */
  const loadImg = (src) => new Promise((res) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
  async function cardImage(card) {
    for (const u of imgList(card)) { const i = await loadImg(thumb(u, 400)); if (i) return i; }
    return null;
  }
  function wrap(ctx, text, maxW) {
    const lines = [];
    let line = "";
    for (const ch of String(text)) {
      if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; } else line += ch;
    }
    if (line) lines.push(line);
    return lines;
  }
  async function exportImage() {
    const btn = $("#btnExport");
    btn.disabled = true;
    btn.textContent = "產生中…";
    try {
      const W = 1500, cols = 5, cw = W / cols, titleH = 96, qH = 60, slotH = Math.round(cw * 1.15), L = 3;
      const H = titleH + 5 * (qH + slotH);
      const cv = document.createElement("canvas");
      cv.width = W; cv.height = H;
      const ctx = cv.getContext("2d");
      const font = '"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = `900 48px ${font}`;
      ctx.fillText(S.title, W / 2, titleH / 2 + 2);
      const imgs = await Promise.all(S.cells.map((c) => (c ? Promise.all(c.cards.map(cardImage)) : [])));
      for (let i = 0; i < 25; i++) {
        const x = (i % cols) * cw, y = titleH + Math.floor(i / cols) * (qH + slotH);
        ctx.fillStyle = "#111";
        ctx.font = `800 24px ${font}`;
        const ql = wrap(ctx, S.qs[i], cw - 16).slice(0, 2);
        ql.forEach((t, k) => ctx.fillText(t, x + cw / 2, y + qH / 2 + (k - (ql.length - 1) / 2) * 26));
        const cell = S.cells[i];
        if (!cell) continue;
        const note = cell.note || "";
        const hasCard = cell.cards.length > 0;
        ctx.font = `700 ${hasCard ? 20 : 30}px ${font}`;
        const nl = note ? wrap(ctx, note, cw - 20).slice(0, hasCard ? 2 : 5) : [];
        const lineH = hasCard ? 24 : 36;
        const noteH = nl.length * lineH + (nl.length ? 8 : 0);
        // 一張置中；兩張左右並排
        const n = cell.cards.length, gap = 8;
        const boxW = (cw - 20 - gap * (n - 1)) / Math.max(n, 1), boxH = slotH - 16 - noteH;
        cell.cards.forEach((card, k) => {
          const bx = x + 10 + k * (boxW + gap), by = y + qH + 8;
          const img = imgs[i][k];
          if (img) {
            const s = Math.min(boxW / img.width, boxH / img.height);
            const w = img.width * s, h = img.height * s;
            ctx.drawImage(img, bx + (boxW - w) / 2, by + (boxH - h) / 2, w, h);
          } else {
            ctx.font = `700 20px ${font}`;
            wrap(ctx, card.name, boxW - 4).slice(0, 3).forEach((t, j) => ctx.fillText(t, bx + boxW / 2, by + boxH / 2 - 20 + j * 24));
          }
        });
        ctx.font = `700 ${hasCard ? 20 : 30}px ${font}`;
        const top = hasCard ? y + qH + slotH - noteH : y + qH + (slotH - noteH) / 2;
        nl.forEach((t, k) => ctx.fillText(t, x + cw / 2, top + lineH / 2 + k * lineH));
      }
      // 格線
      ctx.strokeStyle = "#111"; ctx.lineWidth = L;
      ctx.strokeRect(L / 2, L / 2, W - L, H - L);
      ctx.beginPath();
      ctx.moveTo(0, titleH); ctx.lineTo(W, titleH);
      for (let r = 0; r < 5; r++) { const y = titleH + r * (qH + slotH); ctx.moveTo(0, y + qH); ctx.lineTo(W, y + qH); if (r) { ctx.moveTo(0, y); ctx.lineTo(W, y); } }
      for (let c = 1; c < cols; c++) { ctx.moveTo(c * cw, titleH); ctx.lineTo(c * cw, H); }
      ctx.stroke();
      let blob;
      try { blob = await new Promise((r) => cv.toBlob(r, "image/png")); } catch (e) { blob = null; }
      if (!blob) throw new Error("有卡圖沒辦法放進圖片");
      showImage(blob);
    } catch (e) {
      toast("產生圖片失敗：" + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "存成圖片";
    }
  }
  let lastUrl = null;
  function showImage(blob) {
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(blob);
    const name = `${S.title || "UA年度總結"}.png`;
    const file = new File([blob], name, { type: "image/png" });
    const canShare = navigator.canShare && navigator.canShare({ files: [file] });
    const mobile = /iPhone|iPad|Android/i.test(navigator.userAgent);
    if (!mobile) {
      const a = el("a", { href: lastUrl, download: name });
      document.body.append(a); a.click(); a.remove();
      toast("圖片已下載");
    }
    $("#imgViewImg").src = lastUrl;
    $("#imgShare").hidden = !canShare;
    $("#imgShare").onclick = () => navigator.share({ files: [file], title: S.title }).catch(() => {});
    $("#imgView").hidden = false;
  }
  $("#imgClose").addEventListener("click", () => ($("#imgView").hidden = true));
  $("#imgView").addEventListener("click", (e) => { if (e.target.id === "imgView") $("#imgView").hidden = true; });
  $("#btnExport").addEventListener("click", exportImage);
  $("#btnReset").addEventListener("click", () => {
    if (!confirm("確定要清空整張表嗎？（題目會恢復成預設）")) return;
    S = defState(); save(); setSelected(null); renderGrid();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeSheet(); $("#imgView").hidden = true; setSelected(null); } });

  renderGrid();
  loadData().then(search).catch((e) => { $("#pickInfo").textContent = "卡片資料載入失敗：" + e.message; });
})();
