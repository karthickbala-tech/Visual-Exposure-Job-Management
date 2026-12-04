# Visual Exposure: complete test flow (Development)

Checked on 3 Dec 2026 against `docs/FSD.md`, the Creator profiles in `Projects.ds` and the code: permissions `lib/authz.js`, menu `web/src/navConfig.ts`, task stages `lib/domain/stages.js`, task rules `lib/services/tasks.js`, job rules `lib/services/jobs.js`, and every page in `web/src/pages`.

How to use it: do Part A once, then Part B (one job through every role), then Part C (every screen as admin), then Part D (each role), then Part E (common checks for every role). Part F lists what is **expected** to be missing, so it is not reported as a bug. Write down the job name, task names and the time of anything that fails, with a screenshot.

---

## Part A. Set-up (once)

| # | Do | Check |
|---|---|---|
| A1 | In Catalyst Authentication, have one test user per role: admin, project_manager, fab_manager, install_coordinator, second_ic, installer (two users: A and B), fab_worker, workshop, designer, contractor, viewer | One email can hold only one role, so each needs its own address |
| A2 | As admin, People > add a person for each test user with the **same email** and the matching primary role | Each user signs in and sees their own name in the sidebar |
| A3 | Admin > Settings: check workshop job, PCBU defaults, pay period, expiry reminder days, issue routing (department managers, inform-also) | Saved; "Settings saved" |
| A4 | Admin > Integrations | CRM row shows connected or not; MDM shows "not set up" until the token is added (expected) |
| A5 | Admin > Email log | Empty or recent entries. If emails show "No sender address set up", `MAIL_FROM` is missing on the functions |

Free plan: each page load and save costs requests (`docs/REQUEST_BUDGET.md`), and email is 100 a month. Run each flow once; don't create many issues or close many jobs.

---

## Part B. One job through every role (end to end)

| # | Log in as | Do | Expected result | FSD |
|---|---|---|---|---|
| B1 | admin | Jobs > Add job with Job Name empty | Submit stays greyed out until Job Name is filled; nothing is saved. On Edit job, Expected finish and VE server folder are also required ("Please fill the mandatory fields") | JOB-7 |
| B2 | admin | Fill in name, subject, expected finish, stage Preparation, VE server file location, site; save | Job saved, shows in Jobs > All and Preparation | JOB-2 |
| B3 | admin | Open the job | Header (name, stage, folder links, completion gauge, required and agreed fab finish), KPI blocks Design / Fab / Install, location, signs, three task tables. Cost and profit fields visible. CRM deal link and created date editable | JOB-3, JOB-8 |
| B4 | project_manager | Open the same job, Edit | Can edit; **no** cost, profit or purchase fields; CRM deal and created date read only | JOB-8, JOB-9 |
| B5 | project_manager | On the job add one Design, one Fabrication and one Install task | Each appears in its table with stage To be Assigned (design) or Awaiting Scheduling (fab, install) | JOB-4 |
| B6 | project_manager | Add a subtask under the fab task | Shows under its parent | FAB-2 |
| B7 | project_manager | Design task > move to Assigned with nobody on it | Refused: needs a designer | DES-1 |
| B8 | project_manager | Put the designer on the design task, move to Assigned | Assigned; task in the designer's list | TSK-3 |
| B9 | designer | Dashboard > open the design task > In Progress | Only their own tasks visible | |
| B10 | designer | Attach a design file, add notes, then Awaiting Submission > Manager Review | File in the task's files; stage Manager Review; PM gets the approval email (Email log) | TSK-5 |
| B11 | project_manager | Design task: Approved & Completed while no hours are booked | Refused: "Book hours on this design task before it can be completed" | DES-2 |
| B12 | project_manager | Reopen with no comment, then with a comment | Without comment refused; with comment, stage Reopen | TSK-2 |
| B13 | designer | See the comment in the task history; book hours on the design task from Hours > Add a past shift (a design task has no hours box on its own page); In Progress > Awaiting Submission > Manager Review | Comment visible; booked hours show on the task; stage Manager Review | DES-2 |
| B14 | project_manager | Approve (Approved & Completed) | Completed; job Design KPI updates | JOB-6 |
| B15 | fab_manager | Fab task > Scheduled with no date or team leader | Refused: not ready | TSK-3 |
| B16 | fab_manager | Set date, team leader = fab worker, Scheduled | Scheduled; a pre-job and post-job checklist made for the fab worker | TSK-3 |
| B17 | fab_worker | Dashboard: hours-not-filled tiles, my calendar, my checklists. Open the fab task > In Progress > pre-job checklist | Only own tasks. Mandatory yes/no questions must be answered | HRS-4, CHK-4 |
| B18 | fab_worker | Post-job checklist, shift form: try 15 h, then 17 h, then unbilled more than worked | 15 h asks to confirm, 17 h refused, unbilled over worked refused | CHK-6 |
| B19 | fab_worker | Enter normal hours, finish post-job, move task to Manager Review | Manager Review; fab manager gets approval email | |
| B20 | fab_manager | Approve with OH&S Yes or management review ticked | Completed; email to the department manager; booked hours on task and job | INS-5, TSK-4 |
| B21 | install_coordinator | Install task: date, team leader installer A, member installer B > Scheduled | Checklists made for A and B; the task has a SWMS | TSK-3, SW-1 |
| B22 | install_coordinator | Open the SWMS: work activity, hazards, PPE, PM sign | Status Created > PM Signed; PDF downloads | SW-2, SW-4 |
| B23 | installer B | SWMS: Add my declaration **before** the team leader signs | Declaration saved (Crew 1/2). After the team leader signs, the SWMS is locked and takes no new declarations | SW-3 |
| B24 | installer A | Pre-job checklist (team leader questions): try to finish before signing the SWMS, then sign as team leader and finish pre-job | Before signing: refused (`swms_required`). After: SWMS TL Signed; task sub-stage On Site | INS-2, INS-4 |
| B25 | installer B | Pre-job checklist (member questions) | Fewer questions than A | CHK-1 |
| B26 | installer A | Move to Manager Review before anyone did post-job | Refused: "Closure step still open for …" | INS-3 |
| B27 | installer B | Post-job checklist with hours, photo question | Photo uploads in place | CHK-8 |
| B28 | installer A | Post-job checklist, management review = Yes, hours | Sub-stage Finished On Site; a Low priority issue raised for the installation manager; any hired equipment released | CHK-5, EQP-2 |
| B29 | installer A | Move to Manager Review | Allowed now | |
| B30 | project_manager | Job page: Close job while the install task is in Manager Review | Refused | JOB-5 |
| B31 | project_manager | Approve the install task, rate the crew (1 to 5) | Completed; job 100%; rating saved on the person | HRS-5 |
| B31b | project_manager | The fab subtask from B6 is still open: close it as Complete - Not Used (reason required) | The job rolls up to Completed only when every task, subtasks included, is finished | JOB-5 |
| B32 | project_manager | Close job | Asks to confirm; stage Completed - Closed (dark blue); one closure email; CRM deal updated | JOB-5 |
| B33 | project_manager | Try to change a task or add hours on the closed job | Refused: "This job is closed" | |
| B34 | project_manager | Look for Reopen | No Reopen button (admin only) | |
| B35 | admin | Reopen the job | Job reopens; closing again sends one new closure email | |
| B36 | project_manager | Second job: Put on hold (with reason), Resume, then Cancel job while a task is open | Hold (pink) and resume work; Cancel refused while a task is open | |
| B37 | project_manager | Cancel each open task (reason required) | Task cancel takes crew and unfinished checklists off, date cleared, quoted hours 0. When every task is cancelled the job becomes Cancelled (red) by itself; with other tasks finished, use Cancel job | TSK-2 |
| B38 | admin | Delete the second job | Only admin can delete | FSD 2 |

---

## Part C. Every screen (as admin, then repeat the "can" lines as the roles in Part D)

### C1. Dashboard and calendar
- [ ] Dashboard: role tiles, "My upcoming work", "Jobs by stage", "Go to" links, to-do list; numbers match the lists they open.
- [ ] Notification bell: new items after B10 / B19; clicking opens the task.
- [ ] Calendar: Day, Week, Month and Timeline views; design, fab and install tasks by day; fab bars from scheduled date to required finish, red when late; install calendar hides External Install and Print Only.

### C2. Jobs
- [ ] Tabs All, My Open, My Jobs, Preparation, Ongoing, Completed; filters stage, PM, fab manager; search.
- [ ] Column widths and choices remembered after refresh; pagination.
- [ ] Export CSV downloads the list as shown.
- [ ] Job page: signs panel (add, edit), quotes panel (Sync quotes from CRM), files panel, location map, three task tables grouped by parent.
- [ ] Stage buttons: Put on hold, Resume, Cancel, Reopen (admin), Close (at 100%).
- [ ] Stage field: Add job and Edit job both list all six stages (Preparation, In Progress, Completed, Completed - Closed, On Hold, Cancelled). On Edit job the button rules apply: Completed or Completed - Closed refused until every task is finished, Cancelled refused with an open task, only admin moves a job out of Cancelled or Completed - Closed; each change is in the job history and sent to the CRM deal; Completed - Closed sends the closure email once.

### C3. Tasks
- [ ] Task board: Design, Fabrication, Install; List / Board switch; design cards red when late (DES-3); filters.
- [ ] Task page: details, Manage this task (date, team leader, crew, quoted / proposed hours, kind), Move this task (only allowed stages shown), notes, description, files, history, checklists, Book hours, Rate the crew.
- [ ] Remove a crew member: their unfinished checklist goes, finished ones stay.
- [ ] Scheduled date after required finish: refused.
- [ ] On Hold, Cancelled, Complete - Not Used, reset assignment need a reason.
- [ ] External Install / Print Only: "Close task" offered, no checklists (INS-6).
- [ ] Workshop task: Task board > Workshop task (fab manager, workshop); post-job only; repeating task makes the next one on Complete (FAB-3).
- [ ] Design, Fabrication and Installation list pages (`/design`, `/fabrication`, `/installation`).

### C4. Checklists
- [ ] Checklists report (managers): pre and post, by job and person, completed ones open read only.
- [ ] Next step on the task page shows the right checklist for the person (CHK-3).
- [ ] Answers stay after refresh.

### C5. SWMS
- [ ] List: all, my open, my completed; search.
- [ ] SWMS number, work activity, hazards from templates, PPE ticks (add only), declarations per crew member, PDF.

### C6. Hours
- [ ] Weekly per employee, columns Fab, Install, Workshop, Design, Other, Unbilled, Single, Total, Final; labour cost admin only.
- [ ] Pay period this / last (HRS-3); hours not filled.
- [ ] Totals include workshop hours (HRS-1); download; column widths remembered.
- [ ] Hours booked on a task show on the task, job and Hours page.

### C7. Fab variance
- [ ] Booked minus quoted hours per task and job; open a job's breakdown.

### C8. Issues
- [ ] New issue: department, priority, job, description; issue routed to the department manager and inform-also list (email).
- [ ] Tabs All open, My reported, Assigned to me, High priority, Overdue, Everything; board by department.
- [ ] Edit (managers): assign, status, due date; history row per change; update email shows old and new values (ISS-2).
- [ ] Edit (crew, own issue): priority and notes save; status and assignee are not offered.
- [ ] Create CRM deal from an issue (ISS-4); issue PDF.

### C9. People and compliance
- [ ] People tabs VE workers, Subcontractors, Tickets and inductions, Company documents; Including inactive.
- [ ] Add a person (admin and managers); roles and pay rate admin only; person page: details, personal details, tickets and inductions, rating; "In MDM" tick.
- [ ] Set expiry on a ticket; Compliance status valid / expiring / expired by date.
- [ ] Compliance page: filter by status, person or company; managers add and edit items with a file; crew add their own.
- [ ] Portal login on a compliance item: hidden until "reveal", managers only, logged.
- [ ] Compliance dashboard: active VE and non-VE workers, overdue tickets, inductions, company documents due today / 30 days / past (CMP-2).

### C10. Companies and sites
- [ ] Companies: add, edit, rates; Sites: add, edit, Site Code, refresh from CRM.

### C11. Equipment, chemicals, locations, devices
- [ ] Equipment tabs All, In service, Off hire, Overdue; add, edit, mark checked, history, off hire.
- [ ] Chemicals: by location, supplier, stock, hazard class, SDS link.
- [ ] Workshop locations: add, edit, area supervisor, delete.
- [ ] Devices: list / map toggle, workers with devices; Sync from MDM ("not set up" until the token).

### C12. Admin (admin only)
- [ ] Permissions: role names (not module names); change one, saved, applies within five minutes; change it back.
- [ ] Roles: person to role assignments.
- [ ] Settings (as A3).
- [ ] Emails: edit a template, preview.
- [ ] Email log: plain words ("New issue", "Nobody to send it to"), readable dates; retry a failed one.
- [ ] Outbox: CRM updates and retries.
- [ ] Integrations: Pull won deals from CRM now; MDM sync.
- [ ] Data: download Jobs, People, Companies, Issues; import people and companies from CSV.

### C13. Settings (every user)
- [ ] Appearance (light / dark), saved in this browser; Menu: hide pages, Dashboard cannot be hidden.

---

## Part D. Role by role

Roles follow the **Creator profiles** (`Projects.ds`, Users_Permissions), because the FSD was written from Creator. They are narrowed only where the FSD says so on purpose (listed under the tables).

| Our role | Creator profile |
|---|---|
| admin | Administrator |
| project_manager | Project Manager |
| fab_manager | Fabrication Manager |
| install_coordinator | Installation Coordinator |
| second_ic | 2 IC |
| installer, fab_worker, workshop, designer, contractor | Team Leader and Team Member (one shared profile; team leader or member is set per task) |
| viewer | Read |

Menu each role should see (✓ = in the menu and opens; ✗ = not in the menu, and typing the address shows "No access"):

| Page | admin | PM | fab mgr | install coord | 2IC | installer | fab worker | workshop | designer | contractor | viewer |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Dashboard, Jobs, Task board, Calendar | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Fab variance | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ | ✓ |
| SWMS | ✓ | ✓ | ✓ | ✓ | ✓ | own tasks | own tasks | own tasks | own tasks | own tasks | read |
| Checklists report | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Hours | ✓ | ✓ | ✓ | ✓ | ✓ | own | own | own | own | own | ✗ |
| Issues | ✓ | ✓ | ✓ | ✓ | ✓ | own | own | own | own | own | read |
| People | ✓ | ✓ | ✓ | ✓ | view | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Compliance | ✓ | ✓ | ✓ | ✓ | own | own | own | own | own | own | read |
| Companies and sites | ✓ | ✓ | ✓ | ✓ | Sites only | ✗ | ✗ | ✗ | ✗ | ✗ | read |
| Equipment, chemicals, locations | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | view | view, edit | ✗ | ✗ | read |
| Devices | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Admin | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |

Actions (✗ = button not shown, and the server refuses):

| Action | admin | PM | fab mgr | install coord | 2IC | crew (installer, fab worker, workshop, designer, contractor) | viewer |
|---|---|---|---|---|---|---|---|
| See jobs and tasks | all | all | all | all | all | only ones they are on | all |
| Create job | ✓ | ✓ | ✓ | ✓ | ✗ (Creator: no Create on Jobs) | ✗ | ✗ |
| Edit job, hold, resume, cancel, close | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Reopen closed job, delete job | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| See cost, profit, labour cost, hourly rate | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Create tasks and subtasks, assign people, schedule | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Start task, send to review, resume after Rejected or Reopen | ✓ | ✓ | ✓ | ✓ | ✓ | own tasks | ✗ |
| Approve, reject, reopen, cancel, hold a task | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Own checklists, book own hours | | | | | | ✓ | ✗ |
| Book hours for others | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| SWMS: edit | ✓ | ✓ | ✓ | ✓ | ✓ | own tasks (TL signs, crew declare) | ✗ |
| SWMS: sign as project manager, complete, close | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| Report an issue | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| Edit own reported issue (priority, notes, billboard) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| Change issue status, assignee, owner; issue boards; CRM deal | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Add / edit anyone's tickets, inductions, company documents | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Add / edit **own** tickets and inductions | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| Add and edit people (not roles, not pay rate) | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Give roles, switch a person off, set pay rate | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Add / edit companies | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Add / edit sites | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Add / edit signs | ✓ | ✓ | ✓ | ✓ | add | ✗ | ✗ |
| Add / edit equipment, chemicals, locations | ✓ | ✓ | ✓ | ✓ | ✓ | workshop: edit, mark checked | ✗ |

Where the app is narrower than Creator on purpose (FSD), test these as "refused":
- Crew see only jobs and tasks they are on, and only their own issues, hours and compliance (FSD 2: "own and assigned records only"; CMP-4). Creator's profile allowed "Viewall" on task forms.
- Money fields (job costs, profit, labour cost, pay rates) are admin only (JOB-9), although Creator managers could open those reports.
- The viewer cannot open People (FSD 10: mask worker contact data for the viewer), although Creator's Read profile could.
- Import and export are admin only (FSD 2.1 point 3 and 5.14), although Creator gave managers Import and Export.
- Second IC keeps People (view) and Hours (view): assigning crew needs the people list and the FSD IC Dashboard shows hours last week. Creator's 2 IC had neither module.

Per-role extras:
- **Installer A as team leader, B as member:** different questions; only the leader's checklists move the sub-stage; the task waits for both closures.
- **Crew:** open a job they are not on by typing its address: refused. Open someone else's issue: not found. Change their own issue's status: refused.
- **Crew compliance:** Compliance is titled "My tickets & inductions"; "Add my ticket or induction" files it under them (no person or company choice).
- **Second IC:** Companies and sites opens on Sites with no Companies choice; Compliance shows only their own; People has no tickets tabs.
- **Viewer:** no add, edit or move buttons anywhere; issue reported-by hidden; SWMS and compliance read only.
- **Crew issue view:** CRM deal, owner, assigned-to and source fields hidden (ISS-6).
- **Contractor:** no employee personal details anywhere.

Dashboards: PM, fab manager, install coordinator, 2IC, installer, fab worker and workshop each have their own (FSD 5.12). The viewer's dashboard has no to-do actions.

**Note for Development:** if anyone saved Admin > Permissions before this change, the saved copy is used instead of these defaults. After the deploy, open Admin > Permissions and either reset it or tick the new rights there.

---

## Part E. Common checks for every role

- [ ] Sign in with the right password; a wrong password is refused.
- [ ] The right dashboard opens; the sidebar shows the person's name and role.
- [ ] Only the pages in Part D's table are in the menu; typing any other address shows "No access", not an error or blank page.
- [ ] Only permitted jobs and records are listed.
- [ ] Buttons for actions the role cannot do are not shown.
- [ ] Saved changes are still there after refresh.
- [ ] Stage names and colours: Preparation amber, In Progress blue, Completed green, On Hold pink, Cancelled red, Completed - Closed dark blue.
- [ ] Search, filters and sorting work.
- [ ] Missing mandatory fields show a clear message.
- [ ] Dates readable and in Melbourne time; no raw codes.
- [ ] Phone width: nothing scrolls sideways; dark mode readable.
- [ ] Sign out works; after sign out, Back does not show data.

---

## Part F. Expected gaps (not bugs)

| Item | In this app |
|---|---|
| PM sees labour cost, job cost, profit | Admin only (FSD JOB-9) |
| Team leader assigns work | Managers and 2IC only; team leader is per task |
| Crew change issue status or assignee | Managers only; crew edit their own issue's priority and notes |
| Edit hours after booking | No edit screen for booked hours (Creator Employee_Hours edit not rebuilt); book a correcting entry |
| Compliance approve / reject, rejected feedback | Not in Creator or the FSD (5.10); status comes from expiry dates |
| Crew edit an existing ticket from the screen | The server allows it (own items); the screen offers "add" only, so add the renewed ticket |
| Managers delete tasks or jobs without hours | Creator report delete not rebuilt; only admin deletes jobs |
| "Team Briefed" sub-stage | Waits for the client's briefing wording; On Site and Finished On Site work |
| Job stages Design, Fabrication, Despatch, Install | Not added (FSD question 13, open) |
| Devices map and MDM sync | Need the MDM token |
| CRM push of signs and sites, WorkDrive folder per task | Need the client's CRM field names |
| Lists over 300 rows | SWMS list, checklists report and some issue views show at most 300 |
| Real Creator data | Migration is client-side; Development has test data only |
