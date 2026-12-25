import type { ComponentType, ReactNode } from 'react';
import { DonationScene } from '@web/components/auth/story/DonationScene';
import { PickupScene } from '@web/components/auth/story/PickupScene';
import { SellingScene } from '@web/components/auth/story/SellingScene';
import { ShopDealScene } from '@web/components/auth/story/ShopDealScene';

export interface StoryScene {
  /** The panel colour: olive for the app, terracotta for deals, blue for service, plum for donations. */
  panel: string;
  title: string;
  /** One true fact about how the app works. Change it together with the rule it describes. */
  fact: ReactNode;
  /** What the picture shows, for people who cannot see it. */
  alt: string;
  Art: ComponentType;
}

const percent = (value: number) => <bdi dir="ltr">{value}%</bdi>;

export const SCENES: readonly StoryScene[] = [
  {
    panel: 'bg-brand',
    title: 'أم محمد تبيع فستاناً لبسته مرة واحدة',
    fact: <>نشر الإعلان مجاني. إذا بعت بنفسك، نأخذ {percent(5)} فقط عند البيع.</>,
    alt: 'أم محمد تصوّر فستاناً مطرزاً معلّقاً في بيتها، ثم يظهر إعلانه بسعر 80 شيكلاً',
    Art: SellingScene,
  },
  {
    panel: 'bg-accent',
    title: 'أبو خليل يخفّض جاكيتات الموسم الماضي',
    fact: <>كل عرض من محلات جنين أقل بـ {percent(15)} على الأقل من سعره العادي.</>,
    alt: 'أبو خليل في محله يعلّق بطاقة سعر جديدة، من 200 إلى 170 شيكلاً',
    Art: ShopDealScene,
  },
  {
    panel: 'bg-info',
    title: 'سلمى تستلم الفستان وتدفع نقداً',
    fact: 'تدفع عند الاستلام. وإن أردت، نفحص القطعة قبل الشراء مقابل 5 شواكل.',
    alt: 'سلمى تأخذ كيس الفستان من الموظف في المحل وتدفع نقداً',
    Art: PickupScene,
  },
  {
    panel: 'bg-donation',
    title: 'دانا تتبرع بمعطفها لمن يحتاجه',
    fact: 'التبرع مجاني وخاص. طلبك لا يظهر لباقي الأعضاء، بل لصاحب القطعة فقط.',
    alt: 'دانا تعطي معطفاً لشخص نراه من الخلف فقط، فلا يظهر وجهه',
    Art: DonationScene,
  },
];
