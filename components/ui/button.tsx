import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants=cva('inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 disabled:pointer-events-none disabled:opacity-50',{
  variants:{
    variant:{default:'bg-white text-slate-950 hover:bg-slate-200',gradient:'gradient-button text-white',outline:'border border-white/10 bg-transparent text-slate-200 hover:bg-white/[.05]',secondary:'bg-white/[.07] text-slate-200 hover:bg-white/[.11]',ghost:'text-slate-300 hover:bg-white/[.06]',destructive:'bg-rose-500 text-white hover:bg-rose-400'},
    size:{default:'h-10 px-4',sm:'h-9 px-3',lg:'h-11 px-5',icon:'h-9 w-9'}
  },defaultVariants:{variant:'default',size:'default'}
});
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>,VariantProps<typeof buttonVariants>{asChild?:boolean}
export function Button({className,variant,size,asChild=false,...props}:ButtonProps){const Component=asChild?Slot:'button';return <Component className={cn(buttonVariants({variant,size}),className)} {...props}/>;}
