MOSCHINO'S LIQUOR STORE - shop, payments and order manager
==========================================================

WHAT THIS IS
A shop website plus a small back end that:
  - takes orders and works out the total on the server (customers cannot change prices)
  - sends the customer to Paystack to pay (card or mobile money), or lets them pay on delivery
  - confirms the payment with Paystack and shows a "Payment received" page (order.html)
  - texts and emails the customer when the order is confirmed, out for delivery (with the rider's name
    and number) and delivered
  - texts/emails YOU when a new order arrives
  - gives you a password-protected page (/admin) to move each order along

FOLDER MAP
  index.html, css/, js/app.js     The shop
  order.html, js/order.js         "Payment received" / order status page for customers
  admin.html, js/admin.js         Order manager for you and your staff (/admin)
  api/                            The back end (Vercel serverless functions)
  api/_catalog.json               Product names and prices the SERVER trusts (see "Changing prices")
  supabase/schema.sql             Creates the database tables
  .env.example                    The settings you need to fill in
  js/config.js                    window.MQ_LIVE = true turns real orders on. It is FALSE now (design preview).
                                  Switch it to true only after step 6 of the set-up below works.

SET-UP, STEP BY STEP (about 1 to 2 hours the first time)
1. DATABASE (Supabase, free plan is fine)
   - Create a project. Open SQL Editor, paste everything from supabase/schema.sql and click Run.
   - Project Settings > API: copy the Project URL and the service_role key (keep it secret).
2. PAYSTACK
   - Dashboard > Settings > API Keys & Webhooks. Copy the TEST secret key (sk_test_...).
   - Set the Webhook URL to:  https://YOUR-SITE/api/paystack-webhook
   - Test with Paystack's test cards / test mobile money numbers first. Go live later by swapping in the LIVE secret key.
3. SMS (Arkesel is wired in)
   - Create an account, buy credits, register a sender name (max 11 letters, e.g. Moschinos) and wait for approval.
   - Copy the API key. Check Arkesel's current docs if sending fails; another Ghana provider can be added in api/_lib.js (sendSms).
4. EMAIL (optional, Resend)
   - Verify your domain in Resend, create an API key, and set EMAIL_FROM to an address on that domain.
5. VERCEL
   - Put this folder in a GitHub repository, import it in Vercel, then add every setting from .env.example under
     Project > Settings > Environment Variables. Redeploy after changing them.
   - Set SITE_URL to your real address (e.g. https://moschinos-liquor-store.vercel.app) so links in messages work.
6. CHECK IT
   - Open https://YOUR-SITE/admin and sign in with ADMIN_PASSWORD. The green/red ticks at the top show which settings are missing.
   - Place a test order with a Paystack TEST card. You should see: "Payment received" page, an SMS, an email, and the order in /admin.

DAILY USE (/admin)
  - New paid orders appear under "To do". Pay-on-delivery orders: call the customer, press "Confirm after calling".
  - "Start preparing" is optional and sends no message.
  - Type the rider's name and phone, press "Out for delivery": the customer is texted the rider's details and an ID reminder.
  - "Mark delivered": the customer is thanked and invited to review. Pay-on-delivery orders are marked paid.
  - "Cancel order": the customer is told. If they paid online, refund them in the Paystack dashboard (the system does not refund automatically).

CHANGING PRICES OR PRODUCTS
  Prices shown on the site live in js/app.js (the list called P). The server uses api/_catalog.json.
  Change BOTH, with exactly the same product names, or orders for that item will be refused. (A future improvement is one shared list.)

SECURITY NOTES
  - Secret keys (Paystack, Supabase service key, SMS, email, admin password) only go in Vercel's environment variables, never in the site code.
  - Pick a long, unique ADMIN_PASSWORD. For a bigger team, replace it with proper staff logins.
  - The hidden spam field stops simple bots only. If you get spam orders, add Cloudflare Turnstile.
  - Customers can only view an order with BOTH the order number and the phone number used.
  - Orders from one phone are limited to 5 per hour.

HONEST LIMITS
  - The back end was tested with simulated Paystack, database, SMS and email services, not with your real accounts. Test in Paystack TEST mode first.
  - Cookie/analytics: set ANALYTICS_ID in js/app.js if you want analytics; it only loads after a visitor accepts the banner.
  - Phone numbers must be Ghana numbers (024..., 020..., etc.).
  - Policy and legal wording is sample text: have it reviewed. Check alcohol licensing rules for online sales and delivery in Ghana.

LAUNCH CHECKLIST
  1. Replace the placeholder email (hello@moschinos.example) and policy text. The phone number (+233 24 977 4705) and location (Tema Shopping Mall) are already set. 2. Swap Paystack to the LIVE key. 3. Replace https://www.example.com in
  robots.txt and sitemap.xml. 4. Make images/social-preview.png link a full address in index.html. 5. Add real product photos
  (see images/README.txt).
