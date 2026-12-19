import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, Layers, PlusCircle, Search, Shield, ShoppingBag, UserCheck, Wallet } from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { fetchMe } from '@web/lib/api';

export function Layout() {
  const { data } = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
    staleTime: 30_000,
  });

  const user = data?.user ?? null;
  const isStaff = user?.role === 'staff' || user?.role === 'admin';

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-[#eaf3ee] text-[#295b42] border border-[#295b42]/25'
        : 'text-[#4c5750] hover:bg-[#f2ede3] hover:text-[#1b211d]'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#faf8f4] text-[#1b211d]">
      <a tabIndex={0} href="#page-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:right-2 focus:z-50 focus:bg-white focus:p-3">
        انتقل إلى محتوى الصفحة
      </a>
      <header className="sticky top-0 z-30 border-b border-[#e4dfd4] bg-[#ffffff]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:gap-4 sm:px-4 sm:py-3">
          <Link to="/" className="flex items-center gap-2.5 text-[#1b211d] no-underline">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#295b42] text-white font-bold text-base">
              ج
            </span>
            <div className="flex flex-col">
              <span className="text-base font-bold leading-tight text-[#1b211d]">سوق جنين للملابس</span>
              <span className="hidden lg:block text-xs text-[#4c5750]">إعادة بيع، عروض المحلات، وتبرعات بخصوصية</span>
            </div>
          </Link>

          <nav aria-label="التنقل الرئيسي" className="hidden lg:flex items-center gap-1.5">
            <NavLink to="/" end className={navLinkClass}>
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>تصفح القطع</span>
            </NavLink>
            <NavLink to="/sell" className={navLinkClass}>
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>أضف قطعة</span>
            </NavLink>
            <NavLink to="/my-listings" className={navLinkClass}>
              <Layers className="h-4 w-4" aria-hidden="true" />
              <span>إعلاناتي</span>
            </NavLink>
            <NavLink to="/cart" className={navLinkClass}>
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>السلة والطلبات</span>
            </NavLink>
            <NavLink to="/statement" className={navLinkClass}>
              <Wallet className="h-4 w-4" aria-hidden="true" />
              <span>كشف الحساب</span>
            </NavLink>
            {isStaff && (
              <NavLink to="/admin" className={navLinkClass}>
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                <span>المراجعة</span>
              </NavLink>
            )}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to="/auth"
              className="inline-flex min-h-11 max-lg:max-w-[36vw] items-center gap-1.5 rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-3 py-2 text-sm font-medium text-[#1b211d] hover:bg-[#f2ede3]"
            >
              {user ? (
                <>
                  <UserCheck className="h-4 w-4 text-[#295b42]" aria-hidden="true" />
                  <span className="truncate">{user.aliasName}</span>
                </>
              ) : (
                <>
                  <Shield className="h-4 w-4 text-[#4c5750]" aria-hidden="true" />
                  <span>دخول وتوثيق الهاتف</span>
                </>
              )}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-6 max-lg:pt-2 pb-24 lg:pb-8">
        {user && (
          <nav aria-label="خدمات الحساب" className="mb-3 grid grid-cols-3 gap-1 sm:flex sm:flex-wrap max-sm:[&>a]:justify-center max-sm:[&>a]:text-center max-sm:[&>a]:px-1 max-sm:[&>a]:py-0 max-sm:[&>a]:text-xs">
            <NavLink to="/notifications" className={navLinkClass}>التنبيهات والمفضلة</NavLink>
            <NavLink to="/donations" className={navLinkClass}>تبرعاتي</NavLink>
            <NavLink to="/statement" className={state => 'lg:hidden ' + navLinkClass(state)}>كشف الحساب</NavLink>
            {isStaff && <NavLink to="/reports" className={navLinkClass}>تقارير التشغيل</NavLink>}
            <NavLink to="/disputes" className={navLinkClass}>الإرجاع والشكاوى</NavLink>
            <NavLink to="/reviews" className={navLinkClass}>تقييمات الطلبات</NavLink>
          </nav>
        )}
        <div id="page-content" tabIndex={-1} className="scroll-mt-24">
          <Suspense fallback={<p role="status">جارٍ التحميل…</p>}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      <footer className="border-t border-[#e4dfd4] bg-[#ffffff] py-5 max-lg:pb-24 text-xs text-[#4c5750]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0">
            محافظة جنين — البيع القياسي ٥٪، عروض المحلات بخصم ١٥٪ فأكثر، والتبرعات مجانية بدون عمولة وبخصوصية تامة.
          </p>
          <p className="m-0">يتم مسح بيانات الموقع (GPS / EXIF) تلقائياً من جميع الصور المرفوعة.</p>
        </div>
      </footer>

      <nav
        aria-label="التنقل السفلي"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-stretch border-t border-[#e4dfd4] bg-[#ffffff] py-1 lg:hidden"
      >
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 px-0.5 py-1 text-[11px] font-medium ${
              isActive ? 'text-[#295b42]' : 'text-[#4c5750]'
            }`
          }
        >
          <Search className="h-5 w-5" aria-hidden="true" />
          <span>تصفح</span>
        </NavLink>
        <NavLink
          to="/sell"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 px-0.5 py-1 text-[11px] font-medium ${
              isActive ? 'text-[#295b42]' : 'text-[#4c5750]'
            }`
          }
        >
          <PlusCircle className="h-5 w-5" aria-hidden="true" />
          <span>أضف قطعة</span>
        </NavLink>
        <NavLink
          to="/my-listings"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 px-0.5 py-1 text-[11px] font-medium ${
              isActive ? 'text-[#295b42]' : 'text-[#4c5750]'
            }`
          }
        >
          <Layers className="h-5 w-5" aria-hidden="true" />
          <span>إعلاناتي</span>
        </NavLink>
        <NavLink
          to="/cart"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 px-0.5 py-1 text-[11px] font-medium ${
              isActive ? 'text-[#295b42]' : 'text-[#4c5750]'
            }`
          }
        >
          <ShoppingBag className="h-5 w-5" aria-hidden="true" />
          <span>السلة</span>
        </NavLink>
        {isStaff ? (
          <NavLink
            to="/admin"
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 px-0.5 py-1 text-[11px] font-medium ${
                isActive ? 'text-[#295b42]' : 'text-[#4c5750]'
              }`
            }
          >
            <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            <span>المراجعة</span>
          </NavLink>
        ) : (
          <NavLink
            to="/auth"
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 px-0.5 py-1 text-[11px] font-medium ${
                isActive ? 'text-[#295b42]' : 'text-[#4c5750]'
              }`
            }
          >
            <UserCheck className="h-5 w-5" aria-hidden="true" />
            <span>حسابي</span>
          </NavLink>
        )}
      </nav>
    </div>
  );
}
