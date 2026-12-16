# Graph Report - clscashflow  (2026-12-16)

## Corpus Check
- 624 files · ~1,465,565 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 26 file(s) not represented in the graph (top: .css 16, (none) 5, .webmanifest 2)

## Summary
- 5741 nodes · 17789 edges · 289 communities (195 shown, 94 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 658 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `95de2ea0`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ai-keys.js
- pos/supplierBilling.js
- UsersPages.jsx
- helper/package.json
- Ceylo.jsx
- appwrite.js
- c
- __awaiter
- lib/invoice-share.js
- printing.js
- patchSettings
- pos/staff.js
- assets/catalog.js
- defineTable.js
- logger.js
- admin-data.js
- PosStore.js
- Timesheets.jsx
- ceylonry-site-runtime.js
- labelPrinter.js
- b
- store.mjs
- pos.mjs
- esc
- pos/onlineOrders.js
- pos-routing.test.js
- SessionProvider.jsx
- LocalAuthProvider
- assets/platform.js
- pos-admin-data.js
- appwrite-compat.js
- pos-industry-tools.js
- public/assets/platform.js
- pos/catalog.js
- database.js
- onepay.test.js
- vitest
- invoiceEscape
- reportBuilders.js
- pos-admin-accounts.test.js
- invoiceEscape
- BarcodeModal.jsx
- ref_node_fs
- AdminApp.jsx
- d
- money
- security-endpoints.test.js
- purchasingReports.js
- qrBrand.js
- react
- render
- settings.js
- ref_node_assert
- .toString
- AppwriteException
- salesSplit.test.js
- render
- MenuAdminPages.jsx
- mountBillingWidget
- domain/inventory.js
- documents.js
- pos/sales.js
- logic.mjs
- pos-react/package.json
- boot
- localAdmin.js
- getAuthUser
- adminApi.js
- usePos
- submit-subscription-receipt.js
- Client
- Z
- getAuthUser
- Working rules: do not break existing functionality
- kds-store.js
- mountBillingWidget
- SalesPushPage.jsx
- supportProtocol.test.js
- Detailing.jsx
- m
- xk
- health-check.mjs
- pos-diagnostics.test.js
- normalizePlan
- POS database and sync changes: team update
- Plan: move from Netlify + Appwrite Cloud to a VPS
- payroll.test.js
- appwriteAdmin
- serviceWorker.test.js
- assist.js
- appwrite-compat-session.test.js
- account-purge.test.js
- ready.js
- buildReport
- nowIso
- scanner.js
- guard
- Root test-suite audit (169 failing tests)
- Settings section: build status and plan
- User guide
- pos-admin-support-role.test.js
- DevicePages.jsx
- pos-admin-login.js
- ni
- Administrator guide
- panels.jsx
- kanban-board.js
- kds-pair.test.js
- Locale
- pos-handoff.test.js
- 5. Phases
- posRoute.js
- Tables.jsx
- security.js
- supportLive.js
- admin-auth.js
- Ce
- Settings Section Build Spec: what is still pending
- receiptPrinter
- Ceylonry — CashFlow, POS, Kitchen Display and Guest Manager
- ReportPage.jsx
- shopify-admin.js
- Restaurant (OGF) and the OGF sales push
- Ceylonry Print Helper
- B
- lib/ogf-push.js
- diagnosticsShared.js
- DataProvider.jsx
- KdsApp.jsx
- hardware-order.js
- package.json
- Ceylonry POS — React + WatermelonDB
- supportViewerState.js
- Migration plan: from Netlify and Appwrite to our own server (Peek Hosting VPS)
- AccountDetail.jsx
- kanban-board.test.js
- createLogger
- diagnostics-store.js
- barcodeScanner
- diagnostics.service.js
- appwrite-files.js
- setup.js
- payable-create-checkout.js
- payable-status.js
- payable-webhook.js
- pos-admin-rollup.test.js
- POS variants (verticals)
- landing-motion.js
- PosProvider.jsx
- reports.test.js
- config-merge.js
- build.py
- Architecture
- Ceylonry POS: New Feature Roll-out Notes
- Shopify online orders: setup guide (for people and agents)
- Features
- adminInsights.js
- Ceylonry POS: release notes, 2026-11-23
- dependencies
- appwriteCompat.js
- Features
- ogf-push.test.js
- Storage
- fetch-helper-installers.mjs
- SupportOverlay.jsx
- OGF POS-02 UAT in Postman
- Live support session: relay server and testing
- lib/support-session.js
- growth-partner-commissions.test.js
- scripts
- SystemOptionsPages.jsx
- subscription.js
- OnePay card payments (subscription billing)
- Role
- Ceylonry POS: Release Notes, 2026-11-18
- labelPrinter
- README.md
- cloud.service.js
- pos-address.test.js
- Deployment & operations
- shopify-webhook.js
- printer-logo.test.js
- POS administration portal
- node-appwrite
- appwrite-sdk.js
- AssignmentTree
- supportControl.js
- MenuImport.jsx
- adminAnalytics.js
- onboarding-terms-acceptance.test.js
- imageTools.js
- net.js
- print-helper.test.js
- useInstall.js
- Shopify orders into the POS: feasibility
- boot
- pos/purchasing.js
- useData
- KdsHealthPages.jsx
- normalizePlan
- AppwriteAuthProvider
- pos-prices.test.js
- adminInsightsParity.test.js
- vite.config.js
- devDependencies
- Project structure
- FakePc
- Development guide
- insightsRollup
- pos-reported-bugs.test.js
- app.mjs

## God Nodes (most connected - your core abstractions)
1. `useData()` - 231 edges
2. `usePos()` - 218 edges
3. `react` - 153 edges
4. `money()` - 108 edges
5. `useFeature()` - 103 edges
6. `vitest` - 96 edges
7. `__awaiter()` - 93 edges
8. `Modal()` - 76 edges
9. `nowIso()` - 76 edges
10. `AppwriteException` - 74 edges

## Surprising Connections (you probably didn't know these)
- `Where data lives (Appwrite project `6a947d6e0012c551dfde`, Singapore)` --references--> `storeFor()`  [INFERRED]
  README.md → netlify/lib/appwrite.js
- `Phase 4: Authentication (6 to 10 days)` --references--> `getUserFromEvent()`  [INFERRED]
  docs/migration/self-hosting-plan.md → netlify/lib/appwrite.js
- `Troubleshooting` --references--> `queryDocuments()`  [INFERRED]
  pos-react/docs/deployment.md → netlify/lib/appwrite.js
- `7. Troubleshooting` --references--> `cancelOrder()`  [INFERRED]
  docs/integrations/shopify-setup-guide.md → netlify/lib/shopify-admin.js
- `Delivered (slice 9): sent-item approval, Categories, catalogue edits on drafts` --references--> `applyCatalogDrafts()`  [INFERRED]
  docs/settings-build-plan.md → pos-react/src/services/pos/catalog.js

## Import Cycles
- None detected.

## Communities (289 total, 94 thin omitted)

### Community 0 - "ai-keys.js"
Cohesion: 0.09
Nodes (32): admin, { _encrypt: encrypt }, { getDocument, upsertDocument, clean }, handler(), oauth, page(), publicBase(), { shopKey } (+24 more)

### Community 1 - "pos/supplierBilling.js"
Cohesion: 0.16
Nodes (25): nextNumber(), balanceOf(), billableQty(), invoiceCheck(), invoicedQty(), invoiceError(), invoiceFieldErrors(), isPayable() (+17 more)

### Community 2 - "UsersPages.jsx"
Cohesion: 0.17
Nodes (23): ROLE_VIEWS, ROLES, accessFromKeys(), accessOf(), effectivePermissions(), jobError(), jobsOf(), PERMISSION_KEYS (+15 more)

### Community 3 - "helper/package.json"
Cohesion: 0.07
Nodes (28): build, afterSign, appId, directories, files, mac, nsis, win (+20 more)

### Community 4 - "Ceylo.jsx"
Cohesion: 0.09
Nodes (35): AskCeylo(), CeyloButton(), CeyloMascot(), CeyloPanel(), DOT, EYES, Item(), MOVES (+27 more)

### Community 5 - "appwrite.js"
Cohesion: 0.08
Nodes (71): 2.3 The seams that make this manageable, Phase 3: Data layer (5 to 8 days), crypto, deleteAuthUser(), deleteOperationalData(), deleteWorkspace(), feedbackId(), handler() (+63 more)

### Community 6 - "c"
Cohesion: 0.12
Nodes (26): ai(), a(), bi(), ci(), Dg(), ef(), Eh(), hb() (+18 more)

### Community 7 - "__awaiter"
Cohesion: 0.07
Nodes (6): Account, __awaiter(), adopt(), fulfilled(), rejected(), step()

### Community 8 - "lib/invoice-share.js"
Cohesion: 0.07
Nodes (67): {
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
}, publicBase(), response() (+59 more)

### Community 9 - "printing.js"
Cohesion: 0.13
Nodes (25): asStation(), isDirectKind(), ticketPlan(), routeKitchenLines(), kitchenPrinterHook(), docCtx(), downloadReceipt(), kdsNotice() (+17 more)

### Community 10 - "patchSettings"
Cohesion: 0.06
Nodes (47): PAYMENT_METHODS, SPLIT_PAYMENT_METHODS, letterAt(), withReceiptLetters(), buildDiscount(), CUSTOM, discountSetup(), hasPercent() (+39 more)

### Community 11 - "pos/staff.js"
Cohesion: 0.16
Nodes (22): isOwnerRole(), can(), activeTimeEntry(), findApprover(), auditDetails(), diffEntry(), audit(), saveLocation() (+14 more)

### Community 12 - "assets/catalog.js"
Cohesion: 0.15
Nodes (42): act(), analytics(), bind(), bindCategoryField(), bindMoneyInputs(), button(), categories(), categoryField() (+34 more)

### Community 13 - "defineTable.js"
Cohesion: 0.05
Nodes (41): camelToSnake(), columnName(), defineModel(), defineTable(), pascal(), RESERVED, appMeta, locationAudit (+33 more)

### Community 14 - "logger.js"
Cohesion: 0.12
Nodes (30): el(), capJson(), createRateLimiter(), createTapTracker(), cut(), describeTarget(), descriptorString(), FIELD_TAGS (+22 more)

### Community 15 - "admin-data.js"
Cohesion: 0.11
Nodes (38): { appwriteAdmin, ADMIN_EMAIL }, buildRevenueStats(), add(), buildStats(), countQuery(), createPartnerCommission(), crypto, ensureExpiredTrialPaymentRequests() (+30 more)

### Community 16 - "PosStore.js"
Cohesion: 0.13
Nodes (20): PosStore, 5. Data layer (WatermelonDB), decode(), encode(), attachLines(), categoryId(), hintSeq(), LEGACY_ARRAY_TABLES (+12 more)

### Community 18 - "Timesheets.jsx"
Cohesion: 0.18
Nodes (19): Timesheets, AUDIT_ACTION, dayOf(), entryError(), entryLocked(), fromLocalInput(), LOCK_MONTHS, lockDate() (+11 more)

### Community 19 - "ceylonry-site-runtime.js"
Cohesion: 0.04
Nodes (71): $a(), Ab(), Bd(), bh(), bj(), ch(), Ck(), cn() (+63 more)

### Community 20 - "labelPrinter.js"
Cohesion: 0.13
Nodes (28): CODE128, code128Units(), code128Values(), drawCode128(), alignmentAdjust(), barcodeLabelCopy(), crc32(), crcTable (+20 more)

### Community 21 - "b"
Cohesion: 0.08
Nodes (58): ac(), an(), e(), n(), c(), Bt(), dd(), dh() (+50 more)

### Community 22 - "store.mjs"
Cohesion: 0.11
Nodes (41): go(), refreshPos(), viewMessages(), addDays(), dateStr(), mergeRows(), monthOf(), readPos() (+33 more)

### Community 23 - "pos.mjs"
Cohesion: 0.30
Nodes (13): layoutDialog(), ownLayout(), effectiveLocation(), emptyPos, floorKey(), floorsKey(), floorsOf(), fromPos() (+5 more)

### Community 24 - "esc"
Cohesion: 0.13
Nodes (43): bindGuestFill(), bindTables(), bookingDialog(), cfg(), dateBar(), dialog(), dlg(), ensureGuest() (+35 more)

### Community 25 - "pos/onlineOrders.js"
Cohesion: 0.08
Nodes (62): ONLINE_CHANNELS, canAccept(), canDecline(), canFulfill(), canPack(), canTrack(), CARRIERS, cleanTracking() (+54 more)

### Community 26 - "pos-routing.test.js"
Cohesion: 0.06
Nodes (36): ask(), askHidden(), db, email, fail(), hash, { hashPassword, verifyPassword }, lines (+28 more)

### Community 27 - "SessionProvider.jsx"
Cohesion: 0.13
Nodes (25): env, databaseNameFor(), accessAllowed(), billingWarning(), isTestAccount(), PAID_STATUSES, posAccessProfile(), handOff() (+17 more)

### Community 28 - "LocalAuthProvider"
Cohesion: 0.23
Nodes (3): Changing or removing an administrator, LocalAuthProvider, passwordHash()

### Community 29 - "assets/platform.js"
Cohesion: 0.08
Nodes (10): amount(), balance(), initMobileDataTables(), invoiceCustomTemplateCss(), invoiceTemplateClass(), mobileizeDataTables(), nextAnnualDueDate(), nextBillingDueDate() (+2 more)

### Community 30 - "pos-admin-data.js"
Cohesion: 0.09
Nodes (40): ACCOUNT_STATUSES, accountStatus(), addBillingPeriod(), { appsUsed }, { appwriteAdmin }, billingPatchForStatus(), clampNum(), clean() (+32 more)

### Community 31 - "appwrite-compat.js"
Cohesion: 0.09
Nodes (16): auth(), CollectionRef(), currentUser(), DocRef(), emit(), firestore(), loadUser(), QueryRef() (+8 more)

### Community 32 - "pos-industry-tools.js"
Cohesion: 0.17
Nodes (27): activeMembership(), applyMembershipDiscount(), batchStatus(), canManage(), commissionSales(), installModals(), installView(), modal() (+19 more)

### Community 33 - "public/assets/platform.js"
Cohesion: 0.08
Nodes (10): amount(), balance(), initMobileDataTables(), invoiceCustomTemplateCss(), invoiceTemplateClass(), mobileizeDataTables(), nextAnnualDueDate(), nextBillingDueDate() (+2 more)

### Community 34 - "pos/catalog.js"
Cohesion: 0.10
Nodes (39): categoryKey(), productCategories(), stalePresetCategory(), visibleProductCategories(), carryCategoryRename(), categorySettingsById(), cleanCategorySetting(), DEFAULT_GRACE (+31 more)

### Community 35 - "database.js"
Cohesion: 0.09
Nodes (21): log, migrations, tableColumns(), TYPE, CashShift, Customer, InventoryItem, Location (+13 more)

### Community 36 - "onepay.test.js"
Cohesion: 0.13
Nodes (18): handler(), lib, log, onepay, reply(), subscriptionOf(), api(), crypto (+10 more)

### Community 37 - "vitest"
Cohesion: 0.10
Nodes (25): makeCtx(), bind(), bindServices(), cash(), size, tea, addProduct(), createHarness() (+17 more)

### Community 38 - "invoiceEscape"
Cohesion: 0.17
Nodes (26): clampNumber(), clsLegacyInvoiceRendererRemoved(), documentEmailHtml(), emailJsBankDetailsHtml(), humanDate(), invoiceBankEmailHtml(), invoiceBankRows(), invoiceBreaks() (+18 more)

### Community 39 - "reportBuilders.js"
Cohesion: 0.08
Nodes (37): payCost(), activeSales(), AUDIT, BUILDERS, byLocation(), C, day(), GIFT (+29 more)

### Community 40 - "pos-admin-accounts.test.js"
Cohesion: 0.07
Nodes (27): handler(), assert, auth, call(), col(), docs, form, fs (+19 more)

### Community 41 - "invoiceEscape"
Cohesion: 0.17
Nodes (26): clampNumber(), clsLegacyInvoiceRendererRemoved(), documentEmailHtml(), emailJsBankDetailsHtml(), humanDate(), invoiceBankEmailHtml(), invoiceBankRows(), invoiceBreaks() (+18 more)

### Community 42 - "BarcodeModal.jsx"
Cohesion: 0.11
Nodes (32): ConnectButton(), HardwarePanel(), LabelAlignWizard(), SIDES, LabelStockPicker(), equalSplit(), splitByItems(), productSizeGroup() (+24 more)

### Community 43 - "ref_node_fs"
Cohesion: 0.04
Nodes (52): walk(), page, assert, fs, { pagePath }, path, read(), root (+44 more)

### Community 44 - "AdminApp.jsx"
Cohesion: 0.10
Nodes (24): Admin portal, AdminApp(), log, AdminFeedbackBar(), AdminLogin(), restoreAdmin(), signInAdmin(), signOutAdmin() (+16 more)

### Community 45 - "d"
Cohesion: 0.09
Nodes (44): ae(), at(), bc(), be(), C(), dt(), Ee(), Fe() (+36 more)

### Community 46 - "money"
Cohesion: 0.08
Nodes (59): CartLines(), CategoryRail(), CheckoutFields(), CustomerSection(), DiscountSection(), PaymentSection(), ReceiptOptions(), ReferenceSection() (+51 more)

### Community 47 - "security-endpoints.test.js"
Cohesion: 0.13
Nodes (13): adminSigninSource, appwriteCompatSource, assert, ceylonryAdminSource, docsSource, fs, { pagePath }, path (+5 more)

### Community 48 - "purchasingReports.js"
Cohesion: 0.12
Nodes (16): EmailJS order e-mail template, Error: "Template: One or more dynamic variables are corrupted", Set it up, Variables the POS sends (all ready-to-show text, money already formatted), Order e-mail, C, dayCount(), daysOverdue() (+8 more)

### Community 49 - "qrBrand.js"
Cohesion: 0.31
Nodes (6): BRAND_WORD, brandedQr(), framePoint(), load(), qrLayout(), qrcode

### Community 50 - "react"
Cohesion: 0.09
Nodes (62): FieldError(), focusFirstInvalid(), Kpi(), Modal(), ModalBody(), NumberInput(), STOCK_UNITS, groupedValue() (+54 more)

### Community 51 - "render"
Cohesion: 0.12
Nodes (23): chatMessageTime(), chatWhen(), cleanString(), clearAccountLocalBackups(), customer(), dangerActionName(), dangerConfirmPhrase(), dangerReasonOptions() (+15 more)

### Community 52 - "settings.js"
Cohesion: 0.07
Nodes (71): SUPPORT_CODE_TTL_MS, ARRAY_FIELDS, assignGroupEdits(), catalogDraftChanges(), categoryEditError(), cleanCategoryEdit(), cleanGroupEdit(), draftList() (+63 more)

### Community 53 - "ref_node_assert"
Cohesion: 0.05
Nodes (34): assert, keys, lib, rows, test, assert, keys, test (+26 more)

### Community 55 - "AppwriteException"
Cohesion: 0.11
Nodes (4): AppwriteException, Databases, Functions, Teams

### Community 56 - "salesSplit.test.js"
Cohesion: 0.16
Nodes (11): createDatabase(), combine(), digest(), djb2(), groupByMonth(), hashRows(), salesMonth(), SplitRef (+3 more)

### Community 57 - "render"
Cohesion: 0.12
Nodes (23): chatMessageTime(), chatWhen(), cleanString(), clearAccountLocalBackups(), customer(), dangerActionName(), dangerConfirmPhrase(), dangerReasonOptions() (+15 more)

### Community 58 - "MenuAdminPages.jsx"
Cohesion: 0.08
Nodes (47): LocationChecks(), draftNewItems(), filterItems(), UNCATEGORIZED, workingCategories(), workingSubcategories(), brief(), DEFAULT_PREFIXES (+39 more)

### Community 59 - "mountBillingWidget"
Cohesion: 0.13
Nodes (19): bankDetailsHtml(), billingCycleFor(), billingCyclePickerHtml(), billingDueDate(), bindBillingCyclePicker(), select(), dateMs(), formatAmount() (+11 more)

### Community 60 - "domain/inventory.js"
Cohesion: 0.25
Nodes (17): ADJUST_RULES, availableProductStock(), cartQtyForProduct(), firstShortIngredient(), hasSizedStock(), isService(), lineSize(), productStockItem() (+9 more)

### Community 62 - "documents.js"
Cohesion: 0.22
Nodes (19): DEFAULT_BUSINESS_NAME, discountLabel(), esc(), receiptName(), receiptDate(), eodReceiptHtml(), kotBody(), kotEscPos() (+11 more)

### Community 63 - "pos/sales.js"
Cohesion: 0.08
Nodes (56): Delivered (slice 6): Taxes, addConfiguredLine(), addonError(), addonsExtra(), cartTotals(), changeQty(), chargeableSubtotal(), discountAmount() (+48 more)

### Community 64 - "logic.mjs"
Cohesion: 0.10
Nodes (36): esc(), mountEditor(), patch(), render(), pct(), rid(), ACTIVE, buildReport() (+28 more)

### Community 65 - "pos-react/package.json"
Cohesion: 0.15
Nodes (12): description, engines, node, appwrite, name, private, type, version (+4 more)

### Community 66 - "boot"
Cohesion: 0.13
Nodes (21): afterFirstPaint(), boot(), currentUserPayload(), dismissTrialPrompt(), initDelegatedMobileDrawer(), initExclusiveInvoiceMoreMenus(), initMobileApplicationDrawer(), initMobileInvoiceWizard() (+13 more)

### Community 67 - "localAdmin.js"
Cohesion: 0.14
Nodes (15): emailInvoice(), buildInvoiceLines(), r2(), fmt(), InvoicesTab(), DEV_ADMIN, getStore(), invoices() (+7 more)

### Community 68 - "getAuthUser"
Cohesion: 0.19
Nodes (18): chatThreadId(), closeMyTicket(), ensureChatThread(), fieldTimestamp(), getAuthUser(), getFirestore(), injectSupportCardStyle(), mountSupportWidget() (+10 more)

### Community 69 - "adminApi.js"
Cohesion: 0.21
Nodes (10): log, sendAdminRequest(), adminFeedback, listeners, READ_ACTIONS, state, subscribe(), successText() (+2 more)

### Community 70 - "usePos"
Cohesion: 0.05
Nodes (81): Gate(), Loading(), PublicMenuSync(), Ready(), Root(), SupportBridge(), AssistMissing(), AutomobileShell() (+73 more)

### Community 71 - "submit-subscription-receipt.js"
Cohesion: 0.24
Nodes (13): { appwriteAdmin, getUserFromEvent, getDocument }, clean(), crypto, decodedFile(), esc(), handler(), json(), log (+5 more)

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
Cohesion: 0.27
Nodes (16): { ADMIN_DATABASE_ID }, bad(), checkSdp(), { Databases }, db(), docId(), expired(), get() (+8 more)

### Community 77 - "mountBillingWidget"
Cohesion: 0.13
Nodes (19): bankDetailsHtml(), billingCycleFor(), billingCyclePickerHtml(), billingDueDate(), bindBillingCyclePicker(), select(), dateMs(), formatAmount() (+11 more)

### Community 78 - "SalesPushPage.jsx"
Cohesion: 0.22
Nodes (13): blankForm(), formFrom(), formProblems(), https(), INTERVALS, newRegister(), PAYMENT_ROWS, registerProblem() (+5 more)

### Community 79 - "supportProtocol.test.js"
Cohesion: 0.17
Nodes (17): droppable(), keepTrying(), MOVEMENT, RECONNECT_MS, reconnectDelay(), clamp(), cleanAnnotation(), cleanCommand() (+9 more)

### Community 80 - "Detailing.jsx"
Cohesion: 0.10
Nodes (40): detailingReport(), jobPaid(), jobTechs(), jobTotal(), buildInvoicePdf(), downloadInvoicePdf(), fileName(), invoiceEmailSale() (+32 more)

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

### Community 88 - "payroll.test.js"
Cohesion: 0.23
Nodes (15): bucketHours(), entryHours(), key(), payrollDays(), payrollHours(), payrollWeekStart(), SEVENTH_DAY_TIER_HOURS, split() (+7 more)

### Community 89 - "appwriteAdmin"
Cohesion: 0.06
Nodes (42): { appwriteAdmin }, { guard, siteOrigin, siteUrl }, handler(), reply(), responseHeaders, { appwriteAdmin }, clean(), esc() (+34 more)

### Community 90 - "serviceWorker.test.js"
Cohesion: 0.15
Nodes (10): isHashed(), isPosPage(), SHELL, strategyFor(), code, handlers, pick(), req() (+2 more)

### Community 91 - "assist.js"
Cohesion: 0.10
Nodes (40): AssistBar(), log, EMPTY_SNAPSHOT(), applyConfig(), BLOCKED_SETTINGS, countConfig(), DEFAULTS, DELETE_TYPES (+32 more)

### Community 92 - "appwrite-compat-session.test.js"
Cohesion: 0.12
Nodes (7): Account, assert, Client, fs, path, test, vm

### Community 94 - "account-purge.test.js"
Cohesion: 0.26
Nodes (10): businessLabel(), confirmWord(), createPurger(), inventory(), purge(), imageIdsOf(), kindOf(), assert (+2 more)

### Community 95 - "ready.js"
Cohesion: 0.22
Nodes (3): { getUserFromEvent, databases, DATABASE_ID, COLLECTION_ID, POS_DATABASE_ID, POS_COLLECTION_ID, GM_DATABASE_ID, GM_COLLECTION_ID }, handler(), response()

### Community 96 - "buildReport"
Cohesion: 0.24
Nodes (8): buildReport(), LOYALTY(), unavailable(), ctx(), goodsReceipts, po(), purchaseOrders, run()

### Community 97 - "nowIso"
Cohesion: 0.08
Nodes (63): T, TABLE_BY_NAME, parseStockCountRows(), isEmail(), nowIso(), phoneKey(), whatsappPhone(), adjustmentChange() (+55 more)

### Community 98 - "scanner.js"
Cohesion: 0.17
Nodes (13): sizeSlug(), findScannedItem(), findScannedProduct(), HID_MAP, HID_SHIFT, log, scannerCodeVariants(), claimOutput() (+5 more)

### Community 99 - "guard"
Cohesion: 0.06
Nodes (59): { getUserFromEvent, getDocument, clean }, { guard, reply }, handler(), keys, log, Anthropic, contextText(), { getUserFromEvent, getDocument, clean } (+51 more)

### Community 100 - "Root test-suite audit (169 failing tests)"
Cohesion: 0.17
Nodes (11): A1. Auto-verified with tolerant matching: 140, A2. Reviewed by hand, formatting only: 12, A. Formatting-only: 152, B. Stale tests: 13, C. Real gaps to verify: 4, Method, Recommendations, Resolution (2026-10-02) (+3 more)

### Community 101 - "Settings section: build status and plan"
Cohesion: 0.14
Nodes (13): Delivered (slice 10): new items, stations and groups on items, subcategories, Require order type, Delivered (slice 11): moves, business type, admin portal, Delivered (slice 3): Users, Jobs and permission keys, Delivered (slice 4): Device Manager > Printers, Delivered (slice 5): Menu Admin foundation, Sales Categories, Availability, Delivered (slice 7): Items (per-item overrides), Delivered (slice 8): Modifiers (limits and global modifiers), Delivered (slice 9): sent-item approval, Categories, catalogue edits on drafts (+5 more)

### Community 102 - "User guide"
Cohesion: 0.08
Nodes (24): Account admin portal (/admin), Barcode label window, Checkout, Customers & loyalty, Inventory & stock, Items ready to serve (restaurant with Kitchen Displays), Label printer on Windows, Menu Admin (Settings) (+16 more)

### Community 103 - "pos-admin-support-role.test.js"
Cohesion: 0.18
Nodes (11): assert, auth, call(), data, diagnostics, lib, record, storePath (+3 more)

### Community 104 - "DevicePages.jsx"
Cohesion: 0.11
Nodes (44): cleanSeries(), connection(), connectionLabel(), copyPrinters(), device(), DEVICE_KINDS, deviceNameError(), devicesOf() (+36 more)

### Community 105 - "pos-admin-login.js"
Cohesion: 0.16
Nodes (14): { createLogger }, { guard, reply }, handler(), { isAdminEmail, verifyPassword, verifyAgainstDummy, signToken }, log, store, verifyAgainstDummy(), verifyPassword() (+6 more)

### Community 106 - "ni"
Cohesion: 0.13
Nodes (21): Bf(), e(), k(), eb(), ff(), gd(), hc(), kb() (+13 more)

### Community 107 - "Administrator guide"
Cohesion: 0.14
Nodes (14): Account list, Administrator guide, Enable / disable an account (non-payment), Features and locations, Import items and the client's POS, Invoices, Known gaps, New POS account (+6 more)

### Community 108 - "panels.jsx"
Cohesion: 0.08
Nodes (56): CeyloAiKeyPanel(), PROVIDERS, how(), KitchenStations(), AppearancePanel(), BillingPanel(), BusinessProfilePanel(), DisplayPanel() (+48 more)

### Community 109 - "kanban-board.js"
Cohesion: 0.18
Nodes (20): database(), { Databases, Query, ID }, deps, existingCard(), fail(), featureIssues(), { guard, reply }, handler() (+12 more)

### Community 110 - "kds-pair.test.js"
Cohesion: 0.22
Nodes (5): assert, FakeDatabases, rows, store, test

### Community 112 - "pos-handoff.test.js"
Cohesion: 0.20
Nodes (10): { guard, reply }, handler(), lib, log, assert, call(), { handler }, issued (+2 more)

### Community 113 - "5. Phases"
Cohesion: 0.15
Nodes (13): 5. Phases, 5a. Files, 5b. E-mail (replaces EmailJS), Phase 0: Confirm before buying (1 to 2 days), Phase 10: Cutover (1 to 2 days of work, plus preparation), Phase 11: Decommission and clean-up (2 days), Phase 1: Server and tooling (2 to 3 days), Phase 2: Repository structure and backend modules (8 to 12 days) (+5 more)

### Community 114 - "posRoute.js"
Cohesion: 0.27
Nodes (9): addressForType(), addressOfPage(), POS_BASE_HOST, POS_URLS, posRedirect(), servesPosAtRoot(), AUTO, MAIN (+1 more)

### Community 115 - "Tables.jsx"
Cohesion: 0.07
Nodes (66): NO_OVERRIDE, isAppwrite(), FEATURE_PRESET_MAP, FEATURE_PRESETS, GM, KITCHEN, ONLINE, presetFlags() (+58 more)

### Community 116 - "security.js"
Cohesion: 0.05
Nodes (60): ADMIN_PASSWORD_SHA256, correctAdminCredential(), crypto, handler(), isTransient(), log, { originAllowed, rateLimited, clientIp }, response() (+52 more)

### Community 117 - "supportLive.js"
Cohesion: 0.15
Nodes (28): LiveSupportPanel(), spaced(), useCountdown(), spaced(), SupportBanner(), linkLabel(), annotationSubs, answerRequest() (+20 more)

### Community 118 - "admin-auth.js"
Cohesion: 0.08
Nodes (41): verifyAdmin(), { getAdmin, audit }, { guard, reply }, { isAdminEmail, verifyToken, canUsePortal }, log, store, verifyAdmin(), { getAdmin, audit } (+33 more)

### Community 119 - "Ce"
Cohesion: 0.20
Nodes (15): Ce(), ed(), fc(), gh(), Ij(), Lb(), mj(), oh() (+7 more)

### Community 120 - "Settings Section Build Spec: what is still pending"
Cohesion: 0.18
Nodes (10): 1. Navigation and structure (spec 1, 2.2), 2. System Options (spec 5), 3. Users (spec 6), 4. Menu Admin (spec 7), 5. Permissions (spec 8), 6. Device Manager (spec 9), 7. Cross-cutting (spec 4, 10, 11, 12), 8. Open questions from the spec (section 13) (+2 more)

### Community 122 - "Ceylonry — CashFlow, POS, Kitchen Display and Guest Manager"
Cohesion: 0.11
Nodes (19): 10. Troubleshooting, 11. Documentation index, 12. Contact, 1. The products, 2. Product videos, 3. Repository structure, 4.1 POS, offline — no backend, no secrets (easiest), 4.2 Full stack — real sign-in, cloud sync, GM, pairing (+11 more)

### Community 123 - "ReportPage.jsx"
Cohesion: 0.25
Nodes (16): localDateValue(), formatCard(), formatCell(), reportCsv(), reportDocument(), sortRows(), tableRows(), totalsLine() (+8 more)

### Community 124 - "shopify-admin.js"
Cohesion: 0.35
Nodes (15): acceptOrder(), amount(), cancelOrder(), checkErrors(), fail(), fulfillOrder(), gid(), graphql() (+7 more)

### Community 125 - "Restaurant (OGF) and the OGF sales push"
Cohesion: 0.20
Nodes (9): Limits, OGF's answers (December 2026) and what the POS does, OGF's Postman guide (what it adds), Restaurant (OGF) and the OGF sales push, Setting a business up, UAT address and BREWLAB's details (from OGF), What is sent, What the real UAT server answered (BREWLAB, 9 Dec 2026) (+1 more)

### Community 126 - "Ceylonry Print Helper"
Cohesion: 0.40
Nodes (4): Ceylonry Print Helper, How the POS uses it, Run and build, Safety

### Community 127 - "B"
Cohesion: 0.22
Nodes (11): B(), fn(), Lt(), M(), N(), oa(), Ot(), pn() (+3 more)

### Community 128 - "lib/ogf-push.js"
Cohesion: 0.06
Nodes (64): handler(), lib, log, push, batchCode(), cleanConfig(), collect(), configProblems() (+56 more)

### Community 129 - "diagnosticsShared.js"
Cohesion: 0.13
Nodes (25): adminSignals(), discardLog(), keyFor(), loadLog(), log, memory, openCache(), requestLog() (+17 more)

### Community 130 - "DataProvider.jsx"
Cohesion: 0.10
Nodes (31): today(), batchStatus(), commissionRows(), customerName(), userName(), saleItemCount(), day(), DELETED_ACTION (+23 more)

### Community 131 - "KdsApp.jsx"
Cohesion: 0.14
Nodes (34): kdsTicketsOf(), orderProgress(), readyAlert(), readyToCollect(), ageLabel(), ageMinutes(), BACK, KDS_COLUMNS (+26 more)

### Community 132 - "hardware-order.js"
Cohesion: 0.25
Nodes (10): clean(), escapeHtml(), { guard, siteOrigin, siteUrl }, handler(), HEADERS, log, money(), nodemailer (+2 more)

### Community 134 - "package.json"
Cohesion: 0.09
Nodes (21): dependencies, @anthropic-ai/sdk, appwrite, node-appwrite, node-fetch-native-with-agent, nodemailer, stripe, description (+13 more)

### Community 135 - "Ceylonry POS — React + WatermelonDB"
Cohesion: 0.14
Nodes (14): 1. Quick start, 2. Project structure, 3. Environment variables, 4. External files and integration points (not reproduced here), 6. Services (abstractions), 7. Administration portal (separate login), 8. Parity checklist, 9. Testing (+6 more)

### Community 136 - "supportViewerState.js"
Cohesion: 0.11
Nodes (30): DESTINATIONS, newId(), Stage(), SupportViewer(), TEXT_TYPES, TOOLS, buffer, call() (+22 more)

### Community 137 - "Migration plan: from Netlify and Appwrite to our own server (Peek Hosting VPS)"
Cohesion: 0.11
Nodes (17): 10. Rough timeline, 11. Open questions, 1. Goal and decisions already made, 2.1 What Netlify does for us, 2.2 What Appwrite does for us, 2. What exists today (inventory), 3.1 Frontend and backend, kept separate, 3.2 Why PostgreSQL and not MongoDB (+9 more)

### Community 138 - "AccountDetail.jsx"
Cohesion: 0.16
Nodes (21): AccessTab(), AccountDetail(), TABS, adminApi(), businessTypeLabel(), BusinessTypeTab(), COUNT_LABELS, DeleteAccountTab() (+13 more)

### Community 139 - "kanban-board.test.js"
Cohesion: 0.20
Nodes (7): assert, auth, db, kanban, record, tables, test

### Community 140 - "createLogger"
Cohesion: 0.11
Nodes (31): base64(), HELPER_DOWNLOADS, HELPER_URL, helperRunning(), log, seen, sendViaHelper(), hex() (+23 more)

### Community 141 - "diagnostics-store.js"
Cohesion: 0.25
Nodes (17): serverClient(), { ADMIN_DATABASE_ID }, badRequest(), checkSdp(), { Databases }, db(), docId(), expired() (+9 more)

### Community 143 - "diagnostics.service.js"
Cohesion: 0.13
Nodes (21): buildLogText(), checkIn(), cloudSignals(), handled, localPosSignals, log, POLL_MS, _resetForTests() (+13 more)

### Community 144 - "appwrite-files.js"
Cohesion: 0.20
Nodes (14): bodyOf(), deps, ensureBucket(), handle(), handler(), { InputFile }, KINDS, lib (+6 more)

### Community 154 - "pos-admin-rollup.test.js"
Cohesion: 0.22
Nodes (9): assert, end, fs, iso(), sale(), salesRollup, source, start (+1 more)

### Community 155 - "POS variants (verticals)"
Cohesion: 0.40
Nodes (4): Add a new business type, Add a new module (for example vehicles and job cards for Automotive), POS variants (verticals), Rules

### Community 158 - "PosProvider.jsx"
Cohesion: 0.08
Nodes (39): OrderTypesCard(), PrintWhenCard(), CAPABILITIES, hasCapability(), typesWith(), ADJUST_REASONS, DEFAULT_RECEIPT_FOOTER, ORDER_CHANNELS (+31 more)

### Community 159 - "reports.test.js"
Cohesion: 0.24
Nodes (13): firstSub(), groupOf(), kitchenReportsOn(), MANAGER_ONLY, PAYROLL_ROLES, REPORT_GROUPS, visibleGroups(), useReportGroups() (+5 more)

### Community 160 - "config-merge.js"
Cohesion: 0.23
Nodes (11): applyConfig(), cleanConfig(), DELETE_TYPES, idOf(), plain(), ROW_TYPES, summarize(), text() (+3 more)

### Community 165 - "Architecture"
Cohesion: 0.18
Nodes (11): Architecture, Cloud sync, Data model, Feature flags, Layers, Order e-mail, Responsive layout, Sessions and gates (+3 more)

### Community 166 - "Ceylonry POS: New Feature Roll-out Notes"
Cohesion: 0.22
Nodes (8): 1. Item stock counts and ingredients, 2. Branch-specific menus, 3. Demo and Test accounts no longer ask for payment, 4. Trial length and plan prices are consistent, 5. Modifier groups: assign to items by tree, 6. Fixes, Ceylonry POS: New Feature Roll-out Notes, Notes

### Community 168 - "Shopify online orders: setup guide (for people and agents)"
Cohesion: 0.17
Nodes (10): 1. What exists, 2. One-time platform setup (Netlify), 3. Create the Shopify app (once per app), 4. Connect a merchant's store (in the POS), 5. Using it, 6. Test checklist, 7. Troubleshooting, 8. Known limits and open items (+2 more)

### Community 171 - "Features"
Cohesion: 0.22
Nodes (8): Ceylonry POS: Release Notes, 2026-11-17, Features, Fixes, New landing page, Other, Plan finder: devices per location, QR menu (digital menu for restaurants and cafés), Visual refresh

### Community 172 - "adminInsights.js"
Cohesion: 0.10
Nodes (51): BarChart(), HourlyPanel(), Kpi(), lkr(), METRICS, one(), RankedBars(), AnalyticsTab() (+43 more)

### Community 173 - "Ceylonry POS: release notes, 2026-11-23"
Cohesion: 0.29
Nodes (6): 1. Live support session (#179), 2. Support-only admin accounts, Ceylonry POS: release notes, 2026-11-23, Features, Fixes, Other

### Community 174 - "dependencies"
Cohesion: 0.20
Nodes (10): dependencies, appwrite, jspdf, jspdf-autotable, @nozbe/watermelondb, qrcode, react, react-dom (+2 more)

### Community 175 - "appwriteCompat.js"
Cohesion: 0.08
Nodes (18): KdsGate(), forgetUser(), getAppwriteCompat(), installGlobalClsBackend(), log, rememberedUser(), rememberUser(), friendlyAuthError() (+10 more)

### Community 176 - "Features"
Cohesion: 0.17
Nodes (11): 1. Online orders from Shopify, 2. Shopify customers in the CRM, 3. Online Orders report, 4. Items with short ingredients are blocked when selected, 5. Manager override for low stock, 6. Ceylo AI: pick the model from a list, with a key guide, 7. QR menu: admin switch, Ceylonry POS: Release Notes, 2026-11-19 (+3 more)

### Community 177 - "ogf-push.test.js"
Cohesion: 0.20
Nodes (11): assert, CLIENT, config(), deps(), http, mall, push, run() (+3 more)

### Community 181 - "fetch-helper-installers.mjs"
Cohesion: 0.40
Nodes (4): fetchOne(), FILES, main(), RELEASE

### Community 183 - "SupportOverlay.jsx"
Cohesion: 0.38
Nodes (8): applyAnnotation(), arrow(), draw(), FADE_AFTER, FADE_FOR, pruneScene(), SupportOverlay(), onAnnotation()

### Community 184 - "OGF POS-02 UAT in Postman"
Cohesion: 0.33
Nodes (5): OGF POS-02 UAT in Postman, Points the Postman guide shows (to confirm with OGF), Rebuild, Run it, What each request is

### Community 185 - "Live support session: relay server and testing"
Cohesion: 0.18
Nodes (10): 1. Install coturn on the server, 2. Tell the functions about it, 3. Check it works, How the connection works, Live support session: relay server and testing, Reconnecting, Relay server (coturn), Slow networks (+2 more)

### Community 186 - "lib/support-session.js"
Cohesion: 0.12
Nodes (9): agentView(), crypto, iceServers(), join(), newSession(), newSessionId(), offerKey(), text() (+1 more)

### Community 189 - "growth-partner-commissions.test.js"
Cohesion: 0.20
Nodes (9): admin, assert, endpoint, fs, onboardingApi, { pagePath }, path, root (+1 more)

### Community 190 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, lint:syntax, preview, test

### Community 191 - "SystemOptionsPages.jsx"
Cohesion: 0.12
Nodes (57): Delivered (slice 1), Delivered (slice 2): Payroll, 3rd Party Payments, Zones, AuditTrailDrawer(), DetailDrawer(), EmptyState(), SortableList(), StatusBadge(), PublishBar() (+49 more)

### Community 192 - "subscription.js"
Cohesion: 0.13
Nodes (25): FeatureChecklist(), offLabels(), blankFounders(), FoundersEditor(), limitText(), StandardPlans(), SubscriptionManagement(), limit() (+17 more)

### Community 193 - "OnePay card payments (subscription billing)"
Cohesion: 0.50
Nodes (3): How it behaves, One-time setup, OnePay card payments (subscription billing)

### Community 195 - "Ceylonry POS: Release Notes, 2026-11-18"
Cohesion: 0.33
Nodes (5): Ceylonry POS: Release Notes, 2026-11-18, Features, Fixes, Ingredient check when an item is selected, Other

### Community 197 - "labelPrinter"
Cohesion: 0.24
Nodes (3): labelPrinter, showLabelPreview(), tsplBytesToDataUrl()

### Community 198 - "README.md"
Cohesion: 0.09
Nodes (14): IMPORTANT: This is NOT a rebuild of the POS system., Not the objective, Primary objective, Visual direction, How they were recorded, Product walkthroughs, Direct Email, Netlify Forms Notification (+6 more)

### Community 199 - "cloud.service.js"
Cohesion: 0.10
Nodes (31): DEFAULT_OWNER_PIN, exactly(), profileHasPosAccess(), ALWAYS_LIVE_KEY, alwaysLive(), clone(), CloudSyncService, log (+23 more)

### Community 200 - "pos-address.test.js"
Cohesion: 0.18
Nodes (7): assert, fs, path, redirects, root, test, toml

### Community 202 - "Deployment & operations"
Cohesion: 0.29
Nodes (7): Backups and data, Build, Caching, Deployment & operations, Environment variables, Releasing, Troubleshooting

### Community 203 - "shopify-webhook.js"
Cohesion: 0.06
Nodes (50): base(), esc(), { getDocument, clean }, handler(), oauth, page(), { shopKey }, admin (+42 more)

### Community 204 - "printer-logo.test.js"
Cohesion: 0.16
Nodes (8): main(), readPng(), storeLogoCommand(), assert, path, { pathToFileURL }, test, zlib

### Community 205 - "POS administration portal"
Cohesion: 0.33
Nodes (5): Admin screens, Diagnostics, How it is separated from clients, One-time setup, POS administration portal

### Community 206 - "node-appwrite"
Cohesion: 0.25
Nodes (4): realDeps(), node-appwrite, db, db

### Community 208 - "appwrite-sdk.js"
Cohesion: 0.12
Nodes (7): __classPrivateFieldGet(), Graphql, ID, Messaging, Permission, Query, Service

### Community 209 - "AssignmentTree"
Cohesion: 0.39
Nodes (5): AssignmentTree(), byTerm(), GroupBox(), groups, html()

### Community 210 - "supportControl.js"
Cohesion: 0.43
Nodes (7): denyReason(), NEVER_TYPES, place(), runAction(), scrollable(), sensitiveName(), setValue()

### Community 211 - "MenuImport.jsx"
Cohesion: 0.15
Nodes (22): log, MenuImport(), NUMBERS, log, MenuTab(), catalogueNumber(), cell(), firstColumn() (+14 more)

### Community 213 - "adminAnalytics.js"
Cohesion: 0.29
Nodes (14): dailySeries(), day(), fmt, group(), hourlyActivity(), hourlyRollup(), iso(), overall() (+6 more)

### Community 218 - "onboarding-terms-acceptance.test.js"
Cohesion: 0.22
Nodes (8): assert, fs, onboarding, { pagePath }, path, root, test, welcome

### Community 221 - "imageTools.js"
Cohesion: 0.21
Nodes (16): isDataImage(), storeImage(), moveImagesToCloud(), publishMenu(), uploadBusinessLogo(), uploadSocialQr(), binarize(), cleanReceiptQrImage() (+8 more)

### Community 226 - "net.js"
Cohesion: 0.30
Nodes (12): CHANNEL, hex(), LAN_RTC, newCode(), newPairId(), pairApi(), hostKds(), offer() (+4 more)

### Community 230 - "print-helper.test.js"
Cohesion: 0.08
Nodes (19): { app, Menu, Tray, nativeImage }, fs, path, { PORT, createHelper }, { execFileSync }, path, allowedOrigin(), createHelper() (+11 more)

### Community 240 - "useInstall.js"
Cohesion: 0.39
Nodes (7): isAppleTouch, isInstalled(), listeners, notify(), snapshot(), subscribe(), useInstall()

### Community 246 - "Shopify orders into the POS: feasibility"
Cohesion: 0.17
Nodes (13): Connecting a store: two options, How it would work, Mapping Shopify to the POS, Questions for you, Risks and open decisions, Shopify facts that shape the design, Shopify orders into the POS: feasibility, Status: phase 1 (receive) built (+5 more)

### Community 251 - "boot"
Cohesion: 0.13
Nodes (21): afterFirstPaint(), boot(), currentUserPayload(), dismissTrialPrompt(), initDelegatedMobileDrawer(), initExclusiveInvoiceMoreMenus(), initMobileApplicationDrawer(), initMobileInvoiceWizard() (+13 more)

### Community 258 - "pos/purchasing.js"
Cohesion: 0.14
Nodes (30): activeTaxes(), canReceive(), firstError(), n(), nextGrnNumber(), nextPoNumber(), pct(), PO_FLOW (+22 more)

### Community 267 - "useData"
Cohesion: 0.06
Nodes (72): Ctx, SystemOptionsProvider(), birthdayInfo(), closedShiftsInRange(), crmRows(), customerInsights(), customerReport(), customerSegment() (+64 more)

### Community 284 - "KdsHealthPages.jsx"
Cohesion: 0.20
Nodes (19): formatBytes(), healthIssues(), rateLatency(), cleanKds(), KDS_DEFAULTS, kdsError(), kdsSettingsOf(), whole() (+11 more)

### Community 285 - "normalizePlan"
Cohesion: 0.29
Nodes (10): bestPlan(), customPaymentLink(), enforceRememberedPlanRoute(), isHttpUrl(), normalizePlan(), paymentLinkFor(), planPaymentLink(), planRank() (+2 more)

### Community 289 - "pos-prices.test.js"
Cohesion: 0.25
Nodes (6): PLANS, POS_PLANS, assert, fs, path, test

### Community 290 - "adminInsightsParity.test.js"
Cohesion: 0.29
Nodes (7): ago(), end, payload, sale(), server, src, start

### Community 291 - "vite.config.js"
Cohesion: 0.47
Nodes (5): adminRoute(), configurePreviewServer(), configureServer(), vite, @vitejs/plugin-react

### Community 292 - "devDependencies"
Cohesion: 0.29
Nodes (7): devDependencies, @babel/plugin-proposal-decorators, @babel/plugin-transform-class-properties, fake-indexeddb, vite, @vitejs/plugin-react, vitest

### Community 293 - "Project structure"
Cohesion: 0.29
Nodes (6): Applications, Backend, Project structure, Public pages (repo root and `cashflow/`), Shared, Tooling and docs (not served)

### Community 296 - "Development guide"
Cohesion: 0.33
Nodes (5): Conventions, Debugging, Development guide, Recipes, Setup

### Community 320 - "pos-reported-bugs.test.js"
Cohesion: 0.10
Nodes (14): assert, config, fs, mailer, path, platform, root, test (+6 more)

### Community 322 - "app.mjs"
Cohesion: 0.10
Nodes (41): ACTIONS, billsOf(), business(), cancelDialog(), canSend(), detailDialog(), guestDialog(), guestOf() (+33 more)

## Knowledge Gaps
- **1229 isolated node(s):** `Permission`, `crypto`, `{
  headers,
  getUserFromEvent,
  getDocument,
  upsertDocument,
  queryDocuments,
  deleteDocument,
  users,
  clean,
  ADMIN_EMAIL
}`, `log`, `OPERATIONAL_COLLECTIONS` (+1224 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1664 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **94 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `ai-keys.js`, `pos/supplierBilling.js`, `UsersPages.jsx`, `DataProvider.jsx`, `KdsApp.jsx`, `patchSettings`, `useData`, `pos/staff.js`, `barcodeScanner`, `diagnostics.service.js`, `logger.js`, `Timesheets.jsx`, `labelPrinter.js`, `pos/onlineOrders.js`, `SessionProvider.jsx`, `KdsHealthPages.jsx`, `PosProvider.jsx`, `pos-admin-data.js`, `reports.test.js`, `adminInsightsParity.test.js`, `database.js`, `pos/catalog.js`, `ref_node_fs`, `adminInsights.js`, `AdminApp.jsx`, `appwriteCompat.js`, `qrBrand.js`, `settings.js`, `salesSplit.test.js`, `MenuAdminPages.jsx`, `domain/inventory.js`, `pos/sales.js`, `subscription.js`, `pos-react/package.json`, `localAdmin.js`, `adminApi.js`, `usePos`, `cloud.service.js`, `SalesPushPage.jsx`, `supportProtocol.test.js`, `Detailing.jsx`, `AssignmentTree`, `MenuImport.jsx`, `adminAnalytics.js`, `payroll.test.js`, `serviceWorker.test.js`, `assist.js`, `buildReport`, `nowIso`, `net.js`, `scanner.js`, `DevicePages.jsx`, `panels.jsx`, `posRoute.js`, `Tables.jsx`?**
  _High betweenness centrality (0.154) - this node is a cross-community bridge._
- **Why does `react` connect `react` to `diagnosticsShared.js`, `DataProvider.jsx`, `KdsApp.jsx`, `Ceylo.jsx`, `UsersPages.jsx`, `supportViewerState.js`, `AccountDetail.jsx`, `useData`, `pos/staff.js`, `Timesheets.jsx`, `pos/onlineOrders.js`, `SessionProvider.jsx`, `KdsHealthPages.jsx`, `PosProvider.jsx`, `reports.test.js`, `pos/catalog.js`, `BarcodeModal.jsx`, `adminInsights.js`, `AdminApp.jsx`, `money`, `appwriteCompat.js`, `SupportOverlay.jsx`, `MenuAdminPages.jsx`, `SystemOptionsPages.jsx`, `subscription.js`, `pos-react/package.json`, `localAdmin.js`, `adminApi.js`, `usePos`, `SalesPushPage.jsx`, `Detailing.jsx`, `AssignmentTree`, `MenuImport.jsx`, `serviceWorker.test.js`, `assist.js`, `DevicePages.jsx`, `panels.jsx`, `useInstall.js`, `Tables.jsx`, `supportLive.js`, `ReportPage.jsx`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **Why does `r()` connect `b` to `adminInsightsParity.test.js`, `c`, `d`, `ceylonry-site-runtime.js`, `pos-routing.test.js`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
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
  _1229 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `ai-keys.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08677098150782361 - nodes in this community are weakly interconnected._
- **Should `helper/package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.06896551724137931 - nodes in this community are weakly interconnected._
- **Should `Ceylo.jsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08859357696567 - nodes in this community are weakly interconnected._