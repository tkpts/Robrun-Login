(() => {
  const $ = id => document.getElementById(id);
  async function request(url, options) { const r = await fetch(url, options); const data = await r.json(); if (!r.ok) throw new Error(data.error); return data; }
  async function update(id, body) { try { await request(`/api/admin/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); load(); } catch (error) { alert(error.message); } }
  function button(text, className, onClick) { const item = document.createElement('button'); item.textContent = text; item.className = className; item.onclick = onClick; return item; }
  async function load() {
    try {
      const state = await request('/api/me'); if (!state.user || state.user.role !== 'admin') return location.replace('/robrun_planner.html');
      $('me').textContent = `เข้าสู่ระบบในชื่อ ${state.user.username}`;
      const data = await request('/api/admin/users');
      $('rows').replaceChildren(...data.users.map(user => {
        const tr = document.createElement('tr'); const name = document.createElement('td'); name.textContent = user.username;
        const role = document.createElement('td'); const select = document.createElement('select'); ['user', 'admin'].forEach(v => select.add(new Option(v, v, false, v === user.role))); select.onchange = () => update(user.id, { role: select.value }); role.append(select);
        const actions = document.createElement('td'); actions.className = 'actions';
        if (user.banned) { const status = document.createElement('span'); status.className = 'ban'; status.textContent = 'ถูกแบน'; actions.append(status); if (user.bannedReason) { const reason = document.createElement('span'); reason.className = 'reason'; reason.textContent = `เหตุผล: ${user.bannedReason}`; actions.append(reason); } actions.append(button('ปลดแบน', 'on', () => update(user.id, { banned: false }))); }
        else actions.append(button('แบนบัญชี', 'off', () => { const reason = prompt(`เหตุผลที่แบน ${user.username} (ไม่บังคับ)`); if (reason !== null && confirm(`ยืนยันการแบนบัญชี ${user.username}?`)) update(user.id, { banned: true, bannedReason: reason }); }));
        actions.append(button(user.active ? 'ระงับชั่วคราว' : 'เปิดใช้งาน', user.active ? 'off' : 'on', () => update(user.id, { active: !user.active })));
        actions.append(button('ตั้งรหัสผ่าน', '', () => { const password = prompt(`ตั้งรหัสผ่านใหม่สำหรับ ${user.username} (อย่างน้อย 8 ตัวอักษร)`); if (password !== null) update(user.id, { password }); }));
        const date = document.createElement('td'); date.textContent = new Date(user.createdAt).toLocaleString('th-TH'); tr.append(name, role, actions, date); return tr;
      }));
    } catch (error) { alert(error.message); }
  }
  $('logout').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.replace('/login.html'); };
  load();
})();
