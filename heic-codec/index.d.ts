export function isHeic(file: File): Promise<boolean>;
export function heicTo(args: {
  blob: Blob;
  type: "bitmap";
  options?: ImageBitmapOptions;
  quality?: never;
  signal?: AbortSignal;
}): Promise<ImageBitmap>;
export function heicTo<M extends `image/${string}`>(args: {
  blob: Blob;
  type: M;
  quality?: number;
  options?: never;
  signal?: AbortSignal;
}): Promise<Blob>;
