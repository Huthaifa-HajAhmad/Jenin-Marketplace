import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, LogOut, Phone, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { deleteAccount, fetchMe, logout, requestOtp, verifyOtp } from '@web/lib/api';

export function AuthPage() {
  const phoneInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = data?.user ?? null;

  const [confirming, setConfirming] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [aliasName, setAliasName] = useState('');
  const [area, setArea] = useState('جنين');
  const [isAdultConfirmed, setIsAdultConfirmed] = useState(true);
  const [otpResponse, setOtpResponse] = useState<{
    phoneE164: string;
    maskedDestination: string;
    devCode?: string;
  } | null>(null);

  const requestMutation = useMutation({
    mutationFn: () => requestOtp(phone),
    onError: () => phoneInput.current?.focus(),
    onSuccess: (res) => {
      setCode('');
      verifyMutation.reset();
      setOtpResponse({
        phoneE164: res.phoneE164,
        maskedDestination: res.maskedDestination,
        devCode: res.devCode,
      });
    },
  });

  useEffect(() => {
    if (otpResponse) codeInput.current?.focus();
  }, [otpResponse]);

  const verifyMutation = useMutation({
    onError: () => codeInput.current?.select(),
    mutationFn: () =>
      verifyOtp({
        phone,
        code,
        aliasName: aliasName.trim() || undefined,
        area: area.trim() || undefined,
        isAdultConfirmed,
      }),
    onSuccess: (res) => {
      qc.removeQueries({ predicate: query => query.queryKey[0] !== 'me' });
      qc.getMutationCache().clear();
      qc.setQueryData(['me'], { user: res.user });
      setCode('');
    },
  });

  useEffect(() => {
    if (verifyMutation.isSuccess) heading.current?.focus();
  }, [verifyMutation.isSuccess]);

  const logoutMutation = useMutation({
    mutationFn: (remove: boolean) => remove ? deleteAccount() : logout(),
    onSuccess: () => {
      qc.removeQueries({ predicate: query => query.queryKey[0] !== 'me' });
      qc.getMutationCache().clear();
      qc.setQueryData(['me'], { user: null });
      setConfirming(false);
      setOtpResponse(null);
      setPhone('');
      setAliasName('');
      setArea('');
      setCode('');
    },
  });

  if (user) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-6 space-y-5">
        <div className="flex items-center gap-2.5 text-[#295b42]">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          <h1 ref={heading} tabIndex={-1} className="m-0 text-xl font-bold text-[#1b211d]">حسابك موثّق وجاهز</h1>
        </div>

        <dl className="grid grid-cols-2 gap-3 text-sm m-0">
          <div className="rounded-xl bg-[#faf8f4] p-3">
            <dt className="text-xs text-[#4c5750]">الاسم المستعار</dt>
            <dd className="m-0 font-bold text-[#1b211d]">{user.aliasName}</dd>
          </div>
          <div className="rounded-xl bg-[#faf8f4] p-3">
            <dt className="text-xs text-[#4c5750]">رقم الهاتف الموثّق</dt>
            <dd className="m-0 font-bold text-[#1b211d]">
              <bdi dir="ltr">{user.phoneMasked}</bdi>
            </dd>
          </div>
          <div className="rounded-xl bg-[#faf8f4] p-3">
            <dt className="text-xs text-[#4c5750]">المنطقة</dt>
            <dd className="m-0 font-bold text-[#1b211d]">{user.area}</dd>
          </div>
          <div className="rounded-xl bg-[#faf8f4] p-3">
            <dt className="text-xs text-[#4c5750]">حالة التاجر</dt>
            <dd className="m-0 font-bold text-[#1b211d]">
              {user.isApprovedMerchant ? `محل موثّق (${user.shopName ?? ''})` : 'حساب شخصي'}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/sell"
            className="rounded-xl bg-[#295b42] px-4 py-2.5 text-sm font-semibold text-white no-underline hover:bg-[#1f4733]"
          >
            أضف قطعة جديدة
          </Link>
          <Link
            to="/my-listings"
            className="rounded-xl border border-[#c9c1b0] bg-[#ffffff] px-4 py-2.5 text-sm font-medium text-[#1b211d] no-underline hover:bg-[#f2ede3]"
          >
            إعلاناتي وطلب التاجر
          </Link>
          {user.role === 'admin' || user.role === 'staff' ? (
            <Link
              to="/admin"
              className="rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] px-4 py-2.5 text-sm font-medium text-[#295b42] no-underline"
            >
              لوحة المراجعة
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => logoutMutation.mutate(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dfd4] px-4 py-2.5 text-sm font-medium text-[#4c5750] hover:bg-[#f2ede3]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
        {user.role === 'user' && (
          <details className="text-sm">
            <summary className="cursor-pointer py-3 font-bold">الخصوصية وحذف الحساب</summary>
            <p>سيُحذف رقم هاتفك وبيانات ملفك وبحوثك المحفوظة، وتُؤرشف إعلاناتك وتُسجّل الخروج من كل الأجهزة.</p>
            <p>تبقى سجلات المعاملات والرسائل والصور والنسخ الاحتياطية. أكمل معاملاتك المعلّقة أولاً. لا يمكن التراجع عن الحذف.</p>
            {confirming ? (
              <div role="group" aria-label="تأكيد حذف الحساب">
                <p>هل تؤكد حذف حسابك نهائياً؟</p>
                <button type="button" className="min-h-11 px-4" disabled={logoutMutation.isPending}
                  onClick={() => setConfirming(false)}>إلغاء الحذف</button>
                <button type="button" className="min-h-11 rounded-xl bg-red-800 px-4 text-white"
                  disabled={logoutMutation.isPending} onClick={() => logoutMutation.mutate(true)}>تأكيد حذف الحساب</button>
              </div>
            ) : (
              <button type="button" className="min-h-11 rounded-xl bg-red-800 px-4 text-white"
                onClick={() => setConfirming(true)}>حذف الحساب نهائياً</button>
            )}
          </details>
        )}
        {logoutMutation.error && <p role="alert">{logoutMutation.error.message}</p>}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-6 space-y-5">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Phone className="h-5 w-5 text-[#295b42]" aria-hidden="true" />
          <h1 className="m-0 text-xl font-bold text-[#1b211d]">الدخول وتوثيق رقم الهاتف</h1>
        </div>
        <p className="m-0 text-sm text-[#4c5750]">
          ندعم أرقام <bdi dir="ltr">+970</bdi> و <bdi dir="ltr">+972</bdi> (أو <bdi dir="ltr">059 / 056</bdi>) بالأرقام العربية أو الإنجليزية. رقمك الحقيقي يبقى خاصاً ولا يظهر للعموم.
        </p>
      </div>

      <div className="space-y-3">
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[#1b211d]">رقم الهاتف</span>
          <input
            ref={phoneInput}
            type="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+970599123456 أو ٠٥٩٩١٢٣٤٥٦"
            className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3.5 py-2.5 text-start text-sm"
          />
        </label>

        {requestMutation.isError && (
          <div role="alert" className="flex items-center gap-1.5 rounded-xl bg-[#fceee8] p-3 text-xs text-(--accent-terracotta)">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{(requestMutation.error as Error).message}</span>
          </div>
        )}

        <button
          type="button"
          disabled={requestMutation.isPending || phone.trim().length < 6}
          onClick={() => requestMutation.mutate()}
          className="w-full rounded-xl bg-[#295b42] py-2.5 text-sm font-semibold text-white hover:bg-[#1f4733] disabled:opacity-50"
        >
          {requestMutation.isPending ? 'جاري الإرسال...' : 'إرسال رمز التحقق'}
        </button>
      </div>

      {otpResponse && (
        <div className="space-y-3 border-t border-[#e4dfd4] pt-4">
          {otpResponse.devCode && (
            <div className="rounded-xl border border-[#1d5b79]/30 bg-[#e7f2f7] p-3.5 text-xs text-[#1d5b79]">
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>رمز التطوير المحلي (معطّل في الإنتاج):</span>
              </div>
              <div className="mt-1 text-base font-bold tracking-widest">
                <bdi dir="ltr">{otpResponse.devCode}</bdi>
              </div>
            </div>
          )}

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-[#1b211d]">رمز التحقق (٦ أرقام)</span>
            <input
              type="text"
              dir="ltr"
              ref={codeInput}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3.5 py-2.5 text-sm"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-[#1b211d]">الاسم المستعار بالمنصة</span>
              <input
                type="text"
                value={aliasName}
                onChange={(e) => setAliasName(e.target.value)}
                placeholder="مثال: أم محمد"
                className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-[#1b211d]">البلدة / الحي</span>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="جنين، قباطية، يعبد..."
                className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
              />
            </label>
          </div>

          <label className="flex items-start gap-2 text-xs text-[#1b211d]">
            <input
              type="checkbox"
              checked={isAdultConfirmed}
              onChange={(e) => setIsAdultConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#295b42]"
            />
            <span>أؤكد أن عمري 18 عاماً فأكثر (شرط التسجيل والتعامل على المنصة).</span>
          </label>

          {verifyMutation.isError && (
            <div role="alert" className="flex items-center gap-1.5 rounded-xl bg-[#fceee8] p-3 text-xs text-(--accent-terracotta)">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{(verifyMutation.error as Error).message}</span>
            </div>
          )}

          <button
            type="button"
            disabled={verifyMutation.isPending || !isAdultConfirmed}
            onClick={() => verifyMutation.mutate()}
            className="w-full rounded-xl bg-[#1b211d] py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {verifyMutation.isPending ? 'جاري التحقق...' : 'تأكيد الرمز والدخول'}
          </button>
        </div>
      )}
    </div>
  );
}
