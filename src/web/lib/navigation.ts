import {
  Bell,
  CircleHelp,
  ClipboardCheck,
  Heart,
  HeartHandshake,
  Layers,
  LineChart,
  MessageCircle,
  Package,
  PlusCircle,
  Scale,
  Search,
  Star,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';

/** Which live counter (from GET /api/nav-counts) a navigation item shows. */
export type NavCountKey = 'cart' | 'orders' | 'notifications' | 'messages' | 'disputes' | 'admin' | 'account';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Match only this exact path (used for "/"). */
  end?: boolean;
  count?: NavCountKey;
  staffOnly?: boolean;
}

export const APP_NAME_AR = 'سوق جنين للملابس';
/** The short name in the header and under the installed app icon (manifest short_name). */
export const APP_SHORT_NAME_AR = 'سوق جنين';

/** Desktop header links (shown from 1024px up). */
export const HEADER_NAV: readonly NavItem[] = [
  { to: '/', label: 'تصفح', icon: Search, end: true },
  { to: '/orders', label: 'طلباتي', icon: Package, count: 'orders' },
  { to: '/sell', label: 'أضف قطعة', icon: PlusCircle },
  { to: '/my-listings', label: 'إعلاناتي', icon: Layers },
  { to: '/messages', label: 'الرسائل', icon: MessageCircle, count: 'messages' },
  { to: '/admin', label: 'لوحة الإدارة', icon: ClipboardCheck, count: 'admin', staffOnly: true },
];

/** Bottom dock below 1024px: always the same five items for every role. */
export const DOCK_NAV: readonly NavItem[] = [
  { to: '/', label: 'تصفح', icon: Search, end: true },
  { to: '/orders', label: 'طلباتي', icon: Package, count: 'orders' },
  { to: '/sell', label: 'أضف', icon: PlusCircle },
  { to: '/messages', label: 'الرسائل', icon: MessageCircle, count: 'messages' },
  { to: '/auth', label: 'حسابي', icon: UserRound, count: 'account' },
];

/**
 * Account services, shown as a scrolling rail on phones and a sidebar on desktop.
 * "كشف الحساب" and "التبرعات" come first so they are visible without scrolling at 320px.
 */
export const ACCOUNT_NAV: readonly NavItem[] = [
  { to: '/statement', label: 'كشف الحساب', icon: Wallet },
  { to: '/donations', label: 'التبرعات', icon: HeartHandshake },
  { to: '/favorites', label: 'المفضلة', icon: Heart },
  { to: '/notifications', label: 'الإشعارات', icon: Bell, count: 'notifications' },
  { to: '/messages', label: 'الرسائل', icon: MessageCircle, count: 'messages' },
  { to: '/disputes', label: 'الإرجاع والشكاوى', icon: Scale, count: 'disputes' },
  { to: '/reviews', label: 'التقييمات', icon: Star },
  { to: '/help', label: 'المساعدة', icon: CircleHelp },
  { to: '/reports', label: 'تقارير التشغيل', icon: LineChart, staffOnly: true },
  { to: '/admin', label: 'لوحة الإدارة', icon: ClipboardCheck, count: 'admin', staffOnly: true },
];

/** Routes that belong to the account area: they show the rail/sidebar and light up "حسابي". */
export const ACCOUNT_ROUTES: readonly string[] = ['/auth', ...ACCOUNT_NAV.map((item) => item.to)];

/** Pages anyone may read, even before finishing sign-up. */
export const PUBLIC_INFO_ROUTES: readonly string[] = ['/help', '/terms', '/privacy'];

export function isAccountRoute(pathname: string): boolean {
  return ACCOUNT_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.to === '/auth') return isAccountRoute(pathname);
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

/** Browser tab titles per route; they match the navigation labels. */
const ROUTE_TITLES: Record<string, string> = {
  '/': 'تصفّح الملابس',
  '/sell': 'أضف قطعة',
  '/my-listings': 'إعلاناتي',
  '/cart': 'سلة المشتريات',
  '/orders': 'طلباتي',
  '/auth': 'حسابي',
  '/messages': 'الرسائل',
  '/statement': 'كشف الحساب',
  '/donations': 'التبرعات',
  '/favorites': 'المفضلة',
  '/notifications': 'الإشعارات',
  '/disputes': 'الإرجاع والشكاوى',
  '/reviews': 'التقييمات',
  '/help': 'المساعدة',
  '/terms': 'شروط الاستخدام',
  '/privacy': 'سياسة الخصوصية',
  '/reports': 'تقارير التشغيل',
  '/admin': 'لوحة الإدارة',
};

export function routeTitle(pathname: string): string {
  if (pathname.startsWith('/items/')) return 'تفاصيل القطعة';
  return ROUTE_TITLES[pathname] ?? 'الصفحة غير موجودة';
}

/**
 * Value of a counter for an item; "account" sums what waits in the account area.
 * Every new message is also a notification, so messages are not added a second time.
 */
export function navCount(key: NavCountKey | undefined, counts: NavCountsDto | undefined, isStaff: boolean): number {
  if (!key || !counts) return 0;
  if (key === 'disputes') return counts.disputes ?? 0;
  if (key === 'account') return counts.notifications + (isStaff ? counts.admin + (counts.disputes ?? 0) : 0);
  return counts[key];
}
