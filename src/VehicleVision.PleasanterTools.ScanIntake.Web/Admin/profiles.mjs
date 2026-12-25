import { request } from '../request.mjs';
import { createScanDetails, createSegments, scanDetails } from '../scan-details.mjs';

const byId = id => document.getElementById(id);
const panel = byId('profiles-panel');
const rows = byId('profiles-rows');
const table = byId('profiles-table-wrap');
const listStatus = byId('profiles-status');
const listError = byId('profiles-error');
const add = byId('profile-new');
const reload = byId('profile-reload');
const dialog = byId('profile-editor');
const form = byId('profile-form');
const controls = byId('profile-controls');
const close = byId('profile-close');
const cancel = byId('profile-cancel');
const save = byId('profile-save');
const name = byId('profile-name');
const site = byId('profile-site');
const id = byId('profile-id');
const columns = byId('profile-columns');
const attachmentGroup = byId('profile-attachment-group');
const fields = byId('profile-fields');
const overrideChoices = byId('profile-overrides');
const editorStatus = byId('profile-editor-status');
const editorError = byId('profile-editor-error');
const discardPanel = byId('profile-discard-panel');
const actions = byId('profile-actions');
const keep = byId('profile-keep');
const defaultFields = {
  format: ['形式', [['pdf', 'PDF'], ['jpeg', 'JPEG']]],
  quality: ['画質', [['auto', '自動'], ['normal', 'ノーマル'], ['fine', 'ファイン'], ['superfine', 'スーパーファイン']]],
  color: ['カラー', [['auto', '自動'], ['color', 'カラー'], ['gray', 'グレー']]],
  side: ['読み取り面', [['auto', '機器既定'], ['duplex', '両面'], ['simplex', '片面']]]
};
const scanControls = Object.fromEntries(Object.entries(defaultFields).map(([key, [label, options]]) => {
  const picker = createSegments('profile-' + key, label, [['', 'アプリ既定'], ...options]);
  byId('profile-defaults').append(picker.field);
  return [key, picker];
}));
const advanced = createScanDetails('profile-scan');
byId('profile-scan-details').append(advanced.element);

let book;
let catalog = [];
let overrides = [];
let editingId = null;
let snapshot;
let restoreFocus;
let saving = false;
const editButtons = new Map();

function element(tag, text, className) {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) { item.className = className; }
  return item;
}

function showMessage(target, message = '') {
  target.hidden = !message;
  target.textContent = message;
}

function renderChoices(container, options, selected, empty = '選べる項目はありません。') {
  const inputs = Object.entries(options).map(([key, caption]) => {
    const label = element('label', '', 'vv-check');
    const control = document.createElement('input');
    control.type = 'checkbox';
    control.value = key;
    control.checked = selected.includes(key);
    label.append(control, element('span', caption + ' (' + key + ')'));
    return label;
  });
  container.replaceChildren(...(inputs.length ? inputs : [element('p', empty, 'vv-help')]));
}

function renderColumns(profile) {
  const target = catalog.find(entry => String(entry.siteId) === site.value);
  renderChoices(columns, target?.attachments ?? {}, profile?.attachments ?? []);
  renderChoices(fields, target?.fields ?? {}, profile?.fields ?? []);
}

function renderBook() {
  editButtons.clear();
  rows.replaceChildren(...book.profiles.map(profile => {
    const cell = element('th', profile.label);
    cell.scope = 'row';
    const target = catalog.find(entry => entry.siteId === profile.siteId);
    const siteCell = element('td', String(profile.siteId));
    if (target) { siteCell.append(element('div', target.label, 'vv-help')); }
    const identifier = element('td', profile.id, 'admin-profile-id');
    const action = document.createElement('td');
    const edit = element('button', '編集する', 'vv-btn vv-btn-secondary');
    edit.type = 'button';
    edit.setAttribute('aria-label', profile.label + 'を編集する');
    edit.addEventListener('click', () => openEditor(profile));
    action.append(edit);
    editButtons.set(profile.id, edit);
    const row = document.createElement('tr');
    row.append(cell, siteCell, identifier, action);
    return row;
  }));
  table.hidden = book.profiles.length === 0;
  byId('profiles-empty').hidden = book.profiles.length > 0;
}

function readEditor() {
  const selected = group => [...group.querySelectorAll('input:checked')].map(input => input.value);
  const scan = { ...Object.fromEntries(Object.entries(scanControls).map(([key, control]) => [key, control.value || null])),
    ...Object.fromEntries(Object.entries(advanced.values()).map(([key, value]) => [key, value === 'default' ? null : value])) };
  return { revision: book.revision, id: editingId, siteId: Number(site.value), label: name.value.trim(),
    attachments: selected(columns), fields: selected(fields), overrideParameters: selected(overrideChoices), scan };
}

function setInvalid(control, error, invalid) {
  if (invalid) {
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', error.id);
  } else {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
  error.hidden = !invalid;
}

function clearValidation() {
  setInvalid(name, byId('profile-name-error'), false);
  setInvalid(site, byId('profile-site-error'), false);
  setInvalid(attachmentGroup, byId('profile-attachment-error'), false);
}

function openEditor(profile) {
  editingId = profile?.id ?? null;
  byId('profile-editor-title').textContent = profile ? '設定セットを編集する' : '設定セットを追加する';
  name.value = profile?.label ?? '';
  site.value = String(profile?.siteId ?? catalog[0]?.siteId ?? '');
  byId('profile-identifier').hidden = !profile;
  id.value = editingId ?? '';
  renderColumns(profile);
  for (const [key, control] of Object.entries(scanControls)) { control.value = profile?.scan?.[key] ?? ''; }
  advanced.apply(undefined, profile?.scan);
  advanced.element.open = false;
  const labels = { attachment: '添付欄', field: '更新項目', format: '形式', quality: '画質', color: 'カラー', side: '読み取り面',
    ...Object.fromEntries(Object.entries(scanDetails).map(([key, { label }]) => [key, label])) };
  renderChoices(overrideChoices, Object.fromEntries(overrides.map(key => [key, labels[key]])), profile?.overrideParameters ?? overrides);
  byId('profile-overrides-group').hidden = overrides.length === 0;
  editorStatus.textContent = '';
  showMessage(editorError);
  clearValidation();
  discardPanel.hidden = true;
  actions.hidden = false;
  controls.disabled = false;
  snapshot = JSON.stringify(readEditor());
  dialog.showModal();
}

function keepEditing() {
  discardPanel.hidden = true;
  controls.disabled = false;
  actions.hidden = false;
  restoreFocus?.focus();
}

function requestClose() {
  if (saving) { return; }
  if (!discardPanel.hidden) {
    keepEditing();
    return;
  }
  if (JSON.stringify(readEditor()) === snapshot) {
    dialog.close();
    return;
  }
  restoreFocus = document.activeElement;
  actions.hidden = true;
  controls.disabled = true;
  discardPanel.hidden = false;
  keep.focus();
  keep.scrollIntoView({ block: 'nearest' });
}

function validate(draft) {
  setInvalid(name, byId('profile-name-error'), !draft.label);
  setInvalid(site, byId('profile-site-error'), !draft.siteId);
  setInvalid(attachmentGroup, byId('profile-attachment-error'), !draft.attachments.length);
  const invalid = !draft.label ? name : !draft.siteId ? site : !draft.attachments.length ? columns.querySelector('input') ?? site : null;
  invalid?.focus();
  return !invalid;
}

async function load() {
  panel.setAttribute('aria-busy', 'true');
  add.disabled = true;
  reload.disabled = true;
  showMessage(listError);
  listStatus.textContent = '設定セットを読み込んでいます。';
  try {
    ({ book, catalog, overrides } = await request('./api/profiles'));
    site.replaceChildren(...catalog.map(target => new Option(target.siteId + ' ' + target.label, target.siteId)));
    renderBook();
    listStatus.textContent = '';
  } catch (error) {
    listStatus.textContent = '';
    showMessage(listError, error.message);
  } finally {
    panel.setAttribute('aria-busy', 'false');
    add.disabled = !book || catalog.length === 0;
    reload.disabled = false;
  }
}

add.addEventListener('click', () => openEditor());
reload.addEventListener('click', load);
site.addEventListener('change', () => { renderColumns(); clearValidation(); });
name.addEventListener('input', () => setInvalid(name, byId('profile-name-error'), false));
columns.addEventListener('change', () => setInvalid(attachmentGroup, byId('profile-attachment-error'), false));
close.addEventListener('click', requestClose);
cancel.addEventListener('click', requestClose);
dialog.addEventListener('cancel', event => { event.preventDefault(); requestClose(); });
keep.addEventListener('click', keepEditing);
byId('profile-discard').addEventListener('click', () => dialog.close());
byId('profile-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(id.value);
    editorStatus.textContent = '設定IDをコピーしました。';
  } catch {
    id.select();
    editorStatus.textContent = '選択された設定IDをコピーしてください。';
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (saving || !discardPanel.hidden) { return; }
  showMessage(editorError);
  const draft = readEditor();
  if (!validate(draft)) { return; }
  saving = true;
  form.setAttribute('aria-busy', 'true');
  controls.disabled = close.disabled = cancel.disabled = save.disabled = true;
  editorStatus.textContent = '設定セットを保存しています。';
  try {
    book = await request('./api/profiles', draft);
    const saved = book.profiles.find(profile => profile.revision === book.revision);
    renderBook();
    dialog.close();
    (editButtons.get(saved?.id) ?? add).focus();
    listStatus.textContent = '設定セットを保存しました。';
  } catch (error) {
    showMessage(editorError, error.message);
  } finally {
    editorStatus.textContent = '';
    form.setAttribute('aria-busy', 'false');
    controls.disabled = close.disabled = cancel.disabled = save.disabled = false;
    saving = false;
  }
});

await load();
