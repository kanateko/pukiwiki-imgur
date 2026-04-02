# PukiWiki imgur Plugin

Imgur の画像や動画を PukiWiki に埋め込むためのプラグインです。

## 特徴

- **自動判別**: メディア ID から自動的に拡張子やタイプを判別します。
- **遅延読み込み**: IntersectionObserver を使用し、表示されるまで読み込みを保留します。
- **高機能モーダル**: 画像クリックで拡大。ホイールズーム、ピンチズーム、ドラッグ移動に対応。
- **動画対応**: gifv (mp4) や webm などの動画タグ再生をサポート。

## インストール

1. 最新のリリースからプラグインをダウンロードし、 PukiWiki の `plugin/` ディレクトリにコピーします。

## 使い方

### ブロック型
```
#imgur(media_id_or_url, [left|center|right], [width=...], [height=...], [w x h], [nolink], [class=...], [cap=...])
```

### インライン型
```
&imgur(media_id_or_url, ...);
```

### 引数の例
- `#imgur(abc1234)` : 自動判別して表示
- `#imgur(abc1234, center, 300x200)` : 中央寄せ、サイズ指定
- `#imgur(abc1234.png, cap=サンプル画像)` : 拡張子明示、キャプション付き
- `#imgur(abc1234, nolink)` : モーダル拡大を無効化

## リンク

- [ドキュメント](https://jpngamerswiki.com/?b7bb011307)


## ライセンス
GPLv3