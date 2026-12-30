<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import CgOverlay from '../components/CgOverlay.vue';
import TabBar from '../components/TabBar.vue';
import '../styles/app.css';

defineOptions({ name: 'FunPage' });

const cgMounted = ref(false);
const cgOpen = ref(false);

function openCg(): void {
  cgMounted.value = true;
  cgOpen.value = true;
}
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
          <img src="/assets/art/tapestry.webp" alt="奶家争霸：中世纪挂毯画" decoding="async">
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
