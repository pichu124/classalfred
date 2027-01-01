import '@fontsource-variable/lexend/index.css';
import '@fontsource/playwrite-vn/400.css';
import './styles.css';
import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { ParentPage } from './parent/ParentPage';

const Admin = lazy(() => import('./admin/Admin'));
const Setup = lazy(() => import('./admin/Setup'));

function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const f = () => setHash(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const [route, value = ''] = hash.slice(1).split('=');
  if (route === 'xem' && value) return <ParentPage key={value} token={value} />;
  const wait = <main class="message"><p>Đang mở…</p></main>;
  if (route === 'quan-ly') return <Suspense fallback={wait}><Admin /></Suspense>;
  if (route === 'thiet-lap' && value) return <Suspense fallback={wait}><Setup code={value} /></Suspense>;
  return <main class="message"><h1>Đóng góp hoạt động</h1><p>Phụ huynh mở trang này bằng link trong nhóm lớp.</p><p><a href="#quan-ly">Người phụ trách đăng nhập</a></p></main>;
}
// Trang mở từ trước khi có bản mới thì tệp cũ không còn: tải lại một lần.
addEventListener('vite:preloadError', () => {
  if (Date.now() - Number(sessionStorage.getItem('reloaded') ?? 0) < 60_000) return;
  sessionStorage.setItem('reloaded', String(Date.now()));
  location.reload();
});
render(<App />, document.getElementById('app')!);
