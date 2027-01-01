// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { pickSelectOption } from './select-helper';

const USER = {
  id: 'usr_layan', aliasName: 'ليان', area: 'قباطية', role: 'user', phoneMasked: '+9705***321',
  phoneVerified: true, isAdultConfirmed: true, isApprovedMerchant: false,
  merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
};

const posted: Array<Record<string, unknown>> = [];

function stubServer(user = USER) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user });
    if (url.startsWith('/api/uploads/garment-photo')) {
      return Response.json({ photoId: 'pho_1', displayUrl: '/uploads/a.webp', thumbUrl: '/uploads/a-t.webp', width: 100, height: 100 });
    }
    if (url === '/api/seller/listings' && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return Response.json({ listing: { id: 'lst_new' }, moderationStatus: 'pending_review' }, { status: 201 });
    }
    return Response.json({ items: [], total: 0 });
  }));
}

function open(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
}

const type = (label: string | RegExp, value: string) => {
  const el = screen.getByLabelText(label);
  if (el.getAttribute('role') === 'combobox') pickSelectOption(el, value);
  else fireEvent.change(el, { target: { value } });
};
const publish = () => fireEvent.click(screen.getByRole('button', { name: 'نشر القطعة' }));

async function addPhoto(container: HTMLElement) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
  await screen.findByRole('img', { name: 'صورة القطعة 1' });
}

function fillGarment() {
  type('التصنيف', 'jackets');
  type('الحالة', 'good');
  type('عنوان القطعة', 'جاكيت صوف');
  type('الوصف', 'جاكيت صوف دافئ');
  type('اللون', 'أسود');
  type('المقاس', 'M');
  type('عرض الصدر (مفرود)', '٥٢');
  type('الطول الكلي', '70');
}

describe('new listing form', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    posted.length = 0;
    Element.prototype.scrollIntoView = vi.fn();
    stubServer();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('leaves the condition and the defects question for the seller to answer', async () => {
    open('/sell');
    expect(await screen.findByLabelText('الحالة')).toHaveValue('');
    expect(screen.getByLabelText('التصنيف')).toHaveValue('');
    expect(screen.getByLabelText('التصنيف')).toHaveAttribute('aria-required', 'true');
    expect(screen.queryByLabelText('عرض الصدر (مفرود)')).toBeNull();
    expect(screen.getByRole('button', { name: 'لا توجد عيوب' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'يوجد عيوب' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('separates what publishing needs from what can stay empty', async () => {
    open('/sell');
    expect(await screen.findByRole('region', { name: 'نوع العرض والصور' })).toBeInTheDocument();
    const details = within(screen.getByRole('region', { name: 'تفاصيل القطعة' }));
    const pricing = within(screen.getByRole('region', { name: 'السعر والتسليم' }));
    for (const label of ['التصنيف', 'عنوان القطعة', 'الحالة', 'المقاس']) {
      expect(details.getByLabelText(label)).toBeInTheDocument();
      expect(details.getByText(label)).toHaveClass('required-mark');
    }
    for (const label of ['المنطقة', 'سعر البيع بالشيكل']) {
      expect(pricing.getByLabelText(label)).toBeInTheDocument();
      expect(pricing.getByText(label)).toHaveClass('required-mark');
    }
    fireEvent.click(screen.getByText('خيارات إضافية ومتقدمة'));
    const optional = within(screen.getByRole('region', { name: 'اختياري' }));
    expect(optional.getByLabelText('العلامة التجارية')).toBeInTheDocument();
    expect(optional.getByRole('switch', { name: 'تقبل عروض الأسعار من المشتري' })).toBeInTheDocument();
  });

  it('says what the 5% and the 20% are and when they are taken', async () => {
    open('/sell');
    expect(await screen.findByRole('button', { name: 'بيع بنفسك · عمولة 5%' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'خلّيها علينا · عمولة 20%' }));
    expect(screen.getByText(/نستلم القطعة ونصوّرها.*عند البيع فقط/)).toBeInTheDocument();
  });

  it('starts with the seller’s own town', async () => {
    open('/sell');
    expect(await screen.findByLabelText('المنطقة')).toHaveValue('قباطية');
  });

  it('keeps a town that is not in the list', async () => {
    stubServer({ ...USER, area: 'جبع' });
    open('/sell');
    expect(await screen.findByLabelText('اسم القرية أو البلدة')).toHaveValue('جبع');
  });

  it.each(['/donations', '/donations?tab=mine'])('opens as a donation from the donation buttons on %s', async (route) => {
    open(route);
    await screen.findByText(route === '/donations' ? /عد لاحقاً/ : 'لم تنشر قطعاً للتبرع بعد');
    if (route.includes('mine')) expect(screen.getByText(/اختر قطعة من/)).toBeVisible();
    expect(screen.queryByText('كن أول من يتبرع')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'أضف قطعة للتبرع' }));
    expect(await screen.findByRole('button', { name: 'للتبرع' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText(/سعر البيع/)).not.toBeInTheDocument();
  });

  it('shows an Arabic error beside each missing answer and moves to the first one', async () => {
    const { container } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    await addPhoto(container);
    publish();
    const condition = screen.getByLabelText('الحالة');
    const category = screen.getByLabelText('التصنيف');
    await waitFor(() => expect(category).toHaveFocus());
    expect(category).toHaveAccessibleDescription('اختر التصنيف.');
    type('التصنيف', 'jackets');
    expect(condition).toHaveAccessibleDescription('اختر حالة القطعة.');
    expect(screen.getByLabelText('عنوان القطعة')).toHaveAccessibleDescription('اكتب عنواناً من 3 أحرف على الأقل.');
    expect(screen.getByLabelText('عرض الصدر (مفرود)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('group', { name: 'العيوب' })).toHaveAccessibleDescription('اختر إن كان في القطعة عيوب.');
    expect(posted).toHaveLength(0);

    type('عنوان القطعة', 'جاكيت صوف');
    expect(screen.getByLabelText('عنوان القطعة')).not.toHaveAttribute('aria-invalid');
  });

  it('moves to the defect types when the seller says there are defects but picks none', async () => {
    const { container } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    await addPhoto(container);
    fillGarment();
    fireEvent.click(screen.getByRole('button', { name: 'يوجد عيوب' }));
    publish();
    const types = screen.getByRole('group', { name: 'نوع العيب' });
    await waitFor(() => expect(types).toContainElement(document.activeElement as HTMLElement));
  });

  it('opens a draft saved by an older version of the form', async () => {
    window.sessionStorage.setItem('jenin:listing-draft', JSON.stringify({ userId: USER.id, photosSince: 0, draft: { titleAr: 'فستان قديم', category: 'retired' }, photos: [] }));
    open('/sell');
    expect(await screen.findByLabelText('عنوان القطعة')).toHaveValue('فستان قديم');
    expect(screen.getByLabelText('التصنيف')).toHaveValue('');
  });

  it('points to the photo picker when no photo was added', async () => {
    const { container } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    publish();
    await waitFor(() => expect(container.querySelector('input[type="file"]')).toHaveFocus());
    expect(screen.getByText('أضف صورة واحدة على الأقل.')).toBeInTheDocument();
  });

  it('publishes exactly what the seller answered and then forgets the draft', async () => {
    const { container, unmount } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    await addPhoto(container);
    fillGarment();
    fireEvent.click(screen.getByRole('button', { name: 'لا توجد عيوب' }));
    type(/سعر البيع/, '80');
    publish();
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      condition: 'good', noKnownDefects: true, defects: [], area: 'قباطية',
      priceAgorot: 8000, measurements: { chestWidthCm: 52, lengthCm: 70 }, photoIds: ['pho_1'],
    });
    await screen.findByRole('heading', { name: 'إعلاناتي' });
    unmount();
    open('/sell');
    expect(await screen.findByLabelText('عنوان القطعة')).toHaveValue('');
  });

  it('brings back the text and photos after leaving, and can start over', async () => {
    const { container, unmount } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    type('عنوان القطعة', 'جاكيت صوف');
    type('التصنيف', 'trousers');
    type('الطول الداخلي للساق', '75');
    type('المنطقة', 'أخرى');
    type('اسم القرية أو البلدة', 'جبع');
    await addPhoto(container);
    unmount();
    open('/sell');
    expect(await screen.findByLabelText('عنوان القطعة')).toHaveValue('جاكيت صوف');
    expect(screen.getByLabelText('الطول الداخلي للساق')).toHaveValue('75');
    expect(screen.getByLabelText('اسم القرية أو البلدة')).toHaveValue('جبع');
    expect(screen.getByRole('img', { name: 'صورة القطعة 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ابدأ من جديد' }));
    expect(screen.getByLabelText('التصنيف')).toHaveValue('');
    expect(screen.getByLabelText('عنوان القطعة')).toHaveValue('');
    expect(screen.queryByRole('img', { name: 'صورة القطعة 1' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('المنطقة')).toHaveValue('قباطية');
  });

  it('keeps "for sale" after a reload of a page that was opened as a donation', async () => {
    const { unmount } = open('/sell?type=donation');
    fireEvent.click(await screen.findByRole('button', { name: 'للبيع' }));
    type(/سعر البيع/, '80');
    unmount();
    open('/sell?type=donation');
    expect(await screen.findByLabelText(/سعر البيع/)).toHaveValue('80');
    expect(screen.getByRole('button', { name: 'للبيع' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('turns an older sale draft into a donation when a donation button is pressed', async () => {
    const { unmount } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    type('عنوان القطعة', 'جاكيت صوف');
    unmount();
    open('/donations');
    fireEvent.click((await screen.findAllByRole('link', { name: /أضف قطعة للتبرع/ }, { timeout: 5000 })).at(-1)!);
    expect(await screen.findByRole('button', { name: 'للتبرع' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('عنوان القطعة')).toHaveValue('جاكيت صوف');
  });

  it('keeps a new photo that was added after the old photos expired', async () => {
    window.sessionStorage.setItem('jenin:listing-draft', JSON.stringify({
      userId: USER.id, photosSince: 0, draft: {}, photos: [{ photoId: 'pho_old', displayUrl: '/uploads/o.webp', thumbUrl: '/uploads/o-t.webp' }],
    }));
    const { container, unmount } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    await addPhoto(container);
    unmount();
    open('/sell');
    expect(await screen.findByRole('img', { name: 'صورة القطعة 1' })).toBeInTheDocument();
  });

  it('does not ask to fix the form before the seller presses publish', async () => {
    open('/sell');
    fireEvent.blur(await screen.findByLabelText(/سعر البيع/));
    expect(screen.queryByText(/أكمل الحقول المعلّمة/)).not.toBeInTheDocument();
    publish();
    expect(await screen.findByText(/أكمل الحقول المعلّمة/)).toBeInTheDocument();
  });

  it('never shows one member’s draft to another', async () => {
    const { unmount } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    type('عنوان القطعة', 'جاكيت صوف');
    unmount();
    stubServer({ ...USER, id: 'usr_other' });
    open('/sell');
    expect(await screen.findByLabelText('عنوان القطعة')).toHaveValue('');
  });

  it('labels the cover photo and gives each photo its own row of buttons', async () => {
    const { container } = open('/sell');
    await screen.findByLabelText('عنوان القطعة');
    await addPhoto(container);
    const row = screen.getByRole('img', { name: 'صورة القطعة 1' }).closest('li')!;
    expect(within(row).getByText('الغلاف')).toBeInTheDocument();
    expect(within(row).getAllByRole('button')).toHaveLength(3);
  });
});
