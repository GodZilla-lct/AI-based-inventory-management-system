# Styling: Tailwind and CSS together

The web app uses two styling tools side by side. Neither replaces the other.

## Keep in `src/styles.css`
- The day/night colour tokens (`--bg`, `--ink`, `--accent`, ...) and the `data-theme` switch.
- Base type, links, focus rings.
- Keyframe animations and anything with `@keyframes`, `@media print` or reduced motion.
- The 3D dispatch truck, the Network map SVG, the shelf and receipt scenes.
- Every existing page and its classes (`.card`, `.btn`, `.kpi`, `.form-grid`, ...).

## Use Tailwind (`src/tailwind.css`) for
- Layout and spacing in new screens: `flex`, `grid`, `gap-4`, `p-5`, responsive `sm:` / `lg:`.
- CodeXr UI components (React + Tailwind + TypeScript). Paste them as `.tsx` files, for example
  into `src/components/codexr/`. They can import `cn` from `@/lib/utils`.
- Replacing inline `style={{ display: 'flex', gap: 12 }}` when you touch that code anyway.

## The app's colours as Tailwind classes
They follow day/night on their own: `bg-bg`, `bg-card`, `bg-raised`, `bg-sunk`, `text-ink`,
`text-ink-2`, `text-muted`, `border-line`, `border-line-2`, `bg-fill`, `text-on-fill`,
`bg-accent`, `text-accent-ink`, `bg-accent-soft`, `text-indigo`, `text-pos` / `bg-pos-bg`,
`text-neg` / `bg-neg-bg`, `text-warn` / `bg-warn-bg`, `text-info` / `bg-info-bg`.
Also `rounded-card`, `rounded-panel`, `rounded-ctl`, `rounded-tag`, `shadow-card`,
`shadow-float`, `font-sans`, `font-mono`, `ease-app`.

`dark:` classes switch with the app's Night mood (not the operating system setting).

## Rules that keep the current look safe
- Tailwind's global reset (preflight) is off, so existing pages are not restyled.
  A CodeXr component that looks slightly off (for example an image with a gap under it)
  may need one extra class such as `block`.
- `styles.css` always wins over a Tailwind class when both set the same property.
  If a utility "does nothing", an existing class on the same element is probably overriding it.
- Do not create a `src/components/ui/` folder: `src/components/ui.jsx` already exists.

## After pulling these changes
Run `npm install` in `web` once, then `npm run dev` as usual. `npm run typecheck` checks `.tsx` files.
