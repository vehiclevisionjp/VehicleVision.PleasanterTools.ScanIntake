import { expect, test } from '@playwright/test';
import { origin, runApp, useApp } from './app-fixture.mjs';

test('一般利用者には管理操作が表示されず、管理 API も拒否される', async ({ page }) => {
  await runApp(false, async app => {
    await useApp(page, app);
    const loaded = page.waitForResponse(origin + '/api/settings');
    await page.goto(origin);
    expect(await (await loaded).json()).toMatchObject({ canManageProfiles: false });
    await expect(page.getByText('取り込み設定を管理')).toBeHidden();
    const paths = await page.evaluate(async () => {
      const list = await fetch('/api/profiles');
      const save = await fetch('/api/profiles', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
      return [list.status, save.status];
    });
    expect(paths).toEqual([403, 403]);
    expect((await fetch(app.upstream + '/api/profiles')).status).toBe(401);
  });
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
    await page.goto(origin);
    await page.getByText('取り込み設定を管理').click();
    const admin = page.locator('#profile-admin');
    await expect(admin.getByRole('combobox', { name: 'サイトID' })).toHaveValue('100');
    await admin.getByLabel('設定名').fill('書類の取り込み');
    await admin.getByRole('checkbox', { name: 'スキャン原本 (AttachmentsB)' }).check();
    await admin.getByRole('checkbox', { name: '区分 (ClassA)' }).check();
    await admin.getByRole('combobox', { name: '形式' }).selectOption('pdf');
    await admin.getByRole('combobox', { name: '画質' }).selectOption('fine');
    const overrides = admin.getByRole('group', { name: 'この設定IDでURL上書きを許可する項目' });
    await overrides.getByRole('checkbox', { name: '画質 (quality)' }).uncheck();
    await admin.getByRole('button', { name: '設定を保存' }).click();
    await expect(admin.getByRole('status')).toHaveText('取り込み設定を保存しました。');
    const id = await admin.getByLabel('設定ID').inputValue();
    expect(id).toMatch(/^[a-f0-9]{32}$/);

    await page.reload();
    await page.getByText('取り込み設定を管理').click();
    await admin.getByRole('combobox', { name: '編集する設定' }).selectOption(id);
    await expect(admin.getByRole('checkbox', { name: '区分 (ClassA)' })).toBeChecked();
    await admin.getByLabel('設定名').fill('書類の取り込み 改訂');
    await admin.getByRole('combobox', { name: '画質' }).selectOption('superfine');
    await admin.getByRole('button', { name: '設定を保存' }).click();
    await expect(admin.getByRole('status')).toHaveText('取り込み設定を保存しました。');
    await expect(admin.getByLabel('設定ID')).toHaveValue(id);
    const rejected = await page.evaluate(async profileId => {
      const response = await fetch('/api/settings?' + new URLSearchParams({ mode: 'form', profileId, quality: 'normal' }));
      return response.status;
    }, id);
    expect(rejected).toBe(403);

    for (const isNew of [true, false]) {
      await page.setViewportSize({ width: isNew ? 320 : 960, height: 900 });
      await page.goto(origin + '/test-form');
      await page.evaluate(async ({ id, isNew }) => {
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
        const { openScanIntake } = await import('/pleasanter.mjs');
        document.querySelector('button').addEventListener('click', () => openScanIntake({
          url: location.origin + '/', profileId: id, targetAttachment: 'AttachmentsB', compression: '5'
        }));
      }, { id, isNew });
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
  });
});
