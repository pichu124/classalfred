export const MAX_PHOTOS = 10;
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export class BadRequest extends Error {}

/** Nhận dạng theo byte đầu, không tin tên tệp hay kiểu do trình duyệt khai. */
export function imageType(b: Uint8Array): { ext: string; mime: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return { ext: "png", mime: "image/png" };
  const s = String.fromCharCode(...b.slice(0, 12));
  if (s.startsWith("RIFF") && s.slice(8) === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}

export interface ExpenseFields {
  clientKey: string; submittedBy: string; spentOn: string; title: string; amount: number; note: string; campaignId: string | null;
}

export function readFields(get: (k: string) => string): ExpenseFields {
  const text = (k: string, label: string, max: number, required = true) => {
    const v = get(k).replace(/\r\n/g, "\n").trim(); // form gửi xuống dòng thành hai ký tự
    if (required && !v) throw new BadRequest(`Thiếu ${label}`);
    if (v.length > max) throw new BadRequest(`${label} quá dài`);
    return v;
  };
  const clientKey = get("client_key");
  if (!UUID.test(clientKey)) throw new BadRequest("Yêu cầu không hợp lệ");
  const spentOn = get("spent_on");
  const d = new Date(`${spentOn}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spentOn) || isNaN(+d) || d.toISOString().slice(0, 10) !== spentOn || spentOn < "2020" || spentOn > "2100") throw new BadRequest("Ngày không hợp lệ");
  const raw = get("amount");
  const amount = Number(raw);
  if (!/^\d+$/.test(raw) || amount < 1 || amount > 1_000_000_000) throw new BadRequest("Số tiền không hợp lệ");
  const campaignId = get("campaign_id") || null;
  if (campaignId && !UUID.test(campaignId)) throw new BadRequest("Đợt thu không hợp lệ");
  return {
    clientKey, spentOn, amount, campaignId,
    submittedBy: text("submitted_by", "tên người gửi", 100),
    title: text("title", "nội dung", 200),
    note: text("note", "ghi chú", 1000, false),
  };
}

export function checkPhotos(photos: Uint8Array[]) {
  if (photos.length < 1 || photos.length > MAX_PHOTOS) throw new BadRequest(`Cần từ 1 đến ${MAX_PHOTOS} ảnh`);
  return photos.map((bytes) => {
    if (bytes.length > MAX_PHOTO_BYTES) throw new BadRequest("Ảnh quá lớn");
    const t = imageType(bytes);
    if (!t) throw new BadRequest("Có tệp không phải ảnh");
    return { bytes, ...t };
  });
}
