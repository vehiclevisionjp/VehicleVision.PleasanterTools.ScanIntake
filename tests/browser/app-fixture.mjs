import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const origin = 'https://scanintake.test';
const project = fileURLToPath(new URL('../../src/VehicleVision.PleasanterTools.ScanIntake.Web/', import.meta.url));
const dll = join(project, 'bin', 'Release', 'net10.0', 'VehicleVision.PleasanterTools.ScanIntake.Web.dll');

export async function runApp(admin, use, pathBase = '', auth = 'basic') {
  const directory = await mkdtemp(join(tmpdir(), 'scanintake-browser-'));
  let child;
  try {
    const settings = { targets: [{
      siteId: 100, label: 'テスト台帳', attachments: { AttachmentsA: '既存添付', AttachmentsB: 'スキャン原本' },
      fields: { ClassA: '区分' }
    }] };
    const policy = { modes: ['profile', 'profile-with-parameters'], overrides: ['quality', 'compression'], saveModes: ['api', 'form'] };
    const password = randomBytes(24).toString('hex');
    const basic = 'Basic ' + Buffer.from('intake:' + password).toString('base64');
    const sdkRoot = join(directory, 'sdk');
    // SDKの存在確認用。ブラウザーでの読み取りはテストのスタブで応答する。
    await mkdir(join(sdkRoot, 'Scripts'), { recursive: true });
    await mkdir(join(sdkRoot, 'Resources'));
    await writeFile(join(sdkRoot, 'Scripts', 'jquery-3.6.0.min.js'), '');
    await writeFile(join(sdkRoot, 'Resources', 'scansnap.websdk.js'), '');

    const reservation = createServer().listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const upstream = 'http://127.0.0.1:' + reservation.address().port;
    await new Promise(resolve => reservation.close(resolve));
    child = spawn('dotnet', [dll], {
      cwd: project,
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
          !/^(SCANINTAKE_|VVPT_PLEASANTER_|ASPNETCORE_)/i.test(name))),
        ASPNETCORE_URLS: upstream,
        SCANINTAKE_AUTH: auth,
        SCANINTAKE_PASSWORD: password,
        SCANINTAKE_PUBLIC_ORIGIN: origin,
        SCANINTAKE_PATH_BASE: pathBase,
        SCANINTAKE_SETTINGS_JSON: JSON.stringify(settings),
        SCANINTAKE_PROFILE_ADMINS: JSON.stringify(admin ? ['intake'] : []),
        SCANINTAKE_PROFILES_FILE: join(directory, 'profiles.json'),
        SCANINTAKE_LAUNCH_POLICY_JSON: JSON.stringify(policy),
        SCANINTAKE_FORM_ORIGINS: JSON.stringify([origin]),
        SCANINTAKE_FORM_ONLY_ENABLED: 'false',
        SCANINTAKE_SDK_DIR: sdkRoot,
        VVPT_PLEASANTER_BASE_URL: auth === 'sessionlink' ? origin : 'http://127.0.0.1:1',
        SCANINTAKE_SESSIONLINK_TENANT_ID: '1',
        SCANINTAKE_SESSIONLINK_KEYS_JSON: JSON.stringify({ intake: randomBytes(16).toString('hex') }),
        VVPT_PLEASANTER_API_KEY: randomBytes(16).toString('hex')
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let log = '';
    let failure;
    child.on('error', error => { failure = error; });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', chunk => { log += chunk.toString(); });
    }
    let ready = false;
    for (let attempt = 0; attempt < 40 && !ready; attempt++) {
      if (failure || child.exitCode !== null) { throw failure ?? new Error(log); }
      ready = await fetch(upstream + '/healthz').then(response => response.ok, () => false);
      if (!ready) { await sleep(250); }
    }
    if (!ready) { throw new Error('Scan Intake did not start: ' + log); }
    await use({ upstream, basic, base: origin + pathBase, pathBase });
  } finally {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  }
}

export async function useApp(page, app, host) {
  await page.route(origin + '/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/test-form' && host) {
      await route.fulfill({ contentType: 'text/html; charset=utf-8', body: host });
      return;
    }
    const response = await route.fetch({
      url: app.upstream + url.pathname + url.search,
      headers: { ...route.request().headers(), authorization: app.basic }
    });
    await route.fulfill({ response });
  });
}
