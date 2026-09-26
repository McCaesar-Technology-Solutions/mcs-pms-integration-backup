# SPEC: Post-checkout follow and Google review

Status: In progress  
Loop: Full  
ADRs: 0004

## Problem

After check-out, guests only receive a thank-you SMS with a payment line. There is no prompt to follow Mojo social accounts or leave a Google Business Profile review for the property they stayed at.

## Constraints

- Tenancy stays `hotel_id`. No new tables or hotel columns.
- Reuse `guest_checked_out` prefs and the existing checkout notify hook. Do not send on walkout.
- Public `/follow/[slug]` exposes hotel **name** and marketing URLs only — no guest, folio, or session data.
- Guest portal token remains revoked at checkout; this page is not a guest session.

## Out of scope

- Owner Settings fields for social / review URLs
- Walkout, email, or WhatsApp checkout blasts
- In-portal star feedback

## Acceptance criteria

- [ ] Successful non-walkout checkout SMS includes one `/follow/{slug}` URL when a portal slug can be resolved
- [ ] Thank-you SMS still sends if slug resolution fails (no follow line)
- [ ] `/follow/[slug]` is reachable without staff or guest login
- [ ] Invalid or unknown slug returns 404
- [ ] Page shows Facebook, TikTok, Instagram, and a write-a-review Google URL (`search.google.com/local/writereview?placeid=`) for that property (Annex if the hotel name contains “annex”, otherwise Main) — not the generic Maps listing

## Test plan

- Unit: hotel name → Google URL; checkout SMS body includes `/follow/` when a slug is present
- Manual: complete a paid checkout with a guest phone; open the SMS link; confirm socials and that Google opens the write-a-review form for the correct listing
