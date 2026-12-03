import { clsx } from "clsx";

/**
 * A button's look, the same for a <button> and for a link that acts as one
 * ("Ajouter un bien", "Modifier", a section's main action): a pill, 46px on a
 * laptop and at least 44px on a phone (the touch target, not the label, sets
 * the height), the house easing on press.
 */
export function buttonClass(variant: "primary" | "secondary" | "ghost" | "danger" = "primary", size: "sm" | "md" = "md", className?: string): string {
  return clsx(
    "ui-button inline-flex items-center justify-center gap-2 rounded-full font-semibold transition duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50 disabled:pointer-events-none motion-reduce:active:scale-100",
    // On a phone every button is at least 40px tall (44 for the main size): the touch target, not the label, sets the height.
    size === "sm" ? "px-3 py-1.5 text-sm max-sm:min-h-10" : "px-4 py-2.5 text-sm max-sm:min-h-11",
    variant === "primary" && "bg-brand-600 text-white hover:bg-brand-700",
    variant === "secondary" && "bg-white text-ink border border-sand-200 hover:border-brand-300 hover:text-brand-700 shadow-sm",
    variant === "ghost" && "text-ink-soft hover:bg-sand-100 hover:text-ink",
    variant === "danger" && "bg-accent-600 text-white hover:bg-accent-700",
    className,
  );
}
