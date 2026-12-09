# Graph Report - clscashflow  (2026-12-09)

## Corpus Check
- 615 files · ~1,459,640 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 26 file(s) not represented in the graph (top: .css 16, (none) 5, .webmanifest 2)

## Summary
- 5693 nodes · 17644 edges · 281 communities (185 shown, 96 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 652 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `8cb53042`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ai-keys.js
- pos/sales.js
- access.js
- helper/package.json
- Ceylo.jsx
- appwrite.js
- c
- __awaiter
- lib/invoice-share.js
- pos/onlineOrders.js
- constants.js
- endOfDay.js
- assets/catalog.js
- defineTable.js
- logger.js
- admin-data.js
- PosStore
- timesheetEdit.test.js
- ceylonry-site-runtime.js
- labelPrinter.js
- b
- store.mjs
- pos.mjs
- esc
- OnlineOrders.jsx
- pos-routing.test.js
- SessionProvider.jsx
- LocalAuthProvider
- assets/platform.js
- pos-admin-data.js
- appwrite-compat.js
- pos-industry-tools.js
- public/assets/platform.js
- pos/catalog.js
- tables/index.js
- admin-signin.js
- vitest
- invoiceEscape
- reportBuilders.js
- pos-admin-accounts.test.js
- invoiceEscape
- supportViewerState.js
- ref_node_fs
- posRoute.js
- d
- CloudSyncService
- security-endpoints.test.js
- orders.js
- qrBrand.js
- usePos
- render
- pos-handoff.test.js
- ref_node_assert
- appwrite-sdk.js
- Teams
- salesSplit.test.js
- render
- settings.js
- mountBillingWidget
- CheckoutProvider.jsx
- submit-subscription-receipt.js
- App.jsx
- logic.mjs
- pos-react/package.json
- boot
- plans.js
- getAuthUser
- printing.js
- portal.test.js
- functions/menu-share.js
- Client
- Z
- getAuthUser
- Working rules: do not break existing functionality
- kds-store.js
- mountBillingWidget
- account-purge.test.js
- appwriteCompat.js
- Detailing.jsx
- m
- xk
- health-check.mjs
- pos-diagnostics.test.js
- normalizePlan
- POS database and sync changes: team update
- Plan: move from Netlify + Appwrite Cloud to a VPS
- systemOptions.js
- pos-onboarding-email.js
- serviceWorker.test.js
- assist.js
- appwrite-compat-session.test.js
- features.js
- ready.js
- AssignmentTree
- nowIso
- send-contact.js
- guard
- Root test-suite audit (169 failing tests)
- Settings section: build status and plan
- User guide
- pos-admin-support-role.test.js
- devices.js
- admin-auth.js
- ni
- Administrator guide
- PosProvider.jsx
- kanban-board.js
- kds-pair.test.js
- Locale
- ogf-push-function.test.js
- 5. Phases
- payroll.test.js
- Tables.jsx
- security.js
- supportLive.js
- functions/support-session.js
- Ce
- Settings Section Build Spec: what is still pending
- LiveSupportPanel.jsx
- Ceylonry — CashFlow, POS, Kitchen Display and Guest Manager
- ReportPage.jsx
- shopify-admin.js
- ogfPush.test.js
- Ceylonry Print Helper
- B
- lib/ogf-push.js
- diagnosticsShared.js
- money
- KdsApp.jsx
- hardware-order.js
- package.json
- Ceylonry POS — React + WatermelonDB
- SupportViewer.jsx
- Migration plan: from Netlify and Appwrite to our own server (Peek Hosting VPS)
- AdminApp.jsx
- kanban-board.test.js
- receiptPrinter.js
- diagnostics-store.js
- scanner.js
- functions/shopify-oauth.js
- appwrite-files.js
- setup.js
- payable-create-checkout.js
- payable-status.js
- payable-webhook.js
- pos-admin-rollup.test.js
- POS variants (verticals)
- landing-motion.js
- supportControl.js
- supportProtocol.test.js
- config-merge.js
- build.py
- Architecture
- Ceylonry POS: New Feature Roll-out Notes
- adminInsights.js
- Features
- printHtmlInFrame
- Ceylonry POS: release notes, 2026-11-23
- dependencies
- createLogger
- Features
- ogf-push.test.js
- appwriteCompat.test.js
- isAppwrite
- bug-report-20260810.test.js
- OGF POS-02 UAT in Postman
- Live support session: relay server and testing
- lib/support-session.js
- node-appwrite
- scripts
- useData
- shopify-launch.js
- Graphql
- vite.config.js
- Ceylonry POS: Release Notes, 2026-11-18
- labelPrinter
- README.md
- cloud.service.js
- pos-address.test.js
- Databases
- docs/README.md
- shopify-webhook.js
- printer-logo.test.js
- POS administration portal
- supportProtocol.js
- Functions
- Role
- seo.test.js
- step
- Messaging
- onboarding-terms-acceptance.test.js
- receiptPrinter
- imageStorage.test.js
- kitchenPrinters.js
- print-helper.test.js
- useInstall.js
- boot
- pos/purchasing.js
- documents.js
- insightsRollup
- devDependencies
- pos-reported-bugs.test.js
- app.mjs

## God Nodes (most connected - your core abstractions)
1. `useData()` - 231 edges
2. `usePos()` - 218 edges
3. `react` - 152 edges
4. `money()` - 106 edges
5. `useFeature()` - 101 edges
6. `vitest` - 95 edges
7. `__awaiter()` - 93 edges
8. `nowIso()` - 76 edges
9. `AppwriteException` - 74 edges
10. `Modal()` - 74 edges

## Surprising Connections (you probably didn't know these)
- `Where data lives (Appwrite project `6a947d6e0012c551dfde`, Singapore)` --references--> `storeFor()`  [INFERRED]
  README.md → netlify/lib/appwrite.js
- `Phase 4: Authentication (6 to 10 days)` --references--> `getUserFromEvent()`  [INFERRED]
  docs/migration/self-hosting-plan.md → netlify/lib/appwrite.js
- `Troubleshooting` --references--> `queryDocuments()`  [INFERRED]
  pos-react/docs/deployment.md → netlify/lib/appwrite.js
- `Delivered (slice 9): sent-item approval, Categories, catalogue edits on drafts` --references--> `applyCatalogDrafts()`  [INFERRED]
  docs/settings-build-plan.md → pos-react/src/services/pos/catalog.js
- `Points the Postman guide shows (to confirm with OGF)` --references--> `Sales()`  [INFERRED]
  docs/ogf-postman/README.md → pos-react/src/views/Sales.jsx

## Import Cycles
- None detected.

## Communities (281 total, 96 thin omitted)

### Community 0 - "ai-keys.js"
Cohesion: 0.12
Nodes (24): Anthropic, ask(), crypto, decrypt(), docId(), { getDocument, upsertDocument, deleteDocument }, keyFor(), { listModels } (+16 more)

### Community 1 - "pos/sales.js"
Cohesion: 0.09
Nodes (40): parseStockCountRows(), stockMovement(), applyReversal(), calculateRefundAmount(), makeDiscountLine(), makeServiceLine(), makeTaxLine(), refundRate() (+32 more)

### Community 2 - "access.js"
Cohesion: 0.13
Nodes (23): FULL_SETTINGS_ROLES, ROLE_VIEWS, ROLES, accessFromKeys(), accessOf(), can(), effectivePermissions(), PERMISSIONS (+15 more)

### Community 3 - "helper/package.json"
Cohesion: 0.07
Nodes (28): build, afterSign, appId, directories, files, mac, nsis, win (+20 more)

### Community 4 - "Ceylo.jsx"
Cohesion: 0.11
Nodes (28): AskCeylo(), CeyloButton(), CeyloMascot(), CeyloPanel(), DOT, EYES, Item(), MOVES (+20 more)

### Community 5 - "appwrite.js"
Cohesion: 0.08
Nodes (70): 2.3 The seams that make this manageable, Phase 3: Data layer (5 to 8 days), crypto, deleteOperationalData(), deleteWorkspace(), feedbackId(), handler(), {
  headers,
  getUserFromEvent,
  getDocument,
  upsertDocument,
  queryDocuments,
  deleteDocument,
  users,
  clean,
  ADMIN_EMAIL
} (+62 more)

### Community 6 - "c"
Cohesion: 0.12
Nodes (26): ai(), a(), bi(), ci(), Dg(), ef(), Eh(), hb() (+18 more)

### Community 7 - "__awaiter"
Cohesion: 0.10
Nodes (3): Account, AppwriteException, __awaiter()

### Community 8 - "lib/invoice-share.js"
Cohesion: 0.11
Nodes (46): {
  clean,
  headers,
  getUserFromEvent,
  getDocument,
  queryDocuments,
  upsertDocument,
  canWrite
}, customerMatches(), findCustomer(), findInvoiceSource(), handler(), {
  normalizeWhatsAppNumber,
  generatePublicToken,
  isValidPublicToken,
  buildVersionedPublicUrl,
  selectInvoiceSource,
  sanitizePublicInvoice,
  buildReminderMessage,
  assertSourceAccess
}, publicBase(), response() (+38 more)

### Community 9 - "pos/onlineOrders.js"
Cohesion: 0.17
Nodes (28): markSent(), cleanTracking(), trackingError(), inboxToOpenOrder(), openOrderIdOf(), acceptOnlineOrder(), alerted, call() (+20 more)

### Community 10 - "constants.js"
Cohesion: 0.12
Nodes (23): ADJUST_REASONS, DEFAULT_BUSINESS_NAME, DEFAULT_OWNER_PIN, ONLINE_CHANNELS, PAYMENT_ICONS, PAYMENT_METHODS, PLATFORM_CHANNELS, SPLIT_PAYMENT_METHODS (+15 more)

### Community 11 - "endOfDay.js"
Cohesion: 0.10
Nodes (31): closedShiftsInRange(), dashboardData(), reportData(), reportKpis(), salesInRange(), staffHours(), tallyPayments(), ago() (+23 more)

### Community 12 - "assets/catalog.js"
Cohesion: 0.15
Nodes (42): act(), analytics(), bind(), bindCategoryField(), bindMoneyInputs(), button(), categories(), categoryField() (+34 more)

### Community 13 - "defineTable.js"
Cohesion: 0.05
Nodes (41): camelToSnake(), columnName(), defineModel(), defineTable(), pascal(), RESERVED, appMeta, locationAudit (+33 more)

### Community 14 - "logger.js"
Cohesion: 0.10
Nodes (36): auth(), POS app (browser), buildLogText(), el(), capJson(), createRateLimiter(), createTapTracker(), cut() (+28 more)

### Community 15 - "admin-data.js"
Cohesion: 0.11
Nodes (38): { appwriteAdmin, ADMIN_EMAIL }, buildRevenueStats(), add(), buildStats(), countQuery(), createPartnerCommission(), crypto, ensureExpiredTrialPaymentRequests() (+30 more)

### Community 16 - "PosStore"
Cohesion: 0.15
Nodes (15): PosStore, 5. Data layer (WatermelonDB), decode(), encode(), attachLines(), nowIso(), PosStore, canonical() (+7 more)

### Community 18 - "timesheetEdit.test.js"
Cohesion: 0.22
Nodes (14): AUDIT_ACTION, dayOf(), entryError(), entryLocked(), fromLocalInput(), LOCK_MONTHS, lockDate(), MAX_SHIFT_MS (+6 more)

### Community 19 - "ceylonry-site-runtime.js"
Cohesion: 0.04
Nodes (71): $a(), Ab(), Bd(), bh(), bj(), ch(), Ck(), cn() (+63 more)

### Community 20 - "labelPrinter.js"
Cohesion: 0.12
Nodes (31): cleanBarcode(), CODE128, code128Units(), code128Values(), drawCode128(), sizedBarcode(), sizeSlug(), barcodeLabelCopy() (+23 more)

### Community 21 - "b"
Cohesion: 0.08
Nodes (58): ac(), an(), e(), n(), c(), Bt(), dd(), dh() (+50 more)

### Community 22 - "store.mjs"
Cohesion: 0.08
Nodes (50): Data model, go(), queueSeating(), refreshPos(), saveSettings(), signInView(), start(), viewMessages() (+42 more)

### Community 23 - "pos.mjs"
Cohesion: 0.27
Nodes (14): layoutDialog(), layoutError(), ownLayout(), effectiveLocation(), emptyPos, floorKey(), floorsKey(), floorsOf() (+6 more)

### Community 24 - "esc"
Cohesion: 0.20
Nodes (28): bindTables(), bookingDialog(), business(), cfg(), dateBar(), esc(), floorName(), floors() (+20 more)

### Community 25 - "OnlineOrders.jsx"
Cohesion: 0.17
Nodes (28): canAccept(), canDecline(), canFulfill(), canPack(), canTrack(), CARRIERS, customerMessage(), DECLINE_REASONS (+20 more)

### Community 26 - "pos-routing.test.js"
Cohesion: 0.06
Nodes (36): ask(), askHidden(), db, email, fail(), hash, { hashPassword, verifyPassword }, lines (+28 more)

### Community 27 - "SessionProvider.jsx"
Cohesion: 0.15
Nodes (22): accessAllowed(), billingWarning(), isTestAccount(), PAID_STATUSES, posAccessProfile(), handOff(), loadCatalogueImages(), loadPlatformScript() (+14 more)

### Community 28 - "LocalAuthProvider"
Cohesion: 0.11
Nodes (7): 4. Principles, Changing or removing an administrator, 6. Services (abstractions), AppwriteAuthProvider, LocalAuthProvider, passwordHash(), useServices()

### Community 29 - "assets/platform.js"
Cohesion: 0.07
Nodes (18): amount(), balance(), billingCyclePickerHtml(), bindBillingCyclePicker(), select(), formatAmount(), initMobileDataTables(), invoiceCustomTemplateCss() (+10 more)

### Community 30 - "pos-admin-data.js"
Cohesion: 0.08
Nodes (43): ACCOUNT_STATUSES, accountStatus(), addBillingPeriod(), { appsUsed }, { appwriteAdmin }, billingPatchForStatus(), clampNum(), clean() (+35 more)

### Community 31 - "appwrite-compat.js"
Cohesion: 0.11
Nodes (12): CollectionRef(), currentUser(), DocRef(), emit(), firestore(), loadUser(), QueryRef(), request() (+4 more)

### Community 32 - "pos-industry-tools.js"
Cohesion: 0.17
Nodes (27): activeMembership(), applyMembershipDiscount(), batchStatus(), canManage(), commissionSales(), installModals(), installView(), modal() (+19 more)

### Community 33 - "public/assets/platform.js"
Cohesion: 0.08
Nodes (10): amount(), balance(), initMobileDataTables(), invoiceCustomTemplateCss(), invoiceTemplateClass(), mobileizeDataTables(), nextAnnualDueDate(), nextBillingDueDate() (+2 more)

### Community 34 - "pos/catalog.js"
Cohesion: 0.22
Nodes (19): productCategories(), carryCategoryRename(), defaultStationIds(), addCategory(), addSubcategory(), applyCatalogDrafts(), deleteCategory(), deleteModifier() (+11 more)

### Community 35 - "tables/index.js"
Cohesion: 0.07
Nodes (42): getStore(), invoices(), localAdminApi(), createDatabase(), databaseNameFor(), log, migrations, tableColumns() (+34 more)

### Community 36 - "admin-signin.js"
Cohesion: 0.20
Nodes (12): deleteAuthUser(), ADMIN_PASSWORD_SHA256, correctAdminCredential(), crypto, handler(), isTransient(), log, { originAllowed, rateLimited, clientIp } (+4 more)

### Community 37 - "vitest"
Cohesion: 0.07
Nodes (36): matchSku(), onlineLines(), POS_CURRENCY, rateFor(), makeCtx(), receiptText(), cash(), addProduct() (+28 more)

### Community 38 - "invoiceEscape"
Cohesion: 0.17
Nodes (26): clampNumber(), clsLegacyInvoiceRendererRemoved(), documentEmailHtml(), emailJsBankDetailsHtml(), humanDate(), invoiceBankEmailHtml(), invoiceBankRows(), invoiceBreaks() (+18 more)

### Community 39 - "reportBuilders.js"
Cohesion: 0.06
Nodes (45): activeSales(), AUDIT, BUILDERS, buildReport(), byLocation(), C, day(), GIFT (+37 more)

### Community 40 - "pos-admin-accounts.test.js"
Cohesion: 0.07
Nodes (27): handler(), assert, auth, call(), col(), docs, form, fs (+19 more)

### Community 41 - "invoiceEscape"
Cohesion: 0.17
Nodes (26): clampNumber(), clsLegacyInvoiceRendererRemoved(), documentEmailHtml(), emailJsBankDetailsHtml(), humanDate(), invoiceBankEmailHtml(), invoiceBankRows(), invoiceBreaks() (+18 more)

### Community 42 - "supportViewerState.js"
Cohesion: 0.18
Nodes (18): SupportViewer(), buffer, call(), endViewer(), eventSubs, finish(), IDLE, joinSupport() (+10 more)

### Community 43 - "ref_node_fs"
Cohesion: 0.05
Nodes (45): walk(), page, assert, fs, { pagePath }, path, read(), root (+37 more)

### Community 44 - "posRoute.js"
Cohesion: 0.26
Nodes (9): addressForType(), addressOfPage(), POS_BASE_HOST, POS_URLS, posRedirect(), servesPosAtRoot(), AUTO, MAIN (+1 more)

### Community 45 - "d"
Cohesion: 0.09
Nodes (44): ae(), at(), bc(), be(), C(), dt(), Ee(), Fe() (+36 more)

### Community 46 - "CloudSyncService"
Cohesion: 0.21
Nodes (6): exactly(), profileHasPosAccess(), clone(), CloudSyncService, withTimeout(), safePayload()

### Community 47 - "security-endpoints.test.js"
Cohesion: 0.08
Nodes (22): admin, assert, endpoint, fs, onboardingApi, { pagePath }, path, root (+14 more)

### Community 48 - "orders.js"
Cohesion: 0.37
Nodes (10): seriesFor(), formatOrderNumber(), isSequential(), migrateOrderNumbers(), nextOrderNumber(), nextSequence(), orderSequenceFrom(), orderTime() (+2 more)

### Community 49 - "qrBrand.js"
Cohesion: 0.31
Nodes (6): BRAND_WORD, brandedQr(), framePoint(), load(), qrLayout(), qrcode

### Community 50 - "usePos"
Cohesion: 0.06
Nodes (92): CloudBanner(), Shell(), LabelAlignWizard(), SIDES, LabelStockPicker(), Modal(), ModalBody(), NumberInput() (+84 more)

### Community 51 - "render"
Cohesion: 0.12
Nodes (23): chatMessageTime(), chatWhen(), cleanString(), clearAccountLocalBackups(), customer(), dangerActionName(), dangerConfirmPhrase(), dangerReasonOptions() (+15 more)

### Community 52 - "pos-handoff.test.js"
Cohesion: 0.20
Nodes (10): { guard, reply }, handler(), lib, log, assert, call(), { handler }, issued (+2 more)

### Community 53 - "ref_node_assert"
Cohesion: 0.05
Nodes (34): PLANS, POS_PLANS, assert, keys, lib, rows, test, assert (+26 more)

### Community 54 - "appwrite-sdk.js"
Cohesion: 0.13
Nodes (5): Avatars, Permission, Query, Service, Storage

### Community 56 - "salesSplit.test.js"
Cohesion: 0.18
Nodes (9): combine(), digest(), djb2(), groupByMonth(), hashRows(), salesMonth(), SplitRef, ctxFor() (+1 more)

### Community 57 - "render"
Cohesion: 0.12
Nodes (24): chatMessageTime(), chatWhen(), cleanString(), clearAccountLocalBackups(), customer(), dangerActionName(), dangerConfirmPhrase(), dangerReasonOptions() (+16 more)

### Community 58 - "settings.js"
Cohesion: 0.04
Nodes (133): LocationChecks(), missingRequiredGroup(), categoryKey(), stalePresetCategory(), visibleProductCategories(), ARRAY_FIELDS, assignGroupEdits(), catalogDraftChanges() (+125 more)

### Community 59 - "mountBillingWidget"
Cohesion: 0.13
Nodes (25): bankDetailsHtml(), bestPlan(), billingCycleFor(), billingDueDate(), customPaymentLink(), dateMs(), enforceRememberedPlanRoute(), injectBillingCardStyle() (+17 more)

### Community 60 - "CheckoutProvider.jsx"
Cohesion: 0.11
Nodes (42): addConfiguredLine(), cartTotals(), changeQty(), chargeableSubtotal(), discountAmount(), EMPTY_DISCOUNT, equalSplit(), isChargeable() (+34 more)

### Community 62 - "submit-subscription-receipt.js"
Cohesion: 0.24
Nodes (13): { appwriteAdmin, getUserFromEvent, getDocument }, clean(), crypto, decodedFile(), esc(), handler(), json(), log (+5 more)

### Community 63 - "App.jsx"
Cohesion: 0.06
Nodes (60): App(), Gate(), Loading(), PublicMenuSync(), Ready(), Root(), SupportBridge(), AssistMissing() (+52 more)

### Community 64 - "logic.mjs"
Cohesion: 0.11
Nodes (34): esc(), mountEditor(), patch(), render(), pct(), rid(), ACTIVE, buildReport() (+26 more)

### Community 65 - "pos-react/package.json"
Cohesion: 0.15
Nodes (12): description, engines, node, appwrite, name, private, type, version (+4 more)

### Community 66 - "boot"
Cohesion: 0.13
Nodes (21): afterFirstPaint(), boot(), currentUserPayload(), dismissTrialPrompt(), initDelegatedMobileDrawer(), initExclusiveInvoiceMoreMenus(), initMobileApplicationDrawer(), initMobileInvoiceWizard() (+13 more)

### Community 67 - "plans.js"
Cohesion: 0.16
Nodes (15): emailInvoice(), buildInvoiceLines(), r2(), fmt(), InvoicesTab(), fmt(), PlansGrid(), ADDITIONAL_FEATURES (+7 more)

### Community 68 - "getAuthUser"
Cohesion: 0.20
Nodes (17): chatThreadId(), closeMyTicket(), ensureChatThread(), fieldTimestamp(), getAuthUser(), getFirestore(), injectSupportCardStyle(), mountSupportWidget() (+9 more)

### Community 69 - "printing.js"
Cohesion: 0.12
Nodes (32): connectionLabel(), isDirectKind(), isNetworkKind(), receiptPlan(), receiptSetupHint(), routeKitchenLines(), itemSettingsById(), prepName() (+24 more)

### Community 70 - "portal.test.js"
Cohesion: 0.22
Nodes (12): isPortalPath(), PORTAL_SECTIONS, sectionOfView(), visiblePortalSections(), quoteLink(), SHOP_CATEGORIES, SHOP_EMAIL, day() (+4 more)

### Community 71 - "functions/menu-share.js"
Cohesion: 0.16
Nodes (21): {
  clean,
  headers,
  getUserFromEvent,
  getDocument,
  upsertDocument
}, { generatePublicToken, isValidPublicToken }, handler(), { locationKey, sanitizeMenu }, publicBase(), response(), uniqueToken(), { clean, headers, getDocument } (+13 more)

### Community 72 - "Client"
Cohesion: 0.15
Nodes (3): __classPrivateFieldGet(), Client, ID

### Community 73 - "Z"
Cohesion: 0.14
Nodes (25): aa(), ah(), fb(), $g(), gf(), gi(), hi(), ia() (+17 more)

### Community 74 - "getAuthUser"
Cohesion: 0.19
Nodes (18): chatThreadId(), closeMyTicket(), ensureChatThread(), fieldTimestamp(), getAuthUser(), getFirestore(), injectSupportCardStyle(), mountSupportWidget() (+10 more)

### Community 75 - "Working rules: do not break existing functionality"
Cohesion: 0.12
Nodes (16): 10. Do not claim testing that was not done, 11. Dependencies, 12. Database and API safety, 13. When something breaks, 14. Final response format, 1. Change only what is required, 2. Before coding, decide, 3. Preserve existing behaviour (+8 more)

### Community 76 - "kds-store.js"
Cohesion: 0.28
Nodes (17): serverClient(), { ADMIN_DATABASE_ID }, bad(), checkSdp(), { Databases }, db(), docId(), expired() (+9 more)

### Community 77 - "mountBillingWidget"
Cohesion: 0.13
Nodes (19): bankDetailsHtml(), billingCycleFor(), billingCyclePickerHtml(), billingDueDate(), bindBillingCyclePicker(), select(), dateMs(), formatAmount() (+11 more)

### Community 78 - "account-purge.test.js"
Cohesion: 0.26
Nodes (10): businessLabel(), confirmWord(), createPurger(), inventory(), purge(), imageIdsOf(), kindOf(), assert (+2 more)

### Community 79 - "appwriteCompat.js"
Cohesion: 0.11
Nodes (15): ErrorBoundary, log, KdsGate(), forgetUser(), getAppwriteCompat(), installGlobalClsBackend(), log, rememberedUser() (+7 more)

### Community 80 - "Detailing.jsx"
Cohesion: 0.09
Nodes (54): downloadBlob(), advanceJob(), clash(), createInvoice(), detailingReport(), find(), finishJob(), guard() (+46 more)

### Community 81 - "m"
Cohesion: 0.12
Nodes (25): Ag(), Bg(), Cc(), cd(), Cg(), de(), df(), gj() (+17 more)

### Community 82 - "xk"
Cohesion: 0.18
Nodes (23): af(), Bk(), cf(), Db(), Dc(), F(), fa(), hf() (+15 more)

### Community 83 - "health-check.mjs"
Cohesion: 0.13
Nodes (14): failures, files, generatedBinaryBundles, htmlFiles, ignoredDirectories, isModuleFile(), javascriptFiles, packageType() (+6 more)

### Community 84 - "pos-diagnostics.test.js"
Cohesion: 0.14
Nodes (9): assert, audits, auth, FakeDatabases, fs, path, rows, store (+1 more)

### Community 85 - "normalizePlan"
Cohesion: 0.29
Nodes (10): bestPlan(), customPaymentLink(), enforceRememberedPlanRoute(), isHttpUrl(), normalizePlan(), paymentLinkFor(), planPaymentLink(), planRank() (+2 more)

### Community 86 - "POS database and sync changes: team update"
Cohesion: 0.13
Nodes (14): 1. Summary, 2.1 Separate POS database, 2.2 Document storage format (netlify/lib/appwrite.js), 2.3 Function actions (netlify/functions/appwrite-docs.js), 2.4 Storage, 2.5 Sales history split (switched ON in production), 2.6 Guest Manager database (`gm` / `gm_documents`), 2. Database changes (+6 more)

### Community 87 - "Plan: move from Netlify + Appwrite Cloud to a VPS"
Cohesion: 0.17
Nodes (11): Open questions, Phase 0: decisions (needed before starting), Phase 1: server setup (no code changes), Phase 2: replace Netlify (small code change), Phase 3: move the data, Phase 4: cutover, Phase 5: running it, Plan: move from Netlify + Appwrite Cloud to a VPS (+3 more)

### Community 88 - "systemOptions.js"
Cohesion: 0.18
Nodes (16): PERMISSION_KEYS, applyPatch(), autoClockOutDue(), defaultsFor(), FIELDS, isOverridden(), LANDING_VIEWS, landingView() (+8 more)

### Community 89 - "pos-onboarding-email.js"
Cohesion: 0.39
Nodes (7): { appwriteAdmin }, clean(), esc(), handler(), log, nodemailer, reply()

### Community 90 - "serviceWorker.test.js"
Cohesion: 0.15
Nodes (10): isHashed(), isPosPage(), SHELL, strategyFor(), code, handlers, pick(), req() (+2 more)

### Community 91 - "assist.js"
Cohesion: 0.12
Nodes (34): AssistBar(), log, DEFAULT_RECEIPT_FOOTER, BLOCKED_SETTINGS, countConfig(), DEFAULTS, DELETE_TYPES, describeConfig() (+26 more)

### Community 92 - "appwrite-compat-session.test.js"
Cohesion: 0.12
Nodes (7): Account, assert, Client, fs, path, test, vm

### Community 94 - "features.js"
Cohesion: 0.08
Nodes (42): FeatureChecklist(), offLabels(), FeaturesTab(), NO_OVERRIDE, blankFounders(), FoundersEditor(), limitText(), StandardPlans() (+34 more)

### Community 95 - "ready.js"
Cohesion: 0.22
Nodes (3): { getUserFromEvent, databases, DATABASE_ID, COLLECTION_ID, POS_DATABASE_ID, POS_COLLECTION_ID, GM_DATABASE_ID, GM_COLLECTION_ID }, handler(), response()

### Community 96 - "AssignmentTree"
Cohesion: 0.39
Nodes (5): AssignmentTree(), byTerm(), GroupBox(), groups, html()

### Community 97 - "nowIso"
Cohesion: 0.13
Nodes (39): isEmail(), nowIso(), phoneKey(), whatsappPhone(), activeTimeEntry(), auditDetails(), diffEntry(), saveModifier() (+31 more)

### Community 98 - "send-contact.js"
Cohesion: 0.18
Nodes (12): ALLOWED_TOPICS, clean(), escapeHtml(), { guard, siteOrigin, siteUrl }, handler(), JSON_HEADERS, nodemailer, response() (+4 more)

### Community 99 - "guard"
Cohesion: 0.05
Nodes (72): { getUserFromEvent, getDocument, clean }, { guard, reply }, handler(), keys, log, Anthropic, contextText(), { getUserFromEvent, getDocument, clean } (+64 more)

### Community 100 - "Root test-suite audit (169 failing tests)"
Cohesion: 0.18
Nodes (11): A1. Auto-verified with tolerant matching: 140, A2. Reviewed by hand, formatting only: 12, A. Formatting-only: 152, B. Stale tests: 13, C. Real gaps to verify: 4, Method, Recommendations, Resolution (2026-10-02) (+3 more)

### Community 101 - "Settings section: build status and plan"
Cohesion: 0.15
Nodes (12): Delivered (slice 10): new items, stations and groups on items, subcategories, Require order type, Delivered (slice 3): Users, Jobs and permission keys, Delivered (slice 4): Device Manager > Printers, Delivered (slice 5): Menu Admin foundation, Sales Categories, Availability, Delivered (slice 6): Taxes, Delivered (slice 7): Items (per-item overrides), Delivered (slice 8): Modifiers (limits and global modifiers), Delivered (slice 9): sent-item approval, Categories, catalogue edits on drafts (+4 more)

### Community 102 - "User guide"
Cohesion: 0.08
Nodes (24): Account admin portal (/admin), Barcode label window, Checkout, Customers & loyalty, Inventory & stock, Items ready to serve (restaurant with Kitchen Displays), Label printer on Windows, Menu Admin (Settings) (+16 more)

### Community 103 - "pos-admin-support-role.test.js"
Cohesion: 0.18
Nodes (11): assert, auth, call(), data, diagnostics, lib, record, storePath (+3 more)

### Community 104 - "devices.js"
Cohesion: 0.10
Nodes (32): asStation(), cleanSeries(), connection(), copyPrinters(), device(), DEVICE_KINDS, deviceNameError(), KITCHEN_CONNECTIONS (+24 more)

### Community 105 - "admin-auth.js"
Cohesion: 0.12
Nodes (21): { createLogger }, { guard, reply }, handler(), { isAdminEmail, verifyPassword, verifyAgainstDummy, signToken }, log, store, ADMIN_ROLES, b64url() (+13 more)

### Community 106 - "ni"
Cohesion: 0.13
Nodes (21): Bf(), e(), k(), eb(), ff(), gd(), hc(), kb() (+13 more)

### Community 107 - "Administrator guide"
Cohesion: 0.14
Nodes (14): Account list, Administrator guide, Enable / disable an account (non-payment), Features and locations, Import items and the client's POS, Invoices, Known gaps, New POS account (+6 more)

### Community 108 - "PosProvider.jsx"
Cohesion: 0.05
Nodes (82): Delivered (slice 11): moves, business type, admin portal, SystemOptionsProvider(), how(), KitchenStations(), AppearancePanel(), BillingPanel(), BusinessProfilePanel(), DisplayPanel() (+74 more)

### Community 109 - "kanban-board.js"
Cohesion: 0.19
Nodes (18): database(), { Databases, Query, ID }, deps, existingCard(), fail(), featureIssues(), { guard, reply }, importFeatures() (+10 more)

### Community 110 - "kds-pair.test.js"
Cohesion: 0.22
Nodes (5): assert, FakeDatabases, rows, store, test

### Community 112 - "ogf-push-function.test.js"
Cohesion: 0.11
Nodes (15): handler(), lib, log, push, assert, caller, docs, { handler } (+7 more)

### Community 113 - "5. Phases"
Cohesion: 0.15
Nodes (13): 5. Phases, 5a. Files, 5b. E-mail (replaces EmailJS), Phase 0: Confirm before buying (1 to 2 days), Phase 10: Cutover (1 to 2 days of work, plus preparation), Phase 11: Decommission and clean-up (2 days), Phase 1: Server and tooling (2 to 3 days), Phase 2: Repository structure and backend modules (8 to 12 days) (+5 more)

### Community 114 - "payroll.test.js"
Cohesion: 0.21
Nodes (17): bucketHours(), entryHours(), key(), payCost(), payrollDays(), payrollHours(), payrollWeekStart(), SEVENTH_DAY_TIER_HOURS (+9 more)

### Community 115 - "Tables.jsx"
Cohesion: 0.08
Nodes (61): orderTotal(), allFloorTables(), clamp(), findFreeSpot(), floorLayout(), floorLayoutKey(), floorsFor(), floorsKey() (+53 more)

### Community 116 - "security.js"
Cohesion: 0.04
Nodes (72): corsHeaders, { guard, siteOrigin, siteUrl }, handler(), json(), { appwriteAdmin }, { guard, siteOrigin, siteUrl }, handler(), reply() (+64 more)

### Community 117 - "supportLive.js"
Cohesion: 0.20
Nodes (16): spaced(), SupportBanner(), annotationSubs, answerRequest(), ask(), flash(), handleCommand(), IDLE (+8 more)

### Community 118 - "functions/support-session.js"
Cohesion: 0.10
Nodes (35): verifyAdmin(), verifyAdmin(), { getAdmin, audit }, { guard, reply }, { isAdminEmail, verifyToken, canUsePortal }, log, store, verifyAdmin() (+27 more)

### Community 119 - "Ce"
Cohesion: 0.20
Nodes (15): Ce(), ed(), fc(), gh(), Ij(), Lb(), mj(), oh() (+7 more)

### Community 120 - "Settings Section Build Spec: what is still pending"
Cohesion: 0.18
Nodes (10): 1. Navigation and structure (spec 1, 2.2), 2. System Options (spec 5), 3. Users (spec 6), 4. Menu Admin (spec 7), 5. Permissions (spec 8), 6. Device Manager (spec 9), 7. Cross-cutting (spec 4, 10, 11, 12), 8. Open questions from the spec (section 13) (+2 more)

### Community 121 - "LiveSupportPanel.jsx"
Cohesion: 0.31
Nodes (12): LiveSupportPanel(), spaced(), useCountdown(), linkLabel(), call(), connect(), endSupport(), finish() (+4 more)

### Community 122 - "Ceylonry — CashFlow, POS, Kitchen Display and Guest Manager"
Cohesion: 0.11
Nodes (19): 10. Troubleshooting, 11. Documentation index, 12. Contact, 1. The products, 2. Product videos, 3. Repository structure, 4.1 POS, offline — no backend, no secrets (easiest), 4.2 Full stack — real sign-in, cloud sync, GM, pairing (+11 more)

### Community 123 - "ReportPage.jsx"
Cohesion: 0.24
Nodes (17): formatCard(), formatCell(), reportCsv(), reportDocument(), sortRows(), tableRows(), totalsLine(), groupOf() (+9 more)

### Community 124 - "shopify-admin.js"
Cohesion: 0.08
Nodes (38): Connecting a store: two options, How it would work, Mapping Shopify to the POS, Questions for you, Risks and open decisions, Shopify facts that shape the design, Shopify orders into the POS: feasibility, Status: phase 1 (receive) built (+30 more)

### Community 125 - "ogfPush.test.js"
Cohesion: 0.11
Nodes (19): Limits, OGF's Postman guide (what it adds), Restaurant (OGF) and the OGF sales push, Setting a business up, Things the documents leave open (to confirm with OGF), UAT address and BREWLAB's details (from OGF), What is sent, What the real UAT server answered (BREWLAB, 9 Dec 2026) (+11 more)

### Community 126 - "Ceylonry Print Helper"
Cohesion: 0.40
Nodes (4): Ceylonry Print Helper, How the POS uses it, Run and build, Safety

### Community 127 - "B"
Cohesion: 0.22
Nodes (11): B(), fn(), Lt(), M(), N(), oa(), Ot(), pn() (+3 more)

### Community 128 - "lib/ogf-push.js"
Cohesion: 0.09
Nodes (47): batchCode(), cleanConfig(), collect(), configProblems(), crypto, deleteSecret(), emptyState(), getToken() (+39 more)

### Community 129 - "diagnosticsShared.js"
Cohesion: 0.08
Nodes (42): adminSignals(), discardLog(), keyFor(), loadLog(), log, memory, openCache(), requestLog() (+34 more)

### Community 130 - "money"
Cohesion: 0.05
Nodes (101): CartLines(), CategoryRail(), CheckoutFields(), CustomerSection(), DiscountSection(), PaymentSection(), ReceiptOptions(), ReferenceSection() (+93 more)

### Community 131 - "KdsApp.jsx"
Cohesion: 0.07
Nodes (52): formatBytes(), healthIssues(), rateLatency(), cleanKds(), KDS_DEFAULTS, whole(), kdsTicketsOf(), orderProgress() (+44 more)

### Community 132 - "hardware-order.js"
Cohesion: 0.25
Nodes (10): clean(), escapeHtml(), { guard, siteOrigin, siteUrl }, handler(), HEADERS, log, money(), nodemailer (+2 more)

### Community 134 - "package.json"
Cohesion: 0.09
Nodes (22): dependencies, @anthropic-ai/sdk, appwrite, node-appwrite, node-fetch-native-with-agent, nodemailer, stripe, description (+14 more)

### Community 135 - "Ceylonry POS — React + WatermelonDB"
Cohesion: 0.17
Nodes (12): 1. Quick start, 2. Project structure, 3. Environment variables, 4. External files and integration points (not reproduced here), 7. Administration portal (separate login), 8. Parity checklist, 9. Testing, Ceylonry POS — React + WatermelonDB (+4 more)

### Community 136 - "SupportViewer.jsx"
Cohesion: 0.15
Nodes (19): DESTINATIONS, newId(), Stage(), TEXT_TYPES, TOOLS, clearNotice(), onPageEvent(), resetViewer() (+11 more)

### Community 137 - "Migration plan: from Netlify and Appwrite to our own server (Peek Hosting VPS)"
Cohesion: 0.11
Nodes (17): 10. Rough timeline, 11. Open questions, 1. Goal and decisions already made, 2.1 What Netlify does for us, 2.2 What Appwrite does for us, 2. What exists today (inventory), 3.1 Frontend and backend, kept separate, 3.2 Why PostgreSQL and not MongoDB (+9 more)

### Community 138 - "AdminApp.jsx"
Cohesion: 0.08
Nodes (48): Admin portal, AccessTab(), AccountDetail(), TABS, adminApi(), log, sendAdminRequest(), AdminApp() (+40 more)

### Community 139 - "kanban-board.test.js"
Cohesion: 0.20
Nodes (7): assert, auth, db, kanban, record, tables, test

### Community 140 - "receiptPrinter.js"
Cohesion: 0.12
Nodes (23): receiptDate(), base64(), HELPER_DOWNLOADS, HELPER_URL, helperRunning(), log, seen, sendViaHelper() (+15 more)

### Community 141 - "diagnostics-store.js"
Cohesion: 0.24
Nodes (16): { ADMIN_DATABASE_ID }, badRequest(), checkSdp(), { Databases }, db(), docId(), expired(), get() (+8 more)

### Community 142 - "scanner.js"
Cohesion: 0.14
Nodes (8): barcodeScanner, findScannedItem(), findScannedProduct(), HID_MAP, HID_SHIFT, log, scannerCodeVariants(), createEmitter()

### Community 143 - "functions/shopify-oauth.js"
Cohesion: 0.28
Nodes (8): admin, { _encrypt: encrypt }, { getDocument, upsertDocument, clean }, handler(), oauth, page(), publicBase(), { shopKey }

### Community 144 - "appwrite-files.js"
Cohesion: 0.20
Nodes (14): bodyOf(), deps, ensureBucket(), handle(), handler(), { InputFile }, KINDS, lib (+6 more)

### Community 154 - "pos-admin-rollup.test.js"
Cohesion: 0.22
Nodes (9): assert, end, fs, iso(), sale(), salesRollup, source, start (+1 more)

### Community 155 - "POS variants (verticals)"
Cohesion: 0.40
Nodes (4): Add a new business type, Add a new module (for example vehicles and job cards for Automotive), POS variants (verticals), Rules

### Community 158 - "supportControl.js"
Cohesion: 0.43
Nodes (7): denyReason(), NEVER_TYPES, place(), runAction(), scrollable(), sensitiveName(), setValue()

### Community 159 - "supportProtocol.test.js"
Cohesion: 0.33
Nodes (7): droppable(), keepTrying(), MOVEMENT, RECONNECT_MS, reconnectDelay(), startRecording(), rrweb

### Community 160 - "config-merge.js"
Cohesion: 0.23
Nodes (11): applyConfig(), cleanConfig(), DELETE_TYPES, idOf(), plain(), ROW_TYPES, summarize(), text() (+3 more)

### Community 165 - "Architecture"
Cohesion: 0.13
Nodes (12): Architecture, Cloud sync, Feature flags, Layers, Order e-mail, Responsive layout, Sessions and gates, Stack (+4 more)

### Community 166 - "Ceylonry POS: New Feature Roll-out Notes"
Cohesion: 0.22
Nodes (8): 1. Item stock counts and ingredients, 2. Branch-specific menus, 3. Demo and Test accounts no longer ask for payment, 4. Trial length and plan prices are consistent, 5. Modifier groups: assign to items by tree, 6. Fixes, Ceylonry POS: New Feature Roll-out Notes, Notes

### Community 168 - "adminInsights.js"
Cohesion: 0.06
Nodes (78): EmailJS order e-mail template, Error: "Template: One or more dynamic variables are corrupted", Set it up, Variables the POS sends (all ready-to-show text, money already formatted), Order e-mail, BarChart(), HourlyPanel(), Kpi() (+70 more)

### Community 171 - "Features"
Cohesion: 0.22
Nodes (8): Ceylonry POS: Release Notes, 2026-11-17, Features, Fixes, New landing page, Other, Plan finder: devices per location, QR menu (digital menu for restaurants and cafés), Visual refresh

### Community 172 - "printHtmlInFrame"
Cohesion: 0.44
Nodes (7): batch, localPrintPreview(), showLabelPreview(), showPrintPreview(), tsplBytesToDataUrl(), printHtmlInFrame(), printHtmlInWindow()

### Community 173 - "Ceylonry POS: release notes, 2026-11-23"
Cohesion: 0.29
Nodes (6): 1. Live support session (#179), 2. Support-only admin accounts, Ceylonry POS: release notes, 2026-11-23, Features, Fixes, Other

### Community 174 - "dependencies"
Cohesion: 0.20
Nodes (10): dependencies, appwrite, jspdf, jspdf-autotable, @nozbe/watermelondb, qrcode, react, react-dom (+2 more)

### Community 175 - "createLogger"
Cohesion: 0.10
Nodes (28): DEV_ADMIN, log, MenuImport(), NUMBERS, log, MenuTab(), env, catalogueNumber() (+20 more)

### Community 176 - "Features"
Cohesion: 0.17
Nodes (11): 1. Online orders from Shopify, 2. Shopify customers in the CRM, 3. Online Orders report, 4. Items with short ingredients are blocked when selected, 5. Manager override for low stock, 6. Ceylo AI: pick the model from a list, with a key guide, 7. QR menu: admin switch, Ceylonry POS: Release Notes, 2026-11-19 (+3 more)

### Community 177 - "ogf-push.test.js"
Cohesion: 0.20
Nodes (11): assert, CLIENT, config(), deps(), http, mall, push, run() (+3 more)

### Community 181 - "isAppwrite"
Cohesion: 0.19
Nodes (20): isAppwrite(), buildMenuSnapshot(), enabledKeys(), httpsImage(), linkKey(), linkOf(), authHeaders(), call() (+12 more)

### Community 183 - "bug-report-20260810.test.js"
Cohesion: 0.22
Nodes (7): assert, fs, { pagePath }, path, read(), root, test

### Community 184 - "OGF POS-02 UAT in Postman"
Cohesion: 0.33
Nodes (5): OGF POS-02 UAT in Postman, Points the Postman guide shows (to confirm with OGF), Rebuild, Run it, What each request is

### Community 185 - "Live support session: relay server and testing"
Cohesion: 0.18
Nodes (10): 1. Install coturn on the server, 2. Tell the functions about it, 3. Check it works, How the connection works, Live support session: relay server and testing, Reconnecting, Relay server (coturn), Slow networks (+2 more)

### Community 186 - "lib/support-session.js"
Cohesion: 0.12
Nodes (9): agentView(), crypto, iceServers(), join(), newSession(), newSessionId(), offerKey(), text() (+1 more)

### Community 189 - "node-appwrite"
Cohesion: 0.25
Nodes (4): realDeps(), node-appwrite, db, db

### Community 190 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, lint:syntax, preview, test

### Community 191 - "useData"
Cohesion: 0.07
Nodes (101): Delivered (slice 1), Delivered (slice 2): Payroll, 3rd Party Payments, Zones, CeyloAiKeyPanel(), PROVIDERS, ConnectButton(), HardwarePanel(), AuditTrailDrawer(), DetailDrawer() (+93 more)

### Community 192 - "shopify-launch.js"
Cohesion: 0.39
Nodes (7): base(), esc(), { getDocument, clean }, handler(), oauth, page(), { shopKey }

### Community 194 - "vite.config.js"
Cohesion: 0.47
Nodes (5): adminRoute(), configurePreviewServer(), configureServer(), vite, @vitejs/plugin-react

### Community 195 - "Ceylonry POS: Release Notes, 2026-11-18"
Cohesion: 0.33
Nodes (5): Ceylonry POS: Release Notes, 2026-11-18, Features, Fixes, Ingredient check when an item is selected, Other

### Community 198 - "README.md"
Cohesion: 0.08
Nodes (17): IMPORTANT: This is NOT a rebuild of the POS system., Not the objective, Primary objective, Visual direction, How they were recorded, Product walkthroughs, Applications, Backend (+9 more)

### Community 199 - "cloud.service.js"
Cohesion: 0.15
Nodes (25): STORAGE, ALWAYS_LIVE_KEY, alwaysLive(), log, cacheCatalogue(), catalogueBackupKey(), catalogueIdentityMatches(), emptyDeleted() (+17 more)

### Community 200 - "pos-address.test.js"
Cohesion: 0.12
Nodes (11): fetchOne(), FILES, main(), RELEASE, assert, fs, path, redirects (+3 more)

### Community 202 - "docs/README.md"
Cohesion: 0.09
Nodes (17): Backups and data, Build, Caching, Deployment & operations, Environment variables, Releasing, Troubleshooting, Conventions (+9 more)

### Community 203 - "shopify-webhook.js"
Cohesion: 0.10
Nodes (28): { appWebhookSecret }, { _decrypt: decrypt }, { getDocument, upsertDocument, clean }, handler(), hits, limited(), { normalizeShop, shopKey, verifySignature, sanitizeOrder }, { posAway, sendNewOrderEmail } (+20 more)

### Community 204 - "printer-logo.test.js"
Cohesion: 0.16
Nodes (8): main(), readPng(), storeLogoCommand(), assert, path, { pathToFileURL }, test, zlib

### Community 205 - "POS administration portal"
Cohesion: 0.33
Nodes (5): Admin screens, Diagnostics, How it is separated from clients, One-time setup, POS administration portal

### Community 206 - "supportProtocol.js"
Cohesion: 0.25
Nodes (11): clamp(), cleanAnnotation(), cleanCommand(), FRAME, frameReader(), num(), toFrames(), TOOLS (+3 more)

### Community 210 - "seo.test.js"
Cohesion: 0.25
Nodes (5): assert, fs, path, root, test

### Community 211 - "step"
Cohesion: 0.50
Nodes (4): adopt(), fulfilled(), rejected(), step()

### Community 218 - "onboarding-terms-acceptance.test.js"
Cohesion: 0.22
Nodes (8): assert, fs, onboarding, { pagePath }, path, root, test, welcome

### Community 226 - "kitchenPrinters.js"
Cohesion: 0.19
Nodes (13): chooseKitchenPrinter(), claimed, endpointFor(), identity(), log, matches(), usbSupported(), claimOutput() (+5 more)

### Community 230 - "print-helper.test.js"
Cohesion: 0.10
Nodes (17): { app, Menu, Tray, nativeImage }, fs, path, { PORT, createHelper }, allowedOrigin(), createHelper(), { execFile, spawn }, http (+9 more)

### Community 240 - "useInstall.js"
Cohesion: 0.39
Nodes (7): isAppleTouch, isInstalled(), listeners, notify(), snapshot(), subscribe(), useInstall()

### Community 251 - "boot"
Cohesion: 0.14
Nodes (18): afterFirstPaint(), boot(), currentUserPayload(), dismissTrialPrompt(), initDelegatedMobileDrawer(), initExclusiveInvoiceMoreMenus(), initMobileApplicationDrawer(), initMobileInvoiceWizard() (+10 more)

### Community 258 - "pos/purchasing.js"
Cohesion: 0.05
Nodes (101): FieldError(), FieldError(), focusFirstInvalid(), userName(), activeTaxes(), canReceive(), firstError(), hasErrors() (+93 more)

### Community 267 - "documents.js"
Cohesion: 0.14
Nodes (24): applyEodOptions(), esc(), receiptName(), openKotWindow(), eodReceiptHtml(), kotBody(), kotEscPos(), kotHtml() (+16 more)

### Community 292 - "devDependencies"
Cohesion: 0.29
Nodes (7): devDependencies, @babel/plugin-proposal-decorators, @babel/plugin-transform-class-properties, fake-indexeddb, vite, @vitejs/plugin-react, vitest

### Community 320 - "pos-reported-bugs.test.js"
Cohesion: 0.20
Nodes (9): assert, config, fs, mailer, path, platform, root, test (+1 more)

### Community 322 - "app.mjs"
Cohesion: 0.10
Nodes (49): ACTIONS, billsOf(), bindGuestFill(), cancelDialog(), canSend(), detailDialog(), dialog(), dlg() (+41 more)

## Knowledge Gaps
- **1211 isolated node(s):** `Permission`, `crypto`, `{
  headers,
  getUserFromEvent,
  getDocument,
  upsertDocument,
  queryDocuments,
  deleteDocument,
  users,
  clean,
  ADMIN_EMAIL
}`, `log`, `OPERATIONAL_COLLECTIONS` (+1206 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1643 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **96 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `ai-keys.js`, `diagnosticsShared.js`, `access.js`, `KdsApp.jsx`, `pos/purchasing.js`, `AdminApp.jsx`, `documents.js`, `endOfDay.js`, `constants.js`, `scanner.js`, `logger.js`, `timesheetEdit.test.js`, `labelPrinter.js`, `OnlineOrders.jsx`, `SessionProvider.jsx`, `pos-admin-data.js`, `supportProtocol.test.js`, `tables/index.js`, `reportBuilders.js`, `adminInsights.js`, `ref_node_fs`, `posRoute.js`, `createLogger`, `orders.js`, `qrBrand.js`, `appwriteCompat.test.js`, `usePos`, `salesSplit.test.js`, `settings.js`, `CheckoutProvider.jsx`, `useData`, `pos-react/package.json`, `plans.js`, `portal.test.js`, `cloud.service.js`, `appwriteCompat.js`, `Detailing.jsx`, `systemOptions.js`, `serviceWorker.test.js`, `assist.js`, `features.js`, `AssignmentTree`, `imageStorage.test.js`, `kitchenPrinters.js`, `devices.js`, `PosProvider.jsx`, `payroll.test.js`, `Tables.jsx`, `ogfPush.test.js`?**
  _High betweenness centrality (0.168) - this node is a cross-community bridge._
- **Why does `react` connect `usePos` to `diagnosticsShared.js`, `money`, `KdsApp.jsx`, `Ceylo.jsx`, `pos/purchasing.js`, `SupportViewer.jsx`, `AdminApp.jsx`, `OnlineOrders.jsx`, `SessionProvider.jsx`, `adminInsights.js`, `supportViewerState.js`, `posRoute.js`, `createLogger`, `settings.js`, `CheckoutProvider.jsx`, `useData`, `App.jsx`, `pos-react/package.json`, `plans.js`, `appwriteCompat.js`, `Detailing.jsx`, `serviceWorker.test.js`, `assist.js`, `features.js`, `AssignmentTree`, `PosProvider.jsx`, `useInstall.js`, `Tables.jsx`, `supportLive.js`, `LiveSupportPanel.jsx`, `ReportPage.jsx`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **Why does `r()` connect `b` to `c`, `adminInsights.js`, `d`, `ceylonry-site-runtime.js`, `pos-routing.test.js`?**
  _High betweenness centrality (0.063) - this node is a cross-community bridge._
- **What connects `Permission`, `crypto`, `{
  headers,
  getUserFromEvent,
  getDocument,
  upsertDocument,
  queryDocuments,
  deleteDocument,
  users,
  clean,
  ADMIN_EMAIL
}` to the rest of the system?**
  _1211 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `ai-keys.js` be split into smaller, more focused modules?**
  _Cohesion score 0.11822660098522167 - nodes in this community are weakly interconnected._
- **Should `pos/sales.js` be split into smaller, more focused modules?**
  _Cohesion score 0.09343200740055504 - nodes in this community are weakly interconnected._
- **Should `access.js` be split into smaller, more focused modules?**
  _Cohesion score 0.12873563218390804 - nodes in this community are weakly interconnected._