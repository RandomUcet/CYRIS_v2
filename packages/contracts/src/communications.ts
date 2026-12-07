import { z } from 'zod';

export const CommunicationFolderSchema = z.enum(['INBOX', 'SENT', 'DRAFTS', 'ARCHIVED']);
export type CommunicationFolder = z.infer<typeof CommunicationFolderSchema>;

export const CommunicationRecipientRefSchema = z.object({
  type: z.enum(['USER', 'UNIT']),
  id: z.string().uuid(),
}).strict();
export type CommunicationRecipientRef = z.infer<typeof CommunicationRecipientRefSchema>;

export const CreateInternalMessageSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  body: z.string().trim().min(1).max(12000),
  recipients: z.array(CommunicationRecipientRefSchema).min(1).max(25),
  linkedResourceIds: z.array(z.string().uuid()).max(10).default([]),
  saveAsDraft: z.boolean().optional().default(false),
}).strict();
export type CreateInternalMessageInput = z.infer<typeof CreateInternalMessageSchema>;

export const UpdateInternalDraftSchema = z.object({
  subject: z.string().trim().min(2).max(200).optional(),
  body: z.string().trim().min(1).max(12000).optional(),
  recipients: z.array(CommunicationRecipientRefSchema).min(1).max(25).optional(),
  linkedResourceIds: z.array(z.string().uuid()).max(10).optional(),
}).strict();
export type UpdateInternalDraftInput = z.infer<typeof UpdateInternalDraftSchema>;

export const ReplyInternalThreadSchema = z.object({
  body: z.string().trim().min(1).max(12000),
  linkedResourceIds: z.array(z.string().uuid()).max(10).default([]),
}).strict();
export type ReplyInternalThreadInput = z.infer<typeof ReplyInternalThreadSchema>;

export const SendOutboundEmailSchema = z.object({
  recipientType: z.enum(['USER', 'UNIT']),
  recipientId: z.string().uuid(),
  subjectSummary: z.string().trim().min(3).max(160),
  noticeText: z.string().trim().min(10).max(2000),
  linkedMessageId: z.string().uuid().nullable().optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  confirmNoConfidentialData: z.literal(true),
}).strict();
export type SendOutboundEmailInput = z.infer<typeof SendOutboundEmailSchema>;

export const OutboundReconciliationResolutionSchema = z.enum([
  'CONFIRMED_DELIVERED',
  'CONFIRMED_NOT_DELIVERED',
  'DISMISSED',
]);
export type OutboundReconciliationResolution = z.infer<typeof OutboundReconciliationResolutionSchema>;

export const ReconcileOutboundEmailSchema = z.object({
  resolution: OutboundReconciliationResolutionSchema,
  note: z.string().trim().min(5).max(1000),
}).strict();
export type ReconcileOutboundEmailInput = z.infer<typeof ReconcileOutboundEmailSchema>;

export const RecoverInterruptedOutboundEmailSchema = z.object({
  confirmedOwnerId: z.string().trim().min(3).max(128),
  confirmProcessTerminated: z.literal(true),
  note: z.string().trim().min(8).max(1000),
}).strict();
export type RecoverInterruptedOutboundEmailInput = z.infer<typeof RecoverInterruptedOutboundEmailSchema>;

export type CommunicationDirectoryUser = {
  id: string;
  displayName: string;
  unitNames: string[];
};

export type CommunicationDirectoryUnit = {
  id: string;
  name: string;
  memberCount: number;
};

export type CommunicationAttachableResource = {
  id: string;
  resourceType: string;
  label: string;
  href: string;
};

export type CommunicationDirectory = {
  users: CommunicationDirectoryUser[];
  units: CommunicationDirectoryUnit[];
  attachableResources: CommunicationAttachableResource[];
  canSendOutboundEmail: boolean;
  smtpAvailable: boolean;
  smtpMode: string;
};

export type CommunicationThreadSummary = {
  threadId: string;
  draftMessageId: string | null;
  subject: string;
  preview: string;
  status: 'DRAFT' | 'SENT';
  senderName: string;
  recipientSummary: string[];
  messageCount: number;
  unread: boolean;
  archived: boolean;
  lastMessageAt: string;
};

export type CommunicationResolvedLink = {
  resourceId: string;
  accessible: boolean;
  resourceType: string | null;
  label: string;
  href: string | null;
};

export type CommunicationMessageItem = {
  id: string;
  threadId: string;
  status: 'DRAFT' | 'SENT';
  senderUserId: string;
  senderName: string;
  subject: string;
  body: string;
  recipients: Array<{
    type: 'USER' | 'UNIT';
    id: string;
    label: string;
  }>;
  links: CommunicationResolvedLink[];
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommunicationThreadDetail = {
  threadId: string;
  subject: string;
  archived: boolean;
  messages: CommunicationMessageItem[];
};

export type CommunicationFolderCounts = {
  inbox: number;
  unread: number;
  sent: number;
  drafts: number;
  archived: number;
};

export type CommunicationThreadListResponse = {
  items: CommunicationThreadSummary[];
  unreadCount: number;
  folderCounts: CommunicationFolderCounts;
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
};

export type OutboundEmailDeliveryState =
  | 'SENDING'
  | 'INTERRUPTED'
  | 'ACCEPTED'
  | 'FAILED'
  | 'UNKNOWN'
  | 'QUARANTINED';

export type OutboundEmailDispatchRecord = {
  id: string;
  eventId: string;
  senderName: string;
  recipientLabel: string;
  subjectSummary: string;
  noticeText: string;
  status: 'QUEUED' | 'ACCEPTED' | 'FAILED' | 'UNKNOWN' | 'QUARANTINED';
  deliveryState: OutboundEmailDeliveryState;
  attemptCount: number;
  attemptOwnerId: string | null;
  attemptLeaseExpiresAt: string | null;
  lastError: string | null;
  canRetry: boolean;
  canReconcile: boolean;
  canRecoverDeadOwner: boolean;
  idempotencyKey: string | null;
  reconciledAt: string | null;
  reconciledByName: string | null;
  reconciliationResolution: OutboundReconciliationResolution | null;
  reconciliationNote: string | null;
  quarantinedAt: string | null;
  quarantineReason: string | null;
  lastAttemptAt: string | null;
  createdAt: string;
};
