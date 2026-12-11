export async function runRust(code: string) {
  const r = await fetch('https://play.rust-lang.org/execute', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel: 'stable', mode: 'debug', edition: '2021', crateType: 'bin', tests: false, code })
  });
  return r.json();
}