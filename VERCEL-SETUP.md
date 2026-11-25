# Subify Nepal: beginner Vercel setup

This project uses a Node.js server for the order-request form and admin panel. Vercel also needs a Redis database so buyer requests, price edits, discounts, and notices are retained between deployments.

## Before publishing

1. Create a private GitHub repository and upload the whole project folder.
2. Keep `.env`, `data/orders.json`, `data/order-inquiries.json`, and `data/store-settings.json` out of GitHub. These may contain credentials, buyer details, or private store changes. The public product catalog at `data/store-catalog.json` is part of the project and should be uploaded.
3. In Vercel, import the private repository as a new project.
4. In the Vercel project, add a Redis database from the Marketplace. Choose a plan only after checking its current price and data-retention terms. The integration should provide `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the project.
5. In Vercel project Settings → Environment Variables, add `ADMIN_PASSWORD` with a new private password of at least 12 characters. Do not reuse the password previously shared in chat. Optionally add `ADMIN_SESSION_SECRET` with a separate random secret.
6. Deploy or redeploy after connecting Redis and setting the environment variables.

## Connect the Namecheap domain

1. In Vercel, open Project → Settings → Domains and add the purchased domain. Add the `www` version too if desired.
2. Copy the exact DNS records Vercel displays.
3. In Namecheap, open Domain List → Manage → Advanced DNS → Host Records and enter those records. Use `@` for the root domain and `www` for the `www` subdomain.
4. Save, then return to Vercel and wait for verification and HTTPS setup.

If Namecheap does not show the Advanced DNS controls, the domain is using another DNS provider; add the records wherever its current nameservers are managed. Do not remove email-related MX or TXT records when changing website records.
