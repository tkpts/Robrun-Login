/* ROB RUN local access server. Run with: node server.js */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL = 1000 * 60 * 60 * 12;
const sessions = new Map();

function ensureUsers() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '[]\n', { mode: 0o600 });
}
function users() { ensureUsers(); return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); }
function saveUsers(list) { fs.writeFileSync(USERS_FILE, JSON.stringify(list, null, 2) + '\n', { mode: 0o600 }); }
function safeUser(user) { return { id: user.id, username: user.username, role: user.role, active: user.active, createdAt: user.createdAt }; }
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(`${salt}:${key.toString('hex')}`)));
}
async function verifyPassword(password, stored) {
  const [salt, expected] = String(stored || '').split(':');
  if (!salt || !expected) return false;
  const actual = await hashPassword(password, salt);
  return crypto.timingSafeEqual(Buffer.from(actual.split(':')[1], 'hex'), Buffer.from(expected, 'hex'));
}
function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(v => v.trim().split('=').map(decodeURIComponent)).filter(v => v.length === 2));
}
function sessionUser(req) {
  const token = parseCookies(req).rr_session;
  const item = token && sessions.get(token);
  if (!item || item.expiresAt < Date.now()) { if (token) sessions.delete(token); return null; }
  return users().find(u => u.id === item.userId && u.active) || null;
}
function json(res, status, body, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(body)); }
function readBody(req) { return new Promise((resolve, reject) => { let body = ''; req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); }); req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('ข้อมูลไม่ถูกต้อง')); } }); req.on('error', reject); }); }
function validUsername(value) { return /^[a-zA-Z0-9_.-]{3,32}$/.test(value); }
function validPassword(value) { return typeof value === 'string' && value.length >= 8 && value.length <= 128; }
function requireAdmin(req, res) { const user = sessionUser(req); if (!user || user.role !== 'admin') { json(res, 403, { error: 'ต้องเป็นผู้ดูแลระบบ' }); return null; } return user; }

async function api(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/me') { const user = sessionUser(req); return json(res, 200, { user: user && safeUser(user) }); }
  if (req.method === 'POST' && url.pathname === '/api/register') {
    const { username = '', password = '' } = await readBody(req); const name = String(username).trim(); const list = users();
    if (!validUsername(name)) return json(res, 400, { error: 'ชื่อผู้ใช้ต้องยาว 3–32 ตัว และใช้ a-z, 0-9, _, -, . เท่านั้น' });
    if (!validPassword(password)) return json(res, 400, { error: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร' });
    if (list.some(u => u.username.toLowerCase() === name.toLowerCase())) return json(res, 409, { error: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว' });
    const user = { id: crypto.randomUUID(), username: name, passwordHash: await hashPassword(password), role: list.length ? 'user' : 'admin', active: true, createdAt: new Date().toISOString() };
    list.push(user); saveUsers(list); return json(res, 201, { user: safeUser(user), firstAdmin: user.role === 'admin' });
  }
  if (req.method === 'POST' && url.pathname === '/api/login') {
    const { username = '', password = '' } = await readBody(req); const user = users().find(u => u.username.toLowerCase() === String(username).trim().toLowerCase());
    if (!user || !user.active || !(await verifyPassword(String(password), user.passwordHash))) return json(res, 401, { error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    const token = crypto.randomBytes(32).toString('base64url'); sessions.set(token, { userId: user.id, expiresAt: Date.now() + SESSION_TTL });
    return json(res, 200, { user: safeUser(user) }, { 'Set-Cookie': `rr_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}` });
  }
  if (req.method === 'POST' && url.pathname === '/api/logout') { const token = parseCookies(req).rr_session; if (token) sessions.delete(token); return json(res, 200, { ok: true }, { 'Set-Cookie': 'rr_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }); }
  if (req.method === 'GET' && url.pathname === '/api/admin/users') { if (!requireAdmin(req, res)) return; return json(res, 200, { users: users().map(safeUser) }); }
  if (req.method === 'PATCH' && url.pathname.startsWith('/api/admin/users/')) {
    if (!requireAdmin(req, res)) return; const id = url.pathname.slice('/api/admin/users/'.length); const body = await readBody(req); const list = users(); const target = list.find(u => u.id === id);
    if (!target) return json(res, 404, { error: 'ไม่พบผู้ใช้' });
    if (typeof body.active === 'boolean') target.active = body.active;
    if (['user', 'admin'].includes(body.role)) target.role = body.role;
    if (body.password !== undefined) {
      if (!validPassword(body.password)) return json(res, 400, { error: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร' });
      target.passwordHash = await hashPassword(body.password);
    }
    saveUsers(list); return json(res, 200, { user: safeUser(target) });
  }
  return false;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) { const result = await api(req, res, url); if (result !== false) return; return json(res, 404, { error: 'ไม่พบ API' }); }
    let pathname = url.pathname === '/' ? '/robrun_planner.html' : url.pathname;
    const viewer = sessionUser(req);
    if ((pathname === '/robrun_planner.html' || pathname === '/admin.html') && !viewer) { res.writeHead(302, { Location: '/login.html', 'Cache-Control': 'no-store' }); return res.end(); }
    if (pathname === '/admin.html' && viewer.role !== 'admin') { res.writeHead(302, { Location: '/robrun_planner.html', 'Cache-Control': 'no-store' }); return res.end(); }
    if (pathname.startsWith('/data/')) { res.writeHead(404); return res.end('Not found'); }
    const file = path.resolve(ROOT, '.' + decodeURIComponent(pathname));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' }); fs.createReadStream(file).pipe(res);
  } catch (error) { console.error(error); if (!res.headersSent) json(res, 500, { error: 'เกิดข้อผิดพลาดบนเซิร์ฟเวอร์' }); else res.end(); }
});
ensureUsers();
server.listen(PORT, '127.0.0.1', () => console.log(`ROB RUN is running at http://127.0.0.1:${PORT}/login.html`));
