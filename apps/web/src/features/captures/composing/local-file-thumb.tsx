import { useEffect, useMemo } from 'react';

/** 本地图片文件缩略图，自动回收 ObjectURL。 */
export function LocalFileThumb({ file }: { file: File }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt={file.name} className="size-full object-cover" />;
}
