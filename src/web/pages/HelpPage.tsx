import type { ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ShopContact, ShopInfo } from '@web/components/shop/ShopInfo';
import { Card, Disclosure, PageTitle, buttonClass } from '@web/components/ui';
import { useShop } from '@web/lib/shop-api';

const inlineLink = (to: string, label: string) => <Link to={to} className="font-semibold text-ink underline">{label}</Link>;

const ANSWERS: ReadonlyArray<{ question: string; answer: ReactNode }> = [
  { question: 'كيف أنشئ حساباً؟', answer: 'سجّل الدخول مباشرة بحساب Google أو برقم هاتفك عبر واتساب. يبقى رقمك مخفياً عن الأعضاء الآخرين، ويمكنك إضافته أو تأكيده لاحقاً من «حسابي» أو عند طلب توصيل طرد.' },
  { question: 'كيف أدفع؟', answer: <>عند بدء الشراء تُحجز القطعة في السلة لمدة <bdi dir="ltr">10</bdi> دقائق، ويكون الدفع نقداً عند الاستلام في المحل أو عند وصول الطرد إليك. في المحل، شاهد القطعة قبل أن تدفع.</> },
  { question: 'كيف يعمل الفحص داخل المحل؟', answer: <>يمكنك طلب فحص القطعة في المحل قبل الشراء مقابل رسوم فحص <bdi dir="ltr">₪5</bdi>. تُستحق الرسوم على المشتري عند مطابقة القطعة للوصف (حتى لو تراجع عن الشراء)، ويتحمّلها البائع إذا تبيّن اختلاف جوهري.</> },
  { question: 'كيف تعمل خدمة «خلّيها علينا»؟', answer: <>لا تحتاج لتصوير القطعة أو قياسها مسبقاً: أرسل تفاصيلها الأساسية، ثم سلّمها في المحل ليتولى فريقنا التصوير والقياس والفحص والبيع بعمولة <bdi dir="ltr">20%</bdi> عند البيع فقط.</> },
  { question: 'كيف ألغي طلباً؟', answer: <>من {inlineLink('/orders', 'طلباتي')} قبل وصول القطعة إلى المحل. في التوصيل المباشر ينتهي الإلغاء عندما يؤكّد البائع. إذا تأخر البائع عن موعده، يمكنك إلغاء القطعة المتأخرة. في غير ذلك اسأل المحل.</> },
  { question: 'القطعة فيها عيب أو تختلف عن الوصف، ماذا أفعل؟', answer: <>افتح شكوى من {inlineLink('/disputes', 'الإرجاع والشكاوى')}، ويتحمّل البائع تكلفة الإرجاع.</> },
  { question: 'متى أستلم ثمن ما بعته؟', answer: <>بعد انتهاء مدة الإرجاع، في التسوية الأسبوعية. تابعه في {inlineLink('/statement', 'كشف الحساب')}.</> },
  { question: 'هل يرى أحد رقم هاتفي؟', answer: 'لا يظهر رقمك للمشترين والبائعين. يراه فريق السوق، ومن يوصل طلبك إذا اخترت التوصيل.' },
];

function ShopCard() {
  const { shop, contact } = useShop();
  if (!shop && !contact.phone && !contact.whatsapp) return null;
  return (
    <Card aria-labelledby="help-shop" className="space-y-4">
      <h2 id="help-shop" className="text-heading font-semibold text-ink">{shop ? <bdi>{shop.name}</bdi> : 'تواصل معنا'}</h2>
      {shop && <ShopInfo shop={shop} />}
      <ShopContact contact={contact} />
    </Card>
  );
}

/** How to reach the shop and short answers to common questions. Open to everyone, signed in or not. */
export function HelpPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle icon={CircleHelp}>المساعدة</PageTitle>
      <ShopCard />
      <Card aria-labelledby="help-answers" className="space-y-2">
        <h2 id="help-answers" className="text-heading font-semibold text-ink">أسئلة شائعة</h2>
        {ANSWERS.map(({ question, answer }) => (
          <Disclosure key={question} label={question}><p className="text-body text-ink">{answer}</p></Disclosure>
        ))}
      </Card>
      <div className="grid gap-2 sm:flex">
        <Link to="/terms" className={buttonClass({ variant: 'secondary', fullWidthOnMobile: true })}>شروط الاستخدام</Link>
        <Link to="/privacy" className={buttonClass({ variant: 'secondary', fullWidthOnMobile: true })}>سياسة الخصوصية</Link>
      </div>
    </div>
  );
}
