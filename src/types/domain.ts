export type ItemCategory = 'Motor' | 'Mobile' | 'Bike' | 'AC' | 'Other';
export type JobStatus = 'Pending' | 'Repairing' | 'Ready' | 'Delivered' | 'Cancelled';
export type UserRole = 'owner' | 'staff';
export type PlanTier = 'free' | 'pro';

export type AppRoute =
  | '/'
  | '/track'
  | '/login'
  | '/signup'
  | '/forgot-password'
  | '/reset-password'
  | '/privacy'
  | '/terms'
  | '/refund'
  | '/dashboard'
  | '/dashboard/jobs'
  | '/dashboard/new'
  | '/dashboard/khata'
  | '/dashboard/settings';

export interface AuthUser {
  id: string;
  email: string;
}

export interface ShopProfile {
  id: string;
  ownerId: string;
  shopName: string;
  ownerName: string;
  email: string;
  phone: string;
  address: string;
  role: UserRole;
  plan: PlanTier;
  planExpiresAt: string | null;
  planValidUntil: string | null;
  welcomeCodeUsed: boolean;
  hasSuccessfulPayment: boolean;
  dpdpConsentAt: string;
  nextJobNumber: number;
  createdAt: string;
}

export interface JobCard {
  id: string;
  shopId: string;
  jobCode: string;
  /** Optional owner-only internal serial number (never exposed on customer tracking or bills) */
  serialNo?: number | null;
  customerName: string;
  customerPhone: string;
  itemType: ItemCategory;
  itemModel: string;
  problem: string;
  photoDataUrl: string | null;
  photoFilename: string | null;
  estimatedCost: number;
  advancePaid: number;
  finalCost: number | null;
  /** Always recomputed from finalCost/estimatedCost - advancePaid; never trusted from raw input */
  balanceAmount: number;
  status: JobStatus;
  deliveryDate: string;
  dpdpConsent: true;
  dpdpConsentAt: string;
  customerDataDeletedAt: string | null;
  notes: string;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  createdAt: string;
  updatedAt: string;
}

export type JobHistoryEventType =
  | 'created'
  | 'status_changed'
  | 'payment_updated'
  | 'amount_updated'
  | 'details_updated'
  | 'customer_data_deleted';

export interface JobHistoryEntry {
  id: string;
  job_id: string;
  shop_id: string;
  event_type: JobHistoryEventType | string;
  old_status: string | null;
  new_status: string | null;
  old_paid_amount: number | null;
  new_paid_amount: number | null;
  old_final_amount: number | null;
  new_final_amount: number | null;
  changed_fields: string[];
  created_at: string;
}

export interface JobExpense {
  id: string;
  job_id: string;
  shop_id: string;
  label: string;
  amount: number;
  created_at: string;
  updated_at: string;
}

export interface PublicTrackingResult {
  jobCode: string;
  shopName: string;
  maskedPhone?: string | null;
  itemType: ItemCategory | null;
  itemModel: string;
  problem?: string | null;
  status: JobStatus;
  deliveryDate: string;
  estimatedCost: number | null;
  finalCost: number | null;
  advancePaid: number | null;
  balanceAmount: number | null;
  customerDataDeletedAt?: string | null;
  createdAt?: string | null;
  updatedAt: string | null;
}

export interface CreateJobInput {
  customerName: string;
  customerPhone: string;
  itemType: ItemCategory;
  itemModel?: string;
  problem: string;
  photoDataUrl?: string | null;
  photoFilename?: string | null;
  estimatedCost: number;
  advancePaid: number;
  deliveryDate: string;
  dpdpConsent: boolean;
  notes?: string;
}

export interface RateLimitState {
  attempts: number;
  lockedUntil: number | null;
  attemptTimestamps?: number[];
}

export interface WaitlistEntry {
  email: string;
  shopCategory: ItemCategory;
  createdAt: string;
}

export interface PaymentIntentRecord {
  idempotencyKey: string;
  provider: 'razorpay' | 'dodo';
  amountPaise: number;
  currency: 'INR';
  status: 'awaiting_webhook';
  createdAt: string;
}

export const FREE_PLAN_JOB_LIMIT = 50;
export const PRO_PLAN_PRICE_INR = 99;
export const PRO_PLAN_PRICE_PAISE = 9900;
export const PRO_FIRST_MONTH_PRICE_INR = 49;
export const PRO_FIRST_MONTH_PRICE_PAISE = 4900;
export const FREE_JOB_LIMIT_ERROR_CODE = 'FREE_JOB_LIMIT_REACHED';
export const FREE_LIMIT_REACHED_MESSAGE =
  'Is month ke 50 free job cards khatam ho gaye hain. Limit 1 tareekh ko IST ke hisab se reset hogi, ya Pro leke unlimited job cards bana sakte hain.';
export const JOB_STATUS_ORDER: readonly JobStatus[] = [
  'Pending',
  'Repairing',
  'Ready',
  'Delivered',
] as const;

export const ITEM_CATEGORIES: readonly ItemCategory[] = [
  'Motor',
  'Mobile',
  'Bike',
  'AC',
  'Other',
] as const;
