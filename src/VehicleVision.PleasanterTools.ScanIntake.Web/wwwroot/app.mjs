import { scanWithHome } from './scan.mjs';
import { enableProfileAdmin } from './profiles.mjs';
import { createScanDetails, requireScanDetail, scanDetails } from './scan-details.mjs';

const byId = id => document.getElementById(id);
const controls = byId('controls');
const site = byId('site');
const rows = byId('record');
const column = byId('column');
const fields = byId('fields');
const files = [];
const limit = 15 * 1024 * 1024;
let targets;
let offset = null;
const launch = new URLSearchParams(location.search);
const requestedSite = launch.get('siteId');
const requestedProfile = launch.get('profileId');
const requestedColumn = launch.get('attachment');
const requestedFields = launch.getAll('field');
const referenceId = launch.get('referenceId');
const formMode = launch.get('mode') === 'form';
const formOnly = formMode && launch.get('formOnly') === '1';
const formOrigin = launch.get('formOrigin');
const channel = launch.get('channel');
const scanChoices = {
  format: { pdf: 'pdf', jpeg: 'jpeg' },
  quality: { auto: '99', normal: '1', fine: '2', superfine: '3' },
  color: { auto: '1', color: '2', gray: '5' },
  side: { auto: '', duplex: '0', simplex: '1' }
};
const advanced = createScanDetails('popup-scan');
byId('scan-options').insertBefore(advanced.element, byId('scan').parentElement);
const overrideKeys = ['attachment', 'field', ...Object.keys(scanChoices), ...Object.keys(scanDetails)].filter(key => launch.has(key));
const launchMode = requestedProfile ? (overrideKeys.length ? 'profile-with-parameters' : 'profile') :
  (overrideKeys.length ? 'parameters' : 'profile');
const currentTarget = () => targets.find(entry => entry.id === site.value);

function status(message) {
  byId('status').textContent = message;
}

async function request(path, input) {
  const response = await fetch(new URL(path, import.meta.url), input ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input)
  } : {});
  const contentType = response.headers.get('Content-Type') ?? '';
  const data = contentType.includes('application/json') || contentType.includes('+json') ? await response.json() : null;
  if (!response.ok || data === null) {
    throw new Error(data?.error ?? (response.status === 401 || response.status === 403
      ? 'アクセスできません。ログインを確認して画面を開き直してください。'
      : `Scan Intakeから想定外の応答がありました（HTTP ${response.status}）。`));
  }
  return data;
}

async function run(operation) {
  controls.disabled = true;
  status('');
  try {
    await operation();
  } catch (error) {
    status(error.message);
  } finally {
    controls.disabled = false;
  }
}

function resetRecords() {
  rows.replaceChildren(new Option('レコードを取得してください', ''));
  byId('next').hidden = true;
  offset = null;
}

function selectSite() {
  resetRecords();
  const target = currentTarget();
  if (!target) { throw new Error('取り込み設定を選択してください。'); }
  for (const [key, allowed] of Object.entries(scanChoices)) {
    const value = launch.get(key) ?? target.scan?.[key] ?? Object.keys(allowed)[0];
    byId(key).value = allowed[value];
  }
  advanced.apply(launch, target.scan);
  byId('ocr').disabled = byId('format').value !== 'pdf';
  column.replaceChildren(...Object.entries(target.attachments).map(([key, label]) => new Option(label, key)));
  if (requestedColumn) { column.value = requestedColumn; }
  fields.replaceChildren();
  for (const [key, name] of Object.entries(target.fields)) {
    if ((launchMode === 'parameters' || requestedFields.length) && !requestedFields.includes(key)) { continue; }
    const label = document.createElement('label');
    const enable = document.createElement('input');
    enable.type = 'checkbox';
    const flag = document.createElement('span');
    flag.className = 'check';
    flag.append(enable, name + 'を変更');
    const editor = document.createElement(key === 'Body' || key.startsWith('Description') ? 'textarea' : 'input');
    if (editor.tagName === 'INPUT') {
      editor.type = key.startsWith('Date') ? 'date' : key.startsWith('Num') ? 'number' : key.startsWith('Check') ? 'checkbox' : 'text';
      if (editor.type === 'number') editor.step = 'any';
    }
    editor.dataset.column = key;
    editor.disabled = true;
    editor.setAttribute('aria-label', name);
    enable.addEventListener('change', () => { editor.disabled = !enable.checked; });
    label.append(flag, editor);
    fields.append(label);
  }
}

function getFields() {
  return Object.fromEntries([...fields.querySelectorAll('[data-column]')].filter(field => !field.disabled)
    .map(field => {
      if (field.type === 'number' && field.value === '') throw new Error('変更する数値項目に値を入力してください。');
      return [field.dataset.column, field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value];
    }));
}

async function loadRecords(next = false) {
  const exact = byId('id').value.trim() || null;
  const page = next ? offset : 0;
  resetRecords();
  const response = await request('./api/records', { ...targetRequest(), recordId: exact, offset: page });
  rows.replaceChildren(
    new Option('選択してください', ''),
    ...response.records.map(record => new Option('#' + record.id + ' ' + record.title, record.id))
  );
  if (response.records.length === 1) rows.selectedIndex = 1;
  byId('next').hidden = response.next == null;
  offset = response.next;
  status(response.records.length ? response.records.length + '件のレコードを取得しました。' : '該当するレコードがありません。');
}

function targetRequest() {
  const target = currentTarget();
  return { siteId: target.siteId, profileId: launchMode === 'parameters' ? null : target.id,
    profileRevision: target.revision, launchMode };
}

function configureLaunch() {
  if (launchMode === 'parameters' && (!requestedSite || !requestedColumn)) {
    throw new Error('URLで設定を指定する場合は、サイトIDと添付欄を指定してください。');
  }
  if (formMode) {
    if (!window.opener || !requestedSite || !/^[\da-f-]{36}$/i.test(channel ?? '') || !formOrigin) {
      throw new Error('Pleasanterの編集または新規画面から開いてください。');
    }
    byId('record-search').hidden = true;
    byId('record-choice').hidden = true;
    byId('save').textContent = formOnly ? '添付ファイルにセット' : 'Pleasanterのフォームに戻す';
  }
  if (referenceId !== null) {
    if (!/^[1-9][0-9]{0,15}$/.test(referenceId) || !Number.isSafeInteger(Number(referenceId)) ||
        (!requestedSite && !requestedProfile)) {
      throw new Error('URLに有効なレコードIDとサイトIDまたは取り込み設定IDを指定してください。');
    }
    byId('id').value = referenceId;
  }
  for (const [key, allowed] of Object.entries(scanChoices)) {
    if (!launch.has(key)) { continue; }
    const parameter = launch.get(key);
    if (!Object.hasOwn(allowed, parameter)) { throw new Error('URLの読み取り条件を確認してください。'); }
  }
  for (const key of Object.keys(scanDetails)) {
    if (launch.has(key)) { requireScanDetail(key, launch.get(key)); }
  }
}

async function returnToForm(values) {
  const opener = window.opener;
  if (!opener || opener.closed) { throw new Error('Pleasanterの元の画面が閉じられています。'); }
  const payload = {
    type: 'scan-intake:files', channel, siteId: String(currentTarget().siteId), referenceId,
    attachment: column.value, fields: values,
    files: files.map(entry => new File([entry.file], entry.name, { type: entry.file.type }))
  };
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', receive);
      reject(new Error('フォームへの反映結果を確認できませんでした。再送する前に元の画面を確認してください。'));
    }, 125000);
    function receive(event) {
      if (event.source !== opener || event.origin !== formOrigin || event.data?.type !== 'scan-intake:result' ||
          event.data.channel !== channel) { return; }
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      if (event.data.ok) { resolve(); }
      else { reject(new Error(event.data.error)); }
    }
    window.addEventListener('message', receive);
    opener.postMessage(payload, formOrigin);
  });
}

function renderFiles() {
  const list = byId('files');
  list.replaceChildren();
  for (const entry of files) {
    const li = document.createElement('li');
    const name = document.createElement('input');
    name.value = entry.name;
    name.setAttribute('aria-label', '添付時のファイル名');
    name.addEventListener('change', () => { entry.name = name.value.trim(); });
    const preview = document.createElement('a');
    preview.textContent = '確認';
    preview.href = entry.url;
    preview.target = '_blank';
    preview.rel = 'noopener';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '除外';
    remove.addEventListener('click', () => {
      URL.revokeObjectURL(entry.url);
      files.splice(files.indexOf(entry), 1);
      renderFiles();
    });
    li.append(name, preview, remove);
    list.append(li);
  }
}

function addFiles(incoming) {
  if (files.length + incoming.length > 20 ||
      files.reduce((sum, item) => sum + item.file.size, 0) + incoming.reduce((sum, file) => sum + file.size, 0) > limit) {
    throw new Error('合計20件、15 MiB以下にしてください。');
  }
  if (incoming.some(file => !/\.(pdf|jpe?g)$/i.test(file.name) || !file.size)) {
    throw new Error('空でないPDFまたはJPEGを指定してください。');
  }
  files.push(...incoming.map(file => ({ file, name: file.name, url: URL.createObjectURL(file) })));
  renderFiles();
}

function encode(entry) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ファイルを読み込めませんでした。'));
    reader.onload = () => resolve({ name: entry.name, base64: reader.result.split(',')[1] });
    reader.readAsDataURL(entry.file);
  });
}

byId('id').addEventListener('input', resetRecords);
site.addEventListener('change', selectSite);
byId('find').addEventListener('click', () => run(() => loadRecords()));
byId('next').addEventListener('click', () => run(() => loadRecords(true)));
byId('local-files').addEventListener('change', event => {
  try { addFiles([...event.target.files]); status(''); }
  catch (error) { status(error.message); }
  finally { event.target.value = ''; }
});
byId('format').addEventListener('change', () => { byId('ocr').disabled = byId('format').value !== 'pdf'; });
byId('scan').addEventListener('click', () => run(async () => {
  const captured = await scanWithHome({
    format: byId('format').value, quality: Number(byId('quality').value), color: Number(byId('color').value),
    side: byId('side').value === '' ? undefined : Number(byId('side').value),
    ocr: byId('ocr').checked, continuous: byId('continuous').checked, ...advanced.values()
  }, status);
  addFiles(captured);
  status(captured.length + '件読み取りました。ファイルと保存先を確認してください。');
}));
byId('save').addEventListener('click', () => run(async () => {
  if ((!formMode && !rows.value) || !files.length || !column.value) {
    throw new Error(formMode ? '添付欄とファイルを選択してください。' : 'レコード・添付欄・ファイルを選択してください。');
  }
  const values = getFields();
  const destination = formMode ? '元のPleasanterフォーム' : rows.selectedOptions[0].text;
  if (!confirm(destination + '\n添付先: ' + column.selectedOptions[0].text +
    '\nファイル ' + files.length + '件 / 更新項目 ' + Object.keys(values).length + '件を' +
    (formMode ? 'フォームに反映しますか？' : '保存しますか？'))) return;
  let message;
  if (formMode) {
    await returnToForm(values);
    byId('save').disabled = true;
    message = '元の画面に反映しました。Pleasanterの作成または更新ボタンで保存してください。';
  } else {
    const response = await request('./api/attach', {
      ...targetRequest(), recordId: Number(rows.value), column: column.value, fields: values, files: await Promise.all(files.map(encode))
    });
    message = '#' + response.id + ' に保存しました。';
  }
  for (const entry of files) URL.revokeObjectURL(entry.url);
  files.length = 0;
  renderFiles();
  selectSite();
  status(message);
}));
function refreshSettings(settings) {
  if (!settings.policy.modes.includes(launchMode) || !settings.policy.saveModes.includes(formMode ? 'form' : 'api')) {
    throw new Error('組織の設定では、この起動方法または保存方法は許可されていません。');
  }
  const previous = site.value;
  const candidates = launchMode === 'parameters' ? settings.parameterTargets.map(entry => ({ ...entry, id: String(entry.siteId) })) : settings.targets;
  targets = candidates.filter(entry => (!requestedSite || String(entry.siteId) === requestedSite) &&
    (!requestedProfile || requestedProfile === entry.id) &&
    (!requestedColumn || Object.hasOwn(entry.attachments, requestedColumn)) &&
    requestedFields.every(key => Object.hasOwn(entry.fields, key)));
  if (!targets.length) { throw new Error('指定された取り込み設定・サイトID・項目を確認してください。'); }
  if (launchMode === 'profile-with-parameters' && overrideKeys.some(key => !targets[0].overrides.includes(key))) {
    throw new Error('この設定IDでは指定された値をURLで上書きできません。');
  }
  site.replaceChildren(...targets.map(entry => new Option(`${entry.label} (${entry.siteId})`, entry.id)));
  if (targets.some(entry => entry.id === previous)) { site.value = previous; }
  byId('scan-options').hidden = !settings.scanEnabled;
  selectSite();
  return settings;
}

try {
  const settingsUrl = new URL(formOnly ? './api/form-access' : './api/settings', import.meta.url);
  settingsUrl.search = formOnly
    ? new URLSearchParams([...launch].filter(([key]) => Object.hasOwn(scanDetails, key))).toString() : location.search;
  const settings = await request(settingsUrl);
  if (settings.canManageProfiles && !formMode) {
    enableProfileAdmin(request, async () => {
      if (!controls.disabled) { refreshSettings(await request(settingsUrl)); }
    });
  }
  configureLaunch();
  if (formOnly) {
    if (settings.origin !== formOrigin || formOrigin !== location.origin || !settings.scanEnabled ||
        !/^Attachments[A-Z]{1,2}$/.test(requestedColumn ?? '') || !/^[1-9]\d*$/.test(requestedSite ?? '') ||
        !Number.isSafeInteger(Number(requestedSite))) {
      throw new Error('起動元のフォームと添付欄を確認してください。');
    }
    targets = [{ id: 'form', siteId: Number(requestedSite), attachments: { [requestedColumn]: '添付ファイル' }, fields: {} }];
    site.replaceChildren(new Option('起動元のフォーム', 'form'));
    selectSite();
    byId('destination-section').hidden = true;
    byId('local-files').closest('label').hidden = true;
    byId('scan-options').hidden = false;
  } else {
    if (formMode && !settings.formOrigins.includes(formOrigin)) { throw new Error('フォーム連携先の設定を確認してください。'); }
    refreshSettings(settings);
  }
  controls.disabled = false;
  if (!formMode && referenceId !== null) { await run(() => loadRecords()); }
} catch (error) {
  status(error.message);
}
