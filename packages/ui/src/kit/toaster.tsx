import { CircleCheck, Info, LoaderCircle, OctagonX, TriangleAlert } from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { cn } from './cn';

export { toast } from 'sonner';

export function Toaster({ className, toastOptions, icons, ...props }: ToasterProps) {
  return (
    <Sonner
      position="bottom-center"
      containerAriaLabel="通知"
      className={cn('kb-toaster font-kb-ui', className)}
      icons={{
        success: <CircleCheck className="size-4" aria-hidden="true" />,
        info: <Info className="size-4" aria-hidden="true" />,
        warning: <TriangleAlert className="size-4" aria-hidden="true" />,
        error: <OctagonX className="size-4" aria-hidden="true" />,
        loading: <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />,
        ...icons,
      }}
      toastOptions={{
        ...toastOptions,
        unstyled: true,
        closeButtonAriaLabel: '关闭通知',
        classNames: {
          ...toastOptions?.classNames,
          toast: cn(
            'flex w-fit max-w-full items-center gap-2 rounded-full border border-kb-line bg-kb-fg px-3.5 py-2 text-[13px] text-kb-surface shadow-kb-overlay data-[x-position=center]:left-1/2 data-[x-position=center]:-translate-x-1/2',
            toastOptions?.classNames?.toast,
          ),
          content: cn('min-w-0 break-words', toastOptions?.classNames?.content),
          description: cn('text-[12px] opacity-80', toastOptions?.classNames?.description),
          actionButton: cn(
            'shrink-0 cursor-pointer border-0 bg-transparent p-0 text-inherit underline pointer-coarse:min-h-11 pointer-coarse:min-w-11',
            toastOptions?.classNames?.actionButton,
          ),
          cancelButton: cn(
            'shrink-0 cursor-pointer border-0 bg-transparent p-0 text-inherit underline pointer-coarse:min-h-11 pointer-coarse:min-w-11',
            toastOptions?.classNames?.cancelButton,
          ),
        },
      }}
      {...props}
    />
  );
}
