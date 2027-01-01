const MAX_SIDE = 1600;
const MAX_BYTES = 2_800_000; // máy chủ nhận tối đa 3 MB mỗi ảnh
const TIMEOUT = 20_000;

/** Kích thước sau khi thu nhỏ. Ảnh chụp màn hình dài giữ chiều ngang để còn đọc được chữ. */
export function fit(w: number, h: number): [number, number] {
  const long = Math.max(w, h), short = Math.min(w, h);
  const k = long / short > 1.9
    ? Math.min(1, 1080 / short, Math.sqrt(10_000_000 / (w * h)), 16_000 / long)
    : Math.min(1, MAX_SIDE / long);
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Vẽ lại ảnh lên canvas: nhỏ đi và không còn thông tin vị trí chụp. */
async function redraw(file: File): Promise<Blob> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`Không đọc được ảnh "${file.name}". Hãy bỏ ảnh đó và chọn ảnh JPG hoặc PNG.`); }
  const c = document.createElement('canvas');
  [c.width, c.height] = fit(bmp.width, bmp.height);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  for (const q of [0.8, 0.6, 0.4]) {
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q));
    if (!b) break;
    if (b.size <= MAX_BYTES || q === 0.4) return b;
  }
  throw new Error(`Không xử lý được ảnh "${file.name}". Hãy bỏ ảnh đó và chọn ảnh khác.`);
}

/** Quá lâu thì báo lỗi, để một ảnh hỏng không giữ chân các ảnh sau. */
function inTime(file: File): Promise<Blob> {
  return new Promise((ok, no) => {
    cancel.set(file, () => no(new Error('Ảnh đã được bỏ')));
    const t = setTimeout(() => no(new Error(`Ảnh "${file.name}" xử lý quá lâu. Hãy bỏ ảnh đó và chọn ảnh khác.`)), TIMEOUT);
    redraw(file).then(ok, (e) => no(e instanceof TypeError ? new Error(`Không xử lý được ảnh "${file.name}". Hãy bỏ ảnh đó và chọn ảnh khác.`) : e)).finally(() => clearTimeout(t));
  });
}

const ready = new WeakMap<File, Promise<Blob>>();
const dropped = new WeakSet<File>();
const cancel = new WeakMap<File, () => void>();
let last: Promise<unknown> = Promise.resolve();

/** Thu nhỏ một lần cho mỗi ảnh, lần lượt từng ảnh để điện thoại không hết bộ nhớ. Gọi sớm lúc chọn ảnh thì lúc gửi không phải chờ. */
export function shrink(file: File): Promise<Blob> {
  dropped.delete(file);
  let p = ready.get(file);
  if (!p) {
    p = last.then(() => { if (dropped.has(file)) throw new Error('Ảnh đã được bỏ'); return inTime(file); });
    last = p.catch(() => ready.delete(file));
    ready.set(file, p);
  }
  return p;
}
/** Ảnh đã bỏ thì không cần xử lý nữa. */
export const forget = (file: File) => { dropped.add(file); cancel.get(file)?.(); };
