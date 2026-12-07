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
  confirmNoConfidentialData: z.literal(true),
}).strict();
export type SendOutboundEmailInput = z.infer<typeof SendOutboundEmailSchema>;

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

export type OutboundEmailDispatchRecord = {
  id: string;
  eventId: string;
  senderName: string;
  recipientLabel: string;
  subjectSummary: string;
  noticeText: string;
  status: 'QUEUED' | 'ACCEPTED' | 'FAILED' | 'UNKNOWN';
  attemptCount: number;
  lastError: string | null;
  canRetry: boolean;
  lastAttemptAt: string | null;
  createdAt: string;
};
