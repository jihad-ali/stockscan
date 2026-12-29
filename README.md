# StockScan for Railway PostgreSQL

Arabic, right-to-left, mobile-first inventory collection for footwear stores. This project uses two Railway services, the Next.js app and a PostgreSQL database. The server handles sign-in, access control, image delivery, exports and database writes. No separate storage volume or external authentication service is required.

## Deploy on Railway

1. Create a Railway project and add a **PostgreSQL** service. Use a fresh, dedicated database. Keep the default service name Postgres, or adjust the variable reference below to match its name.
2. Extract the archive. Use the folder containing Dockerfile, package.json, app and db as the root of your private repository. Add the repository as a service in that Railway project. Alternatively use the Railway CLI to link the folder to the app service and run `railway up`.
3. On the **app service**, open Variables. Add the following values. Replace the example email and password. Railway's reference variable should point to the writable database URL.

```dotenv
DATABASE_URL=${{Postgres.DATABASE_URL}}
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=replace-with-a-long-random-password
```

4. Deploy using the included [Dockerfile](Dockerfile). It uses Node 24 and the Railway PORT. Leave start and build overrides empty. Generate a public HTTPS domain for the app service. Keep the database connection private.
5. Open your app. Its first API request takes a PostgreSQL advisory lock, creates the schema in [db/schema.sql](db/schema.sql), records version 1 and creates the initial account if the accounts table is empty. No manual SQL import is needed. Use the database owner connection. It needs permission to create tables, functions and the stockscan_client NOLOGIN role. Do not use the read-only URL. A failed migration rolls back. Correct the settings and reload.
6. Sign in with ADMIN_EMAIL and ADMIN_PASSWORD. The password must be 12–256 characters. After successful setup, remove ADMIN_PASSWORD from Railway Variables and redeploy. Password hashes and sessions persist in the database. Changing the variable later does not change the existing password. Save your login in a password manager.
7. Create a store, select the currency and check the Shopify location setting. Use the same account on your laptop and phone. Open the app on HTTPS and allow camera access.

### Optional email recovery

Configure APP_URL with the final HTTPS origin and MAIL_FROM with a verified sender. Choose one delivery option. Set RESEND_API_KEY to use the Resend HTTPS API, or set SMTP_URL to a secure SMTP connection string if your plan permits it. HTTPS takes priority if both are set. Without a provider, password reset email is unavailable. Links expire after 30 minutes, can be redeemed once, and invalidate previous sessions. Keep all credentials in Railway service variables and out of source control. Never prefix them with NEXT_PUBLIC_.

See [Railway Postgres](https://docs.railway.com/guides/postgresql), [Dockerfiles](https://docs.railway.com/guides/dockerfiles), [outbound email restrictions](https://docs.railway.com/reference/outbound-networking), and [Resend email delivery](https://resend.com/docs/api-reference/emails/send-email).

## Local development and tests

Use Node 24, npm and a dedicated writable PostgreSQL instance. Copy .env.example to .env.local, set the three required values, then run `npm ci` and `npm run dev`. Open http://localhost:3000. Use HTTPS on a phone. Email is optional.

- `npm test` runs PostgreSQL logic in PGlite, including access policies, stale revisions, duplicate requests, shared codes, undo and reconciliation. It also tests scan locking and CSV generation.
- `npm run typecheck`, `npm run build` and `node tests/smoke.mjs` check the application and standalone server.
- After building, set TEST_DATABASE_URL to a disposable PostgreSQL instance on localhost and run `node tests/postgres.mjs`. This creates a separate randomly named database and a cluster role, runs the HTTP integration suite, then stops the web process. The test database remains for inspection. Use a throwaway cluster with CREATEDB and CREATEROLE privileges. The email test inserts a reset token directly and does not send mail.

## Counting safely

- The header identifies the store. Start a session before walking the shelves. Without a session a confirmed count increments live stock immediately. Product editor quantities always represent base stock. When creating a new item for a session, leave base stock at zero and record the count from the scanner.
- Full counts start empty. Expand the session review and compare each change before confirmation. Only counted variants change. Unseen variants retain their prior quantities. Use the matrix to explicitly zero missing stock. Additive sessions also stage counts until confirmation, then add them to live stock. Pausing a session leaves its counts intact.
- A camera read opens confirmation by default. After saving, another read of the same code is blocked until a different code is accepted or you explicitly repeat the code. Enable automatic counting only after verifying barcode uniqueness. Browser audio, torch and vibration depend on device support and interaction permissions.
- For a new barcode, tap the brand, color and size buttons. You can enter the shoe name and selling price in the same popup. Quantity defaults to one. Press حفظ والتالي to save the draft and count together. The store size system defaults to EU. Manage the Nike, Skechers, Puma and Adidas defaults in الإعدادات → الماركات. Removing a choice keeps existing product data intact. Use ربط بموديل موجود to associate another code with a model. Missing names and prices can be completed later. The full product editor saves catalog information separately. For a shared code select the exact variant. A draft and an archived product can still reserve a SKU. Soft-deleted products also retain their SKU for audit history.
- If connectivity drops, keep the tab open and use the retry action. It reuses the same operation ID. Retry state and unsaved form inputs are in memory. Closing the tab, losing the login session or mobile OS eviction can lose unsaved edits. If another device changed a record, review the refreshed values before resubmitting. Undo creates a separate transaction and is blocked after later changes to that variant or a closed session.
- Stores and products use soft deletion. Session history is retained. There is no session deletion control or team invitation flow.

## Export workflow

Complete missing product fields and validate the preview. Shopify product files use stable UUID handles, Color and Size, draft status, private image links valid for 30 days and raw text barcodes. Treat exported URLs and files as confidential. Import promptly and regenerate stale files. Removing a photo from a product detaches it from the catalog. Stored compressed images remain available for prior export links. Plan storage retention separately.

Use the exact Shopify category identifier or taxonomy path in the taxonomy field. Local category maps to Type. Verify taxes, currency and shipping settings for your business. The default file includes quantities for one location. Enable multiple locations to omit product CSV quantities. For multiple locations, import products first, then use Shopify Inventory with the exact Shopify location name. This sets absolute on-hand quantities and leaves current values blank. It bypasses Shopify's comparison protection. Back up Shopify quantities first, stop other changes and verify the location and stock. For concurrent operations use Shopify's own inventory export with current values populated.

The session CSV in the sessions screen is the historical count. Filtering the general export by session selects the associated products with **current** quantities. Confirm Shopify upload only after Shopify reports success. Test one draft first, particularly before overwriting handles or changing variant options. Avoid opening Shopify CSV in spreadsheet tools that reinterpret leading zeros or formulas. Use the typed Excel export for internal review.

Mappings follow [Shopify product CSV guidance](https://help.shopify.com/en/manual/products/import-export/using-csv) and [inventory CSV guidance](https://help.shopify.com/en/manual/products/inventory/getting-started-with-inventory/inventory-csv). The JSON export includes current catalog and activity records, with paths to files. It is not a disaster recovery backup. Schedule full PostgreSQL backups, including file rows and the access role. Verify a restore before relying on them.

## Architecture and operating limits

- app/App.tsx manages authentication, store switching, revisions, four-second revision polling in visible tabs and refresh on focus. app/Scanner.tsx uses ZXing and camera controls. app/Editor.tsx manages products and preferences. app/Views.tsx contains the dashboard, catalog and sessions. app/Export.tsx handles private file history. app/formats.ts isolates Shopify mapping.
- Inventory writes go through apply_stock, which checks the logged-in owner, locks one store, verifies its revision, deduplicates request IDs and commits history with inventory changes. The Node API uses transaction-local account identity and a restricted PostgreSQL role for row-level policies. Private files are bytea rows in files. Only selected JPEGs can receive 30-day bearer links. Session cookies are HTTP-only and expire after 30 days. Products, variants, code links, session counts, transactions and export items have separate tables. Color metadata, photo references and dictionaries use JSON fields. Account profile data lives in the accounts table.
- Photos and export history consume PostgreSQL disk space. Monitor storage and memory usage. Individual uploads are limited to 32 MiB and JSON requests to 4 MiB. The browser loads a store snapshot on revision changes. The recent feed is capped at 100 transactions and history pages query older rows. Catalog filtering and pagination run in memory. Benchmark with your expected catalog size, upload limits and scanning rate before rollout. Scan submissions are serialized per store and deduplicated by request ID. Concurrent catalog edits can still require a refresh and resubmission. Protect access to the account and configure managed backups.

## Hosted acceptance checks

1. On a phone and a laptop sign into the same account. Create two stores. Test the same leading-zero code in both and confirm separation. Confirm private files require login. The default setup creates one owner account and has no public sign-up.
2. Scan an unknown box, choose a company, color and size, confirm three pairs, hold the barcode in frame and check that the count stays at three. Repeat explicitly, undo, then try a shared code and a manual SKU. Test permission denial, camera switching, and closing the scanner.
3. Check the laptop updates, try competing edits, pause and resume, disconnect during a save and retry. Verify one committed change. Start with seven pairs, count three in full mode, and confirm stock stays seven until reconciliation, then becomes three. Check an additive count of two ends at five.
4. Check gallery images and CSV previews. Import one disposable Shopify draft, verify size, color, pricing, images and barcode text, then test a location inventory file. Download the recorded file again and verify upload status changes only after manual confirmation.
