"use strict";

const COLORS = { "野湯": "#c0392b", "準野湯": "#1f6fb2" };
const PRECISION = {
  "地点": "地点の座標",
  "目安": "目安の位置(実際の湯とずれることがあります)",
  "非公開": "地図に出していません",
  "未確認": "座標を確認できていません",
};

const map = L.map("map");
const gsi = (id, ext) =>
  L.tileLayer(`https://cyberjapandata.gsi.go.jp/xyz/${id}/{z}/{x}/{y}.${ext}`, {
    maxZoom: 18,
    attribution:
      '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>' +
      ' / 一部の座標 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
  });
const bases = { "淡色地図": gsi("pale", "png"), "地形図": gsi("std", "png"), "写真": gsi("seamlessphoto", "jpg") };
bases["淡色地図"].addTo(map);
L.control.layers(bases).addTo(map);
L.control.scale({ imperial: false }).addTo(map);

const layer = L.layerGroup().addTo(map);
const markers = new Map();
const list = document.getElementById("list");
const prefSelect = document.getElementById("pref");
let openId = null;

for (const pref of new Set(NOYU.map((s) => s.pref))) {
  prefSelect.add(new Option(pref, pref));
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(url, label) {
  const a = el("a", label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function detail(spot) {
  const box = el("div", "", "detail");
  box.append(el("h2", spot.name));
  const dl = el("dl");
  const row = (term, ...values) => {
    const dd = el("dd");
    dd.append(...values);
    dl.append(el("dt", term), dd);
  };
  row("場所", spot.pref + " " + spot.city);
  row("区分", spot.kind);
  if (spot.kind !== "閉鎖・消滅") row("位置", PRECISION[spot.precision]);
  if (spot.status || spot.statusNote) {
    const text = [spot.status, spot.statusNote].filter(Boolean).join(": ");
    row("現状", el("span", text, spot.status ? "alert" : ""), " ", link(spot.statusUrl, "根拠"));
  }
  if (spot.season) row("冬季", spot.season);
  if (spot.lastVisitUrl) row("最終訪問", link(spot.lastVisitUrl, spot.lastVisit));
  else row("最終訪問", spot.lastVisit || "記載を確認できず");
  if (spot.article) row("新しい記事", link(spot.articleUrl, `${spot.article}の投稿`));
  if (spot.checked) row("確認日", spot.searched ? `${spot.checked}(${spot.searched})` : spot.checked);
  if (spot.caution) row("注意", spot.caution);
  if (spot.note) row("備考", spot.note);
  if (spot.coordSource) row("座標の出典", link(spot.coordSource, new URL(spot.coordSource).hostname));
  box.append(dl);

  box.append(el("h3", `取り上げているサイト(${spot.links.length}件)`));
  const ul = el("ul", "", "links");
  for (const l of spot.links) {
    const li = el("li");
    li.append(link(l.url, l.title ? `${l.site}: ${l.title}` : l.site));
    if (l.tag) li.append(el("span", l.tag, "tag"));
    ul.append(li);
  }
  box.append(ul);
  return box;
}

function makeMarker(spot) {
  // 現状に注意がある地点は灰色にする
  const color = spot.status ? "#6d7573" : COLORS[spot.kind];
  const approximate = spot.precision === "目安";
  return L.circleMarker([spot.lat, spot.lon], {
    radius: approximate ? 11 : 8,
    color: approximate ? color : "#fff",
    weight: approximate ? 2.5 : 2,
    dashArray: approximate ? "4 4" : null,
    fillColor: color,
    fillOpacity: approximate ? 0.15 : 0.95,
  }).bindPopup(() => detail(spot), { maxWidth: 300, maxHeight: 300 });
}

// 同じ座標の地点は1つのピンにまとめて、両方を吹き出しに出す
function groupByPosition(spots) {
  const groups = new Map();
  for (const s of spots.filter((s) => "lat" in s)) {
    const key = `${s.lat},${s.lon}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return groups.values();
}

function select(spot) {
  openId = spot.id;
  render(false);
  const marker = markers.get(spot.id);
  if (marker) {
    // スマホ幅では地図が一覧の上にあるので、地図まで戻す
    if (matchMedia("(max-width: 700px)").matches) document.getElementById("map").scrollIntoView();
    map.setView([spot.lat, spot.lon], Math.max(map.getZoom(), 13), { animate: false });
    marker.openPopup();
  } else {
    map.closePopup();
  }
}

function render(fit) {
  const kinds = new Set([...document.querySelectorAll(".kind:checked")].map((c) => c.value));
  const shown = NOYU.filter((s) => kinds.has(s.kind) && (!prefSelect.value || s.pref === prefSelect.value));

  layer.clearLayers();
  markers.clear();
  for (const group of groupByPosition(shown)) {
    const marker = makeMarker(group[0]);
    if (group.length > 1) {
      marker.bindPopup(() => {
        const box = el("div");
        box.append(...group.map(detail));
        return box;
      }, { maxWidth: 300, maxHeight: 300 });
    }
    marker.bindTooltip(group.map((s) => s.name).join(" / "));
    marker.addTo(layer);
    group.forEach((s) => markers.set(s.id, marker));
  }

  const scroll = list.scrollTop;
  list.replaceChildren(
    ...shown.map((spot) => {
      const li = el("li", "", spot.kind === "閉鎖・消滅" ? "closed" : "");
      const button = el("button");
      button.type = "button";
      button.setAttribute("aria-current", String(spot.id === openId));
      const tag = spot.kind === "閉鎖・消滅" ? "閉鎖・消滅" : "lat" in spot ? spot.kind : spot.kind + "・地図なし";
      button.append(el("strong", spot.name), el("span", `${spot.pref} ${spot.city} / ${tag}`, "sub"));
      if (spot.status) button.append(el("span", spot.status, "sub alert"));
      button.addEventListener("click", () => select(spot));
      li.append(button);
      // 地図に出せない地点は一覧の中で詳細を開く
      if (spot.id === openId && !("lat" in spot)) li.append(detail(spot));
      return li;
    })
  );
  list.scrollTop = scroll;

  const pins = shown.filter((s) => "lat" in s).length;
  document.getElementById("count").textContent = `${shown.length}件(地図に表示 ${pins}件)`;

  if (fit && pins) {
    map.fitBounds(L.latLngBounds(shown.filter((s) => "lat" in s).map((s) => [s.lat, s.lon])), { padding: [30, 30], maxZoom: 12 });
  }
}

map.setView([36.5, 137.5], 5);
prefSelect.addEventListener("change", () => render(true));
document.querySelectorAll(".kind").forEach((c) => c.addEventListener("change", () => render(false)));
render(true);
