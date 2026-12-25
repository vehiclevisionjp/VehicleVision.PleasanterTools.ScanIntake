export async function request(path, input) {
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
