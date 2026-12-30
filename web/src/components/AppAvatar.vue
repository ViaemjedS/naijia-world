<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  name?: string;
  avatar?: string;
  seed?: string;
  size?: number;
  group?: boolean;
}>(), {
  name: '',
  avatar: '',
  seed: '',
  size: 40,
  group: false,
});

const PRESET_ICONS: Record<string, string> = {
  dragon: 'dragon-head',
  bull: 'bull',
  rat: 'rat',
  pear: 'pear',
  castle: 'castle',
  crown: 'crown',
  dove: 'dove',
  'scroll-quill': 'scroll-quill',
  shield: 'shield',
  'crossed-swords': 'crossed-swords',
  'treasure-map': 'treasure-map',
  'temple-gate': 'temple-gate',
};

const isUrl = computed(() => {
  const raw = props.avatar || '';
  return raw.startsWith('/api/social/avatars/') || raw.startsWith('data:image/') || raw.startsWith('http://') || raw.startsWith('https://');
});

const presetKey = computed(() => (props.avatar || '').startsWith('preset:') ? props.avatar.slice(7) : '');
const presetIcon = computed(() => PRESET_ICONS[presetKey.value] || '');

const initial = computed(() => {
  const trimmed = (props.name || '').trim();
  if (!trimmed) return '?';
  return [...trimmed][0].toUpperCase();
});

const hue = computed(() => {
  let hash = 0;
  for (const ch of props.seed || props.name || 'naijia') {
    hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  }
  return hash;
});

const style = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  fontSize: `${Math.max(11, Math.round(props.size * 0.4))}px`,
  background: isUrl.value
    ? '#efeeea'
    : props.group
      ? `hsl(${hue.value} 42% 93%)`
      : `hsl(${hue.value} 40% 91%)`,
  color: `hsl(${hue.value} 38% 36%)`,
}));
</script>

<template>
  <span class="av" :class="{ 'av-group': group }" :style="style" aria-hidden="true">
    <img v-if="isUrl" :src="avatar" alt="" loading="lazy">
    <svg v-else-if="presetIcon" class="av-ic" viewBox="0 0 24 24">
      <use :href="`/assets/icons.svg#i-${presetIcon}`" />
    </svg>
    <template v-else>{{ initial }}</template>
  </span>
</template>

<style>
.av {
  display: inline-grid;
  place-items: center;
  flex: none;
  border-radius: 50%;
  overflow: hidden;
  font-weight: 600;
  line-height: 1;
  user-select: none;
}
.av img { width: 100%; height: 100%; object-fit: cover; display: block; }
.av .av-ic { width: 62%; height: 62%; fill: currentColor; display: block; }
.av.av-group { border-radius: 34%; }
</style>
