// Run native canvas tests with installed Chrome, without external packages or a server.
const { spawn } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

async function main() {
  const profile = mkdtempSync(join(tmpdir(), 'robrun-chrome-test-'));
  let chrome;
  try { chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-component-update',
    '--allow-file-access-from-files', `--user-data-dir=${profile}`, 'about:blank'
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] }); }
  catch (e) { rmSync(profile, { recursive: true, force: true }); throw e; }
  let seq = 0, buffer = '', stderr = '';
  const pending = new Map();
  chrome.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
  chrome.stdio[4].on('data', chunk => {
    buffer += chunk.toString();
    for (let end; (end = buffer.indexOf('\0')) >= 0;) {
      const packet = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
      const request = pending.get(packet.id);
      if (request) { pending.delete(packet.id); packet.error ? request.reject(new Error(JSON.stringify(packet.error))) : request.resolve(packet.result); }
    }
  });
  const fail = error => { for (const p of pending.values()) p.reject(error); pending.clear(); };
  chrome.on('error', fail);
  chrome.on('exit', code => fail(new Error(`Chrome exited ${code}: ${stderr}`)));
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++seq; pending.set(id, { resolve, reject });
      chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    });
  }
  const timeout = setTimeout(() => { fail(new Error('Browser test timeout')); chrome.kill(); }, 120000);
  try {
    await send('Browser.getVersion');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    await send('Page.navigate', { url: pathToFileURL(resolve(__dirname, 'scanner-browser.html')).href }, sessionId);
    while (!await evaluate('typeof runScannerTests === "function"')) await new Promise(r => setTimeout(r, 30));
    const data = JSON.parse(readFileSync(resolve(__dirname, '../robrun_data.json'), 'utf8'));
    await evaluate(`window.TEST_ITEMS = ${JSON.stringify(data.items)}`);
    const result = await evaluate('runScannerTests()');
    if(process.env.SCANNER_REPORT) require('node:fs').writeFileSync(process.env.SCANNER_REPORT,JSON.stringify(result,null,2));
    for (const test of result.tests) console.log(`${test.ok ? 'PASS' : 'FAIL'} ${test.name}${test.error ? ': ' + test.error : ''}`);
    for (const measurement of result.measurements) console.log(JSON.stringify(measurement));
    if (result.tests.some(t => !t.ok)) process.exitCode = 1;
  } finally {
    clearTimeout(timeout);
    chrome.kill();
    await new Promise(resolve => chrome.exitCode !== null || !chrome.pid ? resolve() : chrome.once('exit', resolve));
    // The absolute profile is generated under the OS temp directory by mkdtempSync.
    for (let attempt = 0; attempt < 10; attempt++) {
      try { rmSync(profile, { recursive: true, force: true }); break; }
      catch (e) { if (attempt === 9) console.warn('Temporary Chrome profile retained:', profile); else await new Promise(r => setTimeout(r, 100)); }
    }
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
