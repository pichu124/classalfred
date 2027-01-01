// Đặt email và mật khẩu cho chủ quỹ bằng mã dùng một lần. Cũng dùng để đặt lại mật khẩu.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Không hỗ trợ" }, 405);
  try {
    const { code, email, password } = await req.json();
    if (typeof code !== "string" || typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email)) return json({ error: "Email không hợp lệ" }, 400);
    if (typeof password !== "string" || password.length < 10) return json({ error: "Mật khẩu cần ít nhất 10 ký tự" }, 400);

    const { data: owner, error } = await db.rpc("check_setup", { p_code: code });
    if (error?.code === "28000") return json({ error: error.message }, 403);
    if (error) throw error;

    const found = owner ? null : await db.rpc("user_by_email", { p_email: email });
    if (found?.error) throw found.error;
    const existing = owner ?? found?.data;

    const attrs = { email, password, email_confirm: true };
    const res = existing ? await db.auth.admin.updateUserById(existing, attrs) : await db.auth.admin.createUser(attrs);
    if (res.error || !res.data.user) return json({ error: `Không đặt được tài khoản: ${res.error?.message ?? ""}` }, 400);

    const done = await db.rpc("complete_setup", { p_code: code, p_user: res.data.user.id });
    if (done.error?.code === "28000") return json({ error: done.error.message }, 403);
    if (done.error) throw done.error;
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Hệ thống đang lỗi, thử lại sau ít phút" }, 500);
  }
});
