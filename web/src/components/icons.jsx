// One line-icon set: 18px, 1.5 stroke, colour from the text role it sits in.
const S = ({ children, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{children}</svg>
);
export const IconHome = () => <S><rect x="3.5" y="3.5" width="7" height="8" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="14.5" width="7" height="6" rx="1.5" /></S>;
export const IconProducts = () => <S><path d="M8.5 3.5 4 6.5v4h3v10h10v-10h3v-4l-4.5-3c0 1.7-1.6 3-3.5 3s-3.5-1.3-3.5-3z" /></S>;
export const IconStock = () => <S><path d="M3.5 9 12 4.5 20.5 9v11.5h-17z" /><path d="M7.5 20.5v-7h9v7M7.5 17h9" /></S>;
export const IconSales = () => <S><path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z" /><path d="M9 8.5h6M9 12.5h6" /></S>;
export const IconInsights = () => <S><path d="M4.5 20V11M10 20V5M15.5 20v-6M21 20.5H3" /></S>;
export const IconSettings = () => <S><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.8a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1.1z" /></S>;
export const IconMap = () => <S><path d="M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5-5.5 2.5z" /><path d="M9 4v13.5M15 6.5V20" /></S>;
export const IconTruck = () => <S><path d="M2.5 6.5h11v10h-11zM13.5 10h4l3 3.5v3h-7z" /><circle cx="6.5" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></S>;
export const IconAccount = () => <S><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c1.4-3.7 4.2-5.5 7.5-5.5s6.1 1.8 7.5 5.5" /></S>;
export const IconBell = () => <S><path d="M6 9a6 6 0 1 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 15.5 6 9M10.3 20.5a1.9 1.9 0 0 0 3.4 0" /></S>;
export const IconSearch = () => <S><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4-4" /></S>;
export const IconLogout = () => <S><path d="M14.5 4.5h4.5v15h-4.5M10 8l-4 4 4 4M6 12h10" /></S>;
export const IconX = () => <S><path d="M6 6l12 12M18 6 6 18" /></S>;
export const IconPlus = () => <S><path d="M12 5v14M5 12h14" /></S>;
export const IconMinus = () => <S><path d="M5 12h14" /></S>;
export const IconLeft = () => <S><path d="m14.5 6-6 6 6 6" /></S>;
export const IconRight = () => <S><path d="m9.5 6 6 6-6 6" /></S>;
export const IconArrow = () => <S><path d="M5 12h14M13 6l6 6-6 6" /></S>;
export const IconSun = () => <S><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></S>;
export const IconMoon = () => <S><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></S>;
export const IconPrint = () => <S><path d="M7 8.5v-5h10v5M7 17H4.5v-8.5h15V17H17" /><rect x="7" y="14" width="10" height="6.5" rx="1" /></S>;

/** Flat mark: three folded garments on a shelf, in one solid colour. */
export const Logo = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
    <rect x="5" y="18" width="18" height="5" rx="1.5" />
    <rect x="3" y="11.5" width="18" height="5" rx="1.5" opacity=".72" />
    <rect x="6" y="5" width="18" height="5" rx="1.5" opacity=".46" />
  </svg>
);
