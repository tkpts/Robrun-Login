(() => {
  const $ = id => document.getElementById(id); let mode = 'login';
  const setMode = next => { mode = next; $('login-tab').setAttribute('aria-selected', String(next === 'login')); $('register-tab').setAttribute('aria-selected', String(next === 'register')); $('password').autocomplete = next === 'login' ? 'current-password' : 'new-password'; $('submit').textContent = next === 'login' ? 'เข้าสู่ระบบ' : 'สร้างบัญชี'; $('message').textContent = ''; $('message').className = 'msg'; };
  $('login-tab').onclick = () => setMode('login'); $('register-tab').onclick = () => setMode('register');
  fetch('/api/me').then(r => r.json()).then(data => { if (data.user) location.replace('/robrun_planner.html'); }).catch(() => {});
  $('auth-form').addEventListener('submit', async event => { event.preventDefault(); const message = $('message'); message.className = 'msg'; message.textContent = 'กำลังดำเนินการ…';
    try { const response = await fetch(`/api/${mode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: $('username').value, password: $('password').value }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'ไม่สามารถดำเนินการได้');
      if (mode === 'register') { message.textContent = data.firstAdmin ? 'สร้างบัญชีผู้ดูแลแล้ว กรุณา Login เพื่อเริ่มใช้งาน' : 'สร้างบัญชีแล้ว กรุณา Login'; setMode('login'); $('password').value = ''; return; } location.replace('/robrun_planner.html');
    } catch (error) { message.textContent = error.message; message.className = 'msg error'; }
  });
})();
