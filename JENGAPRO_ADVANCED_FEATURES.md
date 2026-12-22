# JengaPro — Advanced features and roadmap
**Evodi Technologies | Project 04 | Proposed addendum v1.0 | 18 December 2026**

## Objective
Expand JengaPro from contractor operations into a construction management product for both contractors and individual property owners. Improve cost transparency, material accountability, procurement, quality and remote oversight. These are proposed requirements, not validated customer demand.

## Instructions to the coding agent
Read AGENTS.md and JENGAPRO_SPEC.md before this addendum. The existing spec and milestone gates remain authoritative. Do not change their P0 scope automatically. Treat this document as a proposed post-P0 backlog; discuss each change with Evodi and obtain approval before implementation. Do not commit, push, deploy, install packages or provision services without following AGENTS.md.

## A. Proposed new capabilities
| ID | Feature | Expected behavior | Priority after P0 |
|---|---|---|---|
| ADV-01 | Material variance monitoring | Compare approved material allowance for a work package to net posted consumption; show quantity, percentage and explanation requests. A variance is a review signal, not evidence of theft. | High |
| ADV-02 | Expense anomaly alerts | Flag unusual spending, duplicate reference patterns and configurable category variances. Show reasons and underlying transactions; authorized staff review and dismiss alerts. Extend existing budget controls, never silently block valid transactions. | High |
| ADV-03 | Supplier comparison | Record competing quotations, unit prices, delivery cost, validity and lead time; compare like-for-like units and total cost. | High |
| ADV-04 | Quotation generator | Produce itemized, versioned quotations with labor, materials, quantities, prices, validity, terms and printable PDF. Accepted quotes require explicit approval before becoming a budget. | High |
| ADV-05 | Change orders | Record requested scope changes, cost/time impacts, client decision and approved baseline revision; preserve originals and approval history. | High |
| ADV-06 | Equipment register | Track owned/rented equipment, assignments, rental periods, operating costs and planned maintenance. Prevent double assignment where relevant. | Medium |
| ADV-07 | Receipt OCR | Extract suggested supplier, date, amounts and reference from an uploaded receipt. Require human review before saving; never post financial transactions automatically. | Medium |
| ADV-08 | Quality inspection | Maintain inspection checklists, defects, photos, responsible person, due date, remediation evidence and authorized closeout. Not a substitute for professional inspection. | High |
| ADV-09 | Contract register | Store private, versioned contracts, key dates, obligations and renewal reminders with scoped access. | Medium |
| ADV-10 | Project handover | Produce a completion checklist, unresolved defects list, approved milestone summary and downloadable handover pack. | Medium |
| ADV-11 | JengaPro Home | Offer a simplified owner workspace for an individual building a home: budget, funding, spending, materials, tasks, photos and approved progress reports. Reuse the existing tenant/isolation and ledger architecture; do not duplicate the backend. | High |

## B. Existing future features to refine (not new)
- BOQ import and purchase orders: connect planned quantities, procurement and received deliveries without double-counting expenses.
- Offline sync: start with protected local drafts; design conflict handling, idempotency and permission rechecks before offline transactions.
- GPS: optional consensual site-location evidence; never imply location alone verifies progress.
- AI forecasting: begin with transparent rule-based forecasts; validate forecasts against historical data before relying on AI predictions.
- Mobile money: defer until provider, permissions, cost and reconciliation requirements are verified. Use approved provider integrations and verified idempotent callbacks; no payment custody in the baseline.
- Mobile application: consider only after testing responsive web/PWA adoption.

## C. Delivery phases
1. **Foundation:** complete approved original P0 milestones and test tenant isolation, financial accuracy, stock ledgers and progress reporting.
2. **Competitive upgrades:** validate ADV-01 through ADV-05, ADV-08 and ADV-11 with contractors/property owners; select a small implementation slice.
3. **Advanced operations:** equipment, contracts, handover, offline workflows, OCR, forecasting and payment integrations, subject to evidence and separate approval.
4. **Expansion:** mobile application and enterprise integrations only if justified.

## D. Non-negotiable acceptance
- Role, tenant and resource permissions on every API, attachment and export.
- Immutable posted records, explicit approvals, decimal arithmetic, transaction integrity and auditable revisions.
- No fake numbers or fabricated test results. Human review for anomaly alerts, OCR and AI-generated suggestions.
- Responsive EN/SW interface, TZS, low-bandwidth usability and clear loading/error states.
- For each approved feature: document rules, data model, API, UI, tests, actual results, risks and a suggested manual commit. Stop for Evodi's review.

## Agent start message
Read AGENTS.md, JENGAPRO_SPEC.md and JENGAPRO_ADVANCED_FEATURES.md. Treat this addendum as a proposed backlog. Keep the original P0 requirements unchanged, explain the priorities and dependencies, and propose only the next approved slice. Wait for my approval before edits. I will review, commit and push manually.
