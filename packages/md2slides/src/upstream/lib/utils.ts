// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow override: the same helper TaskFlow uses, instead of the third-party `cn` package.
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joins class names and lets later Tailwind classes override earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
