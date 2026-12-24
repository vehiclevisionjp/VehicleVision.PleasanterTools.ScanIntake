export const scanDetails = {
  paperSize: { label: '原稿サイズ', choices: {
    auto: ['自動検出', 0], a4: ['A4', 1], a5: ['A5', 2], a6: ['A6', 3], b5: ['B5', 4],
    b6: ['B6', 5], postcard: ['はがき', 6], card: ['名刺', 7], letter: ['レター', 8], legal: ['リーガル', 9]
  } },
  blankPageSkip: { label: '白紙除去', defaultOn: true },
  rotation: { label: '回転', choices: {
    auto: ['自動', 1], none: ['なし', 0],
    'right-top': ['右90°・上下とじ', 2], 'half-side': ['180°・左右とじ', 3], 'left-top': ['左90°・上下とじ', 4],
    'right-side': ['右90°・左右とじ', 5], 'half-top': ['180°・上下とじ', 6], 'left-side': ['左90°・左右とじ', 7]
  } },
  deskew: { label: '傾き補正', defaultOn: false },
  compression: { label: '圧縮', choices: {
    1: ['1（低）', 1], 2: ['2', 2], 3: ['3（中）', 3], 4: ['4', 4], 5: ['5（高）', 5]
  } }
};

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) { element.textContent = text; }
  if (className) { element.className = className; }
  return element;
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
  const details = node('details', '', 'vvpt-scan-details');
  details.append(node('summary', '詳細設定'));
  const controls = Object.entries(scanDetails).map(([key, { label, choices, defaultOn }]) => {
    if (choices) {
      const group = node('fieldset', '', 'vvpt-scan-choice');
      const segments = node('div', '', 'vvpt-scan-segments');
      group.append(node('legend', label), segments);
      const entries = [['default', ['機器既定']], ...Object.entries(choices)];
      const inputs = entries.map(([value, [caption]]) => {
        const segment = node('label');
        const input = node('input');
        input.type = 'radio';
        input.name = `${name}-${key}`;
        input.value = value;
        segment.append(input, node('span', caption));
        segments.append(segment);
        return input;
      });
      details.append(group);
      return [key, {
        get: () => inputs.find(input => input.checked)?.value ?? 'default',
        set: value => { inputs.find(input => input.value === value).checked = true; }
      }];
    }

    const group = node('div', '', 'vvpt-scan-switch-row');
    const control = node('label', '', 'vvpt-scan-switch');
    const input = node('input');
    const inherited = node('span', '機器既定', 'vvpt-scan-inherited');
    inherited.id = `${name}-${key}-description`;
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-describedby', inherited.id);
    control.append(input, node('span', '', 'vvpt-scan-slider'), node('span', label));
    const reset = node('button', '既定に戻す', 'vvpt-scan-reset');
    reset.type = 'button';
    group.append(control, inherited, reset);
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
