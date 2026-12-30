/** 把用户选择的图片压缩为头像尺寸的 data URL（与后端 400KB 上限匹配）。 */
export async function fileToAvatarDataUrl(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择 JPG / PNG / WebP 图片。');
  if (file.size > 8 * 1024 * 1024) throw new Error('图片太大了，请选择 8MB 以内的图片。');

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败，请重试。'));
    reader.readAsDataURL(file);
  });

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('图片无法解析，请换一张。'));
    image.src = dataUrl;
  });

  const width = image.naturalWidth || 1;
  const height = image.naturalHeight || 1;
  const scale = Math.min(1, size / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器无法处理图片。');
  ctx.drawImage(image, 0, 0, w, h);

  const isPng = file.type === 'image/png';
  return isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.86);
}
