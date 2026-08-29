# Temporary AWS SES review changes

Recorded: 25 August 2026

These changes support the AWS SES production-access review while `www.datacom-sg.com` is the public review website.

## Temporary setting to restore after SES approval

- Marketing application `CORPORATE_WEBSITE_URL`
  - Before review: `https://www.dcom.com.sg/`
  - During review: `https://www.datacom-sg.com/`
  - After AWS SES approval: restore `https://www.dcom.com.sg/` when the user asks to return the SES review changes to normal.

## Compliance improvements that should remain

- Explicit, unchecked marketing-consent checkbox.
- Contact enquiries are not automatically added to marketing audiences.
- Double opt-in confirmation for subscriptions.
- Visible unsubscribe and email-preference information.
- Suppression of unsubscribed, hard-bounced, and complaint addresses.
- Privacy Policy and Email Sending Practices disclosures.
- Removal of unsupported `50K+` and `6K+` website claims.

## Production migration reminder

When the main `dcom.com.sg` migration is approved separately, review canonical URLs, `noindex`, sitemaps, GA4, Search Console, email links, and this temporary corporate website setting together.
