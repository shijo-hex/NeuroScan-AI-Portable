// Adapted from shadcn/ui new-york-v4 Switch (MIT), using the individual Radix package.
import * as Primitive from '@radix-ui/react-switch'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
export function Switch({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      data-slot="switch"
      className={twMerge(
        clsx(
          'inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-slate-500 p-1 transition-colors data-[state=checked]:bg-teal-600',
          className,
        ),
      )}
      {...props}
    >
      <Primitive.Thumb className="block size-4 rounded-full bg-white transition-transform data-[state=checked]:translate-x-5" />
    </Primitive.Root>
  )
}
