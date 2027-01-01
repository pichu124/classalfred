// Cửa duy nhất cho phụ huynh. Không cần đăng nhập, nhưng phải có chuỗi bí mật trong link.
import { createClient } from "npm:@supabase/supabase-js@2";
import { BadRequest, checkPhotos, MAX_PHOTO_BYTES, MAX_PHOTOS, readFields } from "./validate.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-view-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "7200",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const STATUS: Record<string, number> = { "28000": 403, "54000": 429 };
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { status: STATUS[error.code] ?? 500 });
  return data;
}

/** Kiểm link và số lần gửi. Chỉ tin địa chỉ do Cloudflare ghi, vì x-forwarded-for người gửi tự đặt được. */
async function limit(req: Request, token: string) {
  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",").at(-1)!.trim();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${token}|${ip}`));
  const ipHash = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  await rpc("check_submission", { p_token: token, p_ip_hash: ipHash });
}

async function view(token: string) {
  const data = await rpc("parent_view", { p_token: token });
  const paths: string[] = data.expenses.flatMap((e: { photos: string[] }) => e.photos);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed, error } = await db.storage.from("receipts").createSignedUrls(paths, 3600);
    if (error) throw error;
    for (const s of signed) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  for (const e of data.expenses) e.photos = e.photos.map((p: string) => urls.get(p)).filter(Boolean);
  return data;
}

/** Đọc nội dung gửi lên, dừng ngay khi quá giới hạn thay vì tin số byte do máy gửi khai. */
async function readForm(req: Request) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const r = req.body!.getReader(); ;) {
    const { done, value } = await r.read();
    if (done) break;
    size += value.length;
    if (size > MAX_PHOTOS * MAX_PHOTO_BYTES + 100_000) { await r.cancel(); throw new BadRequest("Ảnh quá lớn"); }
    parts.push(value);
  }
  return await new Response(new Blob(parts as BlobPart[]), { headers: { "Content-Type": req.headers.get("content-type")! } }).formData();
}

async function submit(req: Request) {
  // Link sai thì từ chối trước khi nhận ảnh. Trang bản cũ chưa gửi mã ở đầu yêu cầu nên vẫn đọc mã trong form.
  const early = req.headers.get("x-view-token");
  if (early) await limit(req, early);
  const form = await readForm(req);
  const get = (k: string) => { const v = form.get(k); return typeof v === "string" ? v : ""; };
  const token = early ?? get("token");
  if (!early) await limit(req, token);

  const f = readFields(get);
  const files = form.getAll("photos").filter((x): x is File => x instanceof File);
  const photos = checkPhotos(await Promise.all(files.slice(0, MAX_PHOTOS + 1).map(async (x) => new Uint8Array(await x.arrayBuffer()))));

  // Ảnh lên trước, ghi sổ sau: lỗi giữa chừng không để lại khoản chi thiếu ảnh.
  const folder = `parent/${crypto.randomUUID()}`;
  const paths = photos.map((p, i) => `${folder}/${i}.${p.ext}`);
  try {
    // Chờ mọi ảnh xong hẳn, để khi có ảnh lỗi thì dọn được hết các ảnh còn lại.
    const done = await Promise.allSettled(photos.map(async (p, i) => {
      const { error } = await db.storage.from("receipts").upload(paths[i], p.bytes, { contentType: p.mime });
      if (error) throw error;
    }));
    const bad = done.find((x) => x.status === "rejected");
    if (bad) throw (bad as PromiseRejectedResult).reason;
    const saved = await rpc("submit_expense", {
      p_token: token, p_client_key: f.clientKey, p_submitted_by: f.submittedBy, p_spent_on: f.spentOn,
      p_title: f.title, p_amount: f.amount, p_note: f.note, p_paths: paths, p_campaign_id: f.campaignId,
    });
    if (saved.remove.length) await db.storage.from("receipts").remove(saved.remove);
  } catch (e) {
    // Có thể đã ghi sổ xong mà mất phản hồi: chỉ xóa ảnh khi chắc chắn không khoản nào dùng.
    const { data: used, error } = await db.from("expense_photos").select("path").in("path", paths);
    if (!error && !used.length) await db.storage.from("receipts").remove(paths);
    throw e;
  }
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Không hỗ trợ" }, 405);
  try {
    if (req.headers.get("content-type")?.startsWith("multipart/form-data")) return json(await submit(req));
    const { token } = await req.json();
    return json(await view(String(token ?? "")));
  } catch (e) {
    if (e instanceof BadRequest) return json({ error: e.message }, 400);
    const status = (e as { status?: number }).status ?? 500;
    if (status === 403 || status === 429) return json({ error: (e as Error).message }, status);
    console.error(e);
    return json({ error: "Hệ thống đang lỗi, thử lại sau ít phút" }, 500);
  }
});
