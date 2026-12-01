/* ROB RUN access server. Local: node server.js | Production: Supabase + Render */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || '';
const remoteDb = Boolean(SUPABASE_URL && SUPABASE_SECRET_KEY);
const AUTH_SECRET = process.env.AUTH_SECRET || (isProduction ? '' : crypto.randomBytes(32).toString('hex'));
const SESSION_TTL = 1000 * 60 * 60 * 12;
const cookieBase = `HttpOnly; SameSite=Lax; Path=/;${isProduction ? ' Secure;' : ''}`;

if (isProduction && (!remoteDb || !AUTH_SECRET)) throw new Error('Production requires SUPABASE_URL, SUPABASE_SECRET_KEY, and AUTH_SECRET');

function ensureUsers() { fs.mkdirSync(DATA_DIR, { recursive: true }); if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '[]\n', { mode: 0o600 }); }
function localUsers() { ensureUsers(); return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); }
function saveLocalUsers(list) { fs.writeFileSync(USERS_FILE, JSON.stringify(list, null, 2) + '\n', { mode: 0o600 }); }
function toUser(row) { return { id: row.id, username: row.username, passwordHash: row.passwordHash || row.password_hash, role: row.role, active: row.active, banned: !!row.banned, bannedAt: row.bannedAt || row.banned_at || null, bannedReason: row.bannedReason || row.banned_reason || '', createdAt: row.createdAt || row.created_at }; }
function toRow(user) { return { id: user.id, username: user.username, password_hash: user.passwordHash, role: user.role, active: user.active, banned: user.banned, banned_at: user.bannedAt, banned_reason: user.bannedReason, created_at: user.createdAt }; }
function safeUser(user) { return { id: user.id, username: user.username, role: user.role, active: user.active, banned: !!user.banned, bannedAt: user.bannedAt || null, bannedReason: user.bannedReason || '', createdAt: user.createdAt }; }
async function db(pathname, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${pathname}`, { ...options, headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(options.headers || {}) } });
  if (!response.ok) {
    const detail = (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 500);
    throw new Error(`Database request failed (${response.status})${detail ? `: ${detail}` : ''}`);
  }
  const body=await response.text(); return body ? JSON.parse(body) : null;
}
async function allUsers() { return remoteDb ? (await db('app_users?select=*')).map(toUser) : localUsers().map(toUser); }
async function userById(id) { return (await allUsers()).find(user => user.id === id) || null; }
async function userByUsername(username) { return (await allUsers()).find(user => user.username.toLowerCase() === username.toLowerCase()) || null; }
async function createUser(user) { if (remoteDb) { const rows = await db('app_users', { method: 'POST', body: JSON.stringify(toRow(user)) }); return toUser(rows[0]); } const list = localUsers(); list.push(user); saveLocalUsers(list); return user; }
async function updateUser(user) { if (remoteDb) { const rows = await db(`app_users?id=eq.${encodeURIComponent(user.id)}`, { method: 'PATCH', body: JSON.stringify(toRow(user)) }); return toUser(rows[0]); } const list = localUsers(); const i = list.findIndex(item => item.id === user.id); if (i < 0) throw new Error('User not found'); list[i] = user; saveLocalUsers(list); return user; }
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) { return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(`${salt}:${key.toString('hex')}`))); }
async function verifyPassword(password, stored) { const [salt, expected] = String(stored || '').split(':'); if (!salt || !expected) return false; const actual = await hashPassword(password, salt); return crypto.timingSafeEqual(Buffer.from(actual.split(':')[1], 'hex'), Buffer.from(expected, 'hex')); }
function parseCookies(req) { return Object.fromEntries((req.headers.cookie || '').split(';').map(value => value.trim().split('=').map(decodeURIComponent)).filter(value => value.length === 2)); }
function sign(value) { return crypto.createHmac('sha256', AUTH_SECRET).update(value).digest('base64url'); }
function sameSignature(left, right) { const a = Buffer.from(left || ''); const b = Buffer.from(right || ''); return a.length === b.length && crypto.timingSafeEqual(a, b); }
function makeSession(user) { const value = Buffer.from(JSON.stringify({ id: user.id, exp: Date.now() + SESSION_TTL })).toString('base64url'); return `${value}.${sign(value)}`; }
async function sessionUser(req) { const token = parseCookies(req).rr_session; const [value, signature] = String(token || '').split('.'); if (!value || !signature || !AUTH_SECRET || !sameSignature(signature, sign(value))) return null; try { const payload = JSON.parse(Buffer.from(value, 'base64url').toString()); if (!payload.exp || payload.exp < Date.now()) return null; const user = await userById(payload.id); return user && user.active && !user.banned ? user : null; } catch { return null; } }
function json(res, status, body, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(body)); }
function readBody(req) { return new Promise((resolve, reject) => { let body = ''; req.on('data', part => { body += part; if (Buffer.byteLength(body)>200000) { reject(Object.assign(Error(),{status:413})); req.destroy(); } }); req.on('end', () => { try { const data=JSON.parse(body||'{}'); if(!data || typeof data!=='object' || Array.isArray(data)) throw Error(); resolve(data); } catch { reject(Object.assign(Error(),{status:400})); } }); req.on('error', reject); }); }
function validUsername(value) { return /^[a-zA-Z0-9_.-]{3,32}$/.test(value); }
function validPassword(value) { return typeof value === 'string' && value.length >= 8 && value.length <= 128; }
async function requireAdmin(req, res) { const user = await sessionUser(req); if (!user || user.role !== 'admin') { json(res, 403, { error: 'Admin access required' }); return null; } return user; }

const plannerApi=require('./planner-api')({db,remoteDb,DATA_DIR,sessionUser,json,readBody});
const attempts=new Map();
setInterval(()=>{for(const [key,entry] of attempts) if(entry.until<=Date.now()) attempts.delete(key)},60000).unref();
async function api(req, res, url) {
  if(req.method==='GET' && url.pathname==='/api/health') return json(res,200,{ok:true});
  if(req.method==='GET' && url.pathname==='/api/ready') {try {if(remoteDb) await db('planner_progress?select=revision&limit=1',{signal:AbortSignal.timeout(3000)}); else localUsers(); return json(res,200,{ok:true})} catch {return json(res,503,{ok:false})}}
  if(req.method!=='GET' && (req.headers['sec-fetch-site']==='cross-site' || (req.headers.origin && new URL(req.headers.origin).host!==req.headers.host))) return json(res,403,{error:'Origin rejected'});
  if(req.method==='POST' && ['/api/login','/api/register'].includes(url.pathname)){
    const key=req.socket.remoteAddress+url.pathname; let entry=attempts.get(key);
    if(!entry || entry.until<=Date.now()){entry={count:0,until:Date.now()+60000};attempts.set(key,entry)}
    if(++entry.count>30) return json(res,429,{error:'Try again later'},{'Retry-After':'60'});
  }
  if(await plannerApi(req,res,url)!==false) return;
  if (req.method === 'GET' && url.pathname === '/api/me') { const user = await sessionUser(req); return json(res, 200, { user: user && safeUser(user) }); }
  if (req.method === 'POST' && url.pathname === '/api/register') {
    const { username = '', password = '' } = await readBody(req); const name = String(username).trim();
    if (!validUsername(name)) return json(res, 400, { error: 'Username must contain 3-32 letters, numbers, _, -, or .' });
    if (!validPassword(password)) return json(res, 400, { error: 'Password must be at least 8 characters' });
    if (await userByUsername(name)) return json(res, 201, { ok:true });
    const user = { id: crypto.randomUUID(), username: name, passwordHash: await hashPassword(password), role: (await allUsers()).length ? 'user' : 'admin', active: true, banned: false, bannedAt: null, bannedReason: '', createdAt: new Date().toISOString() };
    await createUser(user); return json(res, 201, { ok:true });
  }
  if (req.method === 'POST' && url.pathname === '/api/login') {
    const { username = '', password = '' } = await readBody(req); const user = await userByUsername(String(username).trim());
    if (!user || !user.active || user.banned || !(await verifyPassword(String(password), user.passwordHash))) return json(res, 401, { error: 'Invalid credentials or access is disabled' });
    return json(res, 200, { user: safeUser(user) }, { 'Set-Cookie': `rr_session=${makeSession(user)}; ${cookieBase} Max-Age=${SESSION_TTL / 1000}` });
  }
  if (req.method === 'POST' && url.pathname === '/api/logout') return json(res, 200, { ok: true }, { 'Set-Cookie': `rr_session=; ${cookieBase} Max-Age=0` });
  if (req.method === 'GET' && url.pathname === '/api/admin/users') { if (!(await requireAdmin(req, res))) return; return json(res, 200, { users: (await allUsers()).map(safeUser) }); }
  if (req.method === 'PATCH' && url.pathname.startsWith('/api/admin/users/')) {
    const actor = await requireAdmin(req, res); if (!actor) return; const id = url.pathname.slice('/api/admin/users/'.length); const body = await readBody(req); const target = await userById(id);
    if (!target) return json(res, 404, { error: 'User not found' });
    if (actor.id === target.id && (body.banned === true || body.active === false || body.role === 'user')) return json(res, 400, { error: 'You cannot remove your own current admin access' });
    if (typeof body.active === 'boolean') target.active = body.active; if (['user', 'admin'].includes(body.role)) target.role = body.role;
    if (typeof body.banned === 'boolean') { target.banned = body.banned; target.bannedAt = body.banned ? new Date().toISOString() : null; target.bannedReason = body.banned ? String(body.bannedReason || '').trim().slice(0, 300) : ''; }
    if (body.password !== undefined) { if (!validPassword(body.password)) return json(res, 400, { error: 'Password must be at least 8 characters' }); target.passwordHash = await hashPassword(body.password); }
    const audit={actor:actor.id,target:target.id,fields:['role','active','banned','password'].filter(k=>Object.hasOwn(body,k))};
    if(remoteDb) await db('admin_audit',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(audit)}); else fs.appendFileSync(path.join(DATA_DIR,'audit.jsonl'),JSON.stringify({...audit,time:new Date().toISOString()})+'\n',{mode:0o600});
    await updateUser(target); return json(res, 200, { user: safeUser(target) });
  }
  return false;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => { const requestId=crypto.randomUUID(); res.setHeader("X-Request-ID",requestId); res.setHeader("X-Frame-Options","DENY"); res.setHeader("Referrer-Policy","same-origin"); try { const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); if (url.pathname.startsWith('/api/')) { const result = await api(req, res, url); if (result !== false) return; return json(res, 404, { error: 'Not found' }); } const pathname = url.pathname === '/' ? '/robrun_planner.html' : url.pathname; if (!/^\/(?:robrun_planner\.html|login\.html|admin\.html|(?:admin|auth|scanner|scanner-live|scanner_icons|planner-data|planner-sync|progress-values|feedback-admin)\.js|robrun_data\.json|img\/[\w.-]+\.webp)$/.test(pathname)) return json(res,404,{error:'Not found'}); const viewer = ['/admin.html','/robrun_planner.html'].includes(pathname) ? await sessionUser(req) : null; if ((pathname === '/robrun_planner.html' || pathname === '/admin.html') && !viewer) { res.writeHead(302, { Location: '/login.html', 'Cache-Control': 'no-store' }); return res.end(); } if (pathname === '/admin.html' && viewer.role !== 'admin') { res.writeHead(302, { Location: '/robrun_planner.html', 'Cache-Control': 'no-store' }); return res.end(); } if (pathname.startsWith('/data/')) { res.writeHead(404); return res.end('Not found'); } const file = path.resolve(ROOT, '.' + decodeURIComponent(pathname)); if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'Cache-Control':'private, no-cache', 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' }); if(pathname==='/robrun_planner.html') return res.end(fs.readFileSync(file,'utf8').replace('data-account=""','data-account="'+viewer.id+'"')); fs.createReadStream(file).pipe(res); } catch (error) { console.error(JSON.stringify({event:'request_failed',requestId,status:error.status||500})); if (!res.headersSent) json(res, error.status||500, { error: 'Server error' }); else res.end(); } });
if (!remoteDb) ensureUsers();
const HOST = process.env.HOST || (isProduction ? '0.0.0.0' : '127.0.0.1');
server.listen(PORT, HOST, () => console.log(`ROB RUN is running at http://${HOST}:${PORT}/login.html (${remoteDb ? 'Supabase' : 'local file'} database)`));
