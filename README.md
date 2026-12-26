# TOSCH — Meta Ads for Shopee

TOSCH runs paid affiliate campaigns on Facebook and Instagram to bring shoppers to products on Shopee. Our work includes campaigns for brands such as adidas, PUMA, New Balance, and Coolmate.

## What we do

- Plan and run paid traffic on Meta platforms.
- Create and improve promotional content for Shopee products.
- Use campaign performance insights to improve future creative and ads.

## Platform Data

We use Platform Data from our own Facebook Page and Instagram account, including post, comment, and ad performance, to create and improve promotional content and ads for clients. Clients use our affiliate marketing service to get more traffic and sales on Shopee. They do not directly access or receive Platform Data from us.

## About brand references

Brand names are shown as examples of campaign experience. TOSCH is an independent affiliate marketing service and is not endorsed by, or affiliated with, the brands named here. Shopee and Meta are trademarks of their respective owners.

## Dashboard setup

The Dashboard reads and aggregates the `Tóm tắt` tab through a Google Apps Script Web App. The script runs as its owner, who already has access to the source spreadsheet, so no service-account JSON key is needed.

1. Add `apps-script/dashboard-gateway.gs` to the Apps Script project that can read the source spreadsheet.
2. In Apps Script Project Settings, create a Script Property named `DASHBOARD_GATEWAY_TOKEN` with a long random value.
3. Deploy the script as a Web App that executes as the deploying user and is accessible to anyone. Keep the token private; the endpoint checks it before reading data.
4. Add these Vercel Environment Variables for Production (and Preview if needed):
   - `DASHBOARD_GATEWAY_URL`: the Web App deployment URL ending in `/exec`.
   - `DASHBOARD_GATEWAY_TOKEN`: the same token as the Apps Script Script Property.
5. Deploy a new Vercel version after setting the variables.

The Dashboard fetches fresh sheet values when opened, when the date range changes, and every 60 seconds while open. It excludes rows whose order status is `Đã hủy`.

## Admin access

The link-conversion tabs stay available without signing in. Dashboard and reconciliation data require an admin session.

1. In Vercel, add the Production Environment Variable `ADMIN_ACCESS_CODE` with a long, private code chosen by the KOC owner. Do not put the code in this repository or send it in a public message.
2. Redeploy the project after saving the variable.
3. On the website, choose `Doletoanco · Đăng nhập` and enter the code. The browser receives an HttpOnly, signed session cookie that expires after 30 days.
4. The `/api/dashboard` and `/api/reconciliation` endpoints verify the session on every request and return `401` without it. Their responses are marked private and are not cached by Vercel.

Everyone who receives the shared admin code can access the admin tabs. Rotating `ADMIN_ACCESS_CODE` invalidates existing sessions.

## Central KOC link activity log

The company-owned spreadsheet `TOSCHAFF · KOC Link Activity Log` centralizes link-conversion activity from each KOC website. `SUB_ID1` is the KOC key and must be unique per website. Keep the log spreadsheet private to the company; KOC sites write through the Apps Script gateway and do not receive read access.

- `Requests`: one row per conversion action. Text mode stores the original pasted text in full, plus request time, KOC SubID1, link count, and result summary. Columns H:J contain click-to-response, wrapper-resolution wall time (blank when no wrapper link is present), and Shopee API wall time, in milliseconds.
- `Links`: one row per submitted URL with SubID2–5, generated shortlink or error, and the same request ID.

The link converter accepts direct Shopee Vietnam links without opening them. For any other HTTP(S) URL, it follows up to five server-side HTTP redirects (within five seconds) and converts the link only if the chain reaches a Shopee domain. It does not keep a wrapper-domain allowlist. Non-Shopee destinations and links that cannot be opened are returned unchanged with an error detail, while other links in the same request can still convert. To prevent the resolver from reaching local or private services, it only opens public hosts, pins the resolved public IP for each request, and rejects non-default ports. After Shopee returns the shortlinks, Vercel returns the result and records the QC request asynchronously with `waitUntil`.

The UI tells users that submitted text, links, SubIDs, and conversion outcomes are logged for QC. The server sends the log to Apps Script using the existing gateway token. `DASHBOARD_GATEWAY_URL` and `DASHBOARD_GATEWAY_TOKEN` must be configured in Vercel. To onboard a KOC, give their Vercel deployment a unique `SUB_ID1`; that value is the central log join key. Archive old log rows before the spreadsheet approaches its cell limit, then migrate archived data to BigQuery if needed.
