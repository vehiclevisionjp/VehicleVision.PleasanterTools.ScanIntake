import { prepareScanDialog, showScanDialog } from './pleasanter-dialog.mjs?v=6';
import { scanDetails } from './scan-details.mjs';

let activeWindow;
let activeDialog;
let openingDialog;

function currentForm() {
  const pleasanter = window.$p;
  const siteId = String(pleasanter?.siteId() ?? '');
  const id = String(pleasanter?.id() ?? '');
  const isNew = String(document.getElementById('IsNew')?.value ?? '').toLowerCase() === 'true' || id === siteId;
  const form = document.getElementById('MainForm');
  if (!form || !/^[1-9]\d*$/.test(siteId)) { throw new Error('Pleasanterの新規または編集画面から起動してください。'); }
  return { form, pleasanter, siteId, referenceId: !isNew && /^[1-9]\d*$/.test(id) ? id : null };
}

function attachmentInputs(form, column) {
  if (!/^Attachments[A-Z]{1,2}$/.test(column)) { throw new Error('添付欄の指定が無効です。'); }
  const drops = [...form.querySelectorAll('.control-attachments-upload[data-name]')].filter(control =>
    control.dataset.name === column || control.dataset.name.endsWith('_' + column));
  if (drops.length !== 1) { throw new Error('指定された添付欄をこのフォームで編集できません。'); }
  const drop = drops[0];
  const input = document.getElementById(drop.dataset.name + '.input');
  const hidden = drop.parentElement.querySelector('.control-attachments');
  if (!input || input.type !== 'file' || input.disabled || !hidden) {
    throw new Error('Pleasanterの標準添付欄が見つかりません。');
  }
  return { input, hidden };
}

function attachments(hidden) {
  const rows = JSON.parse(hidden.value || '[]');
  return Array.isArray(rows) ? rows.filter(row => !row.Deleted) : [];
}

async function putIntoForm(initial, payload, options) {
  const current = currentForm();
  if (current.form !== initial.form || current.siteId !== initial.siteId || current.referenceId !== initial.referenceId ||
      payload.siteId !== current.siteId || payload.referenceId !== current.referenceId) {
    throw new Error('起動元のレコードが変わりました。その画面から開き直してください。');
  }
  const requiredAttachment = options.targetAttachment ?? options.attachment;
  if (requiredAttachment && requiredAttachment !== payload.attachment) { throw new Error('指定した添付欄と一致しません。'); }
  const { input, hidden } = attachmentInputs(current.form, payload.attachment);
  const files = payload.files;
  if (!Array.isArray(files) || files.length < 1 || files.length > 20 ||
      files.some(file => !(file instanceof File) || !file.size || !/\.(pdf|jpe?g)$/i.test(file.name) ||
        /[\\/:*?"<>|\u0000-\u001f]/u.test(file.name)) || files.reduce((size, file) => size + file.size, 0) > 15 * 1024 * 1024) {
    throw new Error('PDF・JPEGを合計20件、15 MiB以下で指定してください。');
  }
  const seen = new Set(attachments(hidden).map(item => item.Name?.toLowerCase()));
  for (const file of files) {
    const name = file.name.toLowerCase();
    if (seen.has(name)) { throw new Error('添付欄または取り込むファイルに同じ名前があります。'); }
    seen.add(name);
  }
  const updates = Object.entries(payload.fields ?? {}).map(([column, value]) => {
    if ((options.fields && !options.fields.includes(column)) || !/^(Title|Body|(Class|Description|Num|Date|Check)[A-Z]{1,2})$/.test(column) ||
        !['string', 'number', 'boolean'].includes(typeof value)) {
      throw new Error('このフォームに渡せない更新項目が指定されました。');
    }
    const control = current.pleasanter.getControl(column);
    if (!control?.length || control.is(':disabled,[readonly]')) { throw new Error('指定された項目を編集できません。'); }
    return [control, value];
  });
  const transfer = new DataTransfer();
  for (const file of files) { transfer.items.add(file); }
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));

  const deadline = Date.now() + 120000;
  while (Date.now() < deadline && current.form.isConnected) {
    const stored = document.getElementById(hidden.id);
    if (stored && current.form.contains(stored)) {
      const rows = attachments(stored);
      if (files.every(file => rows.some(item => item.Name === file.name && item.Added))) {
        for (const [control, value] of updates) { current.pleasanter.set(control, value); }
        return;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('標準の添付処理が完了していません。再送する前に元のフォームを確認してください。');
}

export function openScanIntake(options) {
  if (activeWindow && !activeWindow.closed) { activeWindow.focus(); return; }
  const initial = currentForm();
  const url = new URL(options.url, location.href);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Scan IntakeのHTTPS URLを設定してください。');
  }
  if (options.formOnly && (url.origin !== location.origin || !/^Attachments[A-Z]{1,2}$/.test(options.targetAttachment ?? ''))) {
    throw new Error('同じホストのPleasanterフォームと添付欄を指定してください。');
  }
  const channel = crypto.randomUUID();
  for (const [key, value] of Object.entries({ mode: 'form', formOrigin: location.origin, channel, siteId: initial.siteId,
    referenceId: initial.referenceId, profileId: options.profileId,
    attachment: options.formOnly ? options.targetAttachment : options.attachment, formOnly: options.formOnly ? '1' : null,
    format: options.format, quality: options.quality, color: options.color, side: options.side })) {
    if (value != null) { url.searchParams.set(key, value); }
  }
  for (const field of options.fields ?? []) { url.searchParams.append('field', field); }
  for (const key of Object.keys(scanDetails)) {
    if (options[key] != null) { url.searchParams.set(key, options[key]); }
  }
  if (url.origin === location.origin && (options.profileId || options.formOnly) && options.presentation !== 'popup') {
    if (activeDialog?.open) { return; }
    openingDialog ??= prepareScanDialog().then(() => {
      const current = currentForm();
      if (current.form !== initial.form || current.siteId !== initial.siteId || current.referenceId !== initial.referenceId) {
        throw new Error('開いているフォームが変わりました。添付欄から開き直してください。');
      }
      activeDialog = showScanDialog(url, { siteId: initial.siteId, referenceId: initial.referenceId }, options.targetAttachment,
        payload => putIntoForm(initial, payload, options),
        () => openScanIntake({ ...options, presentation: 'popup' }));
    }).finally(() => { openingDialog = undefined; });
    return openingDialog;
  }
  const popup = window.open(url, '_blank', 'popup');
  if (!popup) { throw new Error('ポップアップを許可してから開き直してください。'); }
  activeWindow = popup;
  let processing = false;
  const closed = setInterval(() => { if (popup.closed) { stop(); } }, 1000);
  function stop() {
    clearInterval(closed);
    window.removeEventListener('message', receive);
    if (activeWindow === popup) { activeWindow = null; }
  }
  async function receive(event) {
    if (processing || event.source !== popup || event.origin !== url.origin || event.data?.type !== 'scan-intake:files' ||
        event.data.channel !== channel) { return; }
    processing = true;
    let response;
    try {
      if (options.formOnly && Object.keys(event.data.fields ?? {}).length > 0) { throw new Error('添付ファイルのみ指定できます。'); }
      await putIntoForm(initial, event.data, options);
      response = { ok: true };
    } catch (error) {
      response = { ok: false, error: error.message };
    }
    popup.postMessage({ type: 'scan-intake:result', channel, ...response }, url.origin);
    stop();
  }
  window.addEventListener('message', receive);
}
