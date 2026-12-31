<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';

export interface CoverSong {
  id?: string;
  title?: string;
  icon?: string;
  coverUrl?: string;
  palette?: { bg: string; accent: string; ink: string; soft: string } | null;
}

const props = withDefaults(defineProps<{
  song?: CoverSong | null;
  showTitle?: boolean;
  eager?: boolean;
  size?: number;
}>(), {
  song: null,
  showTitle: false,
  eager: false,
  size: 0,
});

const failed = ref(false);
watch(() => props.song?.coverUrl, () => { failed.value = false; });

const palette = computed(() => props.song?.palette || { bg: '#ffe3d1', accent: '#d97b52', ink: '#4b2a1b', soft: '#fff3ea' });
const hasImage = computed(() => Boolean(props.song?.coverUrl) && !failed.value);
const icon = computed(() => props.song?.icon || 'music');

// 网易云封面原图可达数 MB，按显示尺寸（2x 屏）让 CDN 返回压缩缩略图，移动端与慢网都省流量
const coverSrc = computed(() => {
  const raw = props.song?.coverUrl || '';
  if (!raw) return '';
  if (!/music\.126\.net/i.test(raw) || raw.includes('param=')) return raw;
  // 上限 300px：主舞台封面显示 210px，2x 屏下 300px 已够清晰，单张体积从 ~6MB 降到 100–200KB，慢网不抢音频带宽
  const px = Math.max(96, Math.min(300, Math.round((props.size || 120) * 2)));
  return `${raw}${raw.includes('?') ? '&' : '?'}param=${px}y${px}`;
});

const style = computed(() => {
  const vars: Record<string, string> = {
    '--sc-bg': palette.value.bg,
    '--sc-accent': palette.value.accent,
    '--sc-ink': palette.value.ink,
  };
  if (props.size > 0) {
    vars.width = `${props.size}px`;
    vars.height = `${props.size}px`;
  }
  return vars;
});
</script>

<template>
  <div class="song-cover" :style="style" :class="{ 'has-image': hasImage }">
    <img
      v-if="hasImage"
      class="song-cover-img"
      :src="coverSrc"
      alt=""
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      referrerpolicy="no-referrer"
      draggable="false"
      @error="failed = true"
    >
    <template v-else>
      <span class="song-cover-ring ring-a"></span>
      <span class="song-cover-ring ring-b"></span>
      <span class="song-cover-icon"><AppIcon :name="icon" :size="Math.max(16, Math.round((size || 84) * 0.42))" :stroke="1.6" /></span>
      <span v-if="showTitle && song?.title" class="song-cover-caption">{{ song.title }}</span>
    </template>
  </div>
</template>
