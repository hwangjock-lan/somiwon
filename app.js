/* 소미원농장 — 상품 주문 앱 (데모: localStorage / 정식: Supabase) */
(function () {
"use strict";
const C = window.FARM || {};
const LIVE = !!(C.SUPABASE_URL && C.SUPABASE_KEY && window.supabase);
const $ = (s) => document.querySelector(s);
const V = $("#view");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const won = (n) => Number(n || 0).toLocaleString("ko-KR") + "원";
const pad = (n) => String(n).padStart(2, "0");
const fmtDT = (s) => { const d = new Date(s); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const digits = (s) => String(s || "").replace(/[^0-9]/g, "");
const STATUS = { wait: "입금대기", paid: "입금확인", sent: "발송완료", cancel: "취소" };
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 2400); }
async function run(fn) { try { return await fn(); } catch (e) { console.error(e); toast("오류: " + (e.message || e)); } }

const DEFAULT_SET = { farm_name: "소미원농장", intro: "정성껏 키운 농산물을 산지에서 바로 보내드립니다.", owner_name: "", phone: "", address: "", bank_name: "", bank_account: "", bank_holder: "", ship_fee: 4000, free_over: 0, notice: "입금 확인 후 2~4일 내 발송됩니다. (일요일·공휴일 제외)" };

const SEED = [{ name: "간장", price: 0, sold_out: false }, { name: "청국장", price: 0, sold_out: false }, { name: "된장", price: 0, sold_out: false }, { name: "고추장", price: 0, sold_out: false },
  { name: "준비중 상품 1", price: 0, sold_out: true }, { name: "준비중 상품 2", price: 0, sold_out: true }, { name: "준비중 상품 3", price: 0, sold_out: true }];
const DEMO_PRICE = { "간장": 15000, "청국장": 17000, "된장": 18000, "고추장": 20000 };
const EMOJI = { "간장": "🫙", "청국장": "🫘", "된장": "🥣", "고추장": "🌶️" };
const thumb = (p, cls = "ph") => p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : `<div class="${cls}">${EMOJI[p.name] || "🌱"}</div>`;
const orderable = (p) => p && !p.sold_out && !p.out_of_stock && Number(p.price) > 0;
/* 주문 불가 이유: 준비중 / 품절 / 가격 준비중 */
const offLabel = (p) => (p.sold_out ? "준비중" : p.out_of_stock ? "품절" : "가격 준비중");
const restock = (p) => (p.out_of_stock && p.restock_note ? p.restock_note : "");
const itemsOf = (r) => Array.isArray(r.items) && r.items.length ? r.items : [{ product_name: r.product_name, unit: r.unit, price: r.price, qty: r.qty, subtotal: r.subtotal }];
const itemsText = (r, sep = ", ") => itemsOf(r).map((x) => `${x.product_name}${x.unit ? " " + x.unit : ""} × ${x.qty}`).join(sep);
const shipOf = () => Number(S.ship_fee || 0);
/* 장바구니 (이 기기에 저장) */
const Cart = {
  k: "somiwon_cart_v1",
  get() { try { const a = JSON.parse(localStorage.getItem(this.k)); return Array.isArray(a) ? a.filter((x) => x && x.id && x.qty > 0) : []; } catch (e) { return []; } },
  set(a) { try { localStorage.setItem(this.k, JSON.stringify(a)); } catch (e) {} badge(); },
  add(id, qty) { const a = this.get(); const x = a.find((y) => y.id === id); if (x) x.qty = Math.min(99, x.qty + qty); else a.push({ id, qty }); this.set(a); },
  count() { return this.get().reduce((t, x) => t + x.qty, 0); },
  clear() { this.set([]); }
};
function badge() { const b = document.querySelector("#cartBtn"); if (!b) return; const n = Cart.count(); b.querySelector("i").textContent = n; b.querySelector("i").classList.toggle("hidden", !n); }
let PEND = null; // 진행 중인 주문 { lines: [{p, qty}], fromCart }

/* ───────── 데이터 계층 ───────── */
const Demo = {
  k: "somiwon_demo_v4",
  db() {
    let d; try { d = JSON.parse(localStorage.getItem(this.k)); } catch (e) {}
    if (!d) {
      d = { seq: 10, admin: true,
        settings: Object.assign({}, DEFAULT_SET, { owner_name: "홍길동", phone: "010-0000-0000", address: "OO도 OO시 OO면 OO길 00", bank_name: "농협", bank_account: "000-0000-0000-00", bank_holder: "소미원농장" }),
        products: [
          ...SEED.map((x, k) => Object.assign({ id: k + 1, sort: k + 1, image_url: "", description: "", unit: "" }, x, DEMO_PRICE[x.name] ? { price: DEMO_PRICE[x.name], unit: "1kg", description: "데모용 예시 가격입니다" } : {}))],
        orders: [], expenses: [] };
      this.save(d);
    }
    return d;
  },
  save(d) { try { localStorage.setItem(this.k, JSON.stringify(d)); } catch (e) { toast("저장 공간 부족"); } },
  async settings() { return this.db().settings; },
  async saveSettings(s) { const d = this.db(); d.settings = Object.assign(d.settings, s); this.save(d); },
  async products() { return this.db().products.slice().sort((a, b) => a.sort - b.sort || a.id - b.id); },
  async saveProduct(p) { const d = this.db(); const r = Object.assign({}, p); if (r.id) Object.assign(d.products.find((x) => x.id === r.id), r); else { delete r.id; d.seq++; d.products.push(Object.assign({ id: d.seq, sort: d.seq }, r)); } this.save(d); },
  async deleteProduct(id) { const d = this.db(); d.products = d.products.filter((x) => x.id !== id); this.save(d); },
  async placeOrder(o) {
    const d = this.db(); const items = [];
    for (const it of o.items || []) { const p = d.products.find((x) => x.id === it.product_id); if (!orderable(p)) throw new Error("주문할 수 없는 상품이 있습니다");
      const q = Math.max(1, Math.min(99, it.qty | 0)); items.push({ product_id: p.id, product_name: p.name, unit: p.unit || "", price: p.price, qty: q, subtotal: p.price * q }); }
    if (!items.length) throw new Error("주문 상품을 확인하세요");
    { const bad = addrProblem(o); if (bad) throw new Error(bad); }
    const sub = items.reduce((t, x) => t + x.subtotal, 0), ship = Number(d.settings.ship_fee || 0); d.seq++;
    const one = items.length === 1, f = items[0], rest = Object.assign({}, o); delete rest.items;
    const r = Object.assign({ id: d.seq, created_at: new Date().toISOString(), product_id: one ? f.product_id : null, product_name: one ? f.product_name : `${f.product_name} 외 ${items.length - 1}종`, unit: one ? f.unit : "", price: one ? f.price : 0,
      qty: items.reduce((t, x) => t + x.qty, 0), subtotal: sub, shipping: ship, total: sub + ship, items, status: "wait" }, rest);
    d.orders.unshift(r); this.save(d); return r;
  },
  async orders() { return this.db().orders; },
  async setStatus(id, status) { const d = this.db(); d.orders.find((x) => x.id === id).status = status; this.save(d); },
  async setTracking(id, tracking, status) { const d = this.db(); const o = d.orders.find((x) => x.id === id); o.tracking = tracking; if (status) o.status = status; this.save(d); },
  async deleteOrder(id) { const d = this.db(); d.orders = d.orders.filter((x) => x.id !== id); this.save(d); },
  async myOrders(phone, name) { return this.db().orders.filter((x) => digits(x.phone) === digits(phone) && x.buyer_name.trim() === name.trim()).map((x) => ({ id: x.id, created_at: x.created_at, product_name: x.product_name, unit: x.unit, qty: x.qty, total: x.total, status: x.status, items: x.items, tracking: x.tracking || "" })); },
  async expenses() { return (this.db().expenses || []).slice().sort((a, b) => (a.spent_on < b.spent_on ? 1 : -1)); },
  async addExpense(e) { const d = this.db(); d.expenses = d.expenses || []; d.seq++; d.expenses.push(Object.assign({ id: d.seq, created_at: new Date().toISOString() }, e)); this.save(d); },
  async deleteExpense(id) { const d = this.db(); d.expenses = d.expenses.filter((x) => x.id !== id); this.save(d); },
  async upload(file) { return await shrink(file, 900, 0.8); },
  async isAdmin() { try { return sessionStorage.getItem("somiwon_demo_admin") === "1"; } catch (e) { return !!Demo._adm; } }, async hasAdmin() { return true; },
  async signOut() { localStorage.removeItem(this.k); try { sessionStorage.removeItem("somiwon_demo_admin"); } catch (e) {} Demo._adm = false; toast("데모 데이터를 초기화했습니다"); }
};

let sb = null;
const Live = {
  init() { sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } }); },
  async q(p) { const { data, error } = await p; if (error) throw error; return data; },
  async settings() { const r = await this.q(sb.from("farm_settings").select("*").eq("id", 1).maybeSingle()); return Object.assign({}, DEFAULT_SET, r || {}); },
  async saveSettings(s) { const r = Object.assign({}, s); delete r.id; delete r.updated_at; await this.q(sb.from("farm_settings").upsert(Object.assign({ id: 1 }, r))); },
  async products() { return this.q(sb.from("farm_products").select("*").order("sort").order("id")); },
  async saveProduct(p) { const r = Object.assign({}, p); delete r.created_at; if (r.id) { const id = r.id; delete r.id; await this.q(sb.from("farm_products").update(r).eq("id", id)); } else { delete r.id; await this.q(sb.from("farm_products").insert(r)); } },
  async deleteProduct(id) { await this.q(sb.from("farm_products").delete().eq("id", id)); },
  async placeOrder(o) { return this.q(sb.rpc("farm_place_order", { o })); },
  async orders() { return this.q(sb.from("farm_orders").select("*").order("id", { ascending: false }).limit(300)); },
  async setStatus(id, status) { await this.q(sb.from("farm_orders").update({ status }).eq("id", id)); },
  async setTracking(id, tracking, status) { await this.q(sb.from("farm_orders").update(status ? { tracking, status } : { tracking }).eq("id", id)); },
  async deleteOrder(id) { await this.q(sb.from("farm_orders").delete().eq("id", id)); },
  async myOrders(phone, name) { return this.q(sb.rpc("farm_my_orders", { p_phone: phone, p_name: name })); },
  async expenses() { return this.q(sb.from("farm_expenses").select("*").order("spent_on", { ascending: false }).limit(1000)); },
  async addExpense(e) { await this.q(sb.from("farm_expenses").insert(e)); },
  async deleteExpense(id) { await this.q(sb.from("farm_expenses").delete().eq("id", id)); },
  async upload(file) {
    const blob = await fetch(await shrink(file, 1200, 0.82)).then((r) => r.blob());
    const path = `products/${Date.now()}.jpg`;
    await this.q(sb.storage.from("farm").upload(path, blob, { contentType: "image/jpeg" }));
    return sb.storage.from("farm").getPublicUrl(path).data.publicUrl;
  },
  async isAdmin() { const { data } = await sb.auth.getSession(); if (!data.session) return false; return !!(await this.q(sb.rpc("farm_is_admin"))); },
  async hasAdmin() { return !!(await this.q(sb.rpc("farm_has_admin"))); },
  async signOut() { await sb.auth.signOut(); }
};
const DB = LIVE ? Live : Demo;
if (LIVE) Live.init();

function shrink(file, max, q) {
  return new Promise((res, rej) => { const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { let w = img.width, h = img.height; const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
      const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, w, h); URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", q)); };
    img.onerror = rej; img.src = u; });
}

/* ───────── 공통 ───────── */
let S = DEFAULT_SET;
function chrome() { $("#brand").textContent = S.farm_name || "소미원농장"; document.title = S.farm_name || "소미원농장"; $("#demoBar").classList.toggle("hidden", LIVE); }
const Cap = () => (window.Capacitor && window.Capacitor.Plugins) || {};
function goBack() { const h = location.hash || "#/"; if (h === "#/" || h === "#") return exitApp(); if (history.length > 1) history.back(); else location.hash = "#/"; }
function exitApp() {
  if (!confirm("앱을 종료할까요?")) return;
  if (Cap().App && Cap().App.exitApp) Cap().App.exitApp(); else { location.hash = "#/"; toast("브라우저에서는 탭을 닫아 주세요"); }
}
$("#backBtn").onclick = goBack; $("#exitBtn").onclick = exitApp;
try { if (Cap().App) Cap().App.addListener("backButton", goBack); } catch (e) {}
// 관리자 입구: "소미원농장" 글자를 길게(1초) 누르기
(() => { const b = $("#brand"); let t = null, long = false;
  const start = () => { long = false; clearTimeout(t); t = setTimeout(() => { long = true; if (navigator.vibrate) try { navigator.vibrate(30); } catch (e) {} location.hash = "#/admin"; }, 900); };
  const stop = () => clearTimeout(t);
  b.addEventListener("pointerdown", start); ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => b.addEventListener(ev, stop));
  b.addEventListener("contextmenu", (e) => e.preventDefault());
  b.addEventListener("click", (e) => { e.preventDefault(); if (!long) location.hash = "#/"; });
  b.style.userSelect = "none"; b.style.webkitUserSelect = "none"; b.style.webkitTouchCallout = "none"; })();
const footer = () => `<div class="foot">${esc(S.farm_name)}${S.owner_name ? " · 대표 " + esc(S.owner_name) : ""}\n${esc(S.address)}${S.phone ? "\n☎ " + esc(S.phone) : ""}</div>`;
const shipText = () => `배송비 ${won(S.ship_fee)}`;

/* ───────── 라우터 ───────── */
async function route() {
  const h = (location.hash || "#/").slice(1) || "/";
  let m;
  V.innerHTML = '<div class="empty">불러오는 중…</div>';
  await run(async () => {
    if (h === "/") return home();
    if ((m = h.match(/^\/buy\/(\d+)$/))) return buy(Number(m[1]));
    if (h === "/cart") return cart();
    if (h === "/order") return checkout();
    if (h === "/my") return myOrders();
    if (h === "admin" || h === "/admin.html") return admin("orders");
    if (h.startsWith("/admin")) return admin(h.split("/")[2] || "orders");
    location.hash = "#/";
  });
  $("#backBtn").classList.toggle("hidden", h === "/");
  const hideTop = h.startsWith("/admin") || h === "admin" || h === "/order"; $("#cartBtn").classList.toggle("hidden", hideTop); $("#myBtn").classList.toggle("hidden", hideTop); badge();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

/* ───────── 구매자: 홈 ───────── */
async function home() {
  const ps = await DB.products();
  V.innerHTML = `<div class="hero"><h1>${esc(S.farm_name)}</h1>${S.intro ? `<p>${esc(S.intro)}</p>` : ""}</div>
    <div class="tiles">${ps.map((p) => { const ok = orderable(p);
      return `<a class="tile ${ok ? "" : "off"}" ${ok ? `href="#/buy/${p.id}"` : `data-off="${offLabel(p)}" data-rs="${esc(restock(p))}"`}>${thumb(p, "tph")}<span class="tn">${esc(p.name)}</span><span class="tp">${p.unit ? `<span class="tu">${esc(p.unit)}</span> ` : ""}${p.sold_out ? "출시 준비중" : Number(p.price) > 0 ? won(p.price) : "가격 준비중"}</span>${restock(p) ? `<span class="rs">📅 ${esc(restock(p))}</span>` : ""}${ok ? "" : `<span class="tag${p.out_of_stock && !p.sold_out ? " so" : ""}"><b>${offLabel(p)}</b></span>`}</a>`; }).join("") || '<div class="card empty">등록된 상품이 없습니다</div>'}</div>
    <div class="card info"><b style="color:var(--ink)">${esc(S.farm_name)}</b>${S.owner_name ? ` · 대표 ${esc(S.owner_name)}` : ""}<br>
      📞 ${S.phone ? `<a href="tel:${digits(S.phone)}">${esc(S.phone)}</a>` : "-"}<br>📍 ${esc(S.address || "-")}<br>🚚 ${esc(shipText())}${S.notice ? `<br>${esc(S.notice)}` : ""}</div>
    <div style="height:20px"></div>`;
  V.querySelectorAll("[data-off]").forEach((a) => (a.onclick = () => toast(a.dataset.off + "인 상품입니다" + (a.dataset.rs ? " · " + a.dataset.rs : ""))));
}

/* ───────── 구매자: 상품 (수량 → 장바구니/바로 주문) ───────── */
async function buy(pid) {
  const p = (await DB.products()).find((x) => x.id === pid);
  if (!orderable(p)) { toast(p ? offLabel(p) + "인 상품입니다" + (restock(p) ? " · " + restock(p) : "") : "주문할 수 없는 상품입니다"); location.hash = "#/"; return; }
  let qty = 1;
  const draw = () => {
    const sub = p.price * qty, ship = shipOf(sub);
    V.innerHTML = `<div class="card prod" style="margin-bottom:10px">${thumb(p)}<div class="b"><div class="n">${esc(p.name)} <span class="info">${esc(p.unit || "")}</span></div>${p.description ? `<div class="d">${esc(p.description)}</div>` : ""}<div class="price">${won(p.price)}</div></div></div>
      <div class="card"><div class="q">수량을 선택하세요</div><div class="qty"><button id="minus">−</button><b id="qn">${qty}</b><button id="plus">+</button></div>
      <div class="row" style="margin-top:12px"><span class="s">상품금액</span><span>${won(sub)}</span></div><div class="row"><span class="s">배송비</span><span>${won(ship)}</span></div><div class="row"><span class="s">합계</span><span class="total">${won(sub + ship)}</span></div>
      <div class="sub" style="margin-top:4px">${esc(shipText())} · 여러 상품을 함께 사면 배송비는 한 번만 받습니다.</div>
      <div class="navs"><button class="btn ghost" id="toCart">🛒 장바구니 담기</button><button class="btn" id="now">바로 주문하기</button></div></div>`;
    $("#minus").onclick = () => { if (qty > 1) { qty--; draw(); } };
    $("#plus").onclick = () => { if (qty < 99) { qty++; draw(); } };
    $("#toCart").onclick = () => { Cart.add(p.id, qty); toast("장바구니에 담았습니다"); location.hash = "#/cart"; };
    $("#now").onclick = () => { PEND = { lines: [{ p, qty }], fromCart: false }; location.hash = "#/order"; };
  };
  draw();
}

/* ───────── 구매자: 장바구니 ───────── */
async function cart() {
  const ps = await DB.products();
  const draw = () => {
    const a = Cart.get(), lines = a.map((x) => ({ x, p: ps.find((y) => y.id === x.id) }));
    const ok = lines.filter((l) => orderable(l.p)), sub = ok.reduce((t, l) => t + l.p.price * l.x.qty, 0), ship = ok.length ? shipOf(sub) : 0;
    V.innerHTML = `<div class="card"><h2>🛒 장바구니 <span class="info">${a.length}종</span></h2>
      ${lines.map((l) => l.p ? `<div class="cline ${orderable(l.p) ? "" : "off"}">${thumb(l.p)}<div class="b"><div class="n">${esc(l.p.name)} <span class="info">${esc(l.p.unit || "")}</span></div>
        ${orderable(l.p) ? `<div class="sub">${won(l.p.price)} × ${l.x.qty} = <b style="color:var(--ink)">${won(l.p.price * l.x.qty)}</b></div>` : '<div class="sub" style="color:var(--red)">${offLabel(l.p)}${restock(l.p) ? " · " + esc(restock(l.p)) : ""} · 지금은 주문할 수 없는 상품입니다</div>'}
        <div class="qty sm"><button data-m="${l.x.id}">−</button><b>${l.x.qty}</b><button data-p="${l.x.id}">+</button><a href="#" data-r="${l.x.id}" class="rm">삭제</a></div></div></div>`
        : `<div class="cline off"><div class="b"><div class="sub">삭제된 상품</div><a href="#" data-r="${l.x.id}" class="rm">삭제</a></div></div>`).join("") || '<div class="empty">장바구니가 비었습니다</div>'}
      ${ok.length ? `<div class="row" style="margin-top:10px"><span class="s">상품금액</span><span>${won(sub)}</span></div><div class="row"><span class="s">배송비</span><span>${won(ship)}</span></div><div class="row"><span class="s">합계</span><span class="total">${won(sub + ship)}</span></div>` : ""}
      <div class="navs"><a class="btn ghost" href="#/">계속 쇼핑하기</a><button class="btn" id="go" ${ok.length ? "" : "disabled"}>주문하기</button></div></div>`;
    const upd = (id, f) => { const b = Cart.get(); const x = b.find((y) => y.id === id); if (x) f(x, b); Cart.set(b.filter((y) => y.qty > 0)); draw(); };
    V.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => upd(Number(b.dataset.m), (x) => { if (x.qty > 1) x.qty--; })));
    V.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => upd(Number(b.dataset.p), (x) => { if (x.qty < 99) x.qty++; })));
    V.querySelectorAll("[data-r]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); upd(Number(b.dataset.r), (x) => (x.qty = 0)); }));
    if ($("#go")) $("#go").onclick = () => {
      if (ok.length < lines.length) { const b = Cart.get().filter((x) => ok.some((l) => l.x.id === x.id)); Cart.set(b); toast("주문할 수 없는 상품은 뺐습니다"); }
      PEND = { lines: ok.map((l) => ({ p: l.p, qty: l.x.qty })), fromCart: true }; location.hash = "#/order"; };
  };
  draw();
}

/* ───────── 구매자: 단계별 주문 ───────── */
async function checkout() {
  if (!PEND || !PEND.lines || !PEND.lines.length) { location.hash = Cart.count() ? "#/cart" : "#/"; return; }
  const { lines, fromCart } = PEND;
  const o = { buyer_name: "", phone: "", address: "", memo: "", zip: "", addr1: "", addr2: "" };
  const calc = () => { const sub = lines.reduce((t, l) => t + l.p.price * l.qty, 0); const ship = shipOf(sub); return { sub, ship, total: sub + ship }; };
  const STEPS = ["name", "phone", "phoneOk", "address", "account", "confirm"];
  let i = 0;
  const bar = () => `<div class="steps">${STEPS.map((_, k) => `<span class="${k <= i ? "on" : ""}"></span>`).join("")}</div>`;
  const nav = (next = "다음", back = "이전") => `<div class="navs">${i > 0 ? `<button class="btn ghost" id="back">${back}</button>` : `<a class="btn ghost" href="${fromCart ? "#/cart" : "#/"}">취소</a>`}<button class="btn" id="next">${next}</button></div>`;
  const fmtPhone = (v) => { const d = digits(v).slice(0, 11); return d.length < 4 ? d : d.length < 8 ? d.slice(0, 3) + "-" + d.slice(3) : d.slice(0, 3) + "-" + d.slice(3, d.length - 4) + "-" + d.slice(-4); };
  const itemRows = () => lines.map((l) => `<div class="row"><span>${esc(l.p.name)}${l.p.unit ? ` <span class="info">${esc(l.p.unit)}</span>` : ""} × ${l.qty}</span><span>${won(l.p.price * l.qty)}</span></div>`).join("");
  const head = () => { const c = calc(); return `<div class="card" style="margin-bottom:10px"><div class="sub" style="margin-bottom:4px">주문 상품 ${lines.length}종</div>${itemRows()}<div class="row"><span class="s">배송비</span><span>${won(c.ship)}</span></div><div class="row"><span class="s">합계</span><span class="total">${won(c.total)}</span></div></div>`; };
  const draw = () => {
    const c = calc(), st = STEPS[i]; let body = "";
    if (st === "name") body = `<div class="q">받으시는 분 이름</div><input id="f" value="${esc(o.buyer_name)}" maxlength="20" autocomplete="name">`;
    if (st === "phone") body = `<div class="q">전화번호</div><div class="sub">010으로 시작하는 휴대폰 번호 · 배송·입금 확인 연락에 씁니다</div><input id="f" type="tel" inputmode="numeric" value="${esc(o.phone || "010-")}" placeholder="010-0000-0000" autocomplete="tel" maxlength="13">`;
    if (st === "phoneOk") body = `<div class="q">번호가 맞습니까?</div><div class="acct"><div class="num">${esc(o.phone)}</div></div><div class="sub" style="margin-top:8px">틀리면 <b>수정</b>을 눌러 다시 입력하세요.</div>`;
    if (st === "address") body = `<div class="q">배송 주소</div><div class="notice">📦 정확한 배송을 위해 정확한 주소 부탁드립니다.</div>
      <div class="zrow"><input id="zip" placeholder="우편번호" inputmode="numeric" maxlength="5" value="${esc(o.zip)}" ${o.manual ? "" : "readonly"}><button class="btn sm" id="srch" type="button">🔍 주소 검색</button></div>
      <input id="a1" placeholder="기본 주소 (주소 검색을 눌러 선택)" value="${esc(o.addr1)}" style="margin-top:8px" ${o.manual ? "" : "readonly"}><input id="a2" placeholder="상세주소 (동·호수 / 단독주택이면 '단독주택')" value="${esc(o.addr2)}" style="margin-top:8px">
      <div class="sub" style="margin-top:6px">우편번호·기본주소는 <b>주소 검색</b>으로 넣고, 상세주소는 꼭 적어주세요.</div><label>배송 메모 (선택)</label><input id="f2" value="${esc(o.memo)}" placeholder="예: 문 앞에 놓아주세요">`;
    if (st === "account") body = `<div class="q">아래 계좌로 입금해 주세요</div><div class="acct"><div class="sub">${esc(S.bank_name)} · 예금주 ${esc(S.bank_holder)}</div><div class="num">${esc(S.bank_account || "(계좌 미등록)")}</div><div class="total">${won(c.total)}</div></div>
      <button class="btn ghost block" id="copy" style="margin-top:10px">계좌번호 복사</button>
      <div class="sub" style="margin-top:10px;color:var(--ink)">① 계좌번호를 복사해 은행앱에서 입금하신 후<br>② 아래 <b>다음</b>을 눌러 주문을 마무리해 주세요.<br>입금자명은 주문자 이름(<b>${esc(o.buyer_name)}</b>)으로 해주세요.</div>
      ${digits(S.phone) ? `<div class="sub" style="margin-top:6px">입금이 안 되거나 궁금한 점은 전화나 문자 주세요.</div>
      <div class="grid2"><a class="btn ghost" href="tel:${digits(S.phone)}">📞 전화</a><a class="btn ghost" href="sms:${digits(S.phone)}">📩 문자</a></div>` : ""}`;
    if (st === "confirm") body = `<div class="q">주문 내용 확인</div>
      ${itemRows()}<div class="row"><span class="s">배송비</span><span>${won(c.ship)}</span></div><div class="row"><span class="s">합계</span><span class="total">${won(c.total)}</span></div>
      <div class="row"><span class="s">이름</span><span>${esc(o.buyer_name)}</span></div><div class="row"><span class="s">전화</span><span>${esc(o.phone)}</span></div>
      <div class="row"><span class="s">주소</span><span style="text-align:right">${esc(o.address)}</span></div>
      <label class="chk"><input type="checkbox" id="agree"> <span>[필수] 개인정보(이름·전화·주소)를 주문 처리와 배송 목적으로 수집·이용하며, 거래 완료 후 관련 법령에 따른 기간이 지나면 파기하는 데 동의합니다.</span></label>`;
    V.innerHTML = head() + `<div class="card">${bar()}${body}${nav(st === "confirm" ? "주문 완료" : st.endsWith("Ok") ? "확인" : "다음", st.endsWith("Ok") ? "수정" : "이전")}</div>`;
    const f = $("#f"); if (f) setTimeout(() => { f.focus(); try { f.setSelectionRange(f.value.length, f.value.length); } catch (e) {} }, 50);
    if (st === "phone") f.addEventListener("input", () => { const c = fmtPhone(f.value); if (c !== f.value) f.value = c; });
    if ($("#copy")) $("#copy").onclick = () => copy(digits(S.bank_account) ? S.bank_account : "", "계좌번호를 복사했습니다");
    if ($("#back")) $("#back").onclick = () => { save(); i--; draw(); };
    $("#next").onclick = () => run(next);
    if ($("#srch")) $("#srch").onclick = async () => { try { await openPostcode((zip, addr) => { $("#zip").value = zip; $("#a1").value = addr; $("#a2").focus(); }); }
      catch (e) { o.manual = true; ["#zip", "#a1"].forEach((id) => $(id).removeAttribute("readonly")); toast("주소 검색을 불러오지 못했습니다. 우편번호(5자리)와 주소를 직접 입력해 주세요"); $("#zip").focus(); } };
    if ($("#a1") && !o.manual) $("#a1").onclick = () => $("#srch").click();
    V.querySelectorAll("input").forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter" && el.id !== "agree") { e.preventDefault(); run(next); } }));
  };
  const save = () => {
    const st = STEPS[i], v = (id) => ($(id) ? $(id).value.trim() : "");
    if (st === "name") o.buyer_name = v("#f");
    if (st === "phone") o.phone = v("#f");
    if (st === "address") { o.zip = digits(v("#zip")).slice(0, 5); o.addr1 = v("#a1"); o.addr2 = v("#a2"); o.memo = v("#f2"); o.address = (o.zip ? `[${o.zip}] ` : "") + o.addr1 + (o.addr2 ? " " + o.addr2 : ""); }
  };
  async function next() {
    save(); const st = STEPS[i];
    if (st === "name" && o.buyer_name.length < 2) return toast("이름을 입력하세요");
    if (st === "phone") { if (!/^010\d{8}$/.test(digits(o.phone))) return toast("010으로 시작하는 11자리 번호를 입력하세요"); o.phone = fmtPhone(o.phone); }
    if (st === "address") { const bad = addrProblem(o); if (bad) { toast(bad); if (bad.includes("상세") && $("#a2")) $("#a2").focus(); return; } }
    if (st === "confirm") {
      const bad = addrProblem(o); if (bad) { toast(bad); i = STEPS.indexOf("address"); return draw(); }
      if (!$("#agree").checked) return toast("개인정보 수집·이용에 동의해 주세요");
      $("#next").disabled = true;
      try { const r = await DB.placeOrder(Object.assign({}, o, { items: lines.map((l) => ({ product_id: l.p.id, qty: l.qty })) })); if (fromCart) Cart.clear(); PEND = null; return done(r); } finally { if ($("#next")) $("#next").disabled = false; }
    }
    i++; draw();
  }
  draw();
}

/* 주소가 완전한지 확인: 우편번호 5자리 + 기본주소 + 상세주소 */
function addrProblem(o) {
  if (!/^\d{5}$/.test(o.zip || "")) return "주소 검색으로 우편번호를 넣어주세요";
  if ((o.addr1 || "").length < 5) return "주소 검색으로 기본 주소를 넣어주세요";
  if ((o.addr2 || "").trim().length < 1) return "상세주소(동·호수)를 적어주세요. 단독주택이면 '단독주택'이라고 적어주세요";
  return "";
}
/* 우편번호 검색 (카카오 우편번호 서비스, 무료·키 없음) */
function loadPostcode() {
  return new Promise((ok, no) => {
    if (window.daum && window.daum.Postcode) return ok();
    const s = document.createElement("script"); s.src = "https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
    s.onload = () => (window.daum && window.daum.Postcode ? ok() : no(new Error("주소 검색을 불러오지 못했습니다. 직접 입력해 주세요")));
    s.onerror = () => { s.remove(); no(new Error("주소 검색을 불러오지 못했습니다. 직접 입력해 주세요")); };
    document.head.appendChild(s);
  });
}
async function openPostcode(cb) {
  await loadPostcode();
  const lay = document.createElement("div"); lay.className = "pclayer";
  lay.innerHTML = '<div class="pcbox"><div class="pchead"><b>주소 검색</b><button class="btn ghost sm" type="button">닫기</button></div><div class="pcwrap"></div></div>';
  document.body.appendChild(lay); lay.querySelector("button").onclick = () => lay.remove();
  new window.daum.Postcode({ width: "100%", height: "100%",
    oncomplete: (d) => { let a = d.roadAddress || d.jibunAddress || d.address, ex = "";
      if (d.roadAddress) { if (d.bname && /[동로가]$/.test(d.bname)) ex = d.bname; if (d.buildingName && d.apartment === "Y") ex += (ex ? ", " : "") + d.buildingName; if (ex) a += ` (${ex})`; }
      lay.remove(); cb(d.zonecode, a); } }).embed(lay.querySelector(".pcwrap"));
}

function orderText(r) {
  return `[${S.farm_name} 주문] #${r.id}\n상품: ${itemsText(r, "\n  ")}\n금액: ${won(r.total)} (배송비 ${won(r.shipping)})\n주문자: ${r.buyer_name} ${r.phone}\n주소: ${r.address}${r.memo ? "\n메모: " + r.memo : ""}`;
}
function copy(t, msg) {
  const ok = () => toast(msg || "복사했습니다");
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, () => fallback());
  else fallback();
  function fallback() { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); ok(); } catch (e) { toast("복사 실패"); } ta.remove(); }
}
async function shareText(t) {
  const Cap = window.Capacitor && window.Capacitor.Plugins;
  try {
    if (Cap && Cap.Share) { await Cap.Share.share({ title: "주문 내용", text: t, dialogTitle: "카카오톡을 선택하세요" }); return; }
    if (navigator.share) { await navigator.share({ text: t }); return; }
  } catch (e) { if (String(e).includes("cancel") || (e && e.name === "AbortError")) return; }
  copy(t, "주문 내용을 복사했습니다. 카카오톡에 붙여넣어 보내주세요");
}
function done(r) {
  Mine.save(r);
  const t = orderText(r), to = digits(S.phone);
  const sms = `sms:${to}?body=${encodeURIComponent(t)}`;
  V.innerHTML = `<div class="card" style="text-align:center"><div style="font-size:44px">✅</div><div class="q">주문이 접수되었습니다</div><div class="sub">주문번호 #${r.id}</div>
    <div class="acct" style="margin-top:8px"><div class="sub">입금 계좌 · ${esc(S.bank_name)} (${esc(S.bank_holder)})</div><div class="num">${esc(S.bank_account)}</div><div class="total">${won(r.total)}</div></div>
    ${to ? `<div class="sub" style="margin-top:10px">입금 확인이 안 되거나 <b>취소·환불</b>이 필요하면 전화나 문자 주세요. <span style="white-space:nowrap">☎ ${esc(S.phone)}</span></div><div class="grid2"><a class="btn ghost" href="tel:${to}">📞 전화하기</a><a class="btn ghost" href="sms:${to}">📩 문자하기</a></div>` : ""}</div>
    <div class="card"><h2>생산자에게 주문 알리기</h2><div class="sub">아래 버튼을 눌러 주문 내용을 보내주시면 더 빨리 확인됩니다.</div>
      ${to ? `<a class="btn block" id="smsBtn" href="${esc(sms)}">📩 문자로 보내기</a>` : ""}
      <button class="btn amber block" id="kakao" style="margin-top:8px">💬 카카오톡으로 보내기</button>
      <button class="btn ghost block" id="cp" style="margin-top:8px">주문 내용 복사</button></div>
    <a class="btn ghost block" href="#/">처음으로</a>${footer()}`;
  $("#kakao").onclick = () => shareText(t);
  $("#cp").onclick = () => copy(t, "주문 내용을 복사했습니다");
  if (to) setTimeout(() => { try { location.href = sms; } catch (e) {} }, 600);
}

/* ───────── 관리자 ───────── */
async function admin(tab) {
  if (!(await DB.isAdmin())) return adminLogin();
  const tabs = [["orders", "주문"], ["finance", "재무"], ["products", "상품"], ["settings", "농장 정보"]];
  const top = `<div class="tabs">${tabs.map(([k, l]) => `<a href="#/admin/${k}" class="${k === tab ? "on" : ""}">${l}</a>`).join("")}<a href="#" id="out">로그아웃</a></div>`;
  if (tab === "products") await adminProducts(top);
  else if (tab === "settings") await adminSettings(top);
  else if (tab === "finance") await adminFinance(top);
  else if (tab === "print") return adminPrint();
  else await adminOrders(top);
  $("#out").onclick = async (e) => { e.preventDefault(); if (!confirm("관리자에서 로그아웃할까요?")) return;
    if (LIVE) await DB.signOut(); else { try { sessionStorage.removeItem("somiwon_demo_admin"); } catch (x) {} Demo._adm = false; }
    location.hash = "#/"; };
}
async function adminLogin() {
  if (!LIVE) {
    V.innerHTML = `<div class="card"><h2>🔒 관리자</h2><label>비밀번호</label><input id="pw" type="password" inputmode="numeric" autocomplete="off">
      <div class="sub" style="margin-top:6px">데모 비밀번호: 1234</div><div class="navs"><a class="btn ghost" href="#/">돌아가기</a><button class="btn" id="go">확인</button></div></div>`;
    const go = () => { if ($("#pw").value === "1234") { try { sessionStorage.setItem("somiwon_demo_admin", "1"); } catch (e) { Demo._adm = true; } Demo._adm = true; route(); } else toast("비밀번호가 틀렸습니다"); };
    $("#go").onclick = go; $("#pw").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }); setTimeout(() => $("#pw").focus(), 50); return;
  }
  const has = await DB.hasAdmin();
  let saved = ""; try { saved = localStorage.getItem("somiwon_admin_email") || ""; } catch (e) {}
  const pwOnly = has && saved;
  V.innerHTML = `<div class="card"><h2>🔒 관리자 ${has ? "" : "계정 만들기"}</h2>
    ${has ? "" : '<div class="sub">처음 만드는 계정이 농장 관리자가 됩니다. 이후에는 더 만들 수 없습니다.</div>'}
    <div id="emWrap" class="${pwOnly ? "hidden" : ""}"><label>이메일</label><input id="em" type="email" autocomplete="username" value="${esc(saved)}"></div>
    <label>비밀번호${has ? "" : " (6자 이상)"}</label><input id="pw" type="password" autocomplete="${has ? "current-password" : "new-password"}">
    ${pwOnly ? `<div class="sub" style="margin-top:6px">${esc(saved)} · <a href="#" id="other" style="color:var(--g)">다른 계정</a></div>` : ""}
    <div class="navs"><a class="btn ghost" href="#/">돌아가기</a><button class="btn" id="go">${has ? "확인" : "만들기"}</button></div></div>`;
  if ($("#other")) $("#other").onclick = (e) => { e.preventDefault(); $("#emWrap").classList.remove("hidden"); $("#em").value = ""; $("#em").focus(); };
  setTimeout(() => (pwOnly ? $("#pw") : $("#em")).focus(), 50);
  const go = () => run(async () => {
    const email = $("#em").value.trim(), password = $("#pw").value;
    if (!email || password.length < 6) return toast(email ? "비밀번호를 확인하세요" : "이메일을 입력하세요");
    if (has) { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw new Error("비밀번호가 틀렸습니다"); }
    else { const { data, error } = await sb.auth.signUp({ email, password }); if (error) throw error; if (!data.session) return toast("확인 메일을 확인한 뒤 로그인하세요"); }
    if (!(await DB.isAdmin())) { await DB.signOut(); return toast("관리자 계정이 아닙니다"); }
    try { localStorage.setItem("somiwon_admin_email", email); } catch (e) {}
    route();
  });
  $("#go").onclick = go; $("#pw").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
}
async function adminOrders(top) {
  const os = await DB.orders();
  const sum = (st) => os.filter((x) => x.status === st).length;
  V.innerHTML = top + `<div class="card info">입금대기 <b>${sum("wait")}</b> · 입금확인 <b>${sum("paid")}</b> · 발송완료 <b>${sum("sent")}</b></div><a class="btn ghost block" href="#/admin/print" style="margin-bottom:12px">🖨 배송목록 인쇄 (입금확인 · A4 가로)</a>` +
    (os.map((r) => `<div class="card order"><div style="display:flex;justify-content:space-between;gap:8px"><b>#${r.id} ${esc(r.buyer_name)}</b><span class="badge st-${r.status}">${STATUS[r.status] || r.status}</span></div>
      <div class="meta">${fmtDT(r.created_at)}</div>
      <div class="line">${esc(itemsText(r, "\n"))}\n💰 <b>${won(r.total)}</b>${r.shipping ? ` (배송비 ${won(r.shipping)})` : ""}\n📞 <a href="tel:${digits(r.phone)}" style="color:var(--g);font-weight:700">${esc(r.phone)}</a>\n📍 ${esc(r.address)}${r.memo ? "\n📝 " + esc(r.memo) : ""}${r.refund_account ? `\n↩ 환불: ${esc(r.refund_bank)} ${esc(r.refund_account)} (${esc(r.refund_holder)})` : ""}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${Object.entries(STATUS).filter(([k]) => k !== r.status).map(([k, l]) => `<button class="btn ghost sm" data-st="${k}" data-id="${r.id}">${l}</button>`).join("")}
        <button class="btn red sm" data-del="${r.id}">삭제</button></div>
      <div class="trk"><input id="tk${r.id}" inputmode="numeric" maxlength="40" placeholder="송장번호" value="${esc(r.tracking || "")}"><button class="btn sm" data-tk="${r.id}">송장 저장</button></div></div>`).join("") || '<div class="card empty">주문이 없습니다</div>');
  V.querySelectorAll("[data-st]").forEach((b) => (b.onclick = () => run(async () => { await DB.setStatus(Number(b.dataset.id), b.dataset.st); route(); })));
  V.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => run(async () => { if (!confirm("이 주문을 삭제할까요? 되돌릴 수 없습니다.")) return; await DB.deleteOrder(Number(b.dataset.del)); route(); })));
  V.querySelectorAll("[data-tk]").forEach((b) => (b.onclick = () => run(async () => {
    const id = Number(b.dataset.tk), t = $("#tk" + id).value.trim(), r = os.find((x) => x.id === id);
    if (t.length > 40) return toast("송장번호가 너무 깁니다");
    const toSent = t && r && r.status === "paid";
    await DB.setTracking(id, t, toSent ? "sent" : null);
    toast(t ? (toSent ? "송장번호 저장 · 발송완료로 바꿨습니다" : "송장번호를 저장했습니다") : "송장번호를 지웠습니다"); route();
  })));
}
/* 배송목록 인쇄: 입금확인 주문만, A4 가로. 이름·전화·주소 크게, 배송내용 작게 (송장 쓸 때 보는 용) */
async function adminPrint() {
  const os = await DB.orders();
  const list = os.filter((r) => r.status === "paid").slice().sort((a, b) => a.id - b.id);
  const today = fmtDT(new Date().toISOString()).slice(0, 10);
  V.innerHTML = `<div class="card noprint"><h2>🖨 배송목록 인쇄</h2><div class="sub"><b>입금확인</b> 주문 ${list.length}건 · <b>A4 가로</b>. 송장 쓸 때 보고 옮겨 적는 용도입니다.<br>인쇄 창에서 방향이 "세로"면 "가로"로 맞춰 주세요. 송장을 붙인 뒤 주문 화면에서 송장번호를 저장하면 발송완료로 바뀌고 목록에서 빠집니다.</div>
    <div class="navs"><a class="btn ghost" href="#/admin/orders">돌아가기</a><button class="btn" id="pr" ${list.length ? "" : "disabled"}>인쇄하기</button></div></div>
    <div class="sheet"><div class="sh-h"><b>${esc(S.farm_name)} 배송목록 (입금확인)</b><span>${today} · ${list.length}건</span></div>
    ${list.length ? `<table class="ship"><thead><tr><th class="c-k">No</th><th class="c-n">받는 분</th><th class="c-t">전화번호</th><th class="c-a">주소</th><th class="c-i">배송내용</th></tr></thead><tbody>
    ${list.map((r, k) => `<tr><td class="c-k">${k + 1}<div class="c-no">#${r.id}</div></td><td class="c-n">${esc(r.buyer_name)}</td><td class="c-t">${esc(r.phone)}</td><td class="c-a">${esc(r.address)}</td>
      <td class="c-i">${esc(itemsText(r))}${r.memo ? `<div>메모: ${esc(r.memo)}</div>` : ""}</td></tr>`).join("")}</tbody></table>` : '<div class="empty">입금확인된 주문이 없습니다</div>'}</div>`;
  $("#pr").onclick = () => { try { window.print(); } catch (e) { toast("이 화면에서는 인쇄할 수 없습니다. 브라우저 주소로 열어 주세요"); } };
}
async function adminProducts(top) {
  const ps = await DB.products();
  const form = (p = {}) => `<div class="card" id="pf"><h2>${p.id ? "상품 수정" : "상품 추가"}</h2>
    <label>상품명</label><input id="pn" value="${esc(p.name || "")}"><div class="grid2"><div><label>가격(원)</label><input id="pp" type="number" inputmode="numeric" value="${p.price ?? ""}"></div><div><label>단위</label><input id="pu" value="${esc(p.unit || "")}" placeholder="예: 1kg"></div></div>
    <label>설명</label><textarea id="pd">${esc(p.description || "")}</textarea>
    <label>사진</label>${p.image_url ? `<img src="${esc(p.image_url)}" style="width:90px;height:90px;object-fit:cover;border-radius:8px;display:block;margin-bottom:6px" id="pimg">` : ""}<input id="pi" type="file" accept="image/*">
    <label class="chk"><input type="checkbox" id="pso" ${p.out_of_stock ? "checked" : ""}> 품절 (주문 불가)</label>
    <div id="rsw" style="${p.out_of_stock ? "" : "display:none"}"><label>판매 가능 시기 (품절일 때 손님에게 보임)</label><input id="prs" maxlength="40" value="${esc(p.restock_note || "")}" placeholder="예: 1월 20일부터 주문 가능 / 3월 햇장 출시"></div>
    <label class="chk"><input type="checkbox" id="ps" ${p.sold_out ? "checked" : ""}> 준비중 (주문 불가)</label><div class="sub">가격이 0원이면 "가격 준비중"으로 표시되고 주문할 수 없습니다.</div>
    <div class="navs"><button class="btn ghost" id="pc">취소</button><button class="btn" id="psave">저장</button></div></div>`;
  const draw = (editing) => {
    V.innerHTML = top + (editing !== undefined ? form(editing) : '<button class="btn block" id="add" style="margin-bottom:12px">+ 상품 종류 추가</button>') +
      (ps.map((p) => `<div class="card prod">${thumb(p)}<div class="b"><div class="n">${esc(p.name)} <span class="info">${esc(p.unit || "")}</span></div><div class="price">${won(p.price)}</div>${p.sold_out ? '<span class="soldout">준비중</span>' : p.out_of_stock ? `<span class="soldout">품절</span>${p.restock_note ? ` <span class="info">${esc(p.restock_note)}</span>` : ""}` : Number(p.price) > 0 ? "" : '<span class="soldout">가격 미입력</span>'}</div>
        <div style="display:flex;flex-direction:column;gap:6px"><button class="btn ghost sm" data-ed="${p.id}">수정</button><button class="btn red sm" data-dp="${p.id}">삭제</button></div></div>`).join("") || '<div class="card empty">상품이 없습니다</div>');
    if ($("#add")) $("#add").onclick = () => draw({});
    if ($("#pc")) $("#pc").onclick = () => draw();
    if ($("#pso")) $("#pso").onchange = () => { $("#rsw").style.display = $("#pso").checked ? "" : "none"; };
    if ($("#psave")) $("#psave").onclick = () => run(async () => {
      const name = $("#pn").value.trim(), price = parseInt($("#pp").value, 10);
      if (!name || !(price >= 0)) return toast("상품명과 가격을 입력하세요");
      $("#psave").disabled = true;
      let image_url = editing.image_url || "";
      const f = $("#pi").files[0]; if (f) image_url = await DB.upload(f);
      await DB.saveProduct({ id: editing.id, name, price, unit: $("#pu").value.trim(), description: $("#pd").value.trim(), image_url, sold_out: $("#ps").checked, out_of_stock: $("#pso").checked, restock_note: $("#pso").checked ? $("#prs").value.trim().slice(0, 40) : "" });
      toast("저장했습니다"); route();
    });
    V.querySelectorAll("[data-ed]").forEach((b) => (b.onclick = () => { draw(ps.find((x) => x.id === Number(b.dataset.ed))); window.scrollTo(0, 0); }));
    V.querySelectorAll("[data-dp]").forEach((b) => (b.onclick = () => run(async () => { if (!confirm("이 상품을 삭제할까요?")) return; await DB.deleteProduct(Number(b.dataset.dp)); route(); })));
  };
  draw();
}
async function adminSettings(top) {
  const s = await DB.settings();
  const F = [["farm_name", "농장 이름"], ["intro", "소개 문구", "ta"], ["owner_name", "대표자(관리자) 이름"], ["phone", "연락처 (주문 문자 받을 번호)", "tel"], ["address", "농장 주소", "ta"],
    ["bank_name", "입금 은행"], ["bank_account", "입금 계좌번호"], ["bank_holder", "예금주"], ["ship_fee", "배송비(원)", "num"], ["notice", "배송·안내 문구", "ta"]];
  V.innerHTML = top + `<div class="card">${F.map(([k, l, t]) => `<label>${l}</label>${t === "ta" ? `<textarea id="s_${k}">${esc(s[k])}</textarea>` : `<input id="s_${k}" ${t === "num" ? 'type="number" inputmode="numeric"' : t === "tel" ? 'type="tel"' : ""} value="${esc(s[k])}">`}`).join("")}
    <br><br><button class="btn block" id="ss">저장</button></div>`;
  $("#ss").onclick = () => run(async () => {
    const o = {}; F.forEach(([k, , t]) => { const v = $("#s_" + k).value.trim(); o[k] = t === "num" ? parseInt(v || "0", 10) : v; });
    if (!o.farm_name) return toast("농장 이름을 입력하세요");
    await DB.saveSettings(o); S = await DB.settings(); chrome(); toast("저장했습니다");
  });
}

/* ───────── 구매자: 나의 주문내용 ───────── */
// 이 기기에서 한 주문은 자동으로 기억 (이름·번호·주문 상세). 상태는 서버에서 최신으로 가져옴
const Mine = {
  k: "somiwon_mine_v1",
  get() { try { const d = JSON.parse(localStorage.getItem(this.k)); if (d && Array.isArray(d.orders)) return d; } catch (e) {} return { name: "", phone: "", orders: [] }; },
  set(d) { try { localStorage.setItem(this.k, JSON.stringify(d)); } catch (e) {} },
  save(r) { const d = this.get(); d.name = r.buyer_name; d.phone = r.phone;
    d.orders = [{ id: r.id, created_at: r.created_at, items: itemsOf(r), subtotal: r.subtotal, shipping: r.shipping, total: r.total, address: r.address, memo: r.memo || "", status: r.status || "wait" }, ...d.orders.filter((x) => x.id !== r.id)].slice(0, 50);
    this.set(d); },
  clear() { try { localStorage.removeItem(this.k); } catch (e) {} }
};
const refundNote = () => { const to = digits(S.phone); return `<div class="card info">취소·환불은 <b>전화나 문자</b>로 연락 주세요. 환불 받을 계좌는 연락하실 때 알려주시면 됩니다.${to ? `<div class="grid2"><a class="btn ghost" href="tel:${to}">📞 전화</a><a class="btn ghost" href="sms:${to}">📩 문자</a></div>` : ""}</div>`; };
function orderCard(r) {
  const its = itemsOf(r), hasPrice = its.every((x) => x.price != null);
  return `<div class="card order"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>주문번호 #${r.id}</b><span class="badge st-${r.status}">${STATUS[r.status] || r.status}</span></div>
    <div class="meta">${fmtDT(r.created_at)}</div>
    ${its.map((x) => `<div class="row"><span>${esc(x.product_name)}${x.unit ? ` <span class="info">${esc(x.unit)}</span>` : ""} × ${x.qty}</span><span>${hasPrice ? won(x.subtotal ?? x.price * x.qty) : ""}</span></div>`).join("")}
    ${r.shipping != null ? `<div class="row"><span class="s">배송비</span><span>${won(r.shipping)}</span></div>` : ""}
    <div class="row"><span class="s">합계</span><span class="total">${won(r.total)}</span></div>
    ${r.address ? `<div class="sub" style="margin-top:6px">📍 ${esc(r.address)}${r.memo ? `<br>📝 ${esc(r.memo)}` : ""}</div>` : ""}
    ${r.status === "wait" ? `<div class="acct" style="margin-top:8px"><div class="sub">입금하실 계좌 · ${esc(S.bank_name)} (${esc(S.bank_holder)})</div><div class="num">${esc(S.bank_account)}</div><button class="btn ghost sm" data-cp="1" style="margin-top:6px">계좌번호 복사</button></div>` : ""}
    ${r.status === "sent" ? `<div class="sub" style="margin-top:6px;color:var(--g)">발송되었습니다. 곧 도착합니다.</div>` : ""}
    ${r.tracking ? `<div class="acct" style="margin-top:8px"><div class="sub">🚚 송장번호</div><div class="num">${esc(r.tracking)}</div><button class="btn ghost sm" data-tc="${esc(r.tracking)}" style="margin-top:6px">송장번호 복사</button></div>` : ""}</div>`;
}
async function myOrders() {
  const m = Mine.get();
  const form = (msg = "") => {
    V.innerHTML = `<div class="card"><h2>📦 나의 주문내용</h2><div class="sub">${msg || "주문할 때 입력한 이름과 전화번호로 본인 주문만 조회됩니다."}</div>
      <label>이름</label><input id="mn" autocomplete="name" value="${esc(m.name)}"><label>전화번호</label><input id="mp" type="tel" inputmode="tel" placeholder="010-0000-0000" value="${esc(m.phone)}">
      <div class="navs"><a class="btn ghost" href="#/">돌아가기</a><button class="btn" id="mq">조회</button></div></div>`;
    $("#mq").onclick = () => run(async () => {
      const name = $("#mn").value.trim(), phone = $("#mp").value.trim();
      if (name.length < 2 || digits(phone).length < 9) return toast("이름과 전화번호를 입력하세요");
      const d = Mine.get(); if (d.name !== name || digits(d.phone) !== digits(phone)) d.orders = [];
      d.name = name; d.phone = phone; Mine.set(d); show();
    });
  };
  const show = async () => {
    const d = Mine.get();
    let rs = [];
    try { rs = await DB.myOrders(d.phone, d.name); } catch (e) { rs = null; }
    // 서버 결과(최신 상태)에 이 기기에 저장된 상세(가격·주소)를 합침
    const loc = Object.fromEntries(d.orders.map((x) => [String(x.id), x]));
    const list = rs === null ? d.orders : rs.map((x) => Object.assign({}, x, loc[String(x.id)] || {}, { status: x.status, tracking: x.tracking || "" }));
    if (rs) { d.orders = d.orders.map((x) => { const f = rs.find((y) => String(y.id) === String(x.id)); return f ? Object.assign(x, { status: f.status, tracking: f.tracking || "" }) : x; }); Mine.set(d); }
    V.innerHTML = `<div class="card"><h2>📦 나의 주문내용 <span class="info">${list.length}건</span></h2><div class="sub">${esc(d.name)} · ${esc(d.phone)}${rs === null ? " · <span style='color:var(--red)'>최신 상태를 불러오지 못해 저장된 내용을 보여드립니다</span>" : ""}</div>
      <div class="grid2" style="margin-top:8px"><button class="btn ghost sm" id="re">새로고침</button><button class="btn ghost sm" id="other">다른 이름·번호로 조회</button></div></div>` +
      (list.length ? list.map(orderCard).join("") + refundNote() : '<div class="card empty">주문 내역이 없습니다</div>') +
      `<a class="btn ghost block" href="#/">처음으로</a><div style="text-align:center;margin:12px 0"><a href="#" id="forget" class="info" style="text-decoration:underline">이 기기에서 내 정보 지우기</a></div>`;
    V.querySelectorAll("[data-cp]").forEach((b) => (b.onclick = () => copy(S.bank_account, "계좌번호를 복사했습니다")));
    V.querySelectorAll("[data-tc]").forEach((b) => (b.onclick = () => copy(b.dataset.tc, "송장번호를 복사했습니다")));
    $("#re").onclick = () => run(show);
    $("#other").onclick = () => form("다른 이름·번호로 조회합니다.");
    $("#forget").onclick = (e) => { e.preventDefault(); if (!confirm("이 기기에 저장된 이름·번호·주문 기록을 지울까요? (주문 자체는 취소되지 않습니다)")) return; Mine.clear(); toast("지웠습니다"); location.hash = "#/"; };
  };
  if (m.name && m.phone) return show();
  form();
}

/* ───────── 관리자: 재무 ───────── */
async function adminFinance(top) {
  const [os, ex] = await Promise.all([DB.orders(), DB.expenses()]);
  const now = new Date(); const ym = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; };
  const months = [...new Set([ym(now), ...os.map((o) => ym(o.created_at)), ...ex.map((e) => e.spent_on.slice(0, 7))])].sort().reverse();
  let sel = finance._sel || ym(now);
  const CATS = ["택배비", "포장재", "원재료", "인건비", "기타"];
  const draw = () => {
    const inP = (d) => sel === "all" || ym(d) === sel;
    const O = os.filter((o) => inP(o.created_at)), E = ex.filter((e) => sel === "all" || e.spent_on.slice(0, 7) === sel);
    const done = O.filter((o) => o.status === "paid" || o.status === "sent"), wait = O.filter((o) => o.status === "wait"), cancel = O.filter((o) => o.status === "cancel");
    const sum = (a, k) => a.reduce((t, x) => t + Number(x[k] || 0), 0);
    const sales = sum(done, "total"), shipIn = sum(done, "shipping"), cost = sum(E, "amount"), net = sales - cost;
    const allSales = sum(os.filter((o) => o.status === "paid" || o.status === "sent"), "total"), allCost = sum(ex, "amount");
    const byP = {}; done.forEach((o) => itemsOf(o).forEach((x) => { const k = x.product_name + (x.unit ? " " + x.unit : ""); byP[k] = byP[k] || { q: 0, a: 0 }; byP[k].q += Number(x.qty); byP[k].a += Number(x.subtotal); }));
    const byC = {}; E.forEach((e) => { byC[e.category] = (byC[e.category] || 0) + Number(e.amount); });
    V.innerHTML = top + `<div class="card"><label style="margin-top:0">기간</label><select id="per"><option value="all">전체 기간</option>${months.map((m) => `<option value="${m}" ${m === sel ? "selected" : ""}>${m.replace("-", "년 ")}월</option>`).join("")}</select></div>
      <div class="stats"><div class="stat"><span>금액(매출)</span><b>${won(sales)}</b></div><div class="stat"><span>비용</span><b class="minus">${won(cost)}</b></div><div class="stat ${net >= 0 ? "pos" : "neg"}"><span>수익</span><b>${won(net)}</b></div></div>
      ${sel !== "all" ? `<div class="card info" style="text-align:center">전체 누적 · 금액 <b>${won(allSales)}</b> · 비용 <b>${won(allCost)}</b> · 수익 <b style="color:${allSales - allCost >= 0 ? "var(--g)" : "var(--red)"}">${won(allSales - allCost)}</b></div>` : ""}
      <div class="card"><h2>요약 <span class="info">(입금확인·발송완료 기준)</span></h2>
        <div class="row"><span class="s">총 주문</span><span>${O.length}건 (확정 ${done.length} · 입금대기 ${wait.length} · 취소 ${cancel.length})</span></div>
        <div class="row"><span class="s">총 매출</span><span class="total">${won(sales)}</span></div>
        <div class="row"><span class="s">　└ 받은 배송비</span><span>${won(shipIn)}</span></div>
        <div class="row"><span class="s">총 비용</span><span style="color:var(--red);font-weight:700">− ${won(cost)}</span></div>
        <div class="row"><span class="s"><b>순수익</b></span><span class="total" style="color:${net >= 0 ? "var(--g)" : "var(--red)"}">${won(net)}</span></div>
        ${wait.length ? `<div class="sub" style="margin-top:6px">입금대기 ${wait.length}건 ${won(sum(wait, "total"))}은 매출에 포함되지 않았습니다.</div>` : ""}</div>
      <div class="card"><h2>주문내역 한눈에 보기 <span class="info">${O.length}건</span></h2>
        <div class="scroll"><table class="otbl"><tr><th>#</th><th>날짜</th><th>이름</th><th>상품</th><th class="n">금액</th><th>상태</th></tr>
        ${O.map((o) => `<tr><td>${o.id}</td><td>${fmtDT(o.created_at).slice(5, 10)}</td><td>${esc(o.buyer_name)}</td><td>${esc(itemsText(o))}</td><td class="n">${Number(o.total).toLocaleString()}</td><td><span class="badge st-${o.status}">${STATUS[o.status] || o.status}</span></td></tr>`).join("") || '<tr><td colspan="6" class="empty">주문이 없습니다</td></tr>'}</table></div>
        <button class="btn block" id="xls" style="margin-top:12px">📊 엑셀로 저장 · 내 폰으로 보내기</button>
        <div class="sub" style="margin-top:6px">주문내역(주소 포함), 요약, 비용 3개 시트로 저장됩니다. 공유창에서 카카오톡 '나와의 채팅'을 고르면 내 폰으로 보내집니다.</div></div>
      <div class="card"><h2>상품별 판매</h2>${Object.entries(byP).sort((a, b) => b[1].a - a[1].a).map(([k, v]) => `<div class="row"><span>${esc(k)} × ${v.q}</span><span>${won(v.a)}</span></div>`).join("") || '<div class="empty">판매 내역이 없습니다</div>'}</div>
      <div class="card"><h2>비용 입력</h2><div class="grid2"><div><label>날짜</label><input id="ed" type="date" value="${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}"></div><div><label>항목</label><select id="ec">${CATS.map((c) => `<option>${c}</option>`).join("")}</select></div></div>
        <label>금액(원)</label><input id="ea" type="number" inputmode="numeric"><label>메모</label><input id="em" placeholder="예: 우체국택배 12건"><br><br><button class="btn block" id="eadd">비용 추가</button></div>
      <div class="card"><h2>비용 내역 ${Object.keys(byC).length ? `<span class="info">${Object.entries(byC).map(([k, v]) => `${esc(k)} ${won(v)}`).join(" · ")}</span>` : ""}</h2>
        ${E.map((e) => `<div class="row"><span>${esc(e.spent_on)} · ${esc(e.category)}${e.memo ? ` <span class="info">${esc(e.memo)}</span>` : ""}</span><span>${won(e.amount)} <a href="#" data-dx="${e.id}" style="color:var(--red);font-size:12px;margin-left:6px">삭제</a></span></div>`).join("") || '<div class="empty">비용 내역이 없습니다</div>'}</div>`;
    $("#per").onchange = (e) => { sel = finance._sel = e.target.value; draw(); };
    $("#xls").onclick = () => run(() => exportXlsx(sel, O, E, { orders: O.length, done: done.length, wait: wait.length, cancel: cancel.length, sales, shipIn, cost, net, byP, byC }));
    $("#eadd").onclick = () => run(async () => {
      const amount = parseInt($("#ea").value, 10); if (!(amount > 0)) return toast("금액을 입력하세요");
      await DB.addExpense({ spent_on: $("#ed").value, category: $("#ec").value, amount, memo: $("#em").value.trim() }); toast("추가했습니다"); route();
    });
    V.querySelectorAll("[data-dx]").forEach((a) => (a.onclick = (e) => run(async () => { e.preventDefault(); if (!confirm("이 비용을 삭제할까요?")) return; await DB.deleteExpense(Number(a.dataset.dx)); route(); })));
  };
  draw();
}
const finance = {};

/* 엑셀 내보내기 */
async function exportXlsx(sel, O, E, m) {
  if (!window.XLSX) return toast("엑셀 기능을 불러오지 못했습니다");
  const X = window.XLSX, wb = X.utils.book_new();
  const rows = O.map((o) => ({ 주문번호: o.id, 주문일시: fmtDT(o.created_at), 상태: STATUS[o.status] || o.status, 이름: o.buyer_name, 전화: o.phone, 주소: o.address, 배송메모: o.memo || "",
    상품: itemsText(o), 단위: itemsOf(o).length > 1 ? "" : o.unit || "", 단가: itemsOf(o).length > 1 ? "" : o.price, 수량: o.qty, 상품금액: o.subtotal, 배송비: o.shipping, 합계: o.total }));
  const ws1 = X.utils.json_to_sheet(rows.length ? rows : [{ 주문번호: "주문 없음" }]);
  ws1["!cols"] = [6, 16, 8, 8, 14, 36, 16, 30, 8, 9, 6, 10, 8, 10].map((w) => ({ wch: w }));
  X.utils.book_append_sheet(wb, ws1, "주문내역");
  const per = sel === "all" ? "전체 기간" : sel.replace("-", "년 ") + "월";
  const sum = [["소미원농장 재무 요약", ""], ["기간", per], ["", ""], ["총 주문(건)", m.orders], ["확정(입금확인·발송)", m.done], ["입금대기", m.wait], ["취소", m.cancel], ["", ""],
    ["총 매출(원)", m.sales], ["받은 배송비(원)", m.shipIn], ["총 비용(원)", m.cost], ["순수익(원)", m.net], ["", ""], ["상품별 판매", "금액(원)"],
    ...Object.entries(m.byP).map(([k, v]) => [`${k} × ${v.q}`, v.a]), ["", ""], ["비용 항목", "금액(원)"], ...Object.entries(m.byC)];
  const ws2 = X.utils.aoa_to_sheet(sum); ws2["!cols"] = [{ wch: 24 }, { wch: 16 }];
  X.utils.book_append_sheet(wb, ws2, "요약");
  const ws3 = X.utils.json_to_sheet(E.length ? E.map((e) => ({ 날짜: e.spent_on, 항목: e.category, 금액: Number(e.amount), 메모: e.memo || "" })) : [{ 날짜: "비용 없음" }]);
  ws3["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 30 }];
  X.utils.book_append_sheet(wb, ws3, "비용");
  const d = new Date(), stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const name = `somiwon_${sel === "all" ? "all" : sel}_${stamp}.xlsx`;
  await sendFile(name, X.write(wb, { bookType: "xlsx", type: "base64" }));
}
async function sendFile(name, b64) {
  const P = Cap();
  if (P.Filesystem && P.Share) {
    const r = await P.Filesystem.writeFile({ path: name, data: b64, directory: "CACHE" });
    try { await P.Share.share({ title: name, files: [r.uri], dialogTitle: "카카오톡 '나와의 채팅' 등으로 보내기" }); } catch (e) { if (!String(e).toLowerCase().includes("cancel")) throw e; }
    return;
  }
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });
  try { const file = new File([blob], name, { type }); if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
  if (window.__claudeDl) { await window.__claudeDl.save({ filename: name, data: blob }); toast("엑셀 파일을 저장했습니다"); return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  toast("엑셀 파일을 저장했습니다");
}

/* ───────── 시작 ───────── */
(async function boot() { S = (await run(() => DB.settings())) || DEFAULT_SET; chrome(); route(); })();
})();
