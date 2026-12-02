Profile
Plugins
Themes
Organizations
Community site
Log out
StudyBook
The latest release of this entry failed one or more automated checks. See the Reviews section below.

Reviews
Fixed the issues?

Publish a new release and it will be scanned automatically, or use Review branch to check your changes first.

Date: Dec 2, 2026
Version: 1.0.0
Commit: b24011b
Failed
Releases

Pass
The main.js release asset has a verified GitHub artifact attestation.

Pass
The styles.css release asset has a verified GitHub artifact attestation.

Network requests

Pass
No suspicious network patterns found.

Behavior

Recommendation
Vault Enumeration: Enumerates all files in the vault (vault.getFiles, getMarkdownFiles, etc.). Gives the plugin access to every file path in the vault.

Recommendation
Clipboard Access: Reads or writes the system clipboard. May expose content copied from outside Obsidian.

Pass
Vault Read: Reads individual vault files via the Obsidian API (vault.read, vault.cachedRead)

Pass
Vault Write: Creates or modifies vault files via the Obsidian API (vault.modify, vault.create, etc.)

Source code

Error
Sets styles directly instead of using CSS classes, setCssProps, or setCssStyles
obsidianmd/no-static-styles-assignment
src/ui/annotate.ts:318
src/ui/annotate.ts:332
src/ui/annotate.ts:426
src/ui/ask.ts:295
src/ui/ask.ts:584
src/ui/ask.ts:632
src/ui/flow.ts:139
src/ui/flow.ts:143
src/ui/flow.ts:160
src/ui/flow.ts:168
src/ui/flow.ts:516
src/ui/ink.ts:125
src/ui/ink.ts:198
src/ui/ink.ts:200
src/ui/ink.ts:337
src/ui/ink.ts:339
src/ui/ink.ts:360
src/ui/ink.ts:362
src/ui/ink.ts:376
src/ui/ink.ts:379
src/ui/ink.ts:395
src/ui/marks.ts:255
src/ui/marks.ts:256
src/ui/marks.ts:283
src/ui/marks.ts:284
src/ui/marks.ts:285
src/ui/marks.ts:296
src/ui/marks.ts:303
src/ui/reader.ts:169
src/ui/reader.ts:880
src/ui/reader.ts:1672
src/ui/reader.ts:1741
src/ui/reader.ts:1912
src/ui/reader.ts:2320
src/ui/reader.ts:2572
src/ui/reader.ts:2580
src/ui/reader.ts:2581
src/ui/reader.ts:2879
src/ui/reader.ts:2880
src/ui/reader.ts:3013
src/ui/reader.ts:3593
src/ui/reader.ts:3615
src/ui/viewer.ts:184
src/ui/viewer.ts:187

Error
Creating and attaching "style" elements is not allowed. For loading CSS, use a "styles.css" file instead, which Obsidian loads for you.
src/ui/reader.ts:194

Warning
Use 'window.setTimeout()' instead of 'setTimeout()' for popout window compatibility.
src/core/claude.ts:83

Warning
Use 'window.clearTimeout()' instead of 'clearTimeout()' for popout window compatibility.
src/core/claude.ts:94
src/core/claude.ts:101

Warning
Unexpected control character(s) in regular expression: \x00, \x00.
src/core/find.ts:120

Warning
This assertion is unnecessary since it does not change the type of the expression.
src/core/find.ts:161
src/main.ts:437
src/ui/ink.ts:343
src/ui/reader.ts:1154
src/ui/reader.ts:2638
src/ui/reader.ts:2851
src/ui/reader.ts:2851
src/ui/viewer.ts:208
src/ui/viewer.ts:208

Warning
Unnecessary escape character: \-.
src/core/headings.ts:102
src/ui/ask.ts:362

Warning
Obsidian's configuration folder is not necessarily .obsidian, it can be configured by the user. Use Vault#configDir to get the current value
src/core/import.ts:23
src/ui/settings.ts:68

Warning
"text" is overridden by string in this union type.
src/core/maps.ts:15

Warning
"file" is overridden by string in this union type.
src/core/maps.ts:15

Warning
"link" is overridden by string in this union type.
src/core/maps.ts:15

Warning
"group" is overridden by string in this union type.
src/core/maps.ts:15

Warning
Avoid using 'global'. Use 'window' or 'activeWindow' for popout window compatibility.
src/core/pages.ts:27

Warning
This assertion is unnecessary since the receiver accepts the original type of the expression.
src/main.ts:185
src/main.ts:285
src/main.ts:286
src/main.ts:287
src/main.ts:288
src/ui/reader.ts:2097
src/ui/viewer.ts:171

Warning
The command name should not include the plugin name, the plugin name is already shown next to the command name in the UI.
src/main.ts:206

Warning
Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the void operator.
src/main.ts:210
src/main.ts:1127
src/main.ts:1161
src/ui/ink.ts:155
src/ui/reader.ts:259
src/ui/reader.ts:260
src/ui/reader.ts:261
src/ui/reader.ts:1491

Warning
Avoid unnecessary logging to console
Learn more
src/main.ts:329

Warning
Unsafe member access on an error or any typed value
@typescript-eslint/no-unsafe-member-access
src/main.ts:712

Warning
Uses document.createElement instead of Obsidian's createEl helpers
obsidianmd/prefer-create-el
src/ui/anim.ts:79
src/ui/anim.ts:124
src/ui/anim.ts:129
src/ui/annotate.ts:220
src/ui/canvasmap.ts:46
src/ui/flow.ts:161
src/ui/flow.ts:165
src/ui/reader.ts:1215
src/ui/shot.ts:88

Warning
Unexpected confirm.
src/ui/ask.ts:897

Warning
Expected an assignment or function call and instead saw an expression.
src/ui/contents.ts:64

Warning
Use '.instanceOf(HTMLElement)' instead of 'instanceof HTMLElement' for cross-window safe type checking.
src/ui/reader.ts:907
src/ui/reader.ts:1254

Warning
Unnecessary escape character: \[.
src/ui/reader.ts:1202

Warning
Promise returned in function argument where a void return was expected.
src/ui/reader.ts:3354

Warning
This PluginSettingTab does not implement getSettingDefinitions(); its settings will not appear in Obsidian's settings search for users on 1.13.0 or later. Consider adopting the declarative settings API.
src/ui/settings.ts:7

Recommendation
caretRangeFromPoint is deprecated.
src/ui/annotate.ts:309

Recommendation
setDynamicTooltip is deprecated. The value is now always shown inline next to the slider.
src/ui/settings.ts:24

Recommendation
display is deprecated. Since 1.13.0. Use {@link getSettingDefinitions} instead.
src/ui/settings.ts:93
src/ui/settings.ts:115

Recommendation
setWarning is deprecated. Use {@link setDestructive} for a destructive button, or setDestructive().setCta() for a destructive primary action.
src/ui/settings.ts:115

Recommendation
unescape is deprecated. A legacy feature for browser compatibility
src/ui/shot.ts:80

CSS lint

Warning
Unexpected browser feature "multicolumn" is only partially supported by Obsidian 1.7.4
src/styles.css:249
src/styles.css:250
src/styles.css:251
src/styles.css:278
src/styles.css:279
src/styles.css:326
src/styles.css:368
src/styles.css:374
src/styles.css:436
src/styles.css:470
src/styles.css:474
src/styles.css:474
src/styles.css:475
src/styles.css:499
src/styles.css:502
src/styles.css:513
src/styles.css:537
src/styles.css:546
src/styles.css:852
src/styles.css:876
src/styles.css:890
src/styles.css:903
src/styles.css:913
src/styles.css:940
src/styles.css:941
src/styles.css:1623
src/styles.css:1813
src/styles.css:1815
src/styles.css:1838
src/styles.css:1882
src/styles.css:1891
src/styles.css:2696
src/styles.css:2891
src/styles.css:3876
src/styles.css:3877
src/styles.css:3880

Warning
Unexpected browser feature "css-clip-path" is only partially supported by Obsidian 1.7.4
src/styles.css:769
src/styles.css:1498

Warning
Unexpected browser feature "css-boxdecorationbreak" is only partially supported by Obsidian 1.7.4
src/styles.css:827
src/styles.css:828
src/styles.css:2189

Warning
Unexpected browser feature "css-display-contents" is only partially supported by Obsidian 1.7.4
src/styles.css:1381

Warning
Unexpected browser feature "text-decoration" is only partially supported by Obsidian 1.7.4
src/styles.css:2459
src/styles.css:2462

Warning
Avoid !important — override styles by increasing selector specificity or using CSS variables instead.
src/styles.css:296
src/styles.css:298
src/styles.css:517
src/styles.css:1029
src/styles.css:1086
src/styles.css:1151
src/styles.css:1366
src/styles.css:1368
src/styles.css:1369
src/styles.css:1370
src/styles.css:1371
src/styles.css:1372
src/styles.css:1373
src/styles.css:1374
src/styles.css:1377
src/styles.css:1381
src/styles.css:1383
src/styles.css:1385
src/styles.css:1388
src/styles.css:1389
src/styles.css:1393
src/styles.css:1395
src/styles.css:1397
src/styles.css:1472
src/styles.css:1585
src/styles.css:1805
src/styles.css:1806
src/styles.css:1809
src/styles.css:2473
src/styles.css:2476
src/styles.css:2476
src/styles.css:2477
src/styles.css:2477
src/styles.css:2478
src/styles.css:2478
src/styles.css:2479
src/styles.css:2479
src/styles.css:2480
src/styles.css:2480
src/styles.css:2481
src/styles.css:2481
src/styles.css:2482
src/styles.css:2482
src/styles.css:2483
src/styles.css:2483
src/styles.css:2484
src/styles.css:2484
src/styles.css:2486
src/styles.css:2486
src/styles.css:2487
src/styles.css:2487
src/styles.css:2488
src/styles.css:2488
src/styles.css:2489
src/styles.css:2489
src/styles.css:2490
src/styles.css:2490
src/styles.css:2491
src/styles.css:2491
src/styles.css:2492
src/styles.css:2492
src/styles.css:2493
src/styles.css:2493
src/styles.css:2494
src/styles.css:2494
src/styles.css:2495
src/styles.css:2496
src/styles.css:2497
src/styles.css:2498
src/styles.css:2499
src/styles.css:2500
src/styles.css:2501
src/styles.css:2521
src/styles.css:2563
src/styles.css:2564
src/styles.css:2577
src/styles.css:2578
src/styles.css:2580
src/styles.css:2581
src/styles.css:2581
src/styles.css:2581
src/styles.css:2612
src/styles.css:2622
src/styles.css:2623
src/styles.css:2635
src/styles.css:2661
src/styles.css:2989

Warning
Unexpected property "all"
src/styles.css:559
src/styles.css:728
src/styles.css:1064
src/styles.css:1113
src/styles.css:1138
src/styles.css:1250
src/styles.css:1290
src/styles.css:1700
src/styles.css:1774
src/styles.css:1789
src/styles.css:2147
src/styles.css:2228
src/styles.css:2242
src/styles.css:2290
src/styles.css:2306
src/styles.css:2595
src/styles.css:2852
src/styles.css:2866
src/styles.css:2904
src/styles.css:3036
src/styles.css:3139
src/styles.css:3220
src/styles.css:3257
src/styles.css:3277
src/styles.css:3291
src/styles.css:3381
src/styles.css:3491
src/styles.css:3560
src/styles.css:3570
src/styles.css:3711
src/styles.css:3755
src/styles.css:3841
src/styles.css:3923
src/styles.css:3940
src/styles.css:3962
src/styles.css:3989
src/styles.css:4034
src/styles.css:4099
src/styles.css:4114

Warning
Avoid :has — it can cause significant performance issues due to broad selector invalidation.
src/styles.css:321
src/styles.css:322
src/styles.css:649
src/styles.css:651
src/styles.css:653
src/styles.css:745
src/styles.css:746
src/styles.css:1804
src/styles.css:1805
src/styles.css:2042
src/styles.css:3348

Dependencies

Pass
No vulnerable dependencies found.

Build verification

Pass
Build reproduced the release main.js byte-for-byte
main.js
This confirms users are running exactly the code visible in the repository.

Current release
Version
1.0.0
Published
Dec 2, 2026
Total releases
1
Total downloads
0
Repository
GitHub
thekarandeveloper/studybook
Last pushed
Dec 2, 2026
Stars
0
Open issues
0
Attribution
Public credit for this listing. Attribution grants no edit permissions and never changes who owns the entry.

Contributors
Karan Kumar
Karan Kumar




Ownership
This entry is currently owned by you.

