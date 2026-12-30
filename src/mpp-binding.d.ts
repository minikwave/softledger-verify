export type MppBindingDecision = "EXPECTED" | "NOT_EXPECTED" | "NOT_EVALUABLE";

export type MppFirstPaymentPolicy =
  | "require-published-binding"
  | "record-within-limit"
  | "ask-person";

export interface MppBindingKeyInput {
  realm: string;
  paymentMethod: string;
  network: string;
}

export interface RecipientRecord extends MppBindingKeyInput {
  readonly key: string;
  readonly recipient: string;
  readonly splitRecipients?: readonly string[];
  readonly methodSpecificState: unknown;
  readonly paymentId?: string;
  readonly recordedAt?: string;
}

export interface MethodStateObservation {
  completed: boolean;
  value?: unknown;
  reason?: string;
}

export interface PublishedBindingRecord {
  source?: string;
  recipient: string;
}

export interface PublishedBindingsObservation {
  completed: boolean;
  records?: PublishedBindingRecord[];
  bindings?: PublishedBindingRecord[];
  reason?: string;
}

export interface ExpectedRecipientInput extends MppBindingKeyInput {
  recipient: string;
  splitRecipients?: string[];
  priorRecords?: readonly Partial<RecipientRecord>[];
  methodState?: MethodStateObservation | null;
  publishedBindings?: PublishedBindingsObservation | null;
  firstPaymentPolicy?: MppFirstPaymentPolicy | string;
  amountMinor?: string;
  amountLimitMinor?: string;
}

export interface ExpectedRecipientVerdict {
  schema: "softledger.mpp-binding-verdict.v1";
  decision: MppBindingDecision;
  expected: boolean;
  payable: boolean;
  credential: "PERMITTED" | "NOT_PERMITTED";
  basis: string | null;
  reason: string;
  key: string | null;
  firstPayment: boolean;
  checks: {
    record: string;
    recipient: string;
    splitRecipients: string;
    methodSpecificState: string;
    publishedBindings: string;
    amount: string;
  };
  matchedPaymentId?: string | null;
}

export const MPP_BINDING_SCHEMA: "softledger.mpp-binding-verdict.v1";
export const MPP_BINDING_DECISION: Readonly<Record<string, MppBindingDecision>>;
export const MPP_BINDING_BASIS: Readonly<Record<string, string>>;
export const MPP_FIRST_PAYMENT_POLICY: Readonly<Record<string, MppFirstPaymentPolicy>>;
export const MPP_CREDENTIAL: Readonly<Record<string, "PERMITTED" | "NOT_PERMITTED">>;
export const MPP_BINDING_REASON: Readonly<Record<string, string>>;
export const MPP_BINDING_CHECK: Readonly<Record<string, string>>;

export function sameRecipient(
  a: string,
  b: string,
  network: string,
): boolean;
export function bindingKeyOf(input: Partial<MppBindingKeyInput>): string | null;
export function recipientRecordKey(input: Partial<MppBindingKeyInput>): string | null;
export function assessMethodSpecificState(input: {
  recorded?: unknown;
  observed?: MethodStateObservation | null;
}): { status: string; same: boolean | null; reason: string | null };
export function assessPublishedBindings(input: {
  recipient: string;
  network: string;
  observation?: PublishedBindingsObservation | null;
  requireNamesRecipient?: boolean;
}): {
  status: string;
  consistent: boolean;
  namesRecipient: boolean;
  reason: string | null;
};
export function createRecipientRecord(
  input: MppBindingKeyInput & {
    recipient: string;
    splitRecipients?: string[];
    methodSpecificState: unknown;
    paymentId?: string;
    recordedAt?: string;
  },
): RecipientRecord;
export function evaluateExpectedRecipient(
  input: ExpectedRecipientInput,
): ExpectedRecipientVerdict;
