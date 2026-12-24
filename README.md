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
