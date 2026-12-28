import { useState } from 'preact/hooks';
import { callFunction } from '../lib/parentApi';
import { ErrorText, Field, useAction } from '../ui';
import { sb } from './data';

export default function Setup({ code }: { code: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  return <main class="message"><h1>Đặt tài khoản người phụ trách</h1>
    <p>Link này chỉ dùng được một lần. Đặt mật khẩu riêng, không dùng lại mật khẩu ngân hàng hay Gmail.</p>
    <form onSubmit={(e) => { e.preventDefault(); run(async () => {
      await callFunction('owner-setup', { code, email, password });
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      location.hash = '#quan-ly';
    }); }}>
      <Field label="Email"><input type="email" autocomplete="username" required value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></Field>
      <Field label="Mật khẩu" hint="Ít nhất 10 ký tự"><input type="password" autocomplete="new-password" minLength={10} required value={password} onInput={(e) => setPassword(e.currentTarget.value)} /></Field>
      <ErrorText text={error} />
      <div class="actions"><button class="primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu và đăng nhập'}</button></div>
    </form>
  </main>;
}
