const MAX_SIDE = 1600;

/** Vẽ lại ảnh lên canvas: nhỏ đi và không còn thông tin vị trí chụp. */
async function redraw(file: File): Promise<Blob> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`Không đọc được ảnh "${file.name}". Hãy chọn ảnh JPG hoặc PNG.`); }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Không xử lý được ảnh'))), 'image/jpeg', 0.8));
}

const ready = new WeakMap<File, Promise<Blob>>();
let last: Promise<unknown> = Promise.resolve();

/** Thu nhỏ một lần cho mỗi ảnh, lần lượt từng ảnh để điện thoại không hết bộ nhớ. Gọi sớm lúc chọn ảnh thì lúc gửi không phải chờ. */
export function shrink(file: File): Promise<Blob> {
  let p = ready.get(file);
  if (!p) {
    p = last.then(() => redraw(file));
    last = p.catch(() => ready.delete(file));
    ready.set(file, p);
  }
  return p;
}
