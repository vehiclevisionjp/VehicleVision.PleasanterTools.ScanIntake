import { scanWithHome } from './scan.mjs';
import { createScanDetails, createScanSwitch, createSegments, scanDetails } from './scan-details.mjs';

const maxBytes = 15 * 1024 * 1024;
const readingOptions = {
  format: ['形式', { pdf: ['PDF', 'pdf'], jpeg: ['JPEG', 'jpeg'] }],
  quality: ['画質', { auto: ['自動', 99], normal: ['ノーマル', 1], fine: ['ファイン', 2], superfine: ['スーパーファイン', 3] }],
  color: ['カラー', { auto: ['自動', 1], color: ['カラー', 2], gray: ['グレー', 5] }],
  side: ['読み取り面', { auto: ['機器既定', undefined], duplex: ['両面', 0], simplex: ['片面', 1] }]
};

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) { node.textContent = text; }
  if (className) { node.className = className; }
  return node;
}

function button(text, action, className) {
  const control = element('button', text, `vv-btn ${className ?? 'vv-btn-secondary'}`);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function select(label, choices) {
  const control = element('select', '', 'vv-select');
  control.append(...Object.entries(choices).map(([value, name]) => new Option(name, value)));
  const field = element('label', label);
  field.append(control);
  return { control, field };
}

let loadingStyles;

function stylesReady() {
  return getComputedStyle(document.documentElement).getPropertyValue('--vvpt-scan-intake-dialog-css-ready').trim() === '3';
}

export function prepareScanDialog() {
  if (stylesReady()) { return Promise.resolve(); }
  loadingStyles ??= new Promise((resolve, reject) => {
    const link = element('link');
    link.rel = 'stylesheet';
    link.href = new URL('./pleasanter-dialog.css?v=5', import.meta.url).href;
    link.dataset.scanIntakeDialog = '';
    const timer = setTimeout(fail, 10000);
    function fail() {
      clearTimeout(timer);
      link.remove();
      reject(new Error('スキャン画面のスタイルを読み込めませんでした。もう一度お試しください。'));
    }
    link.addEventListener('load', () => {
      clearTimeout(timer);
      if (stylesReady()) { resolve(); }
      else { fail(); }
    }, { once: true });
    link.addEventListener('error', fail, { once: true });
    document.head.append(link);
  }).finally(() => { loadingStyles = undefined; });
  return loadingStyles;
}

export function showScanDialog(url, context, targetAttachment, apply, openPopup) {
  const dialog = element('dialog', '', 'scan-intake-dialog vv-dialog');
  dialog.setAttribute('aria-labelledby', 'ScanIntakeDialogTitle');
  const status = element('p', '取り込み設定を確認しています。', 'scan-intake-status');
  status.setAttribute('role', 'status');
  const header = element('header', '', 'vv-dialog-head vv-dialog-heading');
  const controls = element('fieldset', '', 'vv-dialog-body');
  const scrollArea = element('div', '', 'scan-intake-scroll');
  const footer = element('footer', '', 'vv-dialog-actions');
  const list = element('ul', '', 'scan-intake-files');
  const files = [];
  let configured = false;
  let busy = false;
  let attachment;

  const close = button('×', () => dialog.close(), 'vv-icon-btn vv-dialog-close');
  close.setAttribute('aria-label', '閉じる');
  const fallback = button('別ウィンドウで開く', () => {
    try { openPopup(); dialog.close(); }
    catch (error) { status.textContent = error.message; }
  });
  const applyButton = button(targetAttachment ? '添付ファイルにセット' : 'フォームに戻す', () => run(async () => {
    if (!files.length) { return; }
    status.textContent = '添付をフォームに反映しています。';
    await apply({ ...context, attachment, files, fields: {} });
    dialog.close();
  }), 'vv-btn-primary');
  footer.append(fallback, applyButton);
  const title = element('h2', 'ScanSnapでスキャン');
  title.id = 'ScanIntakeDialogTitle';
  header.append(title, close);
  scrollArea.append(controls);
  dialog.append(header, scrollArea, status, footer);
  dialog.addEventListener('cancel', event => { if (busy) { event.preventDefault(); } });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });

  function updateButtons() {
    controls.disabled = busy || !configured;
    close.disabled = busy;
    fallback.disabled = busy;
    applyButton.disabled = busy || !configured || files.length === 0;
  }

  async function run(action) {
    if (busy) { return; }
    busy = true;
    updateButtons();
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; updateButtons(); }
  }

  function renderFiles() {
    list.replaceChildren(...files.map((file, index) => {
      const item = element('li');
      item.append(element('span', file.name), button('除外', () => { files.splice(index, 1); renderFiles(); }, 'vv-btn-secondary vv-btn-sm'));
      return item;
    }));
    status.textContent = files.length ? `${files.length}件を${targetAttachment ? '添付欄にセット' : 'フォームに戻すことが'}できます。` : '';
    updateButtons();
  }

  function queue(incoming) {
    const combined = [...files, ...incoming];
    if (combined.length > 20 || combined.reduce((size, file) => size + file.size, 0) > maxBytes ||
        incoming.some(file => !file.size || !/\.(pdf|jpe?g)$/i.test(file.name))) {
      throw new Error('空でないPDFまたはJPEGを合計20件、15 MiB以下で指定してください。');
    }
    files.push(...incoming);
    renderFiles();
  }

  async function configure() {
    const formOnly = url.searchParams.get('formOnly') === '1';
    const settingsUrl = new URL(formOnly ? './api/form-access' : './api/settings', import.meta.url);
    settingsUrl.search = formOnly
      ? new URLSearchParams([...url.searchParams].filter(([key]) => Object.hasOwn(scanDetails, key))).toString() : url.search;
    const response = await fetch(settingsUrl, { signal: AbortSignal.timeout(10000) });
    const settings = await response.json().catch(() => null);
    if (!response.ok || !settings) { throw new Error(settings?.error ?? '取り込み設定を確認できませんでした。'); }
    if (formOnly ? settings.origin !== location.origin : !settings.formOrigins.includes(location.origin)) {
      throw new Error('このホストではフォーム連携を利用できません。');
    }
    const target = formOnly ? { attachments: { [targetAttachment]: '添付ファイル' } }
      : settings.targets.find(entry => entry.id === url.searchParams.get('profileId') && String(entry.siteId) === context.siteId);
    if (!target) { throw new Error('このサイトで利用できる取り込み設定が見つかりません。'); }
    const grid = element('div', '', 'scan-intake-grid vvpt-scan-controls');
    const column = url.searchParams.get('attachment');
    if (targetAttachment && (!Object.hasOwn(target.attachments, targetAttachment) || (column && column !== targetAttachment))) {
      throw new Error('起動元の添付欄はこの設定で使用できません。');
    }
    if (column && !Object.hasOwn(target.attachments, column)) { throw new Error('指定された添付欄はこの設定で使用できません。'); }
    attachment = targetAttachment ?? column ?? Object.keys(target.attachments)[0];
    if (!targetAttachment) {
      const setting = select('添付欄', target.attachments);
      setting.control.value = attachment;
      setting.control.addEventListener('change', () => { attachment = setting.control.value; });
      grid.append(setting.field);
    }
    const choices = {};
    const details = createScanDetails('scan-dialog');
    details.apply(url.searchParams, target.scan);
    const checks = element('div', '', 'scan-intake-checks vvpt-scan-controls');
    const scanEnabled = settings.scanEnabled;
    const ocr = createScanSwitch('検索可能PDF（日本語）');
    const continuous = createScanSwitch('継続読み取り');
    const scan = button('ScanSnapで読み取る', () => run(async () => {
      const options = Object.fromEntries(Object.entries(choices).map(([key, control]) => [key, readingOptions[key][1][control.value][1]]));
      queue(await scanWithHome({ ...options, ...details.values(), ocr: ocr.control.checked, continuous: continuous.control.checked },
        message => { status.textContent = message; }));
    }), 'vv-btn-secondary scan-intake-start');
    if (scanEnabled) {
      for (const [key, [caption, available]] of Object.entries(readingOptions)) {
        const options = Object.entries(available).map(([value, [text]]) => [value, text]);
        const picker = createSegments(`scan-dialog-${key}`, caption, options);
        const initial = url.searchParams.get(key) ?? target.scan?.[key] ?? Object.keys(available)[0];
        if (!Object.hasOwn(available, initial)) { throw new Error('URLの読み取り条件を確認してください。'); }
        picker.value = initial;
        choices[key] = picker;
        grid.append(picker.field);
      }
      const updateOcr = () => { ocr.control.disabled = choices.format.value !== 'pdf'; };
      choices.format.field.addEventListener('change', updateOcr);
      updateOcr();
      checks.append(ocr.field, continuous.field);
    }
    controls.replaceChildren();
    if (grid.childElementCount) { controls.append(grid); }
    if (scanEnabled) { controls.append(details.element, checks, scan); }
    if (!targetAttachment) {
      const fileLabel = element('label', 'PDF・JPEGを追加 ');
      const fileInput = element('input');
      fileInput.type = 'file';
      fileInput.accept = '.pdf,.jpg,.jpeg';
      fileInput.multiple = true;
      fileInput.addEventListener('change', () => {
        try { queue([...fileInput.files]); }
        catch (error) { status.textContent = error.message; }
        finally { fileInput.value = ''; }
      });
      fileLabel.append(fileInput);
      const local = element('div', '', 'scan-intake-checks');
      local.append(fileLabel);
      controls.append(local);
    }
    controls.append(list);
    status.textContent = targetAttachment && !scanEnabled ? 'この環境ではScanSnapの読み取りを利用できません。' : '';
    configured = true;
  }

  updateButtons();
  document.body.append(dialog);
  dialog.showModal();
  void run(configure);
  return dialog;
}
