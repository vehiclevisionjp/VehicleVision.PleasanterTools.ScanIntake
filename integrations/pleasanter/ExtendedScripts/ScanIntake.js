(() => {
  'use strict';

  // テーブル単位で配置する場合は、ここに固定の設定を指定できます。
  const localSettings = null;
  // 全体配備のフォーム専用モードを設定する場合は同一ホストのアプリのパスを指定します。
  const globalFormUrl = null;
  const settingsInput = 'VVPTScanIntakeAttachment';
  const isItemsForm = () => /\/items\/\d+(?:\/(new|edit))?\/?$/i.test(location.pathname);

  function readSettings() {
    if (localSettings) { return localSettings; }
    try { return JSON.parse(document.getElementById(settingsInput)?.value ?? 'null'); }
    catch { return null; }
  }

  function initialize() {
    const siteId = String(window.$p?.siteId?.() ?? '');
    const settings = globalFormUrl ? { siteId, url: globalFormUrl, formOnly: true, mode: 'all' } : readSettings();
    const formOnly = settings?.formOnly === true;
    const mode = settings?.mode ?? (settings?.attachment ? 'all' : 'include');
    const attachmentName = /(?:^|_)(Attachments[A-Z]{1,2})$/;
    if (!settings || (!globalFormUrl && (!/^[1-9]\d*$/.test(siteId) || String(settings.siteId) !== siteId)) ||
        !['include', 'all', 'exclude'].includes(mode) ||
        (settings.attachment != null && !/^Attachments[A-Z]{1,2}$/.test(settings.attachment)) ||
        (!formOnly && !/^[\w-]{1,80}$/.test(settings.profileId ?? ''))) { return; }

    let url;
    try { url = new URL(settings.url, location.origin); }
    catch { return; }
    if (url.origin !== location.origin || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        !url.pathname.endsWith('/')) { return; }

    const allowed = new Set(settings.attachment ? [settings.attachment] : []);
    let formAvailable = false;
    let formAccess;
    const mounted = new Map();
    let bridge;
    let form;

    function mount() {
      const currentSiteId = String(window.$p?.siteId?.() ?? '');
      const onTargetSite = globalFormUrl ? isItemsForm() && /^[1-9]\d*$/.test(currentSiteId) : currentSiteId === siteId;
      const drops = form && onTargetSite ? form.querySelectorAll('.control-attachments-upload[data-name]') : [];
      const eligible = new Map();
      for (const upload of drops) {
        const column = attachmentName.exec(upload.dataset.name)?.[1];
        const fileInput = document.getElementById(`${upload.dataset.name}.input`);
        if (!column || !fileInput || fileInput.type !== 'file' ||
            fileInput.matches(':disabled') || !upload.contains(fileInput) ||
            (mode === 'include' && !upload.closest('.vvpt-scan-intake')) ||
            (mode === 'exclude' && upload.closest('.no-vvpt-scan-intake'))) { continue; }
        if (formOnly) {
          formAccess ??= checkFormAccess();
          if (!formAvailable) { continue; }
        } else if (!allowed.has(column)) { continue; }
        eligible.set(column, eligible.has(column) ? null : upload);
      }
      for (const [column, state] of mounted) {
        if (eligible.get(column) === state.upload) { continue; }
        state.upload.parentElement?.classList.remove('vvpt-scan-attachment-pair');
        state.upload.classList.remove('vvpt-scan-drop');
        state.actions.remove();
        mounted.delete(column);
      }
      for (const [column, upload] of eligible) {
        if (!upload) { continue; }
        // テーブル単位の既存定義と切り替える間も、同じ欄にボタンを重ねない。
        if (!mounted.has(column) && upload.nextElementSibling?.classList.contains('vvpt-scan-actions')) { continue; }
        const actions = mounted.get(column)?.actions ?? createActions(column);
        upload.parentElement.classList.add('vvpt-scan-attachment-pair');
        upload.classList.add('vvpt-scan-drop');
        if (upload.nextElementSibling !== actions) { upload.after(actions); }
        mounted.set(column, { upload, actions });
      }
    }

    async function checkFormAccess() {
      try {
        const response = await fetch(new URL('api/form-access', url), { signal: AbortSignal.timeout(10000) });
        if (!response.ok) { return; }
        const data = await response.json();
        formAvailable = data.origin === location.origin && data.scanEnabled === true;
        if (formAvailable) { mount(); }
      } catch { /* ログイン確認やSDK取得ができない場合は標準の添付欄を使う。 */ }
    }

    function createActions(column) {
      const actions = document.createElement('div');
      actions.className = 'vvpt-scan-actions';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'vvpt-scan-button';
      button.disabled = true;
      const icon = document.createElement('span');
      icon.className = 'vvpt-scan-icon';
      icon.setAttribute('aria-hidden', 'true');
      button.append(icon, 'ScanSnapでスキャン');
      const status = document.createElement('span');
      status.className = 'vvpt-scan-status';
      status.setAttribute('role', 'status');
      actions.append(button, status);

      bridge ??= import(new URL('pleasanter.mjs?v=6', url).href).catch(error => { bridge = undefined; throw error; });
      bridge.then(({ openScanIntake }) => {
        button.addEventListener('click', async () => {
          try {
            status.textContent = '';
            await openScanIntake({ ...settings.scan, url: url.href, profileId: settings.profileId, targetAttachment: column, formOnly });
          } catch (error) { status.textContent = error.message; }
        });
        button.disabled = false;
      }).catch(() => { status.textContent = 'Scan Intakeを開けません。ログイン状態を確認してください。'; });
      return actions;
    }

    const formObserver = new MutationObserver(mount);
    function bindForm() {
      const nextForm = document.getElementById('MainForm');
      if (nextForm === form) { return; }
      formObserver.disconnect();
      form = nextForm;
      if (form) {
        formObserver.observe(form, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
      }
      mount();
    }

    // 保存応答で MainForm 自体が置き換わる場合も、新しいフォームを監視する。
    new MutationObserver(bindForm).observe(document.body, { childList: true, subtree: true });
    bindForm();
    if (globalFormUrl) { window.addEventListener('popstate', mount); }

    if (!formOnly && !settings.attachment) {
      // UI の表示範囲も、Scan Intake が許可するプロファイルの添付欄に限定する。
      fetch(new URL('api/settings', url), { signal: AbortSignal.timeout(10000) }).then(async response => {
        if (!response.ok) { return; }
        const data = await response.json();
        if (!data.formOrigins?.includes(location.origin) || !data.policy?.saveModes?.includes('form')) { return; }
        const target = data.targets?.find(entry => entry.id === settings.profileId && String(entry.siteId) === siteId);
        for (const column of Object.keys(target?.attachments ?? {})) { allowed.add(column); }
        mount();
      }).catch(() => { /* 取り込み先が確認できない場合は、標準の添付欄だけを表示する。 */ });
    }
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', initialize, { once: true }); }
  else { initialize(); }
})();
