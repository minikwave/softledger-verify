# What stays closed (private retained list)

This repository is the **open-core verification layer** of SoftLedger. It is
deliberately narrow: pure verdict helpers, record schemas and conformance
vectors that let any party reproduce a decision. Everything that runs a
business, holds customer context, or creates commercial leverage stays in the
private repositories.

## Never included in this repository

### 1. Corporate card and account orchestration

- Card program integration, issuer and processor connections, virtual card
  lifecycle, account provisioning and custody flows.
- Payment rail adapters (bank, card, wallet, stablecoin execution, on-ramp and
  off-ramp), execution workers and signer services.
- Approval UI, agent enrollment, customer-facing APIs and back-office
  workflows that turn a verdict into an authorized spend.

### 2. Limit and risk policy engine

- Spend limits, budget reservation and consumption, credit decisions, risk
  scoring, velocity rules, merchant category controls and policy tuning.
- Internal policy rule sets, thresholds, scoring weights and risk models.
- Reconciliation exception handling and dispute operations that depend on
  customer contracts.

### 3. Multi-tenant settlement dashboard

- Settlement console, merchant onboarding, tenant isolation, operator roles,
  audit viewers and reporting surfaces.
- Live ledger data, journal entries, account balances, customer records and
  settlement statements.
- Internal runbooks, incident procedures, SLA terms, pricing and commercial
  playbooks.

### 4. Tax and ERP connectors

- Tax calculation, invoicing, VAT/GST handling and filing integrations.
- ERP, accounting-system and bank-statement connectors, partner schemas and
  customer-specific mappings.

### 5. Customer data, environment and keys

- Customer and counterparty names, account identifiers, email addresses,
  phone numbers, addresses and contract terms.
- Environment variables, deployment URLs, internal hostnames, database and
  queue connection strings.
- API keys, webhook signing secrets, private keys, seed phrases, certificates,
  tokens and any credential material.
- Partner names, negotiation records, internal product names and internal
  chain or network identifiers.

## Rule for future contributions

A change belongs in the public package only if it is:

1. a pure decision or record shape that a third party can recompute from
   public inputs, and
2. backed by a vector that reproduces the decision without any private data or
   network access.

Anything that fails either test stays in the private repositories. The public
package intentionally contains no stub or empty stand-in for the closed layers.
