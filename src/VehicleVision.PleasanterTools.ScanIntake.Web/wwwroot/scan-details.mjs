export const scanDetails = {
  paperSize: { label: '原稿サイズ', quick: ['auto'], manualDefault: 'a4', choices: {
    auto: ['自動検出', 0], a4: ['A4', 1], a5: ['A5', 2], a6: ['A6', 3], b5: ['B5', 4],
    b6: ['B6', 5], postcard: ['はがき', 6], card: ['名刺', 7], letter: ['レター', 8], legal: ['リーガル', 9]
  } },
  blankPageSkip: { label: '白紙除去', defaultOn: true },
  rotation: { label: '回転', quick: ['auto', 'none'], manualDefault: 'right-top', choices: {
    auto: ['自動', 1], none: ['なし', 0],
    'right-top': ['右90°・上下とじ', 2], 'half-side': ['180°・左右とじ', 3], 'left-top': ['左90°・上下とじ', 4],
    'right-side': ['右90°・左右とじ', 5], 'half-top': ['180°・上下とじ', 6], 'left-side': ['左90°・左右とじ', 7]
  } },
  deskew: { label: '傾き補正', defaultOn: false },
  compression: { label: '圧縮', quick: [], manualDefault: '3', choices: {
    1: ['1（低）', 1], 2: ['2', 2], 3: ['3（中）', 3], 4: ['4', 4], 5: ['5（高）', 5]
  } }
};

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) { element.textContent = text; }
  if (className) { element.className = className; }
  return element;
}

export function createSegments(name, label, options) {
  const field = node('div', '', 'vvpt-scan-choice');
  const caption = node('span', label, 'vvpt-scan-choice-label');
  caption.id = `${name}-label`;
  const segments = node('div', '', 'vvpt-scan-segments');
  segments.setAttribute('role', 'radiogroup');
  segments.setAttribute('aria-labelledby', caption.id);
  const inputs = options.map(([value, text]) => {
    const segment = node('label');
    const input = node('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    const label = node('span', text);
    if (value === 'superfine') { label.replaceChildren('スーパー', node('wbr'), 'ファイン'); }
    segment.append(input, label);
    segments.append(segment);
    return input;
  });
  field.append(caption, segments);
  return {
    field,
    get value() { return inputs.find(input => input.checked)?.value; },
    set value(value) { inputs.find(input => input.value === value).checked = true; }
  };
}

export function createScanSwitch(label) {
  const field = node('label', '', 'vvpt-scan-switch');
  const control = node('input');
  control.type = 'checkbox';
  control.setAttribute('role', 'switch');
  field.append(control, node('span', '', 'vvpt-scan-slider'), node('span', label));
  return { field, control };
}

export function requireScanDetail(key, value) {
  const { label, choices } = scanDetails[key];
  if (value !== 'default' && !(choices ? Object.hasOwn(choices, value) : value === 'on' || value === 'off')) {
    throw new Error(`${label}の指定を確認してください。`);
  }
}

export function scanDetailValue(key, value = 'default') {
  requireScanDetail(key, value);
  if (value === 'default') { return undefined; }
  const choices = scanDetails[key].choices;
  return choices ? choices[value][1] : Number(value === 'on');
}

export function createScanDetails(name) {
  const details = node('details', '', 'vvpt-scan-details vvpt-scan-controls');
  details.append(node('summary', '詳細設定'));
  const controls = Object.entries(scanDetails).map(([key, { label, choices, quick, manualDefault, defaultOn }]) => {
    if (choices) {
      const modes = [['default', '機器既定'], ...quick.map(value => [value, choices[value][0]]), ['manual', '手動指定']];
      const picker = createSegments(`${name}-${key}`, label, modes);
      const manual = node('select', '', 'vvpt-scan-manual');
      manual.setAttribute('aria-label', label + 'の手動設定');
      for (const [value, [caption]] of Object.entries(choices)) {
        if (!quick.includes(value)) { manual.append(new Option(caption, value)); }
      }
      function updateManual() {
        manual.hidden = picker.value !== 'manual';
        manual.disabled = manual.hidden;
      }
      picker.field.addEventListener('change', updateManual);
      picker.field.append(manual);
      details.append(picker.field);
      return [key, {
        get: () => picker.value === 'manual' ? manual.value : picker.value,
        set: value => {
          const useManual = value !== 'default' && !quick.includes(value);
          picker.value = useManual ? 'manual' : value;
          manual.value = useManual ? value : manualDefault;
          updateManual();
        }
      }];
    }

    const group = node('div', '', 'vvpt-scan-switch-row');
    const { field, control: input } = createScanSwitch(label);
    const inherited = node('span', '機器既定', 'vvpt-scan-inherited');
    inherited.id = `${name}-${key}-description`;
    input.setAttribute('aria-describedby', inherited.id);
    const reset = node('button', '既定に戻す', 'vvpt-scan-reset');
    reset.type = 'button';
    group.append(field, inherited, reset);
    details.append(group);
    let value;
    function set(next) {
      value = next;
      input.checked = value === 'on' || (value === 'default' && defaultOn);
      inherited.textContent = value === 'default' ? '機器既定' : '';
      reset.hidden = value === 'default';
    }
    input.addEventListener('change', () => set(input.checked ? 'on' : 'off'));
    reset.addEventListener('click', () => { set('default'); input.focus(); });
    return [key, { get: () => value, set }];
  });
  const model = {
    element: details,
    values: () => Object.fromEntries(controls.map(([key, control]) => [key, control.get()])),
    apply: (query = new URLSearchParams(), defaults) => {
      for (const [key, control] of controls) {
        const value = query.get(key) ?? defaults?.[key] ?? 'default';
        requireScanDetail(key, value);
        control.set(value);
      }
    }
  };
  model.apply();
  return model;
}
