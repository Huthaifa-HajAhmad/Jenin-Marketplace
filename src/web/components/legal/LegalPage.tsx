import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, PageTitle, buttonClass } from '@web/components/ui';

export interface LegalSection {
  title: string;
  points: readonly ReactNode[];
}

/** A long page of rules: headed sections, each with short points, and a way to ask. */
export function LegalPage({ icon, title, sections }: { icon: LucideIcon; title: string; sections: readonly LegalSection[] }) {
  return (
    <Card className="mx-auto max-w-2xl space-y-6">
      <PageTitle icon={icon}>{title}</PageTitle>
      {sections.map((section) => (
        <section key={section.title} className="space-y-2">
          <h2 className="text-heading font-semibold text-ink">{section.title}</h2>
          <ul className="list-disc space-y-1.5 ps-5 text-body text-ink">
            {section.points.map((point, index) => <li key={index}>{point}</li>)}
          </ul>
        </section>
      ))}
      <Link to="/help" className={buttonClass({ variant: 'secondary', fullWidthOnMobile: true })}>المساعدة</Link>
    </Card>
  );
}
