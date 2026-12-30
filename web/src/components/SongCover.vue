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
      :src="song?.coverUrl"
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
