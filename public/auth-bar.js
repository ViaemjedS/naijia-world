(() => {
  const css = `
    .nj-authbar{position:fixed;right:12px;bottom:12px;z-index:60;display:flex;align-items:center;gap:8px;
      padding:5px 6px 5px 5px;border-radius:999px;border:1px solid rgba(184,147,76,.55);
      background:rgba(24,15,8,.86);color:#ecd6a3;font:12px/1 "ZCOOL XiaoWei","Noto Serif SC",serif;
      letter-spacing:.06em;box-shadow:0 6px 18px rgba(0,0,0,.45);backdrop-filter:blur(4px);opacity:.92}
    .nj-authbar:hover{opacity:1}
    .nj-authbar i{width:24px;height:24px;display:grid;place-items:center;border-radius:50%;font-style:normal;
      font-family:"Ma Shan Zheng","STKaiti",serif;font-size:14px;color:#f0d596;
      background:radial-gradient(circle at 35% 28%,#9a4234,#6b271f 68%,#40130e);border:1px solid #d9b971}
    .nj-authbar span{max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .nj-authbar button{border:0;cursor:pointer;padding:5px 9px;border-radius:999px;color:#f4e3be;
      font:11px/1 "ZCOOL XiaoWei","Noto Serif SC",serif;letter-spacing:.1em;
      background:linear-gradient(180deg,rgba(125,47,39,.9),rgba(87,30,24,.95));border:1px solid rgba(184,147,76,.4)}
    .nj-authbar button:hover{filter:brightness(1.15)}
    .nj-authbar a.nj-authbar-link{text-decoration:none;padding:5px 9px;border-radius:999px;color:#f4e3be;
      font:11px/1 "ZCOOL XiaoWei","Noto Serif SC",serif;letter-spacing:.1em;
      background:rgba(184,147,76,.16);border:1px solid rgba(184,147,76,.45)}
    .nj-authbar a.nj-authbar-link:hover{background:rgba(184,147,76,.28)}
    @media (max-width:600px){.nj-authbar{bottom:58px;right:8px}}
  `;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  fetch('/api/auth/me', { credentials: 'same-origin' }).then(async (res) => {
    if (res.status === 401) { location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.search)); return; }
    if (!res.ok) return;
    const { user } = await res.json();
    if (!user?.username) return;
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    const bar = document.createElement('div');
    bar.className = 'nj-authbar';
    bar.innerHTML = `<i>${esc(user.username.slice(0, 1))}</i><span title="${esc(user.username)}">${esc(user.username)}</span><a class="nj-authbar-link" href="/social.html">会客厅</a><button type="button">退出</button>`;
    bar.querySelector('button').addEventListener('click', async () => {
      try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch { /* ignore */ }
      location.replace('/login.html');
    });
    document.body.appendChild(bar);
  }).catch(() => {});
})();
