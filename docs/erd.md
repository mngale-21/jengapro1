# JengaPro — Logical ERD for P0

This sketch groups the relationships from [the specification](../JENGAPRO_SPEC.md) §§04–09 and 13. Read it alongside the [scope](m0-scope.md) and [architecture decision](adr/0001-architecture.md). The diagrams show selected links. Field lists, physical keys and migrations remain for later review.

Read each line from left to right. `||` means exactly one, `o{` means zero or more and `|o` on the left means zero or one. For example, a company can have many projects and each project belongs to one company.

## Identity and assignment

```mermaid
erDiagram
    Company ||--o{ Membership : has
    User ||--o{ Membership : holds
    User ||--o{ Session : opens
    Company ||--o{ Invite : issues
    Company ||--o{ Subscription : has
    Plan ||--o{ Subscription : defines
    Company ||--o{ Project : owns
    Project ||--o{ Site : contains
    Membership ||--o{ Assignment : receives
    Project ||--o{ Assignment : scopes
    Site |o--o{ Assignment : narrows
    Company ||--o{ AuditLog : records
    Company ||--o{ IdempotencyRecord : scopes
```

- Each `(companyId, userId)` has at most one membership and one P0 role. Validate the active membership and company status on every tenant request. Platform administration alone grants no tenant access.
- Owners and company admins cover their company. Other roles require the correct assignment. A site assignment must match both the project and company. An assignment to project A cannot grant access to a site in project B, even in the same company.
- Use UUIDs and carry `companyId` on tenant rows. Use composite foreign keys where practical and verify scope in services. Scope retry keys by company, actor and route. Store the request hash and result for replay checks.

## Budgets and cash

```mermaid
erDiagram
    Project ||--o{ BudgetRevision : versions
    BudgetRevision ||--o{ BudgetLine : contains
    BudgetLine ||--o{ Expense : classifies
    Site ||--o{ Expense : incurs
    Expense ||--o{ ExpenseEvent : records
    Project ||--o{ FundingEvent : receives
    Expense |o--o{ Approval : requests
    BudgetRevision |o--o{ Approval : requests
```

- Each approval targets exactly one subject and revision. The requester cannot approve it. Keep line codes stable across revisions and unique within each project budget version. Validate the expense site and line against the same project.
- Posted funding changes cash. Only approved budget revisions change the budget limit. Approved unpaid expenses reserve budget. Posting an approved expense records one full payment and reduces cash once. A single linked full reversal preserves the original event.
- Use decimal arithmetic and PostgreSQL `numeric(18,2)` for money. Recheck budget and cash inside the posting transaction. Require documented, authorized exceptions. Reject duplicate funding references within a company and funding source.

## Inventory

```mermaid
erDiagram
    Company ||--o{ Material : catalogs
    Company ||--o{ Supplier : registers
    Site ||--o{ StockBalance : holds
    Material ||--o{ StockBalance : identifies
    Site ||--o{ Movement : records
    Material ||--o{ Movement : tracks
    Supplier |o--o{ Movement : supplies
    Site ||--o{ Transfer : dispatches
    Site ||--o{ Transfer : receives
    Transfer |o--o{ Movement : groups
```

- Keep one balance per `(companyId, siteId, materialId)`. Use `numeric(18,3)` for quantities. Update the balance and append the posted movement atomically. Concurrent issues cannot make stock negative. Returns link to an issue and cannot exceed its issued quantity in total.
- Transfers connect distinct sites in one project. Dispatch moves stock from the source to in-transit. Receipt moves it to the destination. Apply each step once. Receiving material never posts an expense automatically.

## Progress and private evidence

```mermaid
erDiagram
    Project ||--o{ WorkPackage : defines
    Project ||--o{ Milestone : schedules
    Site ||--o{ DailyReport : logs
    DailyReport ||--o{ ProgressEntry : contains
    WorkPackage ||--o{ ProgressEntry : measures
    Project ||--o{ Attachment : scopes
```

- Keep one submitted report per site and date with revision history. Count only approved increments against packages in that project. Weight each completion fraction by its baseline weight. Weights total 100%. Without an active baseline, display “Not configured”.
- Link private evidence to its authorized record, such as a report, expense, funding entry or movement. Check the company, project and relevant site before access. A publication flag alone does not grant download access.

## Rules shared by finance and inventory

Send money and quantities as decimal strings. Preserve posted ledgers and audit changes. Correct posted records with linked compensating events.
