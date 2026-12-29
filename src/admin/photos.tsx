import { useEffect, useState } from 'preact/hooks';
import { PhotoPicker, Photos } from '../ui';
import { signPhotos, type Photo } from './data';

function useSigned(paths: string[]) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => { signPhotos(paths).then(setUrls, () => setUrls([])); }, [paths.join()]);
  return urls;
}
export const SignedPhotos = ({ photos, title }: { photos: Photo[]; title: string }) => <Photos urls={useSigned(photos.map((p) => p.path))} title={title} />;

/** Ảnh đã có (bỏ được) và ảnh thêm mới. */
export function PhotoEdit({ label, photos, drop, setDrop, files, setFiles }: {
  label: string; photos: Photo[]; drop: string[]; setDrop: (ids: string[]) => void; files: File[]; setFiles: (f: File[]) => void;
}) {
  const urls = useSigned(photos.map((p) => p.path));
  return <>
    {photos.length > 0 && urls.length === photos.length && <div class="photos">{photos.map((p, i) => !drop.includes(p.id) && <button type="button" class="photo" key={p.id} aria-label={`Bỏ ảnh đã có ${i + 1}`} onClick={() => setDrop([...drop, p.id])}><img src={urls[i]} alt="" /><i>Bỏ</i></button>)}</div>}
    <PhotoPicker label={label} files={files} onChange={setFiles} max={Math.max(0, 10 - photos.length + drop.length)} />
  </>;
}
