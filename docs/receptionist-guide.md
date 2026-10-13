# Receptionist guide — MOJO Apartments

You are the **front desk**. You handle bookings, check-in and check-out, stay invoices and payments, guest messages, room status, guest door access, and logging complaints.

You do **not** apply discounts, create ad-hoc (non-stay) bills, leave stay invoices unpaid, refund money, change room rates, approve complaints, run the housekeeping board, or manage inventory.

Tap **Help** (bottom-right) for the same topics on the page you are on.

---

## 1. Getting started

### Join the team

1. Manager or owner sends invite by **email**: `/accept-invite?token=...`
2. Set name, password, phone.
3. Land on **Reception Dashboard** (`/receptionist/dashboard`).

One property only. In production you may need **SMS two-factor authentication**.

---

## 2. Your menu

| Menu | Path | Your job |
|------|------|----------|
| Dashboard | `/receptionist/dashboard` | Today, requests, issues |
| Messages | `/receptionist/messages` | Guest stay chat + team chat |
| Reservations | `/receptionist/reservations` | Bookings, stay payments, check-in/out |
| Guests | `/receptionist/guests` | Walk-ins, register in-house, portal, folio |
| Rooms | `/receptionist/rooms` | View rates (read-only) and update room status |
| Access | `/receptionist/access` | Guest unlock, cards, retry sync |
| Payslips | `/receptionist/payslips` | Download your own paid payslips |
| Complaints | `/receptionist/complaints` | Log and track issues |

### Top bar

- **Search / ⌘K** — reservations, guests, rooms, complaints.
- **Notifications** — check-outs, open complaints, guest requests, messages.
- **Profile** — phone, photo, sign out (no Settings page).

**Revenue and unpaid-invoice totals are hidden** on the dashboard. Check who owes on the **reservation** (Outstanding). Stay invoices, payments, print, and WhatsApp stay on the reservation and guest card.

---

## 3. Dashboard

**Needs attention** (top of the page) lists **today’s arrivals and departures** only. Unpaid invoice totals are **not** shown here — those stay on owner and manager dashboards.

Tabs / sections typically include:

- **Today** — arrivals, departures, occupancy snapshot, ops calendar.
- **Requests** — guest portal requests (housekeeping, late checkout, extension). Approve, deny, or schedule as trained.
- **Issues** — recent complaints to track.
- Notification bell for urgent items.

---

## 4. Messages

**Path:** `/receptionist/messages`

- Answer guest stay questions (towels, checkout time, Wi‑Fi).
- Team chat with managers / other staff.
- For a specific repair, open the complaint and message there — or tell the guest to use **Issues** in the portal.

---

## 5. Reservations — main screen

**Path:** `/receptionist/reservations`

People currently in a room sit at the top of **All**. Tap **In house** to see only them (including overstay and checkout-in-progress).

### Create a booking

1. **New reservation**.
2. Guest name, room, check-in / check-out.
3. **Channel** — Walk-in, Direct, Airbnb, Booking.com, Other.
4. **Rate type** — nightly, weekly, or monthly (prices come from the room; you cannot change the rate).
5. Rate fills; payment starts **Unpaid**.

Need a **discount**? Ask a manager or owner — they enter percent or fixed ₵ before tax. You cannot apply discounts.

### Payment filters

Use Unpaid / Deposit paid / Paid / etc. to find balances before departure.

### Stay status badges

| Status | What to do |
|--------|------------|
| **Provisional** | Hold — collect payment or cancel hold |
| **Confirmed** / **Pre-arrival** | **Check in** |
| **No-show** (still has remaining nights) | **Check in** — stay starts today; missed nights come off the bill |
| **Checked in** | Extend, move room, or **Begin checkout** |
| **Checkout in progress** | **Complete checkout** |
| **Overstay** | Begin checkout urgently; approve late checkout if allowed |
| **Checked out** / **Post stay** | History only |

### Record a payment

1. Open reservation → **Payment** → **Record payment**.
2. Amount (≤ balance due) + method (cash, MoMo, card).
3. Airbnb/Booking already paid? Use **Channel prepaid** when trained.

### Check in

1. Open Confirmed / Pre-arrival → **Check in guest**. A **No-show** with nights left can also check in (same reservation — do not create a walk-in).
2. Phone **required**. Optional ID (Ghana Card, passport, or driver’s licence) for guest records — not used as invoice Tax ID.
3. Tick **Include Ghana tax** if the guest needs a GRA tax invoice.
4. If the bill is not in the guest’s name, untick **Bill to person same as guest?** and enter the bill-to name.
5. If they arrive after the booked date, the stay starts today, missed nights come off the bill, and check-out stays as booked. Same-day late arrivals are ordinary check-in. If the booked stay already ended, make a new reservation.
6. Stay invoice is created — **collect payment** in the dialog (pay before enter). You must record payment; you cannot issue an unpaid stay invoice. Extra already collected stays as credit.
7. Give **portal link** or **QR**.
8. Room should show **Occupied**.
9. Door access queues automatically if Hikvision is on.

You can also **Collect payment before check-in** on a confirmed booking.

### While in house

- **Extend stay** / **Request a shorter stay** / **Move room**. For a shorter stay, choose the proposed check-out and submit it for manager approval. Nothing changes on the guest’s dates, bill, credit, or door access until approval; you may cancel your own pending request and submit a new one. Extra nights get their own invoice; print the original anytime from **Stay invoices**.
- Post **folio** charges from **Guests** (no discount credits — ask a manager). Charges and guest requests stay on the stay during **dispute hold**; a manager must start or release the hold, or check out, from Reservations.
- **Approve late checkout** when policy allows.
- **Stay invoices** on the reservation Payment box or guest card — View, Print, or WhatsApp each bill (including a paid original after an extension).
- **Split invoices from stay history** — if they extended before unique invoices existed and the stay has logged dates. Review the periods, then split. The original number stays on the first bill; extra nights get new invoices. Amounts are recalculated from today’s rate.
- **Generate stay invoice & collect** from the guest card if they somehow have no invoice.

### Check out

Payment for the stay is taken **at check-in**. Checkout is departure + remaining balance on the stay invoice and any unique extension invoices (folio extras go on the latest).

1. Read the Payment box:

   | Line | Meaning |
   |------|---------|
   | Room total | Nights × rate |
   | Discount | Manager/owner stay discount (if any) |
   | Folio (unbilled) | Extras not yet on invoice |
   | Estimated total | Stay invoice base (refreshed at checkout) |
   | Paid | Check-in payment / pre-arrival payments already collected |
   | **Outstanding** | What guest still owes today (usually folio extras) |

2. **Begin checkout** — folio locks.
3. If Outstanding is ₵0 → **Complete checkout**.
4. If balance remains → collect remaining (required). Unpaid complete-checkout is blocked.
5. **Early checkout** if leaving before the booked date — full stay still charged; the room goes to **Cleaning** with a Clean task and is not available until that task is done. To cut unused nights from the bill, use **Shorten stay** before checkout instead.
6. Need a temporary fill-in on that room without full desk ceremony? Ask a **manager or owner** to run **Emergency checkout** (they release the departing guest and check in a gap guest).
6. Confirm → room **Cleaning**; stay and extension invoices refreshed in place. In collect/print, **Choose invoice to print** if the stay has more than one bill. Print, download, or **WhatsApp** that invoice only.

**Walkout** — only if the guest already left without paying. Not a “pay later” path.

**Dispute hold** — you cannot start or end it. The guest stays in the room; folio still works. Ask a manager to release the hold, check out, or record a walkout on Reservations.

### Cancel / no-show

- Only **Confirmed** / pre-arrival (never checked-in). Auto no-show still runs on arrival day. If they show up later with nights left, **Check in** on that reservation instead of a walk-in.
- No payment collected → confirm cancel.
- With payment collected → **Forfeit deposit** (you can) or **Refund deposit** (call owner).
- Blocked if unpaid folio / invoice remains.

### Never do this

| Wrong | Right |
|-------|--------|
| Cancel a checked-in guest | **Check out** |
| Skip forfeit/refund when money was collected | Forfeit deposit or ask owner for refund |
| Ignore Outstanding | Collect remaining or record **Walkout** |
| Promise a discount at the desk | Ask a manager to enter it on the booking |
| Promise unused nights were removed | Submit a shorter-stay request and wait for manager approval |

---

## 6. Guests

**Path:** `/receptionist/guests`

### Walk-in

1. **Walk-in check-in**.
2. Name, phone, optional ID (Ghana Card, passport, or driver’s licence), room, checkout date.
3. Share portal link / QR.

### Register in-house guest (go-live)

For people **already staying**:

1. **Register in-house guest**.
2. Real arrival date (can be in the past) and planned departure.
3. Assign room and rate — a stay invoice is created (Tax ID `GHA-728071939-8` when taxed).
4. Share the portal link or PIN on WhatsApp and **collect payment**.
5. Use **Walk-in check-in** only for guests who are arriving now.

### Guest card

- Edit phone / email / ID document.
- **Current-stay folio** — post description + amount (₵). Its total and **Unbilled for this stay** include this stay plus unassigned guest-level charges, not any prior stay. Cannot post while checkout in progress. You can still post during **dispute hold**. Cannot post discount credits.
- Copy / regenerate / revoke portal link; WhatsApp share.
- **Export PII** if asked (erase is manager/owner only).
- **Extend stay** — pick a later check-out (same as Reservations). A unique invoice is created for the extra nights; the original stay invoice is not rewritten and stays printable from **Stay invoices**.
- **Shorten stay** — return unused nights from tomorrow onward (latest extension invoice first). Extra already collected stays as credit (refunds are owner-only).
- Check out from guest page if easier. If the card shows **Dispute hold**, checkout is paused — ask a manager to release the hold, check out, or record a walkout on Reservations.

---

## 7. Rooms

**Path:** `/receptionist/rooms`

The **Room rates** table shows nightly, weekly, and monthly prices for every room (read-only — same figures used when you book or check in).

Tap a room → change status:

| Status | When |
|--------|------|
| Available | Ready for next guest |
| Occupied | Guest in room |
| Cleaning | After checkout |
| Needs inspection | Held for a manual check before it can be sold |
| Maintenance | Broken / repair |

You **cannot** add rooms, delete rooms, or change rates. Ask a manager or owner to update pricing.

---

## 8. Access

**Path:** `/receptionist/access`

Tabs: **Today · Guests** (no Staff, Attendance, or Setup).

When Hikvision sync is enabled:

- Check-in enrolls access; checkout revokes it.
- Portal PIN is used as door PIN when the controller supports it.
- **Assign card** if the guest gets a physical card.
- **Unlock** for remote open (agent must be online).
- **Retry** if credential sync failed.

You cannot see staff badges or attendance.

---

## 9. Stay invoices and payments

There is no Billing item in the receptionist menu. Work from **Reservations** or the guest card.

You can see only the **most recently issued invoice** for the property. Earlier stay and extension bills stay with the manager and owner.

- View that invoice, record **full or partial payments**, print PDF, send via **WhatsApp**.
- At **check-in**, the collect dialog shows the hotel **minimum payment** (e.g. 50%) with quick actions **Pay balance** and **Pay minimum**. You cannot skip below the minimum — ask a manager to waive if needed.
- **Payment history** on the collect dialog lists every amount recorded against the stay.
- Issue / refresh a stay invoice from the reservation — record the amount collected (full or partial).
- **Bill to** can differ from the guest name (set at check-in or when issuing).
- Ask a manager or owner if the guest needs a **discount**, an **unpaid** invoice document, or an **ad-hoc** (non-stay) bill.
- Tax is optional — check **Include Ghana tax** when you need a GRA tax invoice.
- **Refunds stay owner-only.**

---

## 10. Complaints

**Path:** `/receptionist/complaints`

1. **Log complaint**.
2. Guest or room, category, priority, description.
3. Manager assigns a technician. The technician can start immediately.

You can track status and message on the issue. You **cannot** assign technicians or close jobs.

---

## 11. What receptionists cannot do

| Cannot | Who can |
|--------|---------|
| Guest stay discounts / folio discount credits | Owner / Manager |
| Unpaid stay invoices / ad-hoc bills | Owner / Manager |
| Invoice or deposit refunds | Owner |
| GRA / analytics / payroll | Owner (payroll drafts: manager; expenses: owner / manager) |
| Change room prices / add-delete rooms | Owner / Manager |
| Approve / close complaints | Manager |
| Housekeeping kanban | Manager |
| Inventory (stock levels / issue) | Owner / Manager |
| Invite staff | Owner / Manager |
| Access setup, staff badges, attendance | Owner (setup) / Manager (staff + attendance) |
| Night / period audits | Owner / Manager |
| Erase guest personal data | Owner / Manager |

---

## 12. Shift checklist

### Start of shift

- [ ] Dashboard → notifications, today’s arrivals and departures.
- [ ] Reservations → today’s arrivals and checked-in guests.
- [ ] Note **Outstanding** on today’s departures (on the reservation, not the dashboard).

### During shift

- [ ] Check-ins: phone + portal link every time. Collect stay payment before they enter.
- [ ] Deposits recorded the day money is received.
- [ ] Folio charges posted when they happen.
- [ ] Room status kept accurate.
- [ ] Complaints logged with clear descriptions.
- [ ] Guest messages answered.
- [ ] Discount requests passed to a manager.

### End of shift

- [ ] Expected check-outs processed.
- [ ] Rooms set to Cleaning / Available / Maintenance correctly.
- [ ] Unpaid check-outs / walkouts handed to manager or owner.

---

## 13. Quick answers for guests

| Guest asks | You say |
|------------|---------|
| “Can I pay online?” | If Pay now is on their portal invoice, they can try; otherwise pay at desk (cash/MoMo/card). |
| “What’s my balance?” | Open reservation → **Outstanding**. |
| “I paid on Airbnb” | Use **Channel prepaid** if trained, or ask manager. |
| “Can I get a discount?” | A manager or owner must enter it on the booking. |
| “Cancel my booking” | Explain forfeit / refund; refund needs the owner. |
| “Door won’t open” | Access → Unlock / Retry, or call manager if agent offline. |

Deposit policy summary: [README.md](README.md#deposit-policy-summary).
