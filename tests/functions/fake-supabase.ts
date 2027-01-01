// Supabase giả cho kiểm thử hàm máy chủ. Mỗi kiểm thử tự đặt cách trả lời.
export const fake: any = {};
export const createClient = () => ({
  rpc: async (n: string, a: any) => fake.rpc(n, a),
  from: () => ({ select: () => ({ in: async (_c: string, p: string[]) => fake.used(p) }) }),
  auth: { admin: { createUser: async (a: any) => fake.create(a), updateUserById: async (i: string, a: any) => fake.update(i, a) } },
  storage: { from: () => ({ upload: (p: string, b: Uint8Array) => fake.upload(p, b), remove: async (p: string[]) => fake.remove(p), createSignedUrls: async (p: string[], s: number) => fake.sign(p, s) }) },
});
