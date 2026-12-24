import { createScanDetails, scanDetails } from './scan-details.mjs';

export function enableProfileAdmin(request, onSaved) {
  const details = document.getElementById('profile-admin');
  const form = document.getElementById('profile-form');
  const edit = document.getElementById('profile-edit');
  const name = document.getElementById('profile-name');
  const site = document.getElementById('profile-site');
  const identifier = document.getElementById('profile-identifier');
  const id = document.getElementById('profile-id');
  const copy = document.getElementById('profile-copy');
  const columns = document.getElementById('profile-columns');
  const fields = document.getElementById('profile-fields');
  const overrideGroup = document.getElementById('profile-overrides-group');
  const overrideChoices = document.getElementById('profile-overrides');
  const scanControls = Object.fromEntries(['format', 'quality', 'color', 'side'].map(key => [key, document.getElementById(`profile-${key}`)]));
  const advanced = createScanDetails('profile-scan');
  document.getElementById('profile-scan-details').append(advanced.element);
  const reload = document.getElementById('profile-reload');
  const status = document.getElementById('profile-status');
  let book;
  let catalog;
  let overrides;

  function renderChoices(container, options, selected) {
    container.replaceChildren(...Object.entries(options).map(([column, text]) => {
      const label = document.createElement('label');
      label.className = 'check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = column;
      input.checked = selected.includes(column);
      label.append(input, `${text} (${column})`);
      return label;
    }));
  }

  function renderColumns(profile) {
    const target = catalog.find(entry => String(entry.siteId) === site.value);
    renderChoices(columns, target?.attachments ?? {}, profile?.attachments ?? []);
    renderChoices(fields, target?.fields ?? {}, profile?.fields ?? []);
  }

  function selectProfile() {
    const profile = book.profiles.find(entry => entry.id === edit.value);
    name.value = profile?.label ?? '';
    site.value = String(profile?.siteId ?? catalog[0]?.siteId ?? '');
    identifier.hidden = !profile;
    id.value = profile?.id ?? '';
    renderColumns(profile);
    for (const [key, control] of Object.entries(scanControls)) { control.value = profile?.scan?.[key] ?? ''; }
    advanced.apply(undefined, profile?.scan);
    const labels = { attachment: '添付欄', field: '更新項目', format: '形式', quality: '画質', color: 'カラー', side: '読み取り面',
      ...Object.fromEntries(Object.entries(scanDetails).map(([key, { label }]) => [key, label])) };
    renderChoices(overrideChoices, Object.fromEntries(overrides.map(key => [key, labels[key]])), profile?.overrideParameters ?? overrides);
    overrideGroup.hidden = overrides.length === 0;
  }

  function renderBook(selected = '') {
    edit.replaceChildren(new Option('新規設定', ''), ...book.profiles.map(profile =>
      new Option(`${profile.label} (${profile.siteId})`, profile.id)));
    edit.value = selected;
    selectProfile();
  }

  async function run(action) {
    for (const control of form.elements) { control.disabled = true; }
    status.textContent = '';
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally { for (const control of form.elements) { control.disabled = false; } }
  }

  const load = () => run(async () => {
    ({ book, catalog, overrides } = await request('./api/profiles'));
    site.replaceChildren(...catalog.map(target => new Option(`${target.siteId} ${target.label}`, target.siteId)));
    renderBook(edit.value);
  });

  details.addEventListener('toggle', () => { if (details.open && !book) { void load(); } });
  reload.addEventListener('click', load);
  edit.addEventListener('change', selectProfile);
  site.addEventListener('change', () => renderColumns());
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(id.value);
      status.textContent = '設定IDをコピーしました。';
    } catch {
      id.select();
      status.textContent = '選択された設定IDをコピーしてください。';
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!book) { return; }
    const chosen = group => [...group.querySelectorAll('input:checked')].map(input => input.value);
    void run(async () => {
      const label = name.value.trim();
      const siteId = Number(site.value);
      book = await request('./api/profiles', { revision: book.revision, id: edit.value || null, siteId, label,
        attachments: chosen(columns), fields: chosen(fields), overrideParameters: chosen(overrideChoices),
        scan: { ...Object.fromEntries(Object.entries(scanControls).map(([key, control]) => [key, control.value || null])),
          ...Object.fromEntries(Object.entries(advanced.values()).map(([key, value]) => [key, value === 'default' ? null : value])) } });
      const saved = book.profiles.find(profile => profile.revision === book.revision);
      renderBook(saved.id);
      await onSaved();
      status.textContent = '取り込み設定を保存しました。';
    });
  });
  details.hidden = false;
}
