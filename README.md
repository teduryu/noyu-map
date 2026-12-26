# 全国野湯マップ(試作)

日本全国の野湯・準野湯を地図と一覧にまとめたサイトです。

**https://teduryu.github.io/noyu-map/**

## 注意

野湯は管理されていない場所です。有毒ガス・熱湯・熊・増水などで命に関わることがあります。
掲載は入浴の安全や立入の許可を保証しません。現地の看板と立入規制に従ってください。
閉鎖や通行規制の情報は変わります。出かける前に最新の情報を確かめてください。

## 出典

- 座標と紹介記事は各出典サイトのものです。地点ごとに出典とリンクを示しています。
- 地図は[地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)を使っています。
- 一部の座標は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) です。

## 削除・修正の依頼

[Issues](https://github.com/teduryu/noyu-map/issues) へお願いします。

## ファイル

- `site/` 公開しているページ
- `野湯候補_*.csv`、`data/` 元データ
- `build.py` 元データから `site/data.js` を作る
- `publish.py` 手元のデータからこの公開版を作る
- `設計案.md` 掲載の基準と判断の記録
