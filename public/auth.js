(() => {
  const form = document.getElementById('authForm');
  if (!form) return;
  const page = document.body.dataset.authPage || 'login';
  const params = new URLSearchParams(location.search);
  const rawNext = params.get('next');
  const next = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//')
    && !rawNext.startsWith('/login') && !rawNext.startsWith('/register') ? rawNext : '/';
  const errorBox = document.getElementById('authError');
  const submitBtn = document.getElementById('authSubmit');
  const switchLink = document.getElementById('authSwitchLink');

  if (switchLink) {
    const target = page === 'register' ? '/login.html' : '/register.html';
    switchLink.href = params.has('next') ? `${target}?next=${encodeURIComponent(next)}` : target;
  }

  // 已登录的访客直接送回站内
  fetch('/api/auth/me', { credentials: 'same-origin' }).then((res) => {
    if (res.ok) location.replace(next);
  }).catch(() => {});

  const setError = (message, ok = false) => {
    if (!errorBox) return;
    errorBox.textContent = message || '';
    errorBox.classList.toggle('ok', ok);
  };

  const post = async (path, payload) => {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    let data = {};
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok) throw new Error(data.error || '操作失败，请稍后重试。');
    return data;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitBtn?.disabled) return;
    setError('');
    const data = Object.fromEntries(new FormData(form).entries());
    const username = String(data.username || '').trim();
    const password = String(data.password || '');

    if (!username) return setError('请填写领主名。');
    if (page === 'register') {
      if (password.length < 8) return setError('登录口令至少需要 8 位。');
      if (password !== String(data.confirm || '')) return setError('两次输入的登录口令不一致。');
      if (!String(data.inviteCode || '').trim()) return setError('请填写邀请口令。');
    } else if (!password) {
      return setError('请填写登录口令。');
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.dataset.label = submitBtn.textContent;
      submitBtn.textContent = page === 'register' ? '登记中…' : '登录中…';
    }
    try {
      if (page === 'register') {
        await post('/api/auth/register', { username, password, inviteCode: String(data.inviteCode || '').trim() });
      } else {
        await post('/api/auth/login', { username, password });
      }
      setError('成功，正在进入…', true);
      location.replace(next);
    } catch (error) {
      setError(error.message || '操作失败，请稍后重试。');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = submitBtn.dataset.label || (page === 'register' ? '登记入册' : '登录入席');
      }
    }
  });
})();
