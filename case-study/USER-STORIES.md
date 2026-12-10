# User stories and acceptance criteria

[← Back to the case study](../README.md)

Every criterion below describes behaviour that exists in the system.

## Internal system

### US-01 · Submit an initiative idea
**As** a staff member, **I want** to add an idea under a program, **so that** it is kept in one reference instead of paper or chat.

- Given I have the "add" permission, when I submit an idea with its program, goal and description, then it appears in the bank with status "new idea".
- Without the permission, I cannot create it, even by calling the database directly.

### US-02 · Evaluate against management's criteria
**As** an evaluator, **I want** a first scoring with reasons, **so that** initiatives are compared on the same basis.

- The system shows eight weighted criteria totalling 100%.
- I answer execution feasibility and regulatory readiness; AI proposes the other six, each with a reason.
- Goal alignment lists the linked strategic goals; indicators and risks come with suggestions.
- I can accept or change any level, and the percentage updates.

### US-03 · Approve
**As** an approver, **I want** to move an idea to "ready", **so that** only approved initiatives are scheduled.

- Only a user with the approval permission can move "new idea" to "ready".
- Approval changes the status and approval fields only.

### US-04 · Plan the month
**As** a program coordinator, **I want** to schedule an initiative with a date, location and owner, **so that** the team knows what is coming.

- The activation appears in the monthly plan with a countdown.
- It can be postponed (with or without a new date) or cancelled after an in-app confirmation.

### US-05 · Close with evidence
**As** an execution owner, **I want** to confirm an execution with its numbers and files, **so that** reporting does not depend on memory.

- Confirming records beneficiaries and accepts a final report and documentation photos.
- They stay attached to that activation inside the initiative's record.

## Public website

### US-06 · Publish safely
**As** an administrator, **I want** to publish an initiative without exposing internal data, **so that** the public sees only what is meant for it.

- Publishing creates a separate public copy with the fields I write.
- Evaluations, costs and notes are never copied.

### US-07 · Request a service
**As** a Hajj or Umrah company, **I want** to request an initiative for my pilgrims, **so that** I can follow it online.

- A new organisation account is pending until approved, and its email must be verified before requesting.
- I see only my own requests, with a status timeline.

## Hajj Expo

### US-08 · Share an idea in under a minute
**As** a booth visitor, **I want** to share an idea from my phone, **so that** I take part without installing anything.

- Scanning the QR opens the form; name, a valid Saudi mobile and consent are required.
- I choose a field, then have a 40-second countdown (configurable).
- Sending twice because of a weak network does not create a second idea.

### US-09 · Fair, instant feedback
**As** a visitor, **I want** to see how my idea was judged, **so that** the result feels fair.

- I see a score, the goals my idea serves and a respectful reason.
- A score at or above the threshold gives a 6-digit code, valid 10 minutes, once.
- A mobile number can win only once per event.

### US-10 · Hand the winner to the screen
**As** booth staff, **I want** to type the code on a tablet, **so that** the big screen is ready for that person.

- A valid code locks the stage and greets the winner by first name on the screen.
- A used, expired or wrong code is refused with a clear message.
- While one winner is on stage, another code is asked to wait.

### US-11 · Spin
**As** a winner, **I want** to spin the wheel by hand, **so that** winning feels real.

- A weak flick does not count as a spin.
- The server picks the prize by configured probability and stock; the wheel stops on it.
- The prize window stays until staff close it, and an SMS is sent.

### US-12 · Run the booth live
**As** the event administrator, **I want** to adjust the experience without a developer.

- I can change prizes, stock, odds, wheel style, writing time, winning threshold and scoring method.
- I can grant a spin to any participant from their idea, without re-entering their details.
- I can export every spin to Excel with the idea, score, prize and message status.

## Non-functional

- Arabic, right-to-left, usable on phones, tablets and a large landscape touch screen.
- Visitor mobile numbers are visible to the administrator only.
- If a device loses connection mid-spin, it recovers the same result; a prize is never drawn twice.
