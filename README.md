# Crew Timesheets

A timesheet portal for field crews. The crew logs hours on the phone, the office approves the week, sees the labor cost of each project and exports to Excel.

**Live demo:** https://danbws.github.io/crew-timesheets/

This is a portfolio demo. The company, people, projects and rates are fictional.

![Approvals screen](docs/approvals.png)

## What you can do

**Crew**
- Log hours, overtime and a note per project, day by day
- Send the week for approval, and fix it when it comes back with a reason
- See only their own weeks, never pay rates

**Office**
- Approve a week, send it back with a reason, or correct an entry (every step is kept in the history)
- Filter hours by person, project and date, then download CSV or Excel
- See labor cost per project, split into approved and still waiting
- Manage people, rates and projects
- Mark approved weeks as paid, and undo it

## Rules worth knowing

- Money is stored in cents and hours in quarter-hour steps, so totals never drift.
- Approving a week freezes the rates. A later raise does not change past costs.
- A day cannot go over 16 hours, and a sent week is locked until it is approved or sent back.

## Run it

No build step and no dependencies. You need Node 20 or newer.

```
npm start
npm test
```

## How it is built

Plain JavaScript modules. `js/core.js` holds the rules and has no access to the page, `js/export.js` writes the CSV and the .xlsx file, `js/app.js` draws the screens.

There is no server: data stays in your browser. Because of that, the sign-in screen and the hidden pay rates show how the product works, but they are not security. A production version needs a backend that checks every request.

Built by Daniel Bichof with AI assistance.
