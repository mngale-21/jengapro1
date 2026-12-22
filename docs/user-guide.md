# Using JengaPro locally

## Set up a company and team

1. Sign in as the demo platform administrator. Create a company with a unique slug and an owner email. Check Email log and ask the owner to open the email. Configure SMTP in the README before inviting users. The platform account has no automatic access to that company's sites or expenses.
2. Open the invitation in a separate browser profile within 48 hours. Choose a name and password. Existing users must enter their current password to accept a new company membership. The token works once.
3. As owner, open Settings to invite colleagues. Assign their role and project or site. Storekeepers and supervisors need site assignments. Use a full project assignment for a project manager or accountant who needs project financials.
4. Use the account menu to switch between active memberships. Switching rotates the session. Revocation and suspension take effect on the next request.
5. Password reset returns a generic response to protect account privacy. Use the reset email within 15 minutes. Completion invalidates all previous sessions. In local development with SMTP missing, the existing private recovery file is also available in `.local/outbox`. Protect the entire directory as a secret.
6. In Settings, search for an employee to edit the company profile, permissions and assignments. Suspend to revoke current company access, reactivate for a new login, or archive to retain history. Resending a pending invitation invalidates the previous link.

## Open a project

The owner creates a draft project and sites and assigns the team. A project manager needs project-wide access to plan. An engineer proposes technical quantities. The manager prepares packages with responsible people, dates, planned quantities, units and weights. In **Tasks**, plan dependencies and assign work. Submit the final baseline at 100%. The owner reviews it.

The manager prepares the budget, then submits it for accountant review. The accountant can recommend approval, request corrections or reject. The owner gives final approval. Use a separate revision to change an approved budget. Activate after approval. Employees update tasks, attach evidence and submit work for verification. A manager can return or accept work. The official project percentage comes from approved daily quantities weighted by work package.

Resolve open tasks, milestones, payments and movements. The manager submits the completed project for owner approval. Check Notifications for updates and Reports for the completion record.

## Check a payment

On the synthetic Masaki project, sign in as manager to review the submitted cement request. Inspect the supporting PDF, budget impact and projected cash. Record the reason for approval or rejection. The requester cannot approve the request. Rejected expenses require a new revision.

An accountant can record funding with a source, reference, date, positive amount and evidence. Posting funding increases cash. It leaves the approved budget unchanged. For approved expenses, use the accountant to attach payment proof and enter the payment reference and method. Post a full payment once. Correct it with a linked full reversal and a reason. The original entry stays visible.

In Kiswahili, **rasimu** ni ombi unaloweza kurekebisha. **Idhini** inaweka kiasi cha matumizi pembeni kwenye bajeti. Ukirekodi malipo rasmi, fedha hupungua mara moja. Linganisha salio la fedha na bajeti iliyobaki kwenye dashboard na ripoti.

## Track materials

The engineer submits a material request and the manager authorizes it. With sufficient stock, issue against that request. With a shortage, the storekeeper opens a procurement request. Procurement collects quotes and uploads evidence. The accountant verifies the quote against an approved budget line. An independent approver reserves the amount. Procurement issues a purchase order. The storekeeper posts the matching full receipt. The accountant posts payment against the existing approved expense with payment proof.

As storekeeper, register a supplier and material with its base unit. Use Movements to receive a delivery with quantity, unit cost, reference and evidence. Post the receipt before issuing stock. Issue to a work package with a recipient and reason. Return unused stock against its original issue. A delivery alone does not create an expense.

For transfers, choose distinct sites in the same project. Dispatch decreases source stock and opens an in-transit quantity. Receive at the destination once. Cancel only before dispatch. For stock discrepancies, submit a physical count with evidence for independent review. Record a new count if stock changes during review.

## Publish progress

A supervisor or site engineer enters work done, manpower, safety notes, blockers, quantities and optional JPG or PNG photos. Submit the report for review. Only approved increments contribute to weighted progress. Correct a report through a revision. Publication marks approved content for future controlled sharing. There is no public client portal in this release.

## Verify reports

Choose one project and a report type. Finance, movement, progress and audit reports support date filters. Preview the result before downloading an A4 PDF or XLSX. For reconciliation compare identical projects, statuses and time ranges. Counts and money have different units, so stock quantities across different materials are not added together. If a report exceeds 5,000 rows, narrow its date range. Use a PDF when the value exceeds the spreadsheet's safe precision.

A 403 indicates a role restriction, 404 can mean a resource outside the current scope, and 409 can mean a stale version, duplicate reference or business conflict. Refresh the record before resubmitting a changed request.
