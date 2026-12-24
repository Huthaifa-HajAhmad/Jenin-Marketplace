import { Component, Suspense, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SearchX } from 'lucide-react';
import { Direction } from 'radix-ui';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Layout } from '@web/components/Layout';
import { buttonClass, EmptyState } from '@web/components/ui';
import { isRetryableError } from '@web/lib/http';
import { lazyRoute } from '@web/lib/lazy-route';
import { HomePage } from '@web/pages/HomePage';
// Not lazy: a card's photo grows into this page, which only works when the page is ready at once.
import { ListingDetailPage } from '@web/pages/ListingDetailPage';

const AuthPage = lazyRoute('auth', () =>
  import('@web/pages/AuthPage').then((m) => ({ default: m.AuthPage })),
);

const CartCheckoutPage = lazyRoute('cart', () =>
  import('@web/pages/CartCheckoutPage').then((m) => ({ default: m.CartCheckoutPage })),
);

const CreateListingPage = lazyRoute('sell', () =>
  import('@web/pages/CreateListingPage').then((m) => ({ default: m.CreateListingPage })),
);

const FavoritesPage = lazyRoute('favorites', () =>
  import('@web/pages/FavoritesPage').then((m) => ({ default: m.FavoritesPage })),
);

const MyListingsPage = lazyRoute('my-listings', () =>
  import('@web/pages/MyListingsPage').then((m) => ({ default: m.MyListingsPage })),
);

const SellerStatementPage = lazyRoute('statement', () =>
  import('@web/pages/SellerStatementPage').then((m) => ({ default: m.SellerStatementPage })),
);

const DonationsPage = lazyRoute('donations', () =>
  import('@web/pages/DonationsPage').then((m) => ({ default: m.DonationsPage })),
);

const NotificationsPage = lazyRoute('notifications', () =>
  import('@web/pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);

const ReportsPage = lazyRoute('reports', () =>
  import('@web/pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);

const ReviewsPage = lazyRoute('reviews', () =>
  import('@web/pages/ReviewsPage').then((m) => ({ default: m.ReviewsPage })),
);

const DisputesPage = lazyRoute('disputes', () =>
  import('@web/pages/DisputesPage').then((m) => ({ default: m.DisputesPage })),
);

const AdminModerationPage = lazyRoute('admin', () =>
  import('@web/pages/AdminModerationPage').then((m) => ({ default: m.AdminModerationPage })),
);

const MessagesPage = lazyRoute('messages', () =>
  import('@web/pages/MessagesPage').then((m) => ({ default: m.MessagesPage })),
);

const HelpPage = lazyRoute('help', () =>
  import('@web/pages/HelpPage').then((m) => ({ default: m.HelpPage })),
);

const TermsPage = lazyRoute('terms', () =>
  import('@web/pages/TermsPage').then((m) => ({ default: m.TermsPage })),
);

const PrivacyPage = lazyRoute('privacy', () =>
  import('@web/pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })),
);

function NotFoundPage() {
  return (
    <EmptyState
      icon={SearchX}
      title="الصفحة غير موجودة"
      action={
        <Link to="/" className={buttonClass({ fullWidthOnMobile: true })}>
          العودة إلى التصفح
        </Link>
      }
    />
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/items/:id" element={<ListingDetailPage />} />
        <Route
          path="/auth"
          element={
            <Suspense fallback={<p role="status">جارٍ التحميل…</p>}>
              <AuthPage />
            </Suspense>
          }
        />
        <Route path="/sell" element={<CreateListingPage />} />
        <Route path="/my-listings" element={<MyListingsPage />} />
        <Route path="/favorites" element={<FavoritesPage />} />
        <Route path="/donations" element={<DonationsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/disputes" element={<DisputesPage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="/cart" element={<CartCheckoutPage />} />
        <Route path="/statement" element={<SellerStatementPage />} />
        <Route path="/admin" element={<AdminModerationPage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export const defaultQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Retry only a lost connection or a server that is still starting (502/503/504), never a 4xx answer.
      retry: (failureCount, error) => failureCount < 2 && isRetryableError(error),
      retryDelay: (attempt) => 1_200 + attempt * 300,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: false,
    },
  },
});

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
          <h1 className="text-title font-bold text-ink">حدث خطأ غير متوقع</h1>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={buttonClass({ variant: 'primary' })}
          >
            إعادة تحميل الصفحة
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      {/* Menus and panels from shadcn/ui (Radix) read the reading direction from here. */}
      <Direction.Provider dir="rtl">
        <QueryClientProvider client={defaultQueryClient}>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </QueryClientProvider>
      </Direction.Provider>
    </AppErrorBoundary>
  );
}
