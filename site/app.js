"use strict";

const $ = (id) => document.getElementById(id);
const CLOSED = "閉鎖・消滅";
const phone = matchMedia("(max-width: 720px)");
const wide = matchMedia("(min-width: 1101px)");
const dark = matchMedia("(prefers-color-scheme: dark)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" };

const PRECISION = {
  "地点": ["地点の座標", ""],
  "目安": ["目安の位置", "実際の湯とずれることがあります"],
  "非公開": ["地図に出していません", ""],
  "未確認": ["座標を確認できていません", "地図には出していません"],
};

/* ---------- 部品 ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key in node && key !== "role") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== "" && c != null && c !== false));
  return node;
}

function icon(name) {
  const box = document.createElement("template");
  box.innerHTML = `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  return box.content.firstChild;
}

const STEAM = "M9.6 8.2c-1.7 2.2 1.7 3.3 0 5.6M14 7c-1.7 2.3 1.7 3.7 0 6.5M18.4 8.2c-1.7 2.2 1.7 3.3 0 5.6";
const BASIN = "M7.6 16.8c1.1 3 3.3 4 6.4 4s5.3-1 6.4-4";

// 色は区分、点線は目安の位置、灰色は規制や閉鎖の情報を表す
function pinClass(spot) {
  return [
    "pin-svg",
    spot.kind === "準野湯" ? "semi" : "",
    spot.status || spot.kind === CLOSED ? "gray" : "",
    spot.precision === "目安" ? "approx" : "",
    "lat" in spot ? "" : "none",
  ].filter(Boolean).join(" ");
}

function pinMarkup(classes) {
  const glyph = classes.includes("semi") ? STEAM + BASIN : STEAM;
  const shift = classes.includes("semi") ? "" : ' transform="translate(0 3.4)"';
  return `<svg class="${classes}" viewBox="0 0 28 28" aria-hidden="true"><circle class="body" cx="14" cy="14" r="12.4"/><path class="glyph"${shift} d="${glyph}"/></svg>`;
}

function pin(classes) {
  const box = document.createElement("template");
  box.innerHTML = pinMarkup(classes);
  return box.content.firstChild;
}

function link(url, label) {
  return el("a", { href: url, ...EXTERNAL }, label);
}

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2600);
}

/* ---------- データ ---------- */

// 検索では、全角と半角、カタカナとひらがな、空白の違いを無視する
const fold = (text) =>
  text.normalize("NFKC").toLowerCase().replace(/ヶ/g, "ケ")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[の之]/g, "の").replace(/[()・]/g, "");

const spots = window.NOYU;
const byKey = new Map();
const byPlace = new Map();
for (const spot of spots) {
  spot.key = `${spot.pref}/${spot.name}`;
  spot.text = fold(`${spot.name}${spot.pref}${spot.city}`).replace(/\s/g, "");
  byKey.set(spot.key, spot);
  if ("lat" in spot) {
    const place = `${spot.lat},${spot.lon}`;
    if (!byPlace.has(place)) byPlace.set(place, []);
    byPlace.get(place).push(spot);
    spot.group = byPlace.get(place);
  }
}

const state = { words: [], pref: "", kinds: new Set(["野湯", "準野湯"]), without: new Set(), current: null };
let shown = [];

function matches(spot, { kind = true, pref = true } = {}) {
  if (kind && !state.kinds.has(spot.kind)) return false;
  if (pref && state.pref && spot.pref !== state.pref) return false;
  if (state.without.has("status") && spot.status) return false;
  if (state.without.has("season") && spot.season) return false;
  if (state.without.has("pin") && !("lat" in spot)) return false;
  return state.words.every((word) => spot.text.includes(word));
}

/* ---------- 地図 ---------- */

const map = window.L ? createMap() : null;
const markers = new Map();
let base = null;

function createMap() {
  const created = L.map("map", {
    zoomControl: false, zoomSnap: 0.5, minZoom: 4, maxZoom: 18, zoomAnimation: !calm.matches, fadeAnimation: !calm.matches,
    maxBounds: [[-30, 90], [66, 185]], maxBoundsViscosity: 0.6,
  });
  created.attributionControl.setPrefix(false);
  created.attributionControl.addAttribution(
    '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>を加工 | 一部の座標 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
  );
  created.setView([37.6, 137.4], 5);
  return created;
}

const tileUrl = (id, ext, { x, y, z }) => `https://cyberjapandata.gsi.go.jp/xyz/${id}/${z}/${x}/${y}.${ext}`;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

// 標準の地図: 淡色地図に陰影起伏図を重ね、色をサイトに合わせて塗り直す
const PAINT = {
  day: { land: [248, 247, 241], water: [190, 221, 225], text: [58, 74, 74], road: [246, 205, 134], dark: [128, 150, 140], light: [255, 255, 253] },
  night: { land: [33, 43, 44], water: [17, 41, 49], text: [178, 194, 191], road: [122, 104, 70], dark: [10, 18, 20], light: [74, 92, 90] },
};
const FLAT = 216; // 陰影起伏図の平地は230。少し下げて、平地がわずかに明るくなるようにする
const within = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function paint(canvas, pale, shade, night) {
  const size = 256;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  let relief = null;
  if (shade) {
    // 細かすぎる凹凸をならす
    const small = document.createElement("canvas");
    small.width = small.height = 112;
    small.getContext("2d").drawImage(shade, 0, 0, 112, 112);
    g.drawImage(small, 0, 0, size, size);
    relief = g.getImageData(0, 0, size, size).data;
  }
  g.fillStyle = "#fff";
  g.fillRect(0, 0, size, size);
  g.drawImage(pale, 0, 0, size, size);
  const image = g.getImageData(0, 0, size, size);
  const p = image.data;
  const { land, water, text, road, dark: low, light: high } = PAINT[night ? "night" : "day"];
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], gr = p[i + 1], b = p[i + 2];
    const bright = (Math.min(r, gr, b) + r * 0.3 + gr * 0.59 + b * 0.11) / 2;
    const wet = within((b - r - 6) / 46); // 水色の度合い
    const warm = within((r - b - 20) / 90); // 道路と等高線の橙色の度合い
    const ink = within(Math.max(0, (255 - bright) / 190 - wet * 0.19 - warm * (night ? 0.55 : 0.35)) * 1.15); // 文字や線の濃さ
    const slope = relief && relief[i + 3] > 250 ? (relief[i] - FLAT) / 255 : 0;
    const shadow = within(-slope * 0.78) * (1 - wet);
    const glow = within(slope * 3) * 0.8 * (1 - wet);
    for (let c = 0; c < 3; c++) {
      let v = land[c] + (water[c] - land[c]) * wet;
      v += (low[c] - v) * shadow;
      v += (high[c] - v) * glow;
      v += (road[c] - v) * warm * warm * 0.95; // 等高線は道路より薄く
      p[i + c] = v + (text[c] - v) * ink;
    }
  }
  g.putImageData(image, 0, 0);
}

function reliefLayer() {
  const Relief = L.GridLayer.extend({
    createTile(coords, done) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const shade = coords.z <= 16 ? loadImage(tileUrl("hillshademap", "png", coords)).catch(() => null) : null;
      Promise.all([loadImage(tileUrl("pale", "png", coords)), shade])
        .then(([pale, relief]) => { paint(canvas, pale, relief, dark.matches); done(null, canvas); })
        .catch((error) => done(error, canvas));
      return canvas;
    },
  });
  return new Relief({ minZoom: 4, maxZoom: 18, minNativeZoom: 5, updateWhenZooming: false, keepBuffer: 3 });
}

const LAYERS = {
  "標準": { thumb: ["pale", "png"], make: reliefLayer },
  "地形図": { thumb: ["std", "png"], make: () => L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png", { minZoom: 4, minNativeZoom: 5, maxZoom: 18 }) },
  "写真": { thumb: ["seamlessphoto", "jpg"], make: () => L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg", { minZoom: 4, minNativeZoom: 5, maxZoom: 18 }) },
};
let layerName = "標準";
const SAMPLE = { z: 11, x: 1812, y: 803 };

function setLayer(name) {
  layerName = name;
  if (base) base.remove();
  base = LAYERS[name].make().addTo(map);
  for (const button of $("layers").children) button.setAttribute("aria-pressed", String(button.dataset.layer === name));
}

function buildLayers() {
  for (const [name, { thumb }] of Object.entries(LAYERS)) {
    const image = el("span", { class: "thumb" });
    const button = el("button", { type: "button", "aria-pressed": "false" }, image, name);
    button.dataset.layer = name;
    button.dataset.thumb = tileUrl(...thumb, SAMPLE);
    button.addEventListener("click", () => { setLayer(name); toggleLayers(false); });
    $("layers").append(button);
  }
}

function toggleLayers(open) {
  $("layers").hidden = !open;
  $("layers-btn").setAttribute("aria-expanded", String(open));
  if (open) {
    for (const button of $("layers").children) button.firstChild.style.backgroundImage = `url(${button.dataset.thumb})`;
    const canvas = el("canvas", { width: 256, height: 256 });
    Promise.all([loadImage(tileUrl("pale", "png", SAMPLE)), loadImage(tileUrl("hillshademap", "png", SAMPLE))])
      .then(([pale, shade]) => { paint(canvas, pale, shade, dark.matches); $("layers").firstChild.firstChild.replaceChildren(canvas); })
      .catch(() => {});
  }
}

// 一覧や詳細で隠れている幅を除いた、地図の見えている範囲
function inset() {
  if (phone.matches) {
    const sheet = state.current ? detailSheet : listSheet;
    return { left: 26, right: 26, top: 128, bottom: Math.min(sheet.visible(), innerHeight * 0.55) + 24 };
  }
  const open = state.current && wide.matches ? $("detail-sheet") : document.querySelector(".side");
  return { left: open.getBoundingClientRect().right + 40, right: 84, top: 40, bottom: 50 };
}

function fit(list) {
  const points = list.filter((s) => "lat" in s).map((s) => [s.lat, s.lon]);
  if (!map || !points.length) return;
  const { left, right, top, bottom } = inset();
  map.fitBounds(points, { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom], maxZoom: 12, animate: !calm.matches });
}

function reveal(spot, zoom) {
  if (!map || !("lat" in spot)) return;
  const { left, right, top, bottom } = inset();
  const size = map.getSize();
  const at = map.latLngToContainerPoint([spot.lat, spot.lon]);
  const visible = at.x > left && at.x < size.x - right && at.y > top && at.y < size.y - bottom;
  if (visible && zoom <= map.getZoom()) return;
  const target = Math.max(zoom, map.getZoom());
  const shift = L.point((left + size.x - right) / 2 - size.x / 2, (top + size.y - bottom) / 2 - size.y / 2);
  const center = map.unproject(map.project([spot.lat, spot.lon], target).subtract(shift), target);
  if (calm.matches) map.setView(center, target, { animate: false });
  else map.flyTo(center, target, { duration: 0.8 });
}

function drawPins() {
  if (!map) return;
  const groups = new Set(shown.filter((s) => s.group).map((s) => s.group));
  for (const [group, marker] of markers) {
    if (!groups.has(group)) { marker.remove(); markers.delete(group); }
  }
  for (const group of groups) {
    const members = group.filter((s) => shown.includes(s));
    const lead = members[0];
    const label = members.length > 1 ? `${lead.name} ほか${members.length - 1}件` : lead.name;
    let marker = markers.get(group);
    if (marker && marker.label === label) continue;
    if (marker) marker.remove();
    const box = el("div", { class: "pin-in" });
    box.append(pin(pinClass(lead)), el("span", { class: "lbl" }, label));
    marker = L.marker([lead.lat, lead.lon], {
      icon: L.divIcon({ className: "pin", html: box, iconSize: [30, 30] }),
      keyboard: true, riseOnHover: true,
    }).addTo(map);
    marker.label = label;
    marker.getElement().setAttribute("aria-label", label);
    marker.on("click", (event) => tapPin(event, group));
    markers.set(group, marker);
  }
  markCurrent();
  placeLabels();
}

// ピンが重なっている所では、選ぶ前に見分けられる大きさまで寄る
function tapPin(event, group) {
  const here = map.latLngToLayerPoint(event.latlng);
  const reach = matchMedia("(pointer: coarse)").matches ? 20 : 9;
  const near = [...markers.keys()].filter((g) => here.distanceTo(map.latLngToLayerPoint([g[0].lat, g[0].lon])) < reach);
  if (near.length > 1 && map.getZoom() < 12) {
    const { left, right, top, bottom } = inset();
    const bounds = L.latLngBounds(near.map((g) => [g[0].lat, g[0].lon]));
    const zoom = Math.max(map.getZoom() + 2, map.getBoundsZoom(bounds, false, L.point(left + right, top + bottom)));
    const size = map.getSize();
    const target = Math.min(zoom, 13);
    const shift = L.point((left - right) / 2, (top - bottom) / 2);
    const center = map.unproject(map.project(bounds.getCenter(), target).subtract(shift), target);
    if (size.x) map.flyTo(center, target, { duration: calm.matches ? 0 : 0.6, animate: !calm.matches });
    return;
  }
  openSpot(group.find((s) => shown.includes(s)) || group[0], { zoom: 0 });
}

function markCurrent() {
  for (const [group, marker] of markers) {
    const node = marker.getElement();
    const on = group.includes(state.current);
    node.classList.toggle("on", on);
    if (on) node.style.setProperty("--pin", getComputedStyle(node.querySelector(".pin-svg")).getPropertyValue("--c"));
  }
}

// 名前は、近くまで寄ったときに、重ならないものだけ出す
function placeLabels() {
  const zoom = map.getZoom();
  const box = $("map").classList;
  box.toggle("z-mid", zoom >= 7 && zoom < 9);
  box.toggle("z-near", zoom >= 9);
  const taken = [];
  const view = map.getBounds().pad(0.1);
  for (const [group, marker] of markers) {
    const node = marker.getElement();
    let ok = zoom >= 9 && view.contains(marker.getLatLng());
    if (ok) {
      const p = map.latLngToContainerPoint(marker.getLatLng());
      const half = marker.label.length * 6.4 + 4;
      const rect = [p.x - half, p.y + 15, p.x + half, p.y + 33];
      ok = !taken.some((t) => rect[0] < t[2] && rect[2] > t[0] && rect[1] < t[3] && rect[3] > t[1]);
      if (ok) taken.push(rect);
      taken.push([p.x - 13, p.y - 13, p.x + 13, p.y + 13]);
    }
    node.classList.toggle("show", ok);
  }
}

/* ---------- 一覧 ---------- */

function item(spot) {
  const tags = el("span", { class: "tags" });
  if (spot.season && spot.kind !== CLOSED) tags.append(el("span", { class: "tag" }, icon("snow"), "冬の制限"));
  if (spot.kind !== CLOSED && !("lat" in spot)) tags.append(el("span", { class: "tag" }, "地図なし"));
  if (spot.kind === CLOSED) tags.append(el("span", { class: "tag" }, CLOSED));
  const button = el("button", { type: "button", class: "item", "aria-current": String(spot === state.current) },
    pin(pinClass(spot)),
    el("span", { class: "t" },
      el("strong", {}, spot.name),
      el("span", { class: "sub" }, `${spot.city || spot.pref}・${spot.kind}`),
      spot.status && el("span", { class: "sub alert" }, spot.status)),
    tags);
  button.addEventListener("click", () => openSpot(spot, { zoom: spot.precision === "目安" ? 11 : 13 }));
  spot.row = button;
  return button;
}

function render({ move = false } = {}) {
  shown = spots.filter((s) => matches(s));
  const box = document.createDocumentFragment();
  const groups = new Map();
  for (const spot of shown) {
    if (!groups.has(spot.pref)) groups.set(spot.pref, []);
    groups.get(spot.pref).push(spot);
  }
  for (const [pref, list] of groups) {
    box.append(el("section", {}, el("h2", {}, pref, el("span", {}, `${list.length}件`)), ...list.map(item)));
  }
  if (!shown.length) {
    const button = el("button", { type: "button", class: "ghost" }, "条件を消す");
    button.style.marginTop = "16px";
    button.addEventListener("click", reset);
    box.append(el("div", { class: "empty" }, el("strong", {}, "条件に合う湯がありません"), "漢字で入れるか、言葉を短くしてみてください。", el("br"), button));
  }
  $("list").replaceChildren(box);
  if (move) $("list").scrollTop = 0;

  const pins = shown.filter((s) => "lat" in s).length;
  $("count").replaceChildren(el("b", {}, String(shown.length)), `件 ・ 地図に${pins}件`);

  const count = (test, skip) => spots.filter((s) => test(s) && matches(s, skip)).length;
  for (const chip of document.querySelectorAll(".chip.kind")) {
    const kind = chip.dataset.kind;
    chip.setAttribute("aria-pressed", String(state.kinds.has(kind)));
    chip.querySelector(".n").textContent = count((s) => s.kind === kind, { kind: false });
  }
  for (const chip of document.querySelectorAll(".chip.opt")) chip.setAttribute("aria-pressed", String(state.without.has(chip.dataset.opt)));
  for (const option of $("pref").options) {
    if (option.value) option.textContent = `${option.value}(${count((s) => s.pref === option.value, { pref: false })})`;
  }
  $("pref").value = state.pref;
  $("pref").options[0].textContent = state.pref ? "すべての都道府県" : "都道府県";
  $("pref").parentElement.classList.toggle("on", Boolean(state.pref));
  $("q-clear").hidden = !$("q").value;
  $("reset").hidden = !(state.pref || state.words.length || state.without.size || state.kinds.size !== 2 || state.kinds.has(CLOSED));

  drawPins();
  if (move) fit(shown);
}

function reset() {
  Object.assign(state, { words: [], pref: "", kinds: new Set(["野湯", "準野湯"]), without: new Set() });
  $("q").value = "";
  render({ move: true });
}

/* ---------- 詳細 ---------- */

function fact(name, term, value, { note = "", tone = "" } = {}) {
  const dd = el("dd", {}, value);
  if (note) dd.append(el("small", {}, note));
  return el("div", { class: `fact ${tone}` }, icon(name), el("dl", {}, el("dt", {}, term), dd));
}

function ago(text) {
  const year = Number((/\d{4}/.exec(text) || [])[0]);
  const years = new Date().getFullYear() - year;
  return year && years > 0 ? `約${years}年前` : "";
}

function siteLink(l) {
  const site = el("span", { class: "site" }, l.site);
  if (l.tag) site.append(el("span", { class: l.tag === "出典" ? "tag src" : "tag" }, l.tag));
  return el("li", {}, el("a", { href: l.url, ...EXTERNAL }, site, l.title && el("span", { class: "title" }, l.title)));
}

function detail(spot) {
  const closed = spot.kind === CLOSED;
  const box = document.createDocumentFragment();
  box.append(el("h2", {}, spot.name), el("p", { class: "place" }, `${spot.pref} ${spot.city}`));

  if (closed) {
    box.append(el("div", { class: "status alert" }, icon("alert"), el("div", {}, el("strong", {}, "閉鎖・消滅した湯です"), spot.note)));
  } else if (spot.status || spot.statusNote) {
    const text = el("div", {}, el("strong", {}, spot.status || "現状"), spot.statusNote);
    if (spot.statusUrl) text.append(" ", link(spot.statusUrl, "根拠を見る"));
    box.append(el("div", { class: spot.status ? "status alert" : "status" }, icon(spot.status ? "alert" : "info"), text));
  }

  const facts = el("div", { class: "facts" });
  if (spot.caution) {
    const parts = spot.caution.split("。").filter(Boolean);
    facts.append(fact("alert", "注意", parts.length > 1 ? el("ul", {}, ...parts.map((p) => el("li", {}, p))) : parts[0], { tone: "warn" }));
  }
  if (spot.season) facts.append(fact("snow", "冬季", spot.season));
  if (spot.lastVisit) {
    facts.append(fact("foot", "最終訪問", spot.lastVisitUrl ? link(spot.lastVisitUrl, spot.lastVisit) : spot.lastVisit, { note: ago(spot.lastVisit) }));
  } else {
    facts.append(fact("foot", "最終訪問", "記載を確認できず", { tone: "quiet" }));
  }
  if (spot.article) facts.append(fact("doc", "新しい記事", link(spot.articleUrl, `${spot.article}の投稿`)));
  if (!closed) {
    const [label, note] = PRECISION[spot.precision];
    const value = el("span", {}, label);
    if (spot.coordSource) value.append(" ", el("small", {}, "座標の出典: ", link(spot.coordSource, new URL(spot.coordSource).hostname)));
    facts.append(fact("pin", "位置", value, { note, tone: "lat" in spot ? "" : "quiet" }));
  }
  if (spot.note && !closed) facts.append(fact("note", "備考", spot.note, { tone: "quiet" }));
  if (spot.checked) facts.append(fact("check", "確認日", spot.checked, { note: spot.searched, tone: "quiet" }));
  box.append(facts);

  const more = el("button", { type: "button" }, "注意事項を読む");
  more.addEventListener("click", () => $("notice").showModal());
  box.append(el("p", { class: "rule" }, icon("alert"),
    el("span", {}, "管理されていない場所です。入浴の安全や立入の許可は保証しません。現地の看板と立入規制に従ってください。", more)));

  if ("lat" in spot) {
    box.append(el("div", { class: "actions" },
      el("a", { class: "ghost", href: `https://maps.gsi.go.jp/#15/${spot.lat}/${spot.lon}/`, ...EXTERNAL }, icon("map"), "地理院地図で開く")));
    const others = spot.group.filter((s) => s !== spot && state.kinds.has(s.kind));
    if (others.length) box.append(el("h3", {}, "同じ位置の湯"), el("div", { class: "siblings" }, ...others.map((s) => {
      const row = s.row;
      const copy = item(s);
      s.row = row;
      return copy;
    })));
  }

  // 出典はすべて出し、ほかのリンクは多ければたたむ
  const first = Math.max(4, spot.links.filter((l) => l.tag === "出典").length);
  const list = el("ul", { class: "links" }, ...spot.links.slice(0, first).map(siteLink));
  box.append(el("h3", {}, "取り上げているサイト", el("span", {}, `${spot.links.length}件`)), list);
  if (spot.links.length > first) {
    const rest = el("button", { type: "button", class: "ghost more" }, `ほか${spot.links.length - first}件を見る`);
    rest.addEventListener("click", () => { list.append(...spot.links.slice(first).map(siteLink)); rest.remove(); });
    box.append(rest);
  }
  return box;
}

function show(spot, { zoom = 0 } = {}) {
  const before = state.current;
  state.current = spot;
  if (before && before.row) before.row.setAttribute("aria-current", "false");
  // 絞り込みで隠れている湯をリンクから開いたときは、条件を外して見せる
  if (spot && !shown.includes(spot)) {
    Object.assign(state, { words: [], pref: "", without: new Set() });
    $("q").value = "";
    state.kinds.add(spot.kind);
    render();
  }
  if (spot) {
    if (spot.row) {
      spot.row.setAttribute("aria-current", "true");
      const row = spot.row.getBoundingClientRect(), box = $("list").getBoundingClientRect();
      if (row.top < box.top + 34 || row.bottom > box.bottom) $("list").scrollTop += row.top - box.top - box.height / 3;
    }
    $("detail-kind").replaceChildren(pin(pinClass(spot)), spot.kind);
    $("detail").replaceChildren(detail(spot));
    $("detail").scrollTop = 0;
    if (!before) {
      $("detail-sheet").hidden = false;
      if (phone.matches) detailSheet.enter();
    } else if (phone.matches && detailSheet.stop === "peek") {
      detailSheet.to("half");
    }
  } else if (before) {
    if (phone.matches) detailSheet.leave();
    else $("detail-sheet").hidden = true;
  }
  $("list-sheet").classList.toggle("away", Boolean(spot) && phone.matches);
  document.title = spot ? `${spot.name} | 全国野湯マップ(試作)` : "全国野湯マップ(試作)";
  if (map) markCurrent();
  sync();
  if (spot && map) reveal(spot, zoom);
}

/* ---------- リンクと戻る ---------- */

const hashOf = (spot) => `#${encodeURIComponent(spot.pref)}/${encodeURIComponent(spot.name)}`;
function spotFromHash() {
  try { return byKey.get(decodeURIComponent(location.hash.slice(1))) || null; } catch { return null; }
}

function openSpot(spot, options) {
  const url = hashOf(spot);
  if (state.current) history.replaceState(history.state, "", url);
  else history.pushState({ opened: true }, "", url);
  show(spot, options);
  if (!phone.matches) $("detail").focus({ preventScroll: true });
}

function closeSpot() {
  const row = state.current && state.current.row;
  if (history.state && history.state.opened) history.back();
  else { history.replaceState(null, "", location.pathname + location.search); show(null); }
  if (row) setTimeout(() => row.focus({ preventScroll: true }), 60);
}

addEventListener("popstate", () => {
  const spot = spotFromHash();
  if (spot !== state.current) show(spot, { zoom: spot ? 11 : 0 });
});

/* ---------- スマホの引き出し ---------- */

class Sheet {
  constructor(node, first) {
    this.node = node;
    this.scroller = node.querySelector(".scroll");
    this.stop = first;
    node.querySelector(".grip").addEventListener("click", () => {
      if (!this.moved) this.to(this.stop === "full" ? "half" : this.stop === "half" ? "full" : "half");
    });
    node.addEventListener("touchstart", (e) => this.start(e), { passive: true });
    node.addEventListener("touchmove", (e) => this.move(e), { passive: false });
    node.addEventListener("touchend", () => this.end());
    node.addEventListener("touchcancel", () => this.end());
  }
  full() { return innerHeight - (matchMedia("(max-height: 480px)").matches ? 20 : 74); }
  heightOf(stop) {
    const full = this.full();
    if (stop === "full") return full;
    if (stop === "half") return Math.min(full, Math.round(innerHeight * (this.node.id === "detail-sheet" ? 0.54 : 0.46)));
    return this.node.id === "detail-sheet" ? 168 : 116;
  }
  visible() { return phone.matches ? this.heightOf(this.stop) : 0; }
  set(height) {
    this.node.style.setProperty("--full", `${this.full()}px`);
    this.node.style.setProperty("--y", `${this.full() - height}px`);
  }
  to(stop) {
    this.stop = stop;
    this.set(this.heightOf(stop));
    this.node.style.setProperty("--hidden", `${this.full() - this.heightOf(stop)}px`);
    sync();
  }
  enter() {
    clearTimeout(this.timer);
    this.set(0);
    this.node.getBoundingClientRect();
    this.to("half");
  }
  leave() {
    this.set(-20);
    this.timer = setTimeout(() => { if (!state.current) this.node.hidden = true; }, calm.matches ? 0 : 320);
  }
  start(e) {
    if (!phone.matches || e.touches.length > 1) return;
    const t = e.touches[0];
    this.touch = { y: t.clientY, x: t.clientX, from: this.heightOf(this.stop), inList: this.scroller.contains(e.target), mode: "", last: t.clientY, at: e.timeStamp, v: 0 };
    this.moved = false;
  }
  move(e) {
    const s = this.touch;
    if (!s) return;
    const t = e.touches[0];
    const dy = t.clientY - s.y;
    if (!s.mode) {
      if (Math.abs(dy) < 4 && Math.abs(t.clientX - s.x) < 4) return;
      // 一覧の中では、いちばん上で引き下げたときと、まだ広げ切っていないときだけ引き出しを動かす
      const drags = !s.inList || (dy > 0 ? this.scroller.scrollTop <= 0 : this.stop !== "full");
      s.mode = drags && Math.abs(dy) >= Math.abs(t.clientX - s.x) ? "sheet" : "scroll";
      if (s.mode === "sheet") this.node.classList.add("drag");
    }
    if (s.mode !== "sheet") return;
    if (e.cancelable) e.preventDefault();
    this.moved = true;
    s.v = (t.clientY - s.last) / Math.max(1, e.timeStamp - s.at);
    s.last = t.clientY;
    s.at = e.timeStamp;
    s.height = Math.min(this.full(), Math.max(60, s.from - dy));
    this.set(s.height);
  }
  end() {
    const s = this.touch;
    this.touch = null;
    this.node.classList.remove("drag");
    if (!s || s.mode !== "sheet") return;
    setTimeout(() => { this.moved = false; }, 60);
    const order = ["peek", "half", "full"];
    const goal = s.height - s.v * 180;
    const next = order.reduce((a, b) => (Math.abs(this.heightOf(b) - goal) < Math.abs(this.heightOf(a) - goal) ? b : a));
    if (this.node.id === "detail-sheet" && next === "peek" && s.v > 0.2 && this.stop !== "full") return closeSpot();
    this.to(next);
  }
}

const listSheet = new Sheet($("list-sheet"), "peek");
const detailSheet = new Sheet($("detail-sheet"), "half");

// 出典の表示とメッセージを、引き出しの上に出す
function sync() {
  const sheet = state.current ? detailSheet : listSheet;
  const height = Math.min(sheet.visible(), innerHeight * 0.56);
  document.querySelector(".app").style.setProperty("--map-bottom", `${height}px`);
}

function layout() {
  listSheet.to(listSheet.stop);
  if (state.current) detailSheet.to(detailSheet.stop);
  $("list-sheet").classList.toggle("away", Boolean(state.current) && phone.matches);
  if (map) map.invalidateSize({ animate: false });
}

/* ---------- 操作をつなぐ ---------- */

for (const spot of new Set(spots.map((s) => s.pref))) $("pref").add(new Option(spot, spot));
for (const chip of document.querySelectorAll(".chip.kind")) {
  const kind = chip.dataset.kind;
  chip.append(pin(`pin-svg ${kind === "準野湯" ? "semi" : kind === CLOSED ? "gray" : ""}`), kind, el("span", { class: "n" }));
  chip.addEventListener("click", () => {
    if (!state.kinds.delete(kind)) state.kinds.add(kind);
    render();
  });
}
for (const chip of document.querySelectorAll(".chip.opt")) {
  chip.addEventListener("click", () => {
    if (!state.without.delete(chip.dataset.opt)) state.without.add(chip.dataset.opt);
    render();
  });
}
for (const node of document.querySelectorAll("[data-pin]")) {
  node.prepend(pin("pin-svg " + { exact: "", noyu: "", semi: "semi", approx: "approx", gray: "gray", none: "none" }[node.dataset.pin]));
}
for (const button of document.querySelectorAll("[data-open]")) {
  button.addEventListener("click", () => {
    for (const d of document.querySelectorAll("dialog[open]")) d.close();
    $(button.dataset.open).showModal();
  });
}
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
}

$("pref").addEventListener("change", () => { state.pref = $("pref").value; render({ move: true }); });
let typing;
$("q").addEventListener("input", () => {
  state.words = fold($("q").value).split(/\s+/).filter(Boolean);
  render();
  clearTimeout(typing);
  typing = setTimeout(() => { $("list").scrollTop = 0; fit(shown); }, 450);
});
$("q").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing) return;
  $("q").blur();
  if (shown.length === 1) openSpot(shown[0], { zoom: 12 });
});
$("q").addEventListener("focus", () => {
  if (state.current) closeSpot();
  if (phone.matches) listSheet.to("full");
});
$("list").addEventListener("touchmove", () => $("q").blur(), { passive: true });
$("q-clear").addEventListener("click", () => { $("q").value = ""; state.words = []; render({ move: true }); $("q").focus(); });
$("reset").addEventListener("click", reset);
$("close").addEventListener("click", closeSpot);
$("share").addEventListener("click", async () => {
  const spot = state.current;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ title: spot.name, url: location.href }); } catch { /* 共有をやめた */ }
    return;
  }
  try { await navigator.clipboard.writeText(location.href); toast("リンクをコピーしました"); }
  catch { toast("コピーできませんでした。アドレス欄のリンクを使ってください"); }
});
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
  if (!$("layers").hidden) toggleLayers(false);
  else if (state.current) closeSpot();
});

if (map) {
  buildLayers();
  setLayer(layerName);
  dark.addEventListener("change", () => { if (layerName === "標準") setLayer(layerName); });
  $("layers-btn").addEventListener("click", () => toggleLayers($("layers").hidden));
  map.on("click", () => { toggleLayers(false); if (state.current) closeSpot(); });
  map.on("dragstart", () => { toggleLayers(false); if (phone.matches && !state.current && listSheet.stop !== "peek") listSheet.to("peek"); });
  $("zoom-in").addEventListener("click", () => map.zoomIn());
  $("zoom-out").addEventListener("click", () => map.zoomOut());
  map.on("zoomend", () => {
    $("zoom-in").disabled = map.getZoom() >= map.getMaxZoom();
    $("zoom-out").disabled = map.getZoom() <= map.getMinZoom();
  });
  map.on("moveend", placeLabels);
  let me;
  $("locate").addEventListener("click", () => {
    if (!navigator.geolocation) return toast("この端末では現在地を使えません");
    toast("現在地を調べています");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const at = [coords.latitude, coords.longitude];
      if (me) me.remove();
      me = L.marker(at, { icon: L.divIcon({ className: "me", iconSize: [20, 20] }), interactive: false, zIndexOffset: 500 }).addTo(map);
      $("locate").classList.add("on");
      $("toast").classList.remove("show");
      map.flyTo(at, 9, { duration: calm.matches ? 0 : 0.8 });
    }, () => toast("現在地を取得できませんでした"), { timeout: 10000, maximumAge: 60000 });
  });
} else {
  document.querySelector(".map-ctrl").hidden = true;
  toast("地図を読み込めませんでした。一覧は使えます");
}

for (const query of [phone, wide]) query.addEventListener("change", () => { layout(); if (state.current) reveal(state.current, 0); });
addEventListener("resize", layout);

layout();
render();
const linked = spotFromHash();
if (linked) show(linked, { zoom: 12 });
else fit(shown);

// 注意事項は、最初に開いたときに必ず見せる
const SEEN = "noyu-notice-1";
let seen = false;
try { seen = Boolean(localStorage.getItem(SEEN)); } catch { /* 保存できない設定 */ }
if (!seen) $("notice").showModal();
$("notice").addEventListener("close", () => { try { localStorage.setItem(SEEN, "1"); } catch { /* 同上 */ } });
