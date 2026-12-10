# Initiatives Bank: from a paper table to a live system

A case study of a platform I researched, designed, built and launched on my own, with AI coding tools, for **Wafd Al-Rahman Association**, a non-profit serving Hajj and Umrah pilgrims.

[![Watch the 2-minute demo](case-study/media/video-poster.jpg)](case-study/media/initiatives-bank-demo.mp4)

**▶ [2-minute demo video](case-study/media/initiatives-bank-demo.mp4)** · [Public site](https://wafd-alrahman-public.web.app) · [Portfolio](https://haifa-hawsawi.vercel.app) · [LinkedIn](https://www.linkedin.com/in/hifaa-abdulrazaq-90494a267) · [النسخة العربية](README.ar.md) · [User stories and acceptance criteria](case-study/USER-STORIES.md)

---

## At a glance

| | |
|---|---|
| **Problem** | Initiatives were planned on paper every month, chosen without criteria, and their numbers and reports were scattered. |
| **Solution** | One internal system for the whole lifecycle (idea → evaluation → approval → execution → report), later opened to the public through a website and a Hajj Expo booth experience. |
| **My role** | Solo: discovery with the team, product decisions, UX, build, launch and live support. |
| **Impact** | 51+ ideas added by the team · 30+ initiatives executed in the field · 16 programs in one reference · 250 implementable ideas from the public. |
| **Stack** | JavaScript (ES modules), Firebase Auth / Firestore / Hosting, Cloudflare Workers, Gemini API, Cloudinary, SMS gateway API. |

---

## 1. The problem

At the start of every month the initiatives table was redrawn on paper, one initiative a week. There was no reference to what had been done before or why, and with many programs it was unclear which initiative belonged where. When the monthly report was due, the search began: how many beneficiaries did we serve, where is the final report, where are the photos?

The problem was never a shortage of ideas. It was the absence of a system: no reference, no criteria, and no impact that could be proven.

## 2. How I started

I sat with the team to follow how an initiative is planned, executed and reported, then turned every pain point into a part of the product.

| What hurt | What I built |
|---|---|
| No single reference, and no clarity on which program an initiative belongs to | One bank for all initiatives, each linked to one of 16 programs, with goal, activities, indicators and locations |
| A paper table redrawn monthly, nobody knows what is left | A live monthly execution plan with owner, location, countdown and status (scheduled, done, postponed) |
| Initiatives approved without criteria | Eight weighted approval criteria set by executive management, pre-scored by AI with reasons |
| Beneficiary counts, reports and photos scattered | Confirming an execution attaches the count, final report and photos to the initiative's own record |
| Management far from the field | One page with the whole picture, and separate permissions per role |

## 3. The internal system

![This month's initiatives](case-study/screens/01-month-board.webp)

- **Bank and programs:** every initiative classified under its program, with beneficiary totals per program.
- **Execution plan:** activations per month, postpone with an optional new date, cancel with confirmation, archive of previous months.
- **Records:** each activation keeps its date, location, owner, beneficiaries, plan file, final report and documentation photos.
- **Roles:** add, edit, evaluate, approve, activate and confirm execution are separate permissions, enforced in the database rules and not only in the interface.
- **Self-service administration:** accounts, permissions, locations, owners, page content and approval criteria are all editable without a developer.

| Execution plan | One record per initiative |
|---|---|
| ![Execution plan](case-study/screens/02-execution-plan.webp) | ![Initiative record](case-study/screens/03-initiative-record.webp) |

## 4. AI evaluation of initiatives

![AI evaluation](case-study/screens/04-ai-evaluation.webp)

| Criterion | Weight | Scored by |
|---|---|---|
| Alignment with the association's goals | 20% | AI, with the linked goals |
| Impact on the beneficiary | 20% | AI |
| Execution feasibility (time, team, equipment) | 15% | The submitter |
| Financial efficiency | 15% | AI |
| Clarity of indicators | 10% | AI, with suggested indicators |
| Regulatory readiness (approvals, permits) | 10% | The submitter |
| Risk and reputation | 5% | AI, with risks, severity and mitigation |
| Sustainability and scale | 5% | AI |

Two decisions matter here. The model is only asked what it can reasonably judge from the text; facts only a person knows (permits, team availability) are answered by that person. And the score is a **decision aid**: the approval stays with management.

The model returns structured JSON against a fixed schema, with a retry and a fallback model for overload errors. The API key lives in a server-side Worker, never in the browser.

## 5. The Hajj Expo experience

The association wanted booth visitors to move from spectators to participants, and to leave with real ideas, not a visit count.

![Three devices, one flow](case-study/screens/05-expo-three-devices.jpg)

**The journey**

1. The big touch screen shows the prize wheel; a QR code opens the form on the visitor's own phone.
2. Name, mobile and consent, then one of five idea fields derived from the strategic goals.
3. A 40-second countdown to write the idea.
4. AI evaluation on the phone: score, the goals it serves and a short, kind reason.
5. A strong idea gets a 6-digit code (single use, 10 minutes).
6. Booth staff type it on the tablet, which locks the stage for that winner.
7. The visitor spins the wheel by hand. The server has already picked the prize by weight and stock.
8. The prize SMS is queued, sent, retried on failure and logged.

**How an idea is scored**

```
final score = goal alignment × (0.55 + 0.45 × clarity / 100)
```

Early on, a one-line idea such as "free meals for pilgrims" could score 90% because it matched a goal. I added a **clarity** factor (who benefits, what it solves, how it is done), without demanding a business plan. Because that is stricter, the admin can switch between the two scoring methods live, and change the winning threshold, without a deployment.

| Visitor result | Prize reveal |
|---|---|
| ![Result on the phone](case-study/screens/06-visitor-result.webp) | ![Prize reveal](case-study/screens/07-prize-reveal.webp) |

**Iterating during and after the event.** Watching people at the booth led to these changes:

- The idle screen became the **prize wheel** (people want to see the prizes before scanning), with the QR one tap away.
- The prize window now **stays until staff close it**, so visitors can photograph it.
- A **"grant a spin"** button on any idea, so staff reward a guest without re-typing their details.
- An **Excel report** of every spin: person, mobile, idea, score, prize and the SMS they received.

| Ideas with one-click actions | Live control |
|---|---|
| ![Admin ideas](case-study/screens/08-admin-ideas.jpg) | ![Live control](case-study/screens/09-admin-live-control.jpg) |

## 6. The public website and idea intake

The same system, opened to the public without exposing anything internal:

- **Public catalogue** of initiatives. Publishing writes a separate, cleaned copy (title, summary, details, image): no evaluations, costs or notes.
- **Organisation accounts** (Hajj and Umrah companies, campaigns) that request an initiative's service. New accounts wait for approval, requests keep a status timeline, and an organisation only sees its own.
- **"Share your idea"** for any visitor, with AI analysis and a review queue. It is currently shown as "coming soon" on the live site.
- Good public ideas are **promoted into the internal bank in one click** and continue like any initiative.

## 7. Integrations

| System | Used for | Notes |
|---|---|---|
| Gemini API | Initiative evaluation, idea scoring | Schema-constrained JSON, timeouts, retry, fallback model |
| Firestore REST | The Worker's database access | Service-account JWT signed in the Worker, atomic transactions |
| SMS gateway (OurSMS) | Prize and thank-you messages | Queue with back-off retries, idempotent per spin; adapter pattern with a mock provider |
| Cloudinary | Reports and documentation uploads | Used because Firebase Storage was not available on the billing plan |
| Cloudflare Workers + Cron | The whole server side | Chosen because Cloud Functions needed a billing plan the organisation could not enable |

## 8. Guardrails

- Role permissions enforced in Firestore rules.
- Staff, organisation and visitor data are separated; visitor mobile numbers are readable by the administrator only.
- Win codes are stored only as keyed hashes, are single use and expire.
- The prize is chosen on the server; the screen only animates to it.
- One win per mobile number per event, rate limits, and a honeypot on public forms.
- An atomic stage lock so two winners can never spin at once; it frees itself if a device drops.
- CSV exports are protected against formula injection.

## 9. Testing and quality

- **65 automated tests** for the Worker: scoring, codes, wheel odds and stock, concurrency, SMS retries, permissions and routing (`cd worker && node --test`).
- A **local development server** that runs the whole three-device flow with an in-memory database, so changes are tried before they reach production.
- Real-device testing found what tests did not: a QR code pointing at `localhost`, a congratulation card overlapping the logo on some aspect ratios, an iPad layout that could not scroll in kiosk mode, and a slow hand-off between tablet and screen.

## 10. What I would do differently

1. **Design for the free tier first.** Booth devices polling the full state used up the daily database read quota during the event. I fixed it in code with caching and a one-read "stage hint"; next time I would put a read budget and a load test in the plan.
2. **Test in the real runtime.** A `fetch` call that is fine in Node threw "Illegal invocation" on Cloudflare, so every admin action failed while all tests passed.
3. **Evaluate the AI before launch.** I would build a labelled set of strong and weak ideas and score every prompt change against it.
4. **Typed, modular front end.** The internal app is a 3,600-line vanilla JavaScript file. TypeScript and React components would make it safer to change and easier to hand over.
5. **Security rules tests** with the Firebase emulator in CI.

---

## Repository

```
public/      internal app (staff) and its admin panels
site/        public website and the expo pages (phone, tablet, big screen)
worker/      server side: src/ and test/
tools/       local dev server, build script, rehearsal and export tools
firestore.rules
```

Run the expo flow locally (Node 20+):

```bash
cd tools && npm install
node dev-server.mjs 8940   # then open http://localhost:8940/dev
```

Developed by **Haifa Hawsawi**, AI Product Manager & Software Developer.
