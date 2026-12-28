export interface OtpDispatchResult {
  provider: string;
  maskedDestination: string;
  devCode?: string;
}

export interface PhoneVerificationProvider {
  sendCode(phoneE164: string, code: string): Promise<OtpDispatchResult>;
}

export function maskPhoneE164(phoneE164: string): string {
  if (phoneE164.startsWith('deleted-')) return 'حساب محذوف';
  if (phoneE164.startsWith('unverified-')) return 'غير مؤكد';
  if (phoneE164.length <= 6) return '***';
  return `${phoneE164.slice(0, 5)}***${phoneE164.slice(-3)}`;
}

/**
 * Local development OTP provider. Refuses to initialize when isProduction is true.
 */
export class DevPhoneVerificationAdapter implements PhoneVerificationProvider {
  private readonly isProduction: boolean;

  constructor(options?: { isProduction?: boolean }) {
    this.isProduction = options?.isProduction ?? process.env.NODE_ENV === 'production';
    if (this.isProduction) {
      throw new Error('DevPhoneVerificationAdapter is disabled in production mode.');
    }
  }

  async sendCode(phoneE164: string, code: string): Promise<OtpDispatchResult> {
    if (this.isProduction) {
      throw new Error('DevPhoneVerificationAdapter cannot run in production.');
    }
    return {
      provider: 'dev_local',
      maskedDestination: maskPhoneE164(phoneE164),
      devCode: code,
    };
  }
}

/**
 * Production-safe adapter for STAFF_WHATSAPP mode where users initiate verification
 * via wa.me / incoming call and no outbound OTP messages are dispatched.
 */
export class StaffChallengePhoneAdapter implements PhoneVerificationProvider {
  async sendCode(): Promise<never> {
    throw new Error('Outbound OTP dispatch is disabled in STAFF_WHATSAPP mode.');
  }
}
