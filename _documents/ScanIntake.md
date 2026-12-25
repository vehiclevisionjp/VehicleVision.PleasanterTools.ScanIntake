# Scan Intakeの配置と開発

## 設定

settings.example.jsonを基にGit管理外に設定ファイルを用意します。添付列と更新列にはPleasanterの物理名を指定します。

| 設定 | 内容 |
| --- | --- |
| VVPT_PLEASANTER_BASE_URL | PleasanterのURL。サブパスがある場合はサブパスまで |
| SCANINTAKE_SETTINGS | テーブルと列を定義したJSONの絶対パス |
| SCANINTAKE_SETTINGS_JSON | テーブルと列を定義したJSON。App ServiceではApp Settingから指定 |
| SCANINTAKE_PUBLIC_ORIGIN | ブラウザーに表示するHTTPSオリジン。ローカルはループバックHTTPも可 |
| SCANINTAKE_PATH_BASE | 社内配備では `/vp/scan` |
| SCANINTAKE_AUTH | 本番は `sessionlink`。ローカル試験の既定は `basic` |
| SCANINTAKE_SESSIONLINK_TENANT_ID | SessionLinkで許可するPleasanterテナントID |
| SCANINTAKE_SESSIONLINK_KEYS_JSON | 検証済みPleasanterログインIDをキーとするJSON。値は操作に必要な権限だけを持つPleasanter APIキー。Key Vault参照で設定 |
| SCANINTAKE_USER_KEYS_JSON | `appservice` モードを使用する場合のEntraオブジェクトIDとPleasanter APIキーの対応 |
| SCANINTAKE_PROFILES_FILE | 管理画面で編集した設定を保存する絶対パス。App Serviceではアプリの共有コンテンツ領域の `data` 配下に置く |
| SCANINTAKE_PROFILE_ADMINS | 編集を許可するIDのJSON配列。SessionLinkではPleasanterログインID、App Service認証ではEntraオブジェクトID、Basic試験では `intake` |
| SCANINTAKE_LAUNCH_POLICY_JSON | 組織で許可する起動方法、設定IDへのURL上書き、保存方法。既定は設定ID方式とScan IntakeからのAPI保存 |
| SCANINTAKE_FORM_ORIGINS | 新規・編集フォームへファイルを戻してよいPleasanterのHTTPSオリジンの配列 |
| SCANINTAKE_FORM_ONLY_ENABLED | `true` の場合、同一HTTPSホストでSessionLinkが確認したテナントの利用者に、フォーム添付専用の読み取り経路を提供 |
| SCANINTAKE_PASSWORD | Basic試験用の16文字以上のパスワード。利用者名は `intake` |
| VVPT_PLEASANTER_API_KEY | Basic試験用のPleasanter APIキー |
| SCANINTAKE_SDK_DIR | 別途用意したWeb SDK V1.0L60のlibディレクトリ。公開ディレクトリ外 |
| SCANINTAKE_SDK_BLOB_URL | App Serviceで使う、Azure BlobのSDK格納先プレフィックス。マネージドIDを使う |
| SCANINTAKE_SDK_BLOB_HASHES_JSON | Blob版SDKのファイル名とSHA-256。jquery.jsとscansnap.jsの両方を指定 |

ローカル試験では必要な環境変数を設定し、次のコマンドで起動します。ローカルのオリジンは `http://localhost:8080` を指定します。

```powershell
dotnet run --project src/VehicleVision.PleasanterTools.ScanIntake.Web --no-launch-profile --urls http://localhost:8080
```

## 取り込み設定と起動URL

設定セットはアプリの `/admin/`（vHubでは `/vp/scan/admin/`）で管理します。取り込み画面の「取り込み設定を管理」からも開けます。ページと管理APIには、ログイン済みで、管理者一覧と利用者別APIキーの割り当てに含まれ、設定の保存先が構成されているアカウントだけがアクセスできます。

配備設定 `targets` に組織で利用できるサイトID・添付欄・更新項目を登録します。管理画面の一覧から「設定セットを追加する」または各行の「編集する」を開き、この範囲から選んで保存します。同じサイトにも別の設定を作れます。新規設定のIDは自動発行され、設定を編集しても変わりません。初期設定のIDは `site-` にサイトIDを続けた値です。

| 起動方法 | URLの例 |
| --- | --- |
| パラメータのみ | `/vp/scan/?siteId=100&referenceId=400&attachment=AttachmentsA&field=DescriptionA&format=pdf&quality=fine` |
| 設定ID | `/vp/scan/?profileId=site-100&referenceId=400` |
| 設定IDと上書き | `/vp/scan/?profileId=site-100&referenceId=400&quality=superfine` |

`field` は列の物理名を指定し、複数なら繰り返します。`format` は `pdf` または `jpeg`、`quality` は `auto`・`normal`・`fine`・`superfine`、`color` は `auto`・`color`・`gray`、`side` は `auto`・`duplex`・`simplex` です。設定IDとサイトIDを一緒に渡すときは一致が必要です。URLで機器の機種や接続先は切り替えません。

「詳細設定」は、スキャン画面と管理画面の「読み取りの初期値」から指定できます。初期値は許可済みのURL値、設定セット、機器既定の順で決まります。

| パラメータと設定セットのキー | 値 |
| --- | --- |
| `paperSize`（原稿サイズ） | `auto`、`a4`、`a5`、`a6`、`b5`、`b6`、`postcard`、`card`、`letter`、`legal` |
| `blankPageSkip`（白紙除去）・`deskew`（傾き補正） | `on`、`off` |
| `rotation`（回転） | `auto`、`none`、`right-top`、`left-top`、`half-top`、`right-side`、`left-side`、`half-side`。後半は右90度・左90度・180度と、上下とじ・左右とじの組み合わせ |
| `compression`（圧縮） | `1`〜`5`。数値が大きいほど圧縮率が高い。設定セットのJSONでは文字列で指定 |

URLで `default` を指定すると、設定セットの値を機器既定に戻せます。たとえば `/vp/scan/?profileId=site-100&paperSize=a4&blankPageSkip=on&compression=3` を使う場合、組織とその設定IDの両方でこの3項目の上書きを許可します。フォーム専用モードのURL指定は組織の `overrides` に従います。

許容値は ScanSnap Web SDK V1.0L60 同梱のインターフェースリファレンス（`manual/docs/references/classscansnap_1_1websdk.html`、2026-12-24参照）に従います。

次の設定例は3方式と両方の保存方法を許可し、設定IDに被せられるURL値を画質と形式に限定します。管理画面では、設定IDごとにこの許可範囲をさらに絞れます。添付欄と更新項目には、配備設定と選んだ設定IDで許可された列だけを指定できます。

```json
{
  "modes": ["profile", "parameters", "profile-with-parameters"],
  "overrides": ["quality", "format"],
  "saveModes": ["api", "form"]
}
```

## Pleasanterの新規・編集フォームから使う

テーブルの「スクリプト」で、新規作成と編集を対象に呼び出しボタンを設置します。同一ホストの配置例では、ボタンのクリックから `pleasanter.mjs` の `openScanIntake` を呼びます。サイトIDと、編集の場合はレコードIDを元のフォームから取得します。

```js
import('/vp/scan/pleasanter.mjs').then(({ openScanIntake }) => {
  document.getElementById('ScanIntakeButton').addEventListener('click', () => {
    openScanIntake({ url: '/vp/scan/', profileId: 'site-100' });
  });
});
```

同一オリジンの連携で設定IDを指定すると、Pleasanterのフォーム上に取り込み画面が開きます。添付が元のフォームに反映されたら、モーダルは自動で閉じます。フォームの項目値は元のPleasanter画面で入力します。別ウィンドウを使う場合はモーダルのボタンを選ぶか、`openScanIntake` に `presentation: 'popup'` を渡します。

指定した標準添付欄の処理でファイルを一時アップロードします。ファイルが欄に表示されたことを確認し、Pleasanterの「作成」または「更新」で既存の入力と一緒に確定します。新規画面にレコードIDは不要です。アプリ単体から既存レコードに保存するURLは、配備設定でAPI保存を許可した場合に使えます。

SessionLinkを利用できない配置では、EntraのApp Service認証を選び、利用者とAPIキーの対応を配備側で設定します。別ホスト間のフォーム連携には両方のHTTPSオリジンの設定と、Pleasanter側に置く連携スクリプトが必要です。同一ホストと別ホストの実機での受け入れ確認は別に行います。

[Pleasanterのテーブルスクリプト](https://pleasanter.org/ja/manual/developers-guide/script/) · [サイトIDの取得](https://pleasanter.org/ja/manual/script-site-id) · [App Serviceの共有コンテンツ領域](https://learn.microsoft.com/ja-jp/azure/app-service/operating-system-functionality)

## Azure App Serviceへの配置

同一ホストのサブパスに配置する場合は、SessionLinkで利用者とテナントを確認します。Pleasanterの認証Cookieがそのサブパスに届き、本人確認用の標準APIが利用できることが条件です。認証構成と利用者の設定は環境ごとに管理します。

Azure App Serviceでは、検証済みのZIPをRun From Packageで参照できます。`/healthz` と `/ready` を配備後の確認に使用します。Web SDKは運用者が許諾範囲を確認した環境で配置します。Blob版はライブラリを認証後に配信し、起動時にハッシュを検証します。ディレクトリ版とBlob版はどちらか一方を使います。

## 公開リリースと配備

正式版は `master` の署名済み安定版タグから、Releaseワークフローでportable ZIPとSHA-256を公開します。配備側で公開済みの成果物とハッシュを確認し、環境に適用します。

[App ServiceのZIP配備](https://learn.microsoft.com/azure/app-service/deploy-run-package) · [App Serviceの認証](https://learn.microsoft.com/azure/app-service/overview-authentication-authorization)

## ローカル検証

```powershell
dotnet restore --locked-mode
dotnet build -c Release --no-restore
dotnet test -c Release --no-build
./scripts/package.ps1 -LocalDeployment
```

LocalDeploymentで作ったZIPは正式リリースに使いません。配布物、環境設定、実機の動作確認は別に記録します。
