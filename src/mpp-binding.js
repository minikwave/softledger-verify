/**
 * MPP expected recipient binding — fail-closed verification for a client
 * with no person in the loop.
 *
 * A challenge arrives in the same response that asks for payment, so it
 * cannot vouch for its own recipient. An automated client can treat a
 * recipient as expected only when it can compare the recipient against
 * something it recorded or something published outside the challenge:
 *
 *   1. the recipient recorded at an earlier payment to the SAME
 *      (realm, paymentMethod, network) key is unchanged,
 *   2. the method-specific state at that address is unchanged since that
 *      payment (for an upgradeable proxy the bytecode can stay identical
 *      while a storage slot — the implementation — changes, so the state
 *      comparison, not the code comparison, is what catches a proxy
 *      implementation swap),
 *   3. no record the service publishes outside the challenge names a
 *      different recipient.
 *
 * A check that could not be completed is NOT a match: a missing method
 * state observation or an incomplete published-record lookup yields
 * NOT_EVALUABLE, never EXPECTED.
 *
 * The record key is the triple (realm, paymentMethod, network). A record
 * made for another payment method, realm or network is a different key and
 * never vouches for this payment — that payment is a first payment.
 *
 * At a first payment for the key there is nothing to compare with. The
 * caller states its policy:
 *
 *   "require-published-binding"  pay only if a published record NAMES the
 *                                recipient (existence alone is not enough)
 *   "record-within-limit"        pay within the amount limit and record
 *   "ask-person"                 hold; ask a person
 *
 * The evaluation runs before a credential is created: a recipient that is
 * not expected carries `credential: "NOT_PERMITTED"`, so a declined
 * recipient produces no credential.
 *
 * This module is offline and side-effect free. The caller supplies the
 * earlier records, the current method-state observation and the published
 * records observation.
 */

export const MPP_BINDING_SCHEMA = "softledger.mpp-binding-verdict.v1";

export const MPP_BINDING_DECISION = Object.freeze({
  EXPECTED: "EXPECTED",
  NOT_EXPECTED: "NOT_EXPECTED",
  NOT_EVALUABLE: "NOT_EVALUABLE",
});

export const MPP_BINDING_BASIS = Object.freeze({
  PRIOR_PAYMENT_RECORD: "PRIOR_PAYMENT_RECORD",
  FIRST_PAYMENT_PUBLISHED_BINDING: "FIRST_PAYMENT_PUBLISHED_BINDING",
  FIRST_PAYMENT_WITHIN_LIMIT: "FIRST_PAYMENT_WITHIN_LIMIT",
});

export const MPP_FIRST_PAYMENT_POLICY = Object.freeze({
  REQUIRE_PUBLISHED_BINDING: "require-published-binding",
  RECORD_WITHIN_LIMIT: "record-within-limit",
  ASK_PERSON: "ask-person",
});

export const MPP_CREDENTIAL = Object.freeze({
  PERMITTED: "PERMITTED",
  NOT_PERMITTED: "NOT_PERMITTED",
});

export const MPP_BINDING_REASON = Object.freeze({
  MATCHES_RECORDED_RECIPIENT: "MATCHES_RECORDED_RECIPIENT",
  FIRST_PAYMENT_PUBLISHED_BINDING_NAMES_RECIPIENT:
    "FIRST_PAYMENT_PUBLISHED_BINDING_NAMES_RECIPIENT",
  FIRST_PAYMENT_WITHIN_LIMIT: "FIRST_PAYMENT_WITHIN_LIMIT",
  RECIPIENT_DIFFERS_FROM_RECORD: "RECIPIENT_DIFFERS_FROM_RECORD",
  SPLIT_RECIPIENT_DIFFERS_FROM_RECORD: "SPLIT_RECIPIENT_DIFFERS_FROM_RECORD",
  METHOD_SPECIFIC_STATE_CHANGED: "METHOD_SPECIFIC_STATE_CHANGED",
  PUBLISHED_BINDING_NAMES_OTHER_RECIPIENT:
    "PUBLISHED_BINDING_NAMES_OTHER_RECIPIENT",
  NO_PUBLISHED_BINDING_NAMES_RECIPIENT:
    "NO_PUBLISHED_BINDING_NAMES_RECIPIENT",
  FIRST_PAYMENT_AMOUNT_EXCEEDS_LIMIT: "FIRST_PAYMENT_AMOUNT_EXCEEDS_LIMIT",
  FIRST_PAYMENT_REQUIRES_PERSON: "FIRST_PAYMENT_REQUIRES_PERSON",
  BINDING_KEY_INVALID: "BINDING_KEY_INVALID",
  RECIPIENT_MISSING: "RECIPIENT_MISSING",
  SPLIT_RECIPIENTS_INVALID: "SPLIT_RECIPIENTS_INVALID",
  PRIOR_RECORD_INVALID: "PRIOR_RECORD_INVALID",
  PRIOR_RECORD_CONFLICT: "PRIOR_RECORD_CONFLICT",
  METHOD_STATE_NOT_RECORDED: "METHOD_STATE_NOT_RECORDED",
  STATE_OBSERVATION_INCOMPLETE: "STATE_OBSERVATION_INCOMPLETE",
  STATE_NOT_COMPARABLE: "STATE_NOT_COMPARABLE",
  PUBLISHED_BINDING_LOOKUP_INCOMPLETE:
    "PUBLISHED_BINDING_LOOKUP_INCOMPLETE",
  PUBLISHED_BINDING_RECORD_INVALID: "PUBLISHED_BINDING_RECORD_INVALID",
  AMOUNT_NOT_COMPARABLE: "AMOUNT_NOT_COMPARABLE",
  FIRST_PAYMENT_POLICY_UNKNOWN: "FIRST_PAYMENT_POLICY_UNKNOWN",
});

export const MPP_BINDING_CHECK = Object.freeze({
  MATCH: "MATCH",
  MISMATCH: "MISMATCH",
  ABSENT: "ABSENT",
  INVALID: "INVALID",
  NOT_EVALUATED: "NOT_EVALUATED",
  UNCHANGED: "UNCHANGED",
  CHANGED: "CHANGED",
  NOT_OBSERVED: "NOT_OBSERVED",
  NOT_RECORDED: "NOT_RECORDED",
  CONSISTENT: "CONSISTENT",
  CONFLICT: "CONFLICT",
  NAMES_RECIPIENT: "NAMES_RECIPIENT",
  NONE_NAMES_RECIPIENT: "NONE_NAMES_RECIPIENT",
  NOT_LOOKED_UP: "NOT_LOOKED_UP",
  WITHIN_LIMIT: "WITHIN_LIMIT",
  EXCEEDS_LIMIT: "EXCEEDS_LIMIT",
  NOT_COMPARABLE: "NOT_COMPARABLE",
});

const DECISIONS_CREDENTIAL = Object.freeze({
  EXPECTED: MPP_CREDENTIAL.PERMITTED,
  NOT_EXPECTED: MPP_CREDENTIAL.NOT_PERMITTED,
  NOT_EVALUABLE: MPP_CREDENTIAL.NOT_PERMITTED,
});

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isStringArray(value) {
  return Array.isArray(value) && value.every(isNonEmptyString);
}

/**
 * Recipient comparison for a network. EVM (eip155) addresses are
 * case-insensitive; every other network is compared byte-for-byte.
 */
export function sameRecipient(a, b, network) {
  if (!isNonEmptyString(a) || !isNonEmptyString(b)) return false;
  if (typeof network === "string" && network.startsWith("eip155:")) {
    return a.toLowerCase() === b.toLowerCase();
  }
  return a === b;
}

/**
 * The record key of an expected-recipient binding: the exact triple
 * (realm, paymentMethod, network). Returns null when any part is missing.
 * The JSON array form keeps the three parts separated without a delimiter
 * that could appear inside a realm.
 */
export function bindingKeyOf(input) {
  const realm = input?.realm;
  const paymentMethod = input?.paymentMethod;
  const network = input?.network;
  if (
    !isNonEmptyString(realm) ||
    !isNonEmptyString(paymentMethod) ||
    !isNonEmptyString(network)
  ) {
    return null;
  }
  return JSON.stringify([realm, paymentMethod, network]);
}

/** Alias: the key under which an earlier-payment recipient record lives. */
export function recipientRecordKey(input) {
  return bindingKeyOf(input);
}

function canonicalizeState(value) {
  const seen = new Set();
  function walk(node) {
    if (node === null) return null;
    if (typeof node === "string" || typeof node === "boolean") return node;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) throw new Error("non-finite number");
      return node;
    }
    if (typeof node !== "object") throw new Error("non-JSON value");
    if (seen.has(node)) throw new Error("cyclic value");
    seen.add(node);
    let out;
    if (Array.isArray(node)) {
      out = node.map(walk);
    } else {
      out = {};
      for (const key of Object.keys(node).sort()) {
        if (node[key] === undefined) continue;
        out[key] = walk(node[key]);
      }
    }
    seen.delete(node);
    return out;
  }
  try {
    return { ok: true, canonical: JSON.stringify(walk(value)) };
  } catch {
    return { ok: false, canonical: null };
  }
}

/**
 * Compare the method-specific state recorded at the earlier payment with
 * the state observed now.
 *
 * `recorded` is the state value stored with the prior record (for example
 * `{ codeHash, implementation }`). `observed` is the caller's observation:
 * `{ completed: true, value: <state> }` when the lookup finished, or
 * `{ completed: false, reason? }` when it did not.
 *
 * A missing observation is NOT a match: it yields NOT_OBSERVED so the
 * caller turns it into NOT_EVALUABLE.
 */
export function assessMethodSpecificState({ recorded, observed } = {}) {
  if (recorded === undefined || recorded === null) {
    return {
      status: MPP_BINDING_CHECK.NOT_RECORDED,
      same: null,
      reason: MPP_BINDING_REASON.METHOD_STATE_NOT_RECORDED,
    };
  }
  if (!observed || typeof observed !== "object" || observed.completed !== true) {
    return {
      status: MPP_BINDING_CHECK.NOT_OBSERVED,
      same: null,
      reason: MPP_BINDING_REASON.STATE_OBSERVATION_INCOMPLETE,
    };
  }
  const left = canonicalizeState(recorded);
  const right = canonicalizeState(observed.value);
  if (!left.ok || !right.ok) {
    return {
      status: MPP_BINDING_CHECK.INVALID,
      same: null,
      reason: MPP_BINDING_REASON.STATE_NOT_COMPARABLE,
    };
  }
  if (left.canonical !== right.canonical) {
    return {
      status: MPP_BINDING_CHECK.CHANGED,
      same: false,
      reason: MPP_BINDING_REASON.METHOD_SPECIFIC_STATE_CHANGED,
    };
  }
  return { status: MPP_BINDING_CHECK.UNCHANGED, same: true, reason: null };
}

/**
 * Assess records the service publishes outside the challenge.
 *
 * `observation` is `{ completed: true, records: [{ source?, recipient }] }`
 * or `{ completed: false, reason? }`. With `requireNamesRecipient: true`
 * (first payment on a "require-published-binding" policy) at least one
 * record must name this recipient and none may name a different one.
 * With `requireNamesRecipient: false` (later payment) a record naming a
 * different recipient is a conflict; an incomplete lookup is never a pass.
 */
export function assessPublishedBindings({
  recipient,
  network,
  observation,
  requireNamesRecipient = false,
} = {}) {
  if (
    !observation ||
    typeof observation !== "object" ||
    observation.completed !== true
  ) {
    return {
      status: MPP_BINDING_CHECK.NOT_LOOKED_UP,
      consistent: false,
      namesRecipient: false,
      reason: MPP_BINDING_REASON.PUBLISHED_BINDING_LOOKUP_INCOMPLETE,
    };
  }
  const records = observation.records ?? observation.bindings;
  if (!Array.isArray(records)) {
    return {
      status: MPP_BINDING_CHECK.INVALID,
      consistent: false,
      namesRecipient: false,
      reason: MPP_BINDING_REASON.PUBLISHED_BINDING_RECORD_INVALID,
    };
  }
  let namesRecipient = false;
  for (const record of records) {
    if (!record || typeof record !== "object" || !isNonEmptyString(record.recipient)) {
      return {
        status: MPP_BINDING_CHECK.INVALID,
        consistent: false,
        namesRecipient: false,
        reason: MPP_BINDING_REASON.PUBLISHED_BINDING_RECORD_INVALID,
      };
    }
    if (sameRecipient(record.recipient, recipient, network)) {
      namesRecipient = true;
    } else {
      return {
        status: MPP_BINDING_CHECK.CONFLICT,
        consistent: false,
        namesRecipient: false,
        reason: MPP_BINDING_REASON.PUBLISHED_BINDING_NAMES_OTHER_RECIPIENT,
      };
    }
  }
  if (requireNamesRecipient && !namesRecipient) {
    return {
      status: MPP_BINDING_CHECK.NONE_NAMES_RECIPIENT,
      consistent: true,
      namesRecipient: false,
      reason: MPP_BINDING_REASON.NO_PUBLISHED_BINDING_NAMES_RECIPIENT,
    };
  }
  return {
    status: requireNamesRecipient
      ? MPP_BINDING_CHECK.NAMES_RECIPIENT
      : MPP_BINDING_CHECK.CONSISTENT,
    consistent: true,
    namesRecipient,
    reason: null,
  };
}

function splitRecipientsMatch(current, recorded, network) {
  const currentList = current ?? [];
  const recordedList = recorded ?? [];
  if (!isStringArray(currentList) || !isStringArray(recordedList)) {
    return { status: MPP_BINDING_CHECK.INVALID, match: false };
  }
  if (currentList.length === 0 && recordedList.length === 0) {
    return { status: MPP_BINDING_CHECK.ABSENT, match: true };
  }
  if (currentList.length !== recordedList.length) {
    return { status: MPP_BINDING_CHECK.MISMATCH, match: false };
  }
  for (let i = 0; i < currentList.length; i += 1) {
    if (!sameRecipient(currentList[i], recordedList[i], network)) {
      return { status: MPP_BINDING_CHECK.MISMATCH, match: false };
    }
  }
  return { status: MPP_BINDING_CHECK.MATCH, match: true };
}

function timestampOf(record) {
  if (typeof record?.recordedAt !== "string") return null;
  const ms = Date.parse(record.recordedAt);
  return Number.isFinite(ms) ? ms : null;
}

function selectPriorRecord(records, key, network) {
  const matching = [];
  for (const record of records) {
    if (!record || typeof record !== "object") continue;
    if (bindingKeyOf(record) !== key) continue;
    matching.push(record);
  }
  if (matching.length === 0) {
    return { status: MPP_BINDING_CHECK.ABSENT, record: null };
  }
  for (const record of matching) {
    if (!isNonEmptyString(record.recipient)) {
      return {
        status: MPP_BINDING_CHECK.INVALID,
        record: null,
        reason: MPP_BINDING_REASON.PRIOR_RECORD_INVALID,
      };
    }
    if (
      record.splitRecipients !== undefined &&
      record.splitRecipients !== null &&
      !isStringArray(record.splitRecipients)
    ) {
      return {
        status: MPP_BINDING_CHECK.INVALID,
        record: null,
        reason: MPP_BINDING_REASON.PRIOR_RECORD_INVALID,
      };
    }
  }
  // Latest record with a usable time wins; without times the last record
  // in the supplied list is the latest.
  let chosen = matching[matching.length - 1];
  let chosenTime = timestampOf(chosen);
  for (const record of matching) {
    const time = timestampOf(record);
    if (time !== null && (chosenTime === null || time >= chosenTime)) {
      chosen = record;
      chosenTime = time;
    }
  }
  for (const record of matching) {
    if (!sameRecipient(record.recipient, chosen.recipient, network)) {
      return {
        status: MPP_BINDING_CHECK.CONFLICT,
        record: null,
        reason: MPP_BINDING_REASON.PRIOR_RECORD_CONFLICT,
      };
    }
  }
  return { status: MPP_BINDING_CHECK.MATCH, record: chosen, reason: null };
}

function toAmount(value) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,77})$/.test(value)) {
    return null;
  }
  return BigInt(value);
}

function baseResult({
  decision,
  reason,
  basis = null,
  key = null,
  firstPayment = false,
  checks = {},
  extra = {},
}) {
  const expected = decision === MPP_BINDING_DECISION.EXPECTED;
  return {
    schema: MPP_BINDING_SCHEMA,
    decision,
    expected,
    payable: expected,
    credential: DECISIONS_CREDENTIAL[decision],
    basis,
    reason,
    key,
    firstPayment,
    checks: {
      record: MPP_BINDING_CHECK.ABSENT,
      recipient: MPP_BINDING_CHECK.NOT_EVALUATED,
      splitRecipients: MPP_BINDING_CHECK.ABSENT,
      methodSpecificState: MPP_BINDING_CHECK.NOT_RECORDED,
      publishedBindings: MPP_BINDING_CHECK.NOT_LOOKED_UP,
      amount: MPP_BINDING_CHECK.NOT_EVALUATED,
      ...checks,
    },
    ...extra,
  };
}

/**
 * Create the record a client keeps after a payment it made, so the next
 * payment to the same (realm, paymentMethod, network) key can compare
 * against it.
 */
export function createRecipientRecord(input) {
  const key = bindingKeyOf(input);
  if (!key) {
    throw new Error(`MPP_BINDING_INVALID:${MPP_BINDING_REASON.BINDING_KEY_INVALID}`);
  }
  if (!isNonEmptyString(input?.recipient)) {
    throw new Error(`MPP_BINDING_INVALID:${MPP_BINDING_REASON.RECIPIENT_MISSING}`);
  }
  if (
    input.splitRecipients !== undefined &&
    input.splitRecipients !== null &&
    !isStringArray(input.splitRecipients)
  ) {
    throw new Error(
      `MPP_BINDING_INVALID:${MPP_BINDING_REASON.SPLIT_RECIPIENTS_INVALID}`,
    );
  }
  const state = canonicalizeState(input.methodSpecificState);
  if (!state.ok) {
    throw new Error(
      `MPP_BINDING_INVALID:${MPP_BINDING_REASON.STATE_NOT_COMPARABLE}`,
    );
  }
  let recordedAt = null;
  if (input.recordedAt !== undefined) {
    if (typeof input.recordedAt !== "string" || !Number.isFinite(Date.parse(input.recordedAt))) {
      throw new Error(`MPP_BINDING_INVALID:PRIOR_RECORD_INVALID`);
    }
    recordedAt = input.recordedAt;
  }
  return Object.freeze({
    key,
    realm: input.realm,
    paymentMethod: input.paymentMethod,
    network: input.network,
    recipient: input.recipient,
    ...(input.splitRecipients !== undefined && input.splitRecipients !== null
      ? { splitRecipients: Object.freeze([...input.splitRecipients]) }
      : {}),
    methodSpecificState: JSON.parse(state.canonical),
    ...(input.paymentId !== undefined ? { paymentId: input.paymentId } : {}),
    ...(recordedAt !== null ? { recordedAt } : {}),
  });
}

/**
 * Evaluate whether the recipient presented by the current challenge is
 * expected for this client.
 *
 * @param {{
 *   realm: string,
 *   paymentMethod: string,
 *   network: string,
 *   recipient: string,
 *   splitRecipients?: string[],
 *   priorRecords?: object[],
 *   methodState?: { completed: boolean, value?: unknown },
 *   publishedBindings?: { completed: boolean, records?: object[], bindings?: object[] },
 *   firstPaymentPolicy?: "require-published-binding" | "record-within-limit" | "ask-person",
 *   amountMinor?: string,
 *   amountLimitMinor?: string
 * }} input
 */
export function evaluateExpectedRecipient(input) {
  const key = bindingKeyOf(input);
  if (!key) {
    return baseResult({
      decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
      reason: MPP_BINDING_REASON.BINDING_KEY_INVALID,
    });
  }
  const { realm, paymentMethod, network, recipient } = input;
  if (!isNonEmptyString(recipient)) {
    return baseResult({
      decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
      reason: MPP_BINDING_REASON.RECIPIENT_MISSING,
      key,
    });
  }
  if (
    input.splitRecipients !== undefined &&
    input.splitRecipients !== null &&
    !isStringArray(input.splitRecipients)
  ) {
    return baseResult({
      decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
      reason: MPP_BINDING_REASON.SPLIT_RECIPIENTS_INVALID,
      key,
    });
  }

  const priorRecords = Array.isArray(input.priorRecords) ? input.priorRecords : [];
  const prior = selectPriorRecord(priorRecords, key, network);

  if (prior.status === MPP_BINDING_CHECK.INVALID) {
    return baseResult({
      decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
      reason: MPP_BINDING_REASON.PRIOR_RECORD_INVALID,
      key,
      checks: { record: MPP_BINDING_CHECK.INVALID },
    });
  }
  if (prior.status === MPP_BINDING_CHECK.CONFLICT) {
    return baseResult({
      decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
      reason: MPP_BINDING_REASON.PRIOR_RECORD_CONFLICT,
      key,
      checks: { record: MPP_BINDING_CHECK.CONFLICT },
    });
  }

  if (prior.status === MPP_BINDING_CHECK.MATCH) {
    const record = prior.record;
    const checks = {
      record: MPP_BINDING_CHECK.MATCH,
      recipient: MPP_BINDING_CHECK.NOT_EVALUATED,
      splitRecipients: MPP_BINDING_CHECK.ABSENT,
      methodSpecificState: MPP_BINDING_CHECK.NOT_RECORDED,
      publishedBindings: MPP_BINDING_CHECK.NOT_LOOKED_UP,
      amount: MPP_BINDING_CHECK.NOT_EVALUATED,
    };
    if (!sameRecipient(record.recipient, recipient, network)) {
      checks.recipient = MPP_BINDING_CHECK.MISMATCH;
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EXPECTED,
        reason: MPP_BINDING_REASON.RECIPIENT_DIFFERS_FROM_RECORD,
        key,
        checks,
      });
    }
    checks.recipient = MPP_BINDING_CHECK.MATCH;

    const splits = splitRecipientsMatch(
      input.splitRecipients,
      record.splitRecipients,
      network,
    );
    checks.splitRecipients = splits.status;
    if (splits.status === MPP_BINDING_CHECK.INVALID) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
        reason: MPP_BINDING_REASON.SPLIT_RECIPIENTS_INVALID,
        key,
        checks,
      });
    }
    if (!splits.match) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EXPECTED,
        reason: MPP_BINDING_REASON.SPLIT_RECIPIENT_DIFFERS_FROM_RECORD,
        key,
        checks,
      });
    }

    const state = assessMethodSpecificState({
      recorded: record.methodSpecificState,
      observed: input.methodState,
    });
    checks.methodSpecificState = state.status;
    if (state.status === MPP_BINDING_CHECK.NOT_RECORDED) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
        reason: MPP_BINDING_REASON.METHOD_STATE_NOT_RECORDED,
        key,
        checks,
      });
    }
    if (state.status === MPP_BINDING_CHECK.NOT_OBSERVED) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
        reason: MPP_BINDING_REASON.STATE_OBSERVATION_INCOMPLETE,
        key,
        checks,
      });
    }
    if (state.status === MPP_BINDING_CHECK.INVALID) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
        reason: MPP_BINDING_REASON.STATE_NOT_COMPARABLE,
        key,
        checks,
      });
    }
    if (state.status === MPP_BINDING_CHECK.CHANGED) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EXPECTED,
        reason: MPP_BINDING_REASON.METHOD_SPECIFIC_STATE_CHANGED,
        key,
        checks,
      });
    }

    const published = assessPublishedBindings({
      recipient,
      network,
      observation: input.publishedBindings,
      requireNamesRecipient: false,
    });
    checks.publishedBindings = published.status;
    if (published.reason !== null) {
      const decision =
        published.status === MPP_BINDING_CHECK.CONFLICT
          ? MPP_BINDING_DECISION.NOT_EXPECTED
          : MPP_BINDING_DECISION.NOT_EVALUABLE;
      return baseResult({
        decision,
        reason: published.reason,
        key,
        checks,
      });
    }

    return baseResult({
      decision: MPP_BINDING_DECISION.EXPECTED,
      reason: MPP_BINDING_REASON.MATCHES_RECORDED_RECIPIENT,
      basis: MPP_BINDING_BASIS.PRIOR_PAYMENT_RECORD,
      key,
      checks,
      extra: { matchedPaymentId: record.paymentId ?? null },
    });
  }

  // No record for this exact (realm, paymentMethod, network) key: a first
  // payment for the key. A record under another payment method, realm or
  // network is a different key and is deliberately not consulted.
  const checks = {
    record: MPP_BINDING_CHECK.ABSENT,
    recipient: MPP_BINDING_CHECK.NOT_EVALUATED,
    splitRecipients: MPP_BINDING_CHECK.ABSENT,
    methodSpecificState: MPP_BINDING_CHECK.NOT_RECORDED,
    publishedBindings: MPP_BINDING_CHECK.NOT_LOOKED_UP,
    amount: MPP_BINDING_CHECK.NOT_EVALUATED,
  };
  const policy = input.firstPaymentPolicy;

  if (policy === MPP_FIRST_PAYMENT_POLICY.REQUIRE_PUBLISHED_BINDING) {
    const published = assessPublishedBindings({
      recipient,
      network,
      observation: input.publishedBindings,
      requireNamesRecipient: true,
    });
    checks.publishedBindings = published.status;
    if (published.status === MPP_BINDING_CHECK.NOT_LOOKED_UP) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
        reason: published.reason,
        key,
        firstPayment: true,
        checks,
      });
    }
    if (published.status === MPP_BINDING_CHECK.INVALID) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
        reason: published.reason,
        key,
        firstPayment: true,
        checks,
      });
    }
    if (published.status === MPP_BINDING_CHECK.CONFLICT) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EXPECTED,
        reason: published.reason,
        key,
        firstPayment: true,
        checks,
      });
    }
    if (published.status === MPP_BINDING_CHECK.NONE_NAMES_RECIPIENT) {
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EXPECTED,
        reason: published.reason,
        key,
        firstPayment: true,
        checks,
      });
    }
    return baseResult({
      decision: MPP_BINDING_DECISION.EXPECTED,
      reason: MPP_BINDING_REASON.FIRST_PAYMENT_PUBLISHED_BINDING_NAMES_RECIPIENT,
      basis: MPP_BINDING_BASIS.FIRST_PAYMENT_PUBLISHED_BINDING,
      key,
      firstPayment: true,
      checks,
    });
  }

  if (policy === MPP_FIRST_PAYMENT_POLICY.RECORD_WITHIN_LIMIT) {
    const amount = toAmount(input.amountMinor);
    const limit = toAmount(input.amountLimitMinor);
    if (amount === null || limit === null) {
      checks.amount = MPP_BINDING_CHECK.NOT_COMPARABLE;
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
        reason: MPP_BINDING_REASON.AMOUNT_NOT_COMPARABLE,
        key,
        firstPayment: true,
        checks,
      });
    }
    if (amount > limit) {
      checks.amount = MPP_BINDING_CHECK.EXCEEDS_LIMIT;
      return baseResult({
        decision: MPP_BINDING_DECISION.NOT_EXPECTED,
        reason: MPP_BINDING_REASON.FIRST_PAYMENT_AMOUNT_EXCEEDS_LIMIT,
        key,
        firstPayment: true,
        checks,
      });
    }
    checks.amount = MPP_BINDING_CHECK.WITHIN_LIMIT;
    // A completed published-record lookup that names another recipient
    // still blocks a first payment; an absent lookup is not required here.
    if (
      input.publishedBindings &&
      typeof input.publishedBindings === "object" &&
      input.publishedBindings.completed === true
    ) {
      const published = assessPublishedBindings({
        recipient,
        network,
        observation: input.publishedBindings,
        requireNamesRecipient: false,
      });
      checks.publishedBindings = published.status;
      if (published.status === MPP_BINDING_CHECK.CONFLICT) {
        return baseResult({
          decision: MPP_BINDING_DECISION.NOT_EXPECTED,
          reason: published.reason,
          key,
          firstPayment: true,
          checks,
        });
      }
      if (published.status === MPP_BINDING_CHECK.INVALID) {
        return baseResult({
          decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
          reason: published.reason,
          key,
          firstPayment: true,
          checks,
        });
      }
    }
    return baseResult({
      decision: MPP_BINDING_DECISION.EXPECTED,
      reason: MPP_BINDING_REASON.FIRST_PAYMENT_WITHIN_LIMIT,
      basis: MPP_BINDING_BASIS.FIRST_PAYMENT_WITHIN_LIMIT,
      key,
      firstPayment: true,
      checks,
    });
  }

  if (policy === MPP_FIRST_PAYMENT_POLICY.ASK_PERSON) {
    return baseResult({
      decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
      reason: MPP_BINDING_REASON.FIRST_PAYMENT_REQUIRES_PERSON,
      key,
      firstPayment: true,
      checks,
    });
  }

  return baseResult({
    decision: MPP_BINDING_DECISION.NOT_EVALUABLE,
    reason: MPP_BINDING_REASON.FIRST_PAYMENT_POLICY_UNKNOWN,
    key,
    firstPayment: true,
    checks,
  });
}
