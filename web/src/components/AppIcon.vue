<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number | string; stroke?: number }>(), {
  size: 22,
  stroke: 1.8,
});

// 简洁线性图标（24×24 stroke），只收录新界面用到的图标
const ICONS: Record<string, string> = {
  home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9.2V20h13V9.2"/><path d="M9.6 20v-5.6h4.8V20"/>',
  fun: '<path d="M12 3.5l1.9 5 5 1.9-5 1.9L12 17.3l-1.9-5-5-1.9 5-1.9z"/><path d="M18.8 15.4l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>',
  chat: '<path d="M20.5 11.6c0 4.2-3.8 7.6-8.5 7.6-1 0-2-.2-2.9-.5L4 20.2l1.3-3.7A7.2 7.2 0 0 1 3.5 11.6C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.6z"/><path d="M8.6 11.8h.01M12 11.8h.01M15.4 11.8h.01" stroke-width="2.4"/>',
  bell: '<path d="M6.2 10.6a5.8 5.8 0 0 1 11.6 0c0 3.6 1.4 5 1.4 5H4.8s1.4-1.4 1.4-5z"/><path d="M10 19.2a2.2 2.2 0 0 0 4 0"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"/>',
  user: '<circle cx="12" cy="8.2" r="3.8"/><path d="M4.5 20c.5-3.5 3.7-5.6 7.5-5.6s7 2.1 7.5 5.6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  send: '<path d="M21 3.5 10.3 14.2"/><path d="M21 3.5l-6.7 17.2-4-6.5-6.5-4z"/>',
  check: '<path d="M5 12.6l4.5 4.5L19 7.2"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.2"/><path d="M5 15V5.6A1.6 1.6 0 0 1 6.6 4H15"/>',
  camera: '<path d="M4 8.2h3.1L8.6 6h6.8l1.5 2.2H20V19H4z"/><circle cx="12" cy="13.2" r="3.1"/>',
  logout: '<path d="M10 4.5H5.5v15H10"/><path d="M14.5 8.2 18.3 12l-3.8 3.8"/><path d="M18 12H9.5"/>',
  play: '<path d="M8.5 5.5 18.5 12l-10 6.5z"/>',
  sword: '<path d="M4 4l8.5 8.5M4 4h3.6M4 4v3.6"/><path d="M20 4l-8.5 8.5M20 4h-3.6M20 4v3.6"/><path d="M6.2 17.8l3.2-3.2M17.8 17.8l-3.2-3.2"/><path d="M4.5 19.5 7 17M19.5 19.5 17 17"/>',
  users: '<circle cx="9.2" cy="8.4" r="3.2"/><path d="M3.2 19c.3-2.9 2.8-4.8 6-4.8s5.7 1.9 6 4.8"/><path d="M15.8 5.6a3 3 0 0 1 0 5.6"/><path d="M17.8 14.5c1.8.7 2.8 2.3 3 4.5"/>',
  edit: '<path d="M4 20h4.2L19 9.2l-4.2-4.2L4 15.8z"/><path d="M13.4 6.4l4.2 4.2"/>',
  trash: '<path d="M4 7h16M9.2 7V4.2h5.6V7M6.5 7l.9 13h9.2l.9-13"/>',
  smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.4 13.8c.8 1.5 2 2.3 3.6 2.3s2.8-.8 3.6-2.3"/><path d="M9 9.7h.01M15 9.7h.01" stroke-width="2.4"/>',
  shield: '<path d="M12 3.5 19 6v5.6c0 4.3-2.8 7.4-7 8.9-4.2-1.5-7-4.6-7-8.9V6z"/><path d="M9 12.2l2.1 2.1 3.9-4"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2.4"/><circle cx="8.6" cy="10" r="1.4"/><path d="M20.5 15.8 15.8 11 7 19.5"/>',
  mute: '<path d="M4 9.5h3.4L12 5.5v13l-4.6-4H4z"/><path d="M16 9.5l4.5 5M20.5 9.5l-4.5 5"/>',
  crown: '<path d="M4 17.5 3 7.5l5 4L12 5l4 6.5 5-4-1 10z"/><path d="M4.5 20h15"/>',
  more: '<circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  inbox: '<path d="M4 13.5 6.2 5h11.6L20 13.5V19H4z"/><path d="M4 13.5h4.4l1.2 2.3h4.8l1.2-2.3H20"/>',
  spark: '<path d="M12 4v4M12 16v4M4 12h4M16 12h4M6.3 6.3l2.8 2.8M14.9 14.9l2.8 2.8M17.7 6.3l-2.8 2.8M9.1 14.9l-2.8 2.8"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
  music: '<path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  mic: '<rect x="9" y="3.5" width="6" height="10" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  skip: '<path d="M5 5.5 13 12l-8 6.5z"/><path d="M18.5 5v14"/>',
  queue: '<path d="M4 6.5h11M4 12h11M4 17.5h7"/><path d="M17.5 11v7l4.5-3.5z"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  link: '<path d="M9.5 14.5 14.5 9.5"/><path d="M7.5 11 5.5 13a3.5 3.5 0 0 0 5 5l2-2"/><path d="M16.5 13l2-2a3.5 3.5 0 0 0-5-5l-2 2"/>',
  'user-plus': '<circle cx="10" cy="8.4" r="3.4"/><path d="M3.5 19.5c.4-3.2 3-5.1 6.5-5.1s6.1 1.9 6.5 5.1"/><path d="M18.5 8v6M15.5 11h6"/>',
  moon: '<path d="M19 14.8A7.8 7.8 0 0 1 9.2 5a7.8 7.8 0 1 0 9.8 9.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>',
  planet: '<circle cx="12" cy="12" r="5.5"/><ellipse cx="12" cy="12" rx="10" ry="3.6" transform="rotate(-20 12 12)"/><circle cx="9.5" cy="8.5" r="1" fill="currentColor" stroke="none"/>',
  radio: '<rect x="4" y="9" width="16" height="10.5" rx="2"/><circle cx="9" cy="14.2" r="2.2"/><path d="M14.5 12.5h3M14.5 16h3M7 9l9-4.5"/>',
  cloud: '<path d="M7.2 18.5h9.6a4.2 4.2 0 0 0 .7-8.3A6 6 0 0 0 6 9.4 4.6 4.6 0 0 0 7.2 18.5z"/>',
  rain: '<path d="M7 15h10a3.7 3.7 0 0 0 .5-7.4A5.2 5.2 0 0 0 7.2 7 4 4 0 0 0 7 15z"/><path d="M8 18l-1 2M12 18l-1 2M16 18l-1 2"/>',
  lyrics: '<path d="M4.5 6h15M4.5 10.5h9M4.5 15h12M4.5 19.5h6"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.4"/><path d="M15.5 15.5 20.5 20.5"/>',
  refresh: '<path d="M19 8.5A7.5 7.5 0 0 0 6 7l-2 2"/><path d="M4 4.5V9h4.5"/><path d="M5 15.5A7.5 7.5 0 0 0 18 17l2-2"/><path d="M20 19.5V15h-4.5"/>',
};
</script>

<template>
  <svg
    class="app-icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="stroke"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="ICONS[name] || ICONS.spark"
  ></svg>
</template>

<style>
.app-icon { display: block; flex: none; }
</style>
