const S = ({ children, size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{children}</svg>
);
export const IconHome = () => <S><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></S>;
export const IconProducts = () => <S><path d="M8 3 4 6v4h3v11h10V10h3V6l-4-3c0 2-2 3-4 3S8 5 8 3z" /></S>;
export const IconStock = () => <S><path d="M3 9 12 4l9 5v11H3z" /><path d="M7 20v-7h10v7M7 16h10" /></S>;
export const IconSales = () => <S><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></S>;
export const IconInsights = () => <S><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></S>;
export const IconSettings = () => <S><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.8a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1.1z" /></S>;
export const IconAccount = () => <S><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></S>;
export const IconBell = () => <S size={20}><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" /></S>;
export const IconSearch = () => <S size={18}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></S>;
export const IconLogout = () => <S size={20}><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></S>;
export const Logo = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M20.4 7.2 12 3 3.6 7.2v9.6L12 21l8.4-4.2z" /><path d="M3.6 7.2 12 11.4l8.4-4.2M12 11.4V21" /></svg>
);
