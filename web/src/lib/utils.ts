import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names and lets later Tailwind classes win over earlier ones.
 *  CodeXr / shadcn-style components import this as `cn` from '@/lib/utils'. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
