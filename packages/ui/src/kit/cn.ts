import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// kb- 颜色、圆角与阴影是自定义名，需要告诉 tailwind-merge 它们与默认工具类同组。
const merge = extendTailwindMerge({
  extend: {
    theme: {
      color: [{ kb: [(value: string) => value.length > 0] }],
      radius: [{ kb: [(value: string) => value.length > 0] }],
      shadow: [{ kb: [(value: string) => value.length > 0] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
