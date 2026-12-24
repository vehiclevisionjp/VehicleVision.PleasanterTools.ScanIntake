import { scanDetails, scanDetailValue } from './scan-details.mjs';

// The intake UI accepts browser Files from any scanner or file source.
export function createScanSource(sdk) {
  let initializing;
  let reading = false;
  return async function scan(options, onStatus) {
    if (reading) throw new Error('ほかの読み取りが終了するまでお待ちください。');
    reading = true;
    try {
      onStatus('ScanSnap Homeに接続しています。');
      initializing ??= Promise.resolve(sdk.Initialize()).then(code => {
        if (code !== 0) throw new Error('ScanSnap Homeとの接続に失敗しました（' + code + '）。');
      }).catch(error => {
        initializing = undefined;
        throw error;
      });
      await initializing;
      let ids = [];
      sdk.RegisterEvent('OnScanFinish', files => { ids = Array.isArray(files) ? files : []; });
      const jpeg = options.format === 'jpeg';
      sdk.format = jpeg ? 2 : 1;
      sdk.scanMode = options.quality;
      sdk.colorMode = options.color;
      sdk.scanningSide = options.side;
      sdk.continueScan = options.continuous ? 1 : undefined;
      sdk.searchable = options.ocr && !jpeg ? 1 : 0;
      sdk.searchableLang = options.ocr && !jpeg ? 0 : 100;
      sdk.scanSnapAI = 0;
      for (const key of Object.keys(scanDetails)) {
        sdk[key] = scanDetailValue(key, options[key]);
      }
      onStatus('読み取り中です。必要に応じてScanSnap Home側の案内を確認してください。');
      const code = await sdk.Scan();
      if (code === -3) initializing = undefined;
      if (code !== 0) throw new Error('読み取りを完了できませんでした（' + code + '）。');
      if (!ids.length) throw new Error('スキャン結果がありません。原稿と読み取り設定を確認してください。');
      const stamp = new Date().toISOString().replace(/[-:.]/g, '');
      const type = jpeg ? 'image/jpeg' : 'application/pdf';
      const extension = jpeg ? '.jpg' : '.pdf';
      onStatus('読み取ったファイルを取得しています。');
      const files = [];
      for (const id of ids) {
        const contents = jpeg
          ? Uint8Array.fromBase64(await sdk.GetBase64Data(id))
          : await sdk.GetBlobData(id);
        const file = new File([contents], 'scan-' + stamp + '-' + (files.length + 1) + extension, { type });
        if (!file.size) throw new Error('読み取り結果の取得に失敗しました。');
        files.push(file);
      }
      return files;
    } finally {
      reading = false;
    }
  };
}

function loadScript(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(path, import.meta.url);
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(new Error('ScanSnap Web SDKを読み込めませんでした。')); };
    document.head.append(script);
  });
}

let source;
export async function scanWithHome(options, onStatus) {
  source ??= (async () => {
    if (!window.jQuery) await loadScript('./vendor/jquery.js');
    if (!window.scansnap?.websdk) await loadScript('./vendor/scansnap.js');
    if (!window.scansnap?.websdk) throw new Error('ScanSnap Web SDKの設定を確認してください。');
    return createScanSource(window.scansnap.websdk);
  })().catch(error => { source = undefined; throw error; });
  return (await source)(options, onStatus);
}
