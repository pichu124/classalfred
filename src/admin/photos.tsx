import { useEffect, useState } from 'preact/hooks';
import { Later, PhotoPicker, Photos } from '../ui';
import { signPhotos, type Photo } from './data';

function useSigned(paths: string[]) {
  const [urls, setUrls] = useState<(string | null)[]>([]);
  useEffect(() => { signPhotos(paths).then(setUrls, () => setUrls([])); }, [paths.join()]);
  return urls;
}
const Signed = ({ photos, title }: { photos: Photo[]; title: string }) => <Photos urls={useSigned(photos.map((p) => p.path)).filter((u) => u !== null)} title={title} />;
export const SignedPhotos = ({ now, ...p }: { photos: Photo[]; title: string; now: boolean }) => <Later count={p.photos.length} now={now}><Signed {...p} /></Later>;

/** Ảnh đã có (bỏ được) và ảnh thêm mới. */
export function PhotoEdit({ label, photos, drop, setDrop, files, setFiles }: {
  label: string; photos: Photo[]; drop: string[]; setDrop: (ids: string[]) => void; files: File[]; setFiles: (f: File[]) => void;
}) {
  const urls = useSigned(photos.map((p) => p.path));
  return <>
    {photos.length > 0 && <div class="photos">{photos.map((p, i) => !drop.includes(p.id) && <button type="button" class="photo" key={p.id} aria-label={`Bỏ ảnh đã có ${i + 1}`} onClick={() => setDrop([...drop, p.id])}>{urls[i] ? <img src={urls[i]} alt="" /> : <b class="bad">{urls.length ? 'Mất tệp ảnh' : 'Đang mở…'}</b>}<i>Bỏ</i></button>)}</div>}
    <PhotoPicker label={label} files={files} onChange={setFiles} max={Math.max(0, 10 - photos.length + drop.length)} />
  </>;
}
