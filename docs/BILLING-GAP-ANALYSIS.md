# Billing gap analysis (December 2026)

A short review of MedSync's medical billing against a typical US physician-practice workflow:
what exists, what this round added, and what is still missing.

## Already in place

| Step | Where |
| --- | --- |
| Eligibility (270/271), single and batch | Insurance & Eligibility, Batch Eligibility |
| Charge capture, coding queue, coder queries | Medical Coding, Charge Entry |
| Claim scrubbing and payer rules | Claim Rules |
| Professional and institutional claims (837P/837I), secondary claims | Claims, Electronic Claims |
| Acknowledgements (999), claim status (276/277) | Clearinghouse Files |
| Remittance posting (835), denials and appeals | Payments & Remittances, Rejections & Denials |
| Prior authorizations, payer contracts and expected payment | Prior Authorizations, Payer Contracts |
| Patient statements, invoices, payment plans, card payments and autopay | Patient Invoices, Payment Plans |
| Accounts receivable, reconciliation, reports | Accounts Receivable, Reconciliation, Reports |
| UB-04 print, superbill | Claim pages |

## Gaps found and closed in this round

| Gap | Change |
| --- | --- |
| The CMS-1500 print left boxes 10a-d, 11a-b, 14-16, 18-20, 22 (for voids), 24A "to", 24C, 31 date and 32 (other facility) blank or fixed | They can be filled in, are checked, and are saved with the claim. The page lists required boxes still empty. |
| Billers had no single view of a patient's clinical record for coding | Medical Chart: details, problems, medications, allergies, signed notes, diagnoses, procedures and claims. Every view is audited. |
| ICD-10 codes could only be searched inside a visit | ICD-10 Lookup page (official CMS ICD-10-CM and HCPCS files), with "Add to a visit". |
| No help choosing diagnosis codes | Suggestions from the problem list and earlier visits. A person must add them; nothing is coded automatically. |
| Billers couldn't import, export or print patients | Export (CSV/Excel, columns by role), import (CSV/Excel) and a printable details page. |

## Still missing

| Gap | Why it isn't built | What it needs |
| --- | --- | --- |
| Sending claims to payers automatically | Needs a clearinghouse contract (for example Availity, Change Healthcare, Office Ally) and its connection details | Today 837 files are downloaded and uploaded to the clearinghouse by hand; responses are uploaded back the same way |
| Real-time eligibility | Same clearinghouse connection | — |
| CPT descriptions | CPT is licensed by the AMA | An AMA license; codes can still be typed in |
| NCCI edits and medically-unlikely-edit checks | Quarterly CMS tables not yet imported | Import of the free CMS NCCI files |
| Importing the Medicare physician fee schedule | Not yet built | The practice's own fee schedule and payer contracts are entered by hand today |

MedSync doesn't send claims to payers by itself. It creates the files, and staff send them through their clearinghouse.
