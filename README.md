# PleasanterTools Scan Intake

[![CI](https://github.com/vehiclevisionjp/VehicleVision.PleasanterTools.ScanIntake/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/vehiclevisionjp/VehicleVision.PleasanterTools.ScanIntake/actions/workflows/ci.yml)

スキャンしたPDF・JPEGを、指定したPleasanterのレコードと添付欄に登録するWebアプリです。リファレンスIDまたはテーブルの一覧からレコードを選び、必要に応じて件名・説明・分類などの項目も更新できます。Pleasanterとは標準Web APIで接続します。

## 操作

1. テーブルを選び、レコード一覧を取得するかリファレンスIDを入力します。
2. 添付欄と更新する項目を指定します。
3. ScanSnap Home経由で読み取るか、既存のPDF・JPEGを追加します。
4. 画面でファイル、添付先、入力項目を確認して保存します。

ScanSnapから読み取るには、運用側で対応するScanSnap Web SDKのランタイムを構成し、利用端末にScanSnap Homeを用意します。正式な対応機種は実機検証後に案内します。指定できるファイルは1〜20件、合計15 MiB以下です。

環境設定とAzureの構成は [Scan Intakeの配置と開発](_documents/ScanIntake.md) を参照してください。配布条件は [LICENSING.md](LICENSING.md)、依存は [NOTICE](NOTICE) に記載しています。

正式版の配布物は [Releases](https://github.com/vehiclevisionjp/VehicleVision.PleasanterTools.ScanIntake/releases) に公開します。

ScanSnapは株式会社PFUの日本における登録商標です。
