<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import CgOverlay from '../components/CgOverlay.vue';
import TabBar from '../components/TabBar.vue';
import '../styles/app.css';
// 趣物封面挂毯：以 data URL 内联进分包，切页/重挂载时不再重复发起 66KB 图片请求
// （部分手机内置 WebView 不缓存图片，反复进趣物会每次重下）。
import tapestryCover from '../assets/tapestry-cover.webp?inline';
// 序章 CG 的门户字体（毛笔字/站酷）只给趣物页；游戏页用自己的 fonts-game.css，
// 避免两套 @font-face 同名家族在游戏页重复触发大切片下载。
import '../styles/fonts-portal.css';

defineOptions({ name: 'FunPage' });

const cgMounted = ref(false);
const cgOpen = ref(false);

function openCg(): void {
  cgMounted.value = true;
  cgOpen.value = true;
}

// 趣物只是应用入口：不在此预取或加载奶家争霸 / 奶歌的脚本与样式，
// 两个应用各自点开时才加载，避免互相占用带宽、内存与主线程。
</script>

<template>
  <div class="app-page fun-page">
    <div class="app-main fun-wrap">
      <header class="page-head">
        <p class="page-kicker">DISCOVER</p>
        <h1>趣物</h1>
        <p class="page-sub">奶家世界里的小玩意、游戏与新鲜事。</p>
      </header>

      <article class="fun-card">
        <div class="fun-cover">
          <img :src="tapestryCover" alt="奶家争霸：中世纪挂毯画" decoding="async">
          <span class="fun-cover-tag">正在运营 · 2–4 人联机</span>
          <span class="fun-cover-seal"><AppIcon name="sword" :size="26" /></span>
        </div>
        <div class="fun-info">
          <div class="fun-title-row">
            <h2>奶家争霸</h2>
            <span class="fun-kind">阵营策略 · 约 25 分钟</span>
          </div>
          <p class="fun-desc">奶龙、牛门、鼠门、梨门四门并起。前三个回合和平拓荒、发展专属建筑并派遣使者；战争解禁后争夺圣所，或把王座守到终局计分。</p>
          <ul class="fun-tags">
            <li>中世纪手绘地图</li>
            <li>十二生肖手牌</li>
            <li>AI 补位 / 真人联机</li>
          </ul>
          <div class="fun-actions">
            <RouterLink to="/game" class="nj-btn nj-btn-primary"><AppIcon name="sword" :size="17" /> 进入游戏</RouterLink>
            <RouterLink :to="{ path: '/game', query: { demo: '1' } }" class="nj-btn nj-btn-soft">立即试玩</RouterLink>
            <button type="button" class="nj-btn nj-btn-ghost" @click="openCg"><AppIcon name="play" :size="16" /> 观看序章</button>
          </div>
        </div>
      </article>

      <article class="fun-card fun-card-naige">
        <div class="fun-cover fun-cover-naige">
          <div class="fun-naige-art" aria-hidden="true">
            <span class="fun-naige-vinyl"></span>
            <span class="fun-naige-disc"><AppIcon name="music" :size="28" /></span>
            <span class="fun-naige-wave"><i></i><i></i><i></i><i></i><i></i></span>
          </div>
          <span class="fun-cover-tag">新上线 · 2–20 人一起听</span>
          <span class="fun-cover-seal"><AppIcon name="music" :size="26" /></span>
        </div>
        <div class="fun-info">
          <div class="fun-title-row">
            <h2>奶歌</h2>
            <span class="fun-kind">一起听歌 · 实时同步</span>
          </div>
          <p class="fun-desc">开一间听歌房，把邀请码或好友邀请发出去。网易云点歌与奶歌原创精选全房间同步播放，歌词跟着旋律滚动；想切歌要过半数人同意，边听边聊不冷场。</p>
          <ul class="fun-tags">
            <li>网易云点歌</li>
            <li>半数同意切歌</li>
            <li>滚动歌词 / 房间聊天</li>
          </ul>
          <div class="fun-actions">
            <RouterLink to="/song" class="nj-btn nj-btn-primary"><AppIcon name="music" :size="17" /> 进入奶歌</RouterLink>
          </div>
        </div>
      </article>

      <section class="fun-more" aria-label="更多趣物">
        <div class="fun-coming">
          <span class="fun-coming-ic"><AppIcon name="spark" :size="20" /></span>
          <div>
            <b>更多趣物正在准备中</b>
            <p>以后会在这里上架新的小游戏、测试房间和小工具。</p>
          </div>
        </div>
      </section>

      <footer class="app-foot">趣物 · 奶家世界</footer>
    </div>
    <TabBar />
    <CgOverlay v-if="cgMounted" :open="cgOpen" @close="cgOpen = false" />
  </div>
</template>
