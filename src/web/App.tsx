import { lazy } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from '@web/components/Layout';
import { AuthPage } from '@web/pages/AuthPage';
import { CartCheckoutPage } from '@web/pages/CartCheckoutPage';
import { CreateListingPage } from '@web/pages/CreateListingPage';
import { HomePage } from '@web/pages/HomePage';
import { ListingDetailPage } from '@web/pages/ListingDetailPage';
import { MyListingsPage } from '@web/pages/MyListingsPage';
import { SellerStatementPage } from '@web/pages/SellerStatementPage';

const DonationsPage = lazy(() =>
  import('@web/pages/DonationsPage').then((m) => ({ default: m.DonationsPage })),
);

const NotificationsPage = lazy(() =>
  import('@web/pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);

const ReportsPage = lazy(() =>
  import('@web/pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);

const ReviewsPage = lazy(() =>
  import('@web/pages/ReviewsPage').then((m) => ({ default: m.ReviewsPage })),
);

const DisputesPage = lazy(() =>
  import('@web/pages/DisputesPage').then((m) => ({ default: m.DisputesPage })),
);

const AdminModerationPage = lazy(() =>
  import('@web/pages/AdminModerationPage').then((m) => ({ default: m.AdminModerationPage })),
);

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/items/:id" element={<ListingDetailPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/sell" element={<CreateListingPage />} />
        <Route path="/my-listings" element={<MyListingsPage />} />
        <Route path="/donations" element={<DonationsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/disputes" element={<DisputesPage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="/cart" element={<CartCheckoutPage />} />
        <Route path="/statement" element={<SellerStatementPage />} />
        <Route path="/admin" element={<AdminModerationPage />} />
      </Route>
    </Routes>
  );
}

const defaultQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={defaultQueryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
