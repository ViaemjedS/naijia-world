<script setup lang="ts">
import { onActivated, onDeactivated, onMounted } from 'vue';
import '../styles/fonts-game.css';
import '../styles/styles.css';
import '../styles/medieval.css';

defineOptions({ name: 'GamePage' });

type GameModule = {
  init: () => Promise<void>;
  suspend: () => void;
  resume: () => Promise<void> | void;
};

let started = false;
let pageActive = true;
let gameMod: GameModule | null = null;

onMounted(async () => {
  const mod = (await import('../legacy/game.js')) as unknown as GameModule;
  gameMod = mod;
  if (!started) {
    started = true;
    await mod.init();
  }
  // 加载期间若已离开页面，立即暂停，避免在后台运行
  if (!pageActive) mod.suspend();
});

// 页面被 KeepAlive 缓存：离开时暂停房间 SSE / 轮询 / 动画帧，返回时按需恢复
onActivated(() => {
  pageActive = true;
  if (gameMod && started) void gameMod.resume();
});

onDeactivated(() => {
  pageActive = false;
  gameMod?.suspend();
});
</script>

<template>
  <div id="app">
    <section id="homeScreen" class="screen home-screen">
      <div class="home-noise"></div>
      <header class="home-header">
        <RouterLink class="brand" to="/game" aria-label="奶家争霸首页">
          <span class="brand-mark"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-dragon-head" /></svg></span>
          <span class="brand-copy"><strong>奶家争霸</strong><small>NAIJIA HEGEMONY</small></span>
        </RouterLink>
        <div class="header-actions">
          <RouterLink class="text-btn" to="/">← 奶家世界</RouterLink>
          <button class="text-btn" type="button" data-action="open-rules"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-open-book" /></svg> 玩法说明</button>
          <span class="online-dot"><i></i> 联机服务在线</span>
        </div>
      </header>

      <div id="gameInvites" class="game-invites" aria-live="polite"></div>

      <main class="home-main">
        <section class="hero-copy">
          <div class="eyebrow"><span>奶家争霸</span><span>2–4 人联机</span><span>阵营策略</span><span>约 25 分钟</span></div>
          <h1>四门并起，<br><em>谁与争锋？</em></h1>
          <p class="hero-lead">前三个回合经营、结盟、布阵；战争解禁后，每一道盟约都可能改写王座归属。选择你的阵营，用自己的方式拿下圣所。</p>
        </section>

        <section class="entry-card">
          <div class="entry-card-top">
            <span class="card-kicker">准备入场</span>
            <span class="stamp">新局</span>
          </div>
          <h2>召集你的对手</h2>
          <p>先取一个领地称号，马上和 AI 试玩一局，或创建房间把链接发给朋友。</p>

          <label class="field-label" for="homeName">领主称号</label>
          <div class="name-field"><span class="field-ic"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-scroll-quill" /></svg></span><input id="homeName" maxlength="12" placeholder="例如：布丁骑士" autocomplete="off"></div>

          <div class="field-row-head"><span class="field-label">演示席位</span><small>可在房间内等待真人加入</small></div>
          <div id="playerCountPicker" class="segmented" role="group" aria-label="选择玩家人数">
            <button type="button" data-action="set-home-count" data-count="2">2 人</button>
            <button type="button" data-action="set-home-count" data-count="3" class="active">3 人</button>
            <button type="button" data-action="set-home-count" data-count="4">4 人</button>
          </div>

          <button class="primary-btn big" type="button" data-action="quick-demo"><span><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-crossed-swords" /></svg> 立即试玩</span><small>其余席位由 AI 自动补位</small></button>

          <div class="or-divider"><span>或者和真人联机</span></div>

          <div class="join-row">
            <div class="code-field"><span>#</span><input id="joinCode" maxlength="5" placeholder="输入 5 位房间码" autocomplete="off"></div>
            <button class="secondary-btn" type="button" data-action="join-room">加入</button>
          </div>
          <button class="link-btn" type="button" data-action="create-online-room">＋ 创建真人联机房间</button>
          <div class="entry-foot"><span>已登录领主可入席</span><span>对局结束即销毁房间数据</span><span>支持断线重连</span></div>
        </section>

        <div class="hero-art">
          <div class="hero-visual-card">
            <img class="hero-visual-img" src="/assets/art/venice-1500.webp" alt="1500 年《威尼斯鸟瞰图》木刻版画，海湾与城邦的古老地图">
            <div class="hero-visual-shade"></div>
            <div class="hero-visual-label"><span>四门远征图</span><small>木刻古地图 · 威尼斯 1500</small></div>
            <div id="factionShowcase" class="faction-showcase" aria-label="四大阵营"></div>
          </div>

          <div class="home-highlights">
            <div><span class="mini-icon green"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-wheat" /></svg></span><strong>和平拓荒</strong><small>前 3 回合只发展，不交战</small></div>
            <div><span class="mini-icon coral"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-dove" /></svg></span><strong>使者外交</strong><small>互不侵犯、贸易与正式同盟</small></div>
            <div><span class="mini-icon plum"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-crossed-swords" /></svg></span><strong>圣所争夺</strong><small>连续守住两回合即可称王</small></div>
          </div>
        </div>
      </main>

      <footer class="home-footer">
        <span>奶家争霸 · 奶家世界出品</span>
        <span>选择阵营 → 和平经营 → 使者结盟 → 圣所争夺</span>
        <span class="home-credit">字体 OFL · 图标 CC BY 3.0 Game Icons · 古画 CC0 克利夫兰美术馆</span>
      </footer>
    </section>

    <section id="lobbyScreen" class="screen lobby-screen hidden">
      <header class="lobby-header">
        <button class="brand brand-button" type="button" data-action="leave-room"><span class="brand-mark"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-dragon-head" /></svg></span><span class="brand-copy"><strong>奶家争霸</strong><small>房间大厅</small></span></button>
        <div class="header-actions"><RouterLink class="text-btn" to="/">奶家世界</RouterLink><button class="text-btn" type="button" data-action="leave-room">← 返回首页</button></div>
      </header>
      <main id="lobbyMain" class="lobby-main"></main>
    </section>

    <section id="gameScreen" class="screen game-screen hidden">
      <header class="game-topbar">
        <button class="brand mini-brand" type="button" data-action="open-game-menu">
          <span class="brand-mark"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-dragon-head" /></svg></span><span class="brand-copy"><strong>奶家争霸</strong><small id="roomMiniCode">房间</small></span>
        </button>
        <div id="roundPill" class="round-pill"></div>
        <div id="playerStrip" class="player-strip"></div>
        <div class="top-actions">
          <button class="icon-btn" type="button" data-action="open-envoy" title="派遣使者"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-dove" /></svg><span>使者</span></button>
          <button class="icon-btn" type="button" data-action="open-rules" title="玩法说明"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-open-book" /></svg></button>
          <button class="icon-btn" type="button" data-action="open-game-menu" title="对局菜单"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-hamburger-menu" /></svg></button>
        </div>
      </header>

      <main class="game-layout">
        <section class="map-panel">
          <div class="map-topline">
            <div id="phaseBanner" class="phase-banner"></div>
            <div class="map-legend">
              <span><i class="legend-dot sanctuary"></i>圣所</span>
              <span><i class="legend-dot granary"></i>粮仓</span>
              <span><i class="legend-dot pass"></i>关隘</span>
              <span><i class="legend-dot village"></i>村落</span>
            </div>
            <div class="map-topline-tools">
              <span class="map-pan-tip"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-hand" /></svg><em>拖动查看</em></span>
              <button id="mapLabelBtn" type="button" class="map-label-btn" data-action="toggle-labels" title="显示或隐藏地名"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-treasure-map" /></svg><span>地名</span></button>
            </div>
          </div>
          <div id="mapWrap" class="map-wrap">
            <svg id="mapSvg" viewBox="0 0 960 680" role="img" aria-label="奶家争霸战略地图"></svg>
            <div id="mapHint" class="map-hint hidden"></div>
            <div id="troopPicker" class="troop-picker hidden"></div>
          </div>
          <div id="mapRoundSplash" class="round-splash hidden"></div>
          <div class="map-footnote">点击据点展开部署 · 拖动地图四处查看</div>
        </section>

        <aside id="commandPanel" class="command-panel">
          <div class="drawer-head"><span id="drawerTitle">部署</span><button type="button" class="drawer-close" data-action="close-drawer" title="收起面板"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-cancel" /></svg></button></div>
          <div class="command-tabs" role="tablist">
            <button type="button" data-action="switch-tab" data-tab="orders" class="active"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-scroll-unfurled" /></svg><span>部署</span></button>
            <button type="button" data-action="switch-tab" data-tab="tactics"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-card-play" /></svg><span>生肖</span><span id="zodiacBadge" class="tab-badge">0</span></button>
            <button type="button" data-action="switch-tab" data-tab="log"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-scroll-quill" /></svg><span>战报</span></button>
            <button type="button" data-action="switch-tab" data-tab="realm"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-castle" /></svg><span>势力</span></button>
            <button type="button" data-action="switch-tab" data-tab="chat"><svg class="ic" aria-hidden="true"><use href="/assets/icons.svg#i-chat-bubble" /></svg><span>聊天</span></button>
          </div>
          <div id="panelContent" class="panel-content"></div>
        </aside>
      </main>
      <footer id="commandDock" class="command-dock"></footer>
    </section>
  </div>

  <div id="modalRoot"></div>
  <div id="toastRoot" class="toast-root" aria-live="polite"></div>
</template>
