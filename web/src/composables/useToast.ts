import { onUnmounted, ref } from 'vue';

/** 页面内轻提示：notify 后自动消失。 */
export function useToast() {
  const toast = ref('');
  let timer: number | undefined;

  function notify(message: string, duration = 2400): void {
    toast.value = message;
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      toast.value = '';
      timer = undefined;
    }, duration);
  }

  onUnmounted(() => {
    if (timer) window.clearTimeout(timer);
  });

  return { toast, notify };
}
