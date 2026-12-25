import { expect, test } from '@playwright/test';
import { origin, runApp, useApp } from './app-fixture.mjs';

const pathBase = '/vp/scan';

test('一般利用者と未認証利用者は管理ページと管理 API に直接アクセスできない', async ({ page }) => {
  await runApp(false, async app => {
    await useApp(page, app);
    const loaded = page.waitForResponse(app.base + '/api/settings');
    await page.goto(app.base + '/');
    expect(await (await loaded).json()).toMatchObject({ canManageProfiles: false });
    await expect(page.getByRole('link', { name: '取り込み設定を管理' })).toBeHidden();
    const admin = await page.goto(app.base + '/admin/');
    expect(admin.status()).toBe(403);
    for (const path of ['/admin', '/ADMIN/', '/admin/index.html', '/admin/profiles.mjs', '/admin/?formOnly=1']) {
      const response = await fetch(app.upstream + pathBase + path, {
        headers: { Authorization: app.basic }, redirect: 'manual'
      });
      expect(response.status, path).toBe(403);
    }
    const paths = await page.evaluate(async root => {
      const url = root + '/api/profiles';
      const list = await fetch(url);
      const save = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
      return [list.status, save.status];
    }, app.base);
    expect(paths).toEqual([403, 403]);
    for (const path of ['/admin/', '/admin/profiles.mjs', '/api/profiles']) {
      expect((await fetch(app.upstream + pathBase + path)).status).toBe(401);
    }
  }, pathBase);
});

test('SessionLinkの未ログイン時は管理ページを戻り先にしてログインへ案内する', async () => {
  await runApp(false, async app => {
    const response = await fetch(app.upstream + pathBase + '/admin/?returnUrl=https://elsewhere.test/', {
      redirect: 'manual'
    });
    expect(response.status).toBe(302);
    const login = new URL(response.headers.get('location'));
    expect(login.origin).toBe(origin);
    expect(login.pathname).toBe('/users/login');
    expect(login.searchParams.get('ReturnUrl')).toBe(pathBase + '/admin/');
    expect((await fetch(app.upstream + pathBase + '/admin/profiles.mjs', { redirect: 'manual' })).status).toBe(401);
  }, pathBase, 'sessionlink');
});

const form = `<!doctype html><html lang="ja"><title>添付フォームのテスト</title>
<main>
  <button type="button">ScanSnapでスキャン</button>
  <form id="MainForm">
    <input id="IsNew" type="hidden" value="true">
    <div><div class="control-attachments-upload" data-name="Results_AttachmentsA"></div>
      <input type="file" id="Results_AttachmentsA.input" aria-label="既存添付">
      <input type="hidden" class="control-attachments" id="AttachmentsA" value="[]"></div>
    <div><div class="control-attachments-upload" data-name="Results_AttachmentsB"></div>
      <input type="file" id="Results_AttachmentsB.input" aria-label="スキャン原本">
      <input type="hidden" class="control-attachments" id="AttachmentsB" value="[]"></div>
  </form>
</main></html>`;

test('管理画面で作成・編集した設定をフォームから呼び出して指定の添付欄に戻せる', async ({ page }) => {
  await runApp(true, async app => {
    await useApp(page, app, form);
    const redirect = await fetch(app.upstream + pathBase + '/admin', {
      headers: { Authorization: app.basic }, redirect: 'manual'
    });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('location')).toBe(pathBase + '/admin/');

    await page.goto(app.base + '/');
    await page.getByRole('link', { name: '取り込み設定を管理' }).click();
    await expect(page).toHaveURL(app.base + '/admin/');
    await expect(page.getByRole('heading', { name: '設定セット管理' })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'テスト台帳' })).toBeVisible();
    await expect(page.getByText('site-100')).toBeVisible();
    expect(await page.evaluate(async () =>
      (await document.fonts.load('16px "Zen Kaku Gothic New"', '設定セット')).some(font => font.status === 'loaded'))).toBe(true);
    await page.getByRole('button', { name: 'ダーク', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'ライト', exact: true }).click();

    const table = page.getByRole('table', { name: '登録済みの設定セット' });
    const add = page.getByRole('button', { name: '設定セットを追加する' });
    const admin = page.getByRole('dialog');
    await page.setViewportSize({ width: 320, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await add.focus();
    await add.press('Enter');
    await expect(admin).toHaveAccessibleName('設定セットを追加する');
    await expect(admin.getByLabel('設定名')).toBeFocused();
    expect(await admin.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(admin).toBeHidden();
    await expect(add).toBeFocused();
    await add.press('Enter');
    await expect(admin.getByRole('combobox', { name: 'サイトID' })).toHaveValue('100');
    await admin.getByRole('button', { name: '保存する' }).click();
    await expect(admin.getByLabel('設定名')).toHaveAttribute('aria-invalid', 'true');
    await expect(admin.getByText('添付欄を1つ以上選んでください。')).toBeVisible();

    await admin.getByLabel('設定名').fill('書類の取り込み');
    await page.keyboard.press('Escape');
    await expect(admin.getByText('保存前の変更を破棄しますか。')).toBeVisible();
    await admin.getByRole('button', { name: '編集を続ける' }).click();
    await expect(admin.getByLabel('設定名')).toHaveValue('書類の取り込み');
    await admin.getByRole('checkbox', { name: 'スキャン原本 (AttachmentsB)' }).check();
    await admin.getByRole('checkbox', { name: '区分 (ClassA)' }).check();
    await admin.getByRole('radiogroup', { name: '形式' }).getByText('PDF', { exact: true }).click();
    await admin.getByRole('radiogroup', { name: '画質' }).getByText('ファイン', { exact: true }).click();
    const overrides = admin.getByRole('group', { name: 'URLでの上書きを許可する項目' });
    await overrides.getByRole('checkbox', { name: '画質 (quality)' }).uncheck();
    await admin.getByRole('button', { name: '保存する' }).click();
    await expect(admin).toBeHidden();
    await expect(page.getByText('設定セットを保存しました。')).toBeVisible();
    const saved = table.getByRole('row', { name: /書類の取り込み/ });
    const id = (await saved.getByText(/^[a-f0-9]{32}$/).innerText()).trim();

    await page.setViewportSize({ width: 960, height: 900 });
    await page.reload();
    await table.getByRole('button', { name: '書類の取り込みを編集する' }).click();
    await expect(admin).toHaveAccessibleName('設定セットを編集する');
    await expect(admin.getByLabel('設定ID')).toHaveValue(id);
    await expect(admin.getByRole('checkbox', { name: '区分 (ClassA)' })).toBeChecked();
    await admin.getByLabel('設定名').fill('書類の取り込み 改訂');
    await admin.getByRole('radiogroup', { name: '画質' }).getByText('スーパーファイン', { exact: true }).click();
    await admin.getByRole('button', { name: '保存する' }).click();
    await expect(admin).toBeHidden();
    await expect(table.getByRole('row', { name: /書類の取り込み 改訂/ }).getByText(id)).toBeVisible();
    const rejected = await page.evaluate(async ({ base, profileId }) => {
      const response = await fetch(base + '/api/settings?' + new URLSearchParams({ mode: 'form', profileId, quality: 'normal' }));
      return response.status;
    }, { base: app.base, profileId: id });
    expect(rejected).toBe(403);

    for (const isNew of [true, false]) {
      await page.setViewportSize({ width: isNew ? 320 : 960, height: 900 });
      await page.goto(origin + '/test-form');
      await page.evaluate(async ({ base, id, isNew }) => {
        document.getElementById('IsNew').value = String(isNew);
        window.$p = { siteId: () => 100, id: () => isNew ? 100 : 105 };
        const input = document.getElementById('Results_AttachmentsB.input');
        input.addEventListener('change', () => {
          document.getElementById('AttachmentsB').value = JSON.stringify(Array.from(input.files, file => ({
            Name: file.name, Added: true
          })));
        });
        // Web SDK の境界で読み取り結果をスタブ化する。フォームブリッジは本体を使う。
        window.jQuery = {};
        let finish;
        window.scansnap = { websdk: {
          Initialize: async () => 0,
          RegisterEvent: (_, callback) => { finish = callback; },
          async Scan() { finish(['test-file']); return 0; },
          GetBlobData: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' })
        } };
        const { openScanIntake } = await import(base + '/pleasanter.mjs');
        document.querySelector('button').addEventListener('click', () => openScanIntake({
          url: base + '/', profileId: id, targetAttachment: 'AttachmentsB', compression: '5'
        }));
      }, { base: app.base, id, isNew });
      const opener = page.getByRole('button', { name: 'ScanSnapでスキャン' });
      await opener.focus();
      await opener.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'ScanSnapでスキャン' });
      await expect(dialog.getByRole('radiogroup', { name: '画質' }).locator('input:checked')).toHaveValue('superfine');
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await dialog.getByText('詳細設定', { exact: true }).click();
      await expect(dialog.locator('select.vvpt-scan-manual:visible')).toHaveValue('5');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      await opener.press('Enter');
      await dialog.getByRole('button', { name: 'ScanSnapで読み取る' }).click();
      await expect(dialog.getByRole('status')).toContainText('1件');
      await dialog.getByRole('button', { name: '添付ファイルにセット' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('#AttachmentsB')).toHaveValue(/"Name":"scan-[^"]+[.]pdf"/);
      await expect(page.locator('#AttachmentsA')).toHaveValue('[]');
      expect(await page.evaluate(() => window.scansnap.websdk.compression)).toBe(5);
    }
  }, pathBase);
});
