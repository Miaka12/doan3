// ════════════════════════════════════════════════════════════
// socket.js  —  dùng chung cho tất cả trang frontend
// ════════════════════════════════════════════════════════════
const SERVER = 'http://localhost:5000';

// ─── Auth helpers ────────────────────────────────────────────
function getToken() { return localStorage.getItem('sl_token'); }
function getUser()  { return JSON.parse(localStorage.getItem('sl_user') || 'null'); }
function setAuth(token, user) {
  localStorage.setItem('sl_token', token);
  localStorage.setItem('sl_user', JSON.stringify(user));
}
function clearAuth() {
  localStorage.removeItem('sl_token');
  localStorage.removeItem('sl_user');
}

// ─── REST login (vẫn dùng HTTP vì đây là 1 lần) ─────────────
async function apiLogin(username, password) {
  const res  = await fetch(`${SERVER}/api/auth/login`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ username, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message);
  return data;
}

async function apiLogs(params = '')  {
  const token = getToken();
  const res   = await fetch(`${SERVER}/api/admin/logs${params ? '?' + params : ''}`, {
    headers: { Authorization: 'Bearer ' + token }
  });
  const data  = await res.json();
  if (!res.ok) throw new Error(data.message);
  return data;
}

async function apiUsers() {
  const token = getToken();
  const res   = await fetch(`${SERVER}/api/admin/users`, {
    headers: { Authorization: 'Bearer ' + token }
  });
  const data  = await res.json();
  if (!res.ok) throw new Error(data.message);
  return data;
}
