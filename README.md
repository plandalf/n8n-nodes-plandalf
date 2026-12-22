# n8n-nodes-plandalf

Start [n8n](https://n8n.io) workflows from [Plandalf](https://plandalf.com) checkouts, invoices and upsells, and act in Plandalf from any workflow.

## Install

On a self-hosted n8n, set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` and restart it. Then open **Settings → Community nodes**, click **Install** and enter `n8n-nodes-plandalf`.

The [setup guide](https://plandalf.com/docs/automations/n8n) shows every step with screenshots.

## Credentials

In Plandalf, open **Settings → API Keys**, create a key and paste it into a **Plandalf API** credential in n8n. Leave **Host** as it is.

A test key works with test purchases and a live key with live ones, so build your workflow with a test key first.

## Plandalf Trigger

n8n registers a webhook with Plandalf when you publish the workflow and removes it when you unpublish it. Your n8n needs a public HTTPS address.

- Checkout Completed: Triggers when a customer completes a main checkout and the invoice is paid.
- Cart Abandoned: Fires after a configurable wait if the visitor identified themselves at checkout but never paid. Add Send Email (and more Delay / Email pairs for a drip series) to follow up.
- Cart Recovery: Fires when a customer payment fails (card declined, abandoned 3DS, etc). Add Send Email with the retry URL to recover the sale, tip: add a Delay step (1–24h) before the email so the customer has time to retry on their own.
- Invoice Paid: Triggers every time an invoice is paid (checkouts, upsells, renewals, admin invoices).
- Invoice Finalized: Triggers when a draft invoice is finalized and ready for payment.
- Invoice Voided: Triggers when an invoice is voided (cancelled without payment).
- Invoice Refunded: Triggers when a paid invoice is refunded. Use it to remove access in your other apps.
- Upsell Created: Triggers when a new upsell invoice is created post-checkout.
- Upsell Accepted: Triggers when a customer pays an upsell offered after their main checkout.

## Plandalf

- Send Email: Send personalized emails to recipients using dynamic content from your workflow triggers and previous actions.
- Send Order Receipt: Send a receipt email to the order's customer using the OrderReceipt template.
- Start a Deadline Timer: Start a person's deadline timer, as if they had just joined it. Ref can be an email; a missing email is taken from it.
- Invite to Partner Program: Invite a buyer to become a partner in your affiliate program, by sending your signup link or by making them a partner straight away. Each person is only ever invited once.

When Plandalf skips an action, the node returns the response with `skipped: true`, so you can branch on it.

## Example: email buyers who left the checkout

1. Add **Plandalf Trigger** and set **Event** to **Cart Abandoned**. Choose how long to wait.
2. Add **Plandalf** and set **Operation** to **Send Email**.
3. Map the buyer's email from the trigger into **To**, and write the subject and body.
4. Publish the workflow.

## Development

```sh
npm install
npm test
npm run lint
```

`catalog.json` lists the triggers and actions. After changing it, run `npm run generate`.

[Plandalf API reference](https://plandalf.com/docs/api/authentication)
