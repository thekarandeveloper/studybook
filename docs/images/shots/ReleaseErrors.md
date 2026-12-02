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
Version: 1.1.0
Commit: 8d328d4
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
src/ui/annotate.ts:353
src/ui/ask.ts:585
src/ui/ask.ts:633
src/ui/ink.ts:125
src/ui/ink.ts:200
src/ui/ink.ts:339
src/ui/ink.ts:362
src/ui/ink.ts:395
src/ui/marks.ts:284
src/ui/marks.ts:302
src/ui/reader.ts:938
src/ui/reader.ts:2643
src/ui/reader.ts:2644
src/ui/reader.ts:3074

Warning
Avoid using 'global'. Use 'window' or 'activeWindow' for popout window compatibility.
src/core/pages.ts:27

Warning
This PluginSettingTab does not implement getSettingDefinitions(); its settings will not appear in Obsidian's settings search for users on 1.13.0 or later. Consider adopting the declarative settings API.
src/ui/settings.ts:7

Recommendation
caretRangeFromPoint is deprecated.
src/ui/annotate.ts:330

Recommendation
display is deprecated. Since 1.13.0. Use {@link getSettingDefinitions} instead.
src/ui/settings.ts:93
src/ui/settings.ts:115

CSS lint

Warning
Unexpected browser feature "multicolumn" is only partially supported by Obsidian 1.7.4
src/styles.css:251
src/styles.css:252
src/styles.css:253
src/styles.css:280
src/styles.css:281
src/styles.css:328
src/styles.css:370
src/styles.css:376
src/styles.css:438
src/styles.css:472
src/styles.css:476
src/styles.css:476
src/styles.css:477
src/styles.css:501
src/styles.css:504
src/styles.css:515
src/styles.css:539
src/styles.css:548
src/styles.css:854
src/styles.css:878
src/styles.css:892
src/styles.css:905
src/styles.css:915
src/styles.css:942
src/styles.css:943
src/styles.css:1636
src/styles.css:1826
src/styles.css:1828
src/styles.css:1851
src/styles.css:1895
src/styles.css:1904
src/styles.css:2775
src/styles.css:2970
src/styles.css:3955
src/styles.css:3956
src/styles.css:3959
src/styles.css:4350
src/styles.css:4351

Warning
Unexpected browser feature "css-clip-path" is only partially supported by Obsidian 1.7.4
src/styles.css:771
src/styles.css:1500

Warning
Unexpected browser feature "css-boxdecorationbreak" is only partially supported by Obsidian 1.7.4
src/styles.css:829
src/styles.css:830
src/styles.css:2202

Warning
Unexpected browser feature "css-display-contents" is only partially supported by Obsidian 1.7.4
src/styles.css:1383

Warning
Unexpected browser feature "text-decoration" is only partially supported by Obsidian 1.7.4
src/styles.css:2538
src/styles.css:2541

Warning
Avoid !important — override styles by increasing selector specificity or using CSS variables instead.
src/styles.css:298
src/styles.css:300
src/styles.css:519
src/styles.css:1031
src/styles.css:1088
src/styles.css:1153
src/styles.css:1368
src/styles.css:1370
src/styles.css:1371
src/styles.css:1372
src/styles.css:1373
src/styles.css:1374
src/styles.css:1375
src/styles.css:1376
src/styles.css:1379
src/styles.css:1383
src/styles.css:1385
src/styles.css:1387
src/styles.css:1390
src/styles.css:1391
src/styles.css:1395
src/styles.css:1397
src/styles.css:1399
src/styles.css:1474
src/styles.css:1598
src/styles.css:1818
src/styles.css:1819
src/styles.css:1822
src/styles.css:2552
src/styles.css:2555
src/styles.css:2555
src/styles.css:2556
src/styles.css:2556
src/styles.css:2557
src/styles.css:2557
src/styles.css:2558
src/styles.css:2558
src/styles.css:2559
src/styles.css:2559
src/styles.css:2560
src/styles.css:2560
src/styles.css:2561
src/styles.css:2561
src/styles.css:2562
src/styles.css:2562
src/styles.css:2563
src/styles.css:2563
src/styles.css:2565
src/styles.css:2565
src/styles.css:2566
src/styles.css:2566
src/styles.css:2567
src/styles.css:2567
src/styles.css:2568
src/styles.css:2568
src/styles.css:2569
src/styles.css:2569
src/styles.css:2570
src/styles.css:2570
src/styles.css:2571
src/styles.css:2571
src/styles.css:2572
src/styles.css:2572
src/styles.css:2573
src/styles.css:2573
src/styles.css:2574
src/styles.css:2575
src/styles.css:2576
src/styles.css:2577
src/styles.css:2578
src/styles.css:2579
src/styles.css:2580
src/styles.css:2600
src/styles.css:2642
src/styles.css:2643
src/styles.css:2656
src/styles.css:2657
src/styles.css:2659
src/styles.css:2660
src/styles.css:2660
src/styles.css:2660
src/styles.css:2691
src/styles.css:2701
src/styles.css:2702
src/styles.css:2714
src/styles.css:2740
src/styles.css:3068

Warning
Unexpected property "all"
src/styles.css:561
src/styles.css:730
src/styles.css:1066
src/styles.css:1115
src/styles.css:1140
src/styles.css:1252
src/styles.css:1292
src/styles.css:1713
src/styles.css:1787
src/styles.css:1802
src/styles.css:2160
src/styles.css:2241
src/styles.css:2255
src/styles.css:2303
src/styles.css:2345
src/styles.css:2385
src/styles.css:2674
src/styles.css:2931
src/styles.css:2945
src/styles.css:2983
src/styles.css:3115
src/styles.css:3218
src/styles.css:3299
src/styles.css:3336
src/styles.css:3356
src/styles.css:3370
src/styles.css:3460
src/styles.css:3570
src/styles.css:3639
src/styles.css:3649
src/styles.css:3790
src/styles.css:3834
src/styles.css:3920
src/styles.css:4003
src/styles.css:4039
src/styles.css:4091
src/styles.css:4114
src/styles.css:4128
src/styles.css:4142
src/styles.css:4211
src/styles.css:4230
src/styles.css:4284
src/styles.css:4327

Warning
Avoid :has — it can cause significant performance issues due to broad selector invalidation.
src/styles.css:323
src/styles.css:324
src/styles.css:651
src/styles.css:653
src/styles.css:655
src/styles.css:747
src/styles.css:748
src/styles.css:1817
src/styles.css:1818
src/styles.css:2055
src/styles.css:3427

Dependencies

Pass
No vulnerable dependencies found.

Build verification

Pass
Build reproduced the release main.js byte-for-byte
main.js
This confirms users are running exactly the code visible in the repository.

Date: Dec 2, 2026
Version: 1.0.0
Commit: b24011b
Failed
Current release
Version
1.1.0
Published
Dec 2, 2026
Total releases
2
Total downloads
2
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

