"""候補CSV・座標CSV・リンクCSV・現状CSVから、公開用の site/data.js を作る。

使い方: python build.py
公開するのは 野湯・準野湯・閉鎖(本文を読んだもの)だけ。保留と対象外は出さない。
精度が「非公開」「未確認」の地点と、閉鎖・消滅の地点には座標を出さない。

data/リンク.csv は、その温泉を取り上げているサイトの一覧(1行1リンク)。
関係の列は「この湯」か「周辺」(隣の湯や同じ温泉地の記事)。候補CSVの出典URLは「出典」として先頭に並べる。

data/現状.csv は、閉鎖などの現状と最終訪問日。現状が「立入禁止」「通行止め」「利用停止」の地点は座標を出さない。
最終訪問は、記事に訪問日が書かれているものだけを入れる。記事の月は投稿の月で、訪問日ではない。
"""
import csv
import json
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).parent
CANDIDATES = ["野湯候補_4県.csv", "野湯候補_全国.csv"]
# 北から南の順(一覧と都道府県の選択肢の並び)
PREFS = (
    "北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 "
    "新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 "
    "鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県"
).split()


def read(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


BLOCKED = ("立入禁止", "通行止め", "利用停止")  # この現状の地点はピンを出さない


def spot_links(row, rows):
    """出典を先頭にして、同じURLを除いたリンクの一覧を作る。"""
    found = {r["URL"]: r for r in rows}
    sources = row["出典URL"].split()
    links = []
    for url in dict.fromkeys(sources + list(found)):
        r = found.get(url, {})
        links.append({
            "url": url,
            "site": r.get("サイト名") or urlsplit(url).hostname,
            "title": r.get("ページ名", ""),
            "tag": "出典" if url in sources else "周辺" if r.get("関係") == "周辺" else "",
        })
    return links


def main():
    coords = {(r["県"], r["名称"]): r for r in read(ROOT / "data" / "座標.csv")}
    links = {}
    for r in read(ROOT / "data" / "リンク.csv"):
        links.setdefault((r["県"], r["名称"]), []).append(r)
    status = {(r["県"], r["名称"]): r for r in read(ROOT / "data" / "現状.csv")}
    spots = []
    rows = [r for name in CANDIDATES for r in read(ROOT / name)]
    for i, r in enumerate(rows, 1):
        kind = r["新基準の判定"]
        if kind in ("保留", "対象外"):
            continue
        closed = kind == "閉鎖・消滅"
        if closed and r["確認方法"] != "本文":
            continue
        c = coords.get((r["県"], r["名称"]), {})
        if not closed and not c:
            raise SystemExit(f"座標.csv に行がありません: {r['県']} {r['名称']}")
        now = {} if closed else status.get((r["県"], r["名称"]), {})
        precision = "非公開" if closed or now.get("現状") in BLOCKED else c["精度"]
        spot = {
            "id": i,
            "pref": r["県"],
            "name": r["名称"],
            "city": r["市町村・地区"],
            "kind": kind,
            "precision": precision,
            "lastVisit": now.get("最終訪問") or c.get("最終訪問", ""),
            "lastVisitUrl": now.get("最終訪問の根拠URL", ""),
            "article": now.get("記事の月", ""),
            "articleUrl": now.get("記事のURL", ""),
            "status": now.get("現状", ""),
            "statusNote": now.get("現状の詳細", ""),
            "statusUrl": now.get("現状の根拠URL", ""),
            "season": now.get("冬季", ""),
            "checked": now.get("確認日", ""),
            "searched": now.get("最新情報の検索", ""),
            # 閉鎖地点は行き方につながる情報を出さない
            "caution": "" if closed else c.get("注意", ""),
            "note": r["備考"] if closed else c.get("座標メモ", ""),
            "links": spot_links(r, links.get((r["県"], r["名称"]), [])),
        }
        if precision in ("地点", "目安"):
            spot["lat"] = float(c["緯度"])
            spot["lon"] = float(c["経度"])
            spot["coordSource"] = c["座標の出典URL"]
        spots.append(spot)

    spots.sort(key=lambda s: (PREFS.index(s["pref"]), s["id"]))
    out = ROOT / "site" / "data.js"
    out.parent.mkdir(exist_ok=True)
    out.write_text("window.NOYU = " + json.dumps(spots, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8", newline="\r\n")

    pins = sum("lat" in s for s in spots)
    print(f"{out}: {len(spots)}件 (ピン {pins}件, 一覧のみ {len(spots) - pins}件)")
    for p in ("地点", "目安", "非公開", "未確認"):
        n = sum(s["precision"] == p and s["kind"] != "閉鎖・消滅" for s in spots)
        print(f"  {p}: {n}")
    print(f"  閉鎖・消滅: {sum(s['kind'] == '閉鎖・消滅' for s in spots)}")
    print(f"現状の注記: {sum(bool(s['status']) for s in spots)}件 (ピンを外した {sum(s['status'] in BLOCKED for s in spots)}件)")
    total = sum(len(s["links"]) for s in spots)
    print(f"リンク: {total}本 (1本だけの地点 {sum(len(s['links']) == 1 for s in spots)}件)")


if __name__ == "__main__":
    main()
