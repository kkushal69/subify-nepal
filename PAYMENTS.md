# Subify Nepal payment setup

Checkout now offers eSewa, Khalti, and bank payment through connectIPS. The server creates each order from the local service catalog and checks the provider's transaction status before it changes an order to `PAID`.

## Provider setup

1. Enroll Subify Nepal as a merchant with eSewa and Khalti, and request connectIPS merchant enrollment through your bank/NCHL. A personal wallet or a normal bank account number does not provide these checkout APIs.
2. Copy `.env.example` to `.env` and add the merchant credentials issued by each provider. Keep `.env` and the connectIPS private key on the server. Do not put credentials in `outputs/` or send them in chat.
3. For connectIPS, use the merchant ID, app ID, password, gateway URL, validation API URL, and the private signing key/certificate setup issued for your merchant app. The current Node integration reads a PEM key file; ask NCHL/bank for the PEM form or securely convert the provided key material.
4. Run `npm run dev` for the local preview. Keep `PAYMENT_MODE=sandbox` while you use provider sandbox accounts. Change to `live` only after merchant approval and a deployed HTTPS callback URL are configured in `APP_BASE_URL` and each provider dashboard.

## How payment confirmation works

- eSewa: verifies the signed return and checks eSewa's transaction status API; only `COMPLETE` with the matching order ID, merchant code, and NPR total is accepted.
- Khalti: initiates the checkout server-to-server, then calls Khalti's lookup endpoint; only `Completed` with the expected amount is accepted.
- Bank: uses the connectIPS merchant gateway and its transaction validation API; only a matching successful bank transaction is accepted. This option is not a manual bank transfer or screenshot flow.

The browser redirect alone never marks an order paid. Payment secrets stay in the server environment. Subscription provisioning is not yet connected to a provider's subscription API, so a paid order still needs a delivery step.

## Store catalog and admin

- Visit `/digital.html` for subscriptions, VPNs and Apple gift card references; visit `/games.html` for Steam games, game top-ups and PlayStation Plus.
- These new listings show US reference amounts converted with the included Nepal Rastra Bank USD selling rate. Their checkout controls are intentionally unavailable until authorized supplier access and fulfillment are set up. Binance Gift Cards are shown as unavailable for Nepal.
- Configure a private `ADMIN_PASSWORD` with at least 12 characters in the server `.env`, then open `/admin.html` through the running server. The admin dashboard can publish a notice, edit NPR catalog prices, and show sales only from orders verified as `PAID` by eSewa, Khalti or connectIPS.
- Admin sessions use an HTTP-only, same-site cookie and expire after eight hours. The catalog overrides and notice are stored in `data/store-settings.json`; do not commit that file. Local JSON storage is for this preview server only.

## Before production

This is a small single-process starter server with a local JSON order file for preview use. Put production orders in a managed database, deploy behind HTTPS, configure backups and monitoring, and complete merchant, callback, and order-fulfillment setup before accepting live payments. Keep the server running independently from the static preview browser tab.
