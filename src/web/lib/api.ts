// The web app's API clients are split by domain. This file re-exports them all,
// so pages can keep importing from '@web/lib/api'.
export type { ThreadSummary } from '@shared/contracts/api';
export * from '@web/lib/auth-api';
export * from '@web/lib/listing-api';
export * from '@web/lib/inspection-api';
export * from '@web/lib/messaging-api';
export * from '@web/lib/order-api';
export * from '@web/lib/payout-api';
export * from '@web/lib/admin-api';
export {
  downloadAdminBackup,
  fetchAdminInvitations,
  fetchAdminSystemStatus,
  fetchNavCounts,
  revokeInvitationById,
  updateAdminDeliveryFee,
  updateAdminInviteMode,
  type AdminInvitationDto,
  type AdminSystemStatusDto,
  type NavCountsDto,
} from '@web/lib/pilot-ops-api';
