import { useEffect, useState } from 'react';
import { Gift, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DonorListingCard, type DonorRequestActions } from '@web/components/donations/DonorListingCard';
import { MyRequestCard } from '@web/components/donations/MyRequestCard';
import { Badge, buttonClass, Card, EmptyState } from '@web/components/ui';
import type { DonorOwnListingDto, RequesterOwnRequestDto } from '@web/lib/donation-api';
import { scrollToDeepLink } from '@web/lib/use-scroll-position';

interface MyDonationsSectionProps {
  myDonationListings: DonorOwnListingDto[];
  myRequests: RequesterOwnRequestDto[];
  highlightRequestId?: string | null;
  isMutating: boolean;
  onSelectRecipient: (requestId: string, donorNoteAr?: string) => Promise<unknown>;
  onDeclineRequest: (requestId: string) => void;
  onReleaseReservation: (requestId: string) => void;
  onCancelRequest: (requestId: string) => void;
  onCompleteHandover: (requestId: string, handoverNoteAr?: string) => Promise<unknown>;
}

type Notes = Record<string, string>;

function withoutKey(notes: Notes, key: string): Notes {
  const next = { ...notes };
  delete next[key];
  return next;
}

/**
 * The donor's typed notes, one per request. A note is sent with its action and cleared only
 * when the action succeeds, so a failed action keeps the text.
 */
function useDonorActions(props: MyDonationsSectionProps): DonorRequestActions {
  const [donorNotes, setDonorNotes] = useState<Notes>({});
  const [handoverNotes, setHandoverNotes] = useState<Notes>({});
  const sendWithNote = async (
    notes: Notes,
    setNotes: (update: (prev: Notes) => Notes) => void,
    requestId: string,
    action: (requestId: string, note?: string) => Promise<unknown>,
  ) => {
    try {
      await action(requestId, notes[requestId]?.trim() || undefined);
      setNotes((prev) => withoutKey(prev, requestId));
    } catch {
      // Preserve note text when the action fails.
    }
  };
  return {
    isMutating: props.isMutating,
    donorNotes,
    handoverNotes,
    setDonorNote: (requestId, note) => setDonorNotes((prev) => ({ ...prev, [requestId]: note })),
    setHandoverNote: (requestId, note) => setHandoverNotes((prev) => ({ ...prev, [requestId]: note })),
    onSelectRecipient: (requestId) => void sendWithNote(donorNotes, setDonorNotes, requestId, props.onSelectRecipient),
    onCompleteHandover: (requestId) => void sendWithNote(handoverNotes, setHandoverNotes, requestId, props.onCompleteHandover),
    onDeclineRequest: props.onDeclineRequest,
    onReleaseReservation: props.onReleaseReservation,
  };
}

function DonorListings({ listings, actions, highlightRequestId }: {
  listings: DonorOwnListingDto[];
  actions: DonorRequestActions;
  highlightRequestId?: string | null;
}) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-heading font-bold text-ink">تبرعاتي والطلبات الواردة</h2>
        <Badge tone="donation" icon={Lock}>
          سري لك فقط
        </Badge>
      </div>
      {listings.length === 0 ? (
        <Card>
          <EmptyState
            icon={Gift}
            title="لم تنشر قطعاً للتبرع بعد"
            headingLevel={3}
            action={
              <Link to="/sell?type=donation" className={buttonClass({ variant: 'primary' })}>
                أضف قطعة للتبرع
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {listings.map((listing) => (
            <DonorListingCard
              key={listing.id}
              listing={listing}
              actions={actions}
              highlightRequestId={highlightRequestId}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** The user's own donations with their incoming requests, then the requests the user sent. */
export function MyDonationsSection(props: MyDonationsSectionProps) {
  const actions = useDonorActions(props);
  const { myDonationListings, myRequests, highlightRequestId, isMutating, onCancelRequest } = props;
  useEffect(() => {
    if (!highlightRequestId) return;
    const found = myDonationListings.some((l) => l.requests.some((r) => r.id === highlightRequestId))
      || myRequests.some((r) => r.id === highlightRequestId);
    if (!found) return;
    scrollToDeepLink(document.getElementById(`donation-request-${highlightRequestId}`));
  }, [highlightRequestId, myDonationListings, myRequests]);
  return (
    <div className="space-y-8">
      <DonorListings listings={myDonationListings} actions={actions} highlightRequestId={highlightRequestId} />
      <section className="space-y-4">
        <h2 className="text-heading font-bold text-ink">طلباتي الخاصة للتبرعات</h2>
        {myRequests.length === 0 ? (
          <Card>
            <EmptyState icon={Gift} title="لم ترسل أي طلب تبرع بعد" headingLevel={3} />
          </Card>
        ) : (
          <div className="space-y-3">
            {myRequests.map((req) => (
              <MyRequestCard
                key={req.id}
                req={req}
                highlighted={highlightRequestId === req.id}
                isMutating={isMutating}
                onCancel={() => onCancelRequest(req.id)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
