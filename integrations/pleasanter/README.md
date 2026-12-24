# Pleasanter添付欄用のScan Intake拡張

Pleasanterの新規・編集画面の添付欄に「ScanSnapでスキャン」を追加します。スキャン結果は起動元の添付欄へ戻り、Pleasanterの「作成」または「更新」で保存します。Scan IntakeはPleasanterと同じHTTPSオリジンに配置し、アプリ側でフォーム連携と対象サイト・添付欄を許可してください。

| フォルダー | 役割 |
| --- | --- |
| `ExtendedStyles` | ファイル選択の右側に破線枠とアイコンを並べるCSS。狭い画面では縦に配置 |
| `ExtendedScripts` | 書き込み可能な添付欄に起動ボタンを置くブラウザースクリプト |
| `ExtendedServerScripts` | サイトID・設定ID・添付欄を `hidden.Add` でブラウザーに渡す任意のサーバースクリプト |

## テーブル単位で利用する

テーブルの管理の「スタイル」「スクリプト」にCSSとJavaScriptを登録し、適用先を新規・編集に限定します。JavaScriptの `localSettings` をサイトに合わせます。この方式ではサーバースクリプトは不要です。

```js
const localSettings = { siteId: 100, profileId: 'site-100', mode: 'include', url: '/vp/scan/' };
```

設定セットが許可し、利用者が編集できる添付欄が対象です。さらに `mode` で表示範囲を指定します。

| `mode` | 添付欄への表示条件 |
| --- | --- |
| `include` | エディタの項目詳細設定の「フィールド CSS」に `vvpt-scan-intake` を追加した欄だけ |
| `all` | 対象となる全欄。フィールドCSSの指定は不要 |
| `exclude` | 対象となる欄のうち、フィールドCSSに `no-vvpt-scan-intake` を付けた欄を除く |

設定セットに複数の添付欄があり、起動先を一つに固定したい場合は `attachment: 'AttachmentsA'` を追加できます。

## 新規・編集画面のすべての添付欄で利用する

Scan Intakeで `SCANINTAKE_FORM_ONLY_ENABLED=true` を設定し、同じHTTPSオリジンのSessionLinkとフォーム連携を有効にします。`ExtendedScripts/ScanIntake.js` の `globalFormUrl` に `/vp/scan/` などの公開パスを設定し、拡張スクリプトとスタイルを `items` の `new`・`edit` に適用します。書き込み可能な標準添付欄が対象となり、テーブル別の設定IDは不要です。従来のテーブル設定で登録した表示は、全体配備に切り替えた時点で停止できます。

フォーム専用の利用者には添付欄に戻す操作だけが提供されます。レコードの取得・API保存・設定管理は従来の権限で制御します。

## 配置ファイルでまとめて利用する

1. `ExtendedServerScripts/ScanIntake.json` の `SiteIdList` に対象のサイトIDを指定し、`Disabled` を `false` に変更します。
2. `ScanIntake.json.js` の `launchSettings` に対象サイトの設定を登録します。`ExtendedScripts/ScanIntake.js` の `localSettings` は `null` のまま使います。
3. 各ファイルをPleasanter側の `App_Data/Parameters/` にある同名のフォルダーへ置き、Pleasanterの手順に従って反映します。テーブル単位の方式と重ねて登録しないでください。

```js
const launchSettings = {
    100: { profileId: 'site-100', mode: 'include', url: '/vp/scan/' }
};
```

サーバースクリプトが渡すのはブラウザーへ公開できる起動設定だけです。権限の確認、対象列の制限、添付の保存はScan IntakeとPleasanterの既存の設定に従います。

2026-12-24参照。[Pleasanterの拡張スタイル](https://pleasanter.org/ja/manual/extended-style) · [拡張スクリプト](https://pleasanter.org/ja/manual/extended-script) · [拡張サーバースクリプト](https://pleasanter.org/ja/manual/developers-guide/extended-features/extended-server-script/) · [hidden.Add](https://pleasanter.org/ja/manual/developers-guide/server-script/hidden/server-script-hidden-add/)

項目ごとにフィールドCSSで指定する方式の参考。[プリザンターの拡張機能だけでPDFプレビューを実装してみる](https://qiita.com/pmc-ko/items/2d153f70d3bf0d434a5d)
