"""手元のデータから、GitHubに出す公開版を publish/ に作る。

使い方: python build.py && python publish.py
公開版では次の2つを手元のデータから変える。
- ピンを出していない地点(立入禁止・通行止めなど)の座標と座標の出典を、座標.csv から消す
- 座標メモの、手元向けの覚え書き(許諾が要る旨)を消す
publish/ の README.md、.gitignore、.github/ は手で管理し、ここでは触らない。
"""
import csv
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent
OUT = ROOT / "publish"
MEMOS = ("手元の地図だけで使う。公開するなら許諾が必要", "出典に無断転載禁止の表示。公開前に許諾を確認")
FILES = ["build.py", "publish.py", "設計案.md", "野湯候補_4県.csv", "野湯候補_全国.csv",
         "data/リンク.csv", "data/現状.csv",
         "site/index.html", "site/app.js", "site/style.css"]


def clean(memo):
    for m in MEMOS:
        memo = memo.replace(m + "。", "").replace("。" + m, "").replace(m, "")
    return memo


def main():
    text = (ROOT / "site" / "data.js").read_text(encoding="utf-8")
    spots = json.loads(text[text.index("=") + 1:].strip().rstrip(";"))
    pinned = {(s["pref"], s["name"]) for s in spots if "lat" in s}

    for name in FILES:
        (OUT / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, OUT / name)

    with open(ROOT / "data" / "座標.csv", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        fields, rows = reader.fieldnames, list(reader)
    for r in rows:
        if (r["県"], r["名称"]) not in pinned:
            r["緯度"] = r["経度"] = r["座標の出典URL"] = ""
        r["座標メモ"] = clean(r["座標メモ"])
    with open(OUT / "data" / "座標.csv", "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fields)
        writer.writeheader()
        writer.writerows(rows)

    subprocess.run([sys.executable, "-X", "utf8", str(OUT / "build.py")], check=True)


if __name__ == "__main__":
    main()
