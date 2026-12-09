import { signal } from "nsh";

/**
 * Toast messages. The list lives here so stores can report without the UI;
 * the Phase 4 toaster component renders `toasts()` (StepUnder kept both in
 * `components/toaster.tsx`).
 */
export type ToastVariant = "default" | "success" | "error";

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  variant: ToastVariant;
}

const items = signal<ToastItem[]>([]);
let counter = 0;

/** The toasts showing now (at most four). */
export const toasts = () => items();

export function dismissToast(id: number) {
  items.update((list) => list.filter((item) => item.id !== id));
}

export function toast(title: string, description?: string, variant: ToastVariant = "default") {
  const id = (counter += 1);
  items.update((list) => [...list.slice(-3), { id, title, description, variant }]);
  setTimeout(() => dismissToast(id), 4200);
  return id;
}
