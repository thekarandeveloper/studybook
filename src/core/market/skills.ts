// The skills a job can ask for, as they are written in job descriptions and interview
// write-ups, and the words that find them among the topics of the vault.
//
// One list, read three ways: a job's text is matched against `re` to say what it asks
// for, a question from an interview is matched the same way to say what it tests, and
// `words` find the notes and headings that teach it. The ids are the ones the first
// version of this kept its history under, so a trend can reach back to then.

/** The iOS list's groups are 'Swift', 'UI', 'Concurrency' and the rest; another job's list
 *  brings its own. */
export type Group = string;

export interface Skill {
  id: string;
  label: string;
  group: Group;
  /** What a job description says when it asks for this. */
  re: RegExp;
  /** Words in a note's name or a heading that mean the note teaches this. Lower case;
   *  matched as whole words. The label is always one of them. */
  words?: string[];
  /** Asked for everywhere and worth nothing as a signal of what to study ("Swift" in an
   *  iOS job): counted, shown, but never starred on its own. */
  baseline?: boolean;
  /** A way of working rather than a topic: shown in the market, never mapped to notes. */
  soft?: boolean;
  /** Another platform or language an iOS job mentions as a plus: shown, never starred,
   *  never called a gap. */
  side?: boolean;
}

const s = (id: string, label: string, group: Group, re: RegExp, words?: string[], extra: Partial<Skill> = {}): Skill =>
  ({ id, label, group, re, words, ...extra });

/** The hand-made list for iOS jobs, the one the engine was built around. */
export const IOS_SKILLS: Skill[] = [
  // ── Swift and the languages around it
  s('swift', 'Swift', 'Swift', /\bswift\b(?!\s*ui)/i, ['swift basics', 'swift language'], { baseline: true }),
  s('objc', 'Objective-C', 'Swift', /\bobjective[- ]?c\b|\bobj-?c\b/i, ['objective-c', 'objc']),
  s('generics', 'Generics', 'Swift', /\bgenerics?\b|\bassociated types?\b/i, ['generics', 'generic', 'associated type', 'associatedtype']),
  s('protocols', 'Protocols & POP', 'Swift', /\bprotocol[- ]oriented\b|\bprotocols?\b/i, ['protocol', 'protocols', 'protocol oriented', 'witness table']),
  s('macros', 'Swift macros', 'Swift', /\bswift macros?\b/i, ['macro', 'macros']),
  s('result-builders', 'Result builders', 'Swift', /\bresult builders?\b/i, ['result builder', 'result builders']),
  s('codable', 'Codable', 'Swift', /\bcodable\b|\bjson (?:parsing|decoding)\b/i, ['codable', 'decodable', 'encodable', 'json decoding']),
  s('memory', 'Memory & ARC', 'Swift', /\bmemory management\b|\barc\b|\bretain cycles?\b|\bmemory leaks?\b/i, ['arc', 'memory management', 'retain cycle', 'weak', 'unowned', 'memory leak']),
  s('value-types', 'Value & reference types', 'Swift', /\bvalue types?\b|\breference types?\b|\bcopy[- ]on[- ]write\b/i, ['value type', 'reference type', 'struct vs class', 'copy on write']),
  s('closures', 'Closures', 'Swift', /\bclosures?\b/i, ['closure', 'closures', 'escaping']),
  s('kotlin', 'Kotlin', 'Cross-platform', /\bkotlin\b/i, ['kotlin'], { side: true }),
  s('android', 'Android', 'Cross-platform', /\bandroid\b/i, ['android'], { side: true }),
  s('typescript', 'TypeScript / JS', 'Cross-platform', /\btypescript\b|\bjavascript\b/i, ['typescript', 'javascript'], { side: true }),
  s('cpp', 'C / C++', 'Fundamentals', /\bc\+\+|\bc\/c\+\+/i, ['c++'], { side: true }),
  s('python', 'Python', 'Fundamentals', /\bpython\b/i, ['python'], { side: true }),
  s('rust', 'Rust', 'Fundamentals', /\brust\b(?!\w)/i, ['rust'], { side: true }),
  s('go', 'Go', 'Fundamentals', /\bgolang\b|\bgo\s*\(golang\)|\bin go\b|\bgo,\s*(?:java|python|kotlin)/i, ['golang'], { side: true }),

  // ── UI
  s('swiftui', 'SwiftUI', 'UI', /\bswift\s?ui\b/i, ['swiftui', 'swift ui']),
  s('uikit', 'UIKit', 'UI', /\buikit\b/i, ['uikit', 'ui kit', 'uiview', 'uiviewcontroller', 'view controller']),
  s('autolayout', 'Auto Layout', 'UI', /\bauto ?layout\b|\bconstraints\b|\bsnapkit\b/i, ['auto layout', 'autolayout', 'constraints', 'nslayoutconstraint']),
  s('compositional', 'Collection & compositional layout', 'UI', /\bcompositional layout\b|\bdiffable data ?source\b|\bcollection ?views?\b|\btable ?views?\b/i, ['compositional layout', 'diffable', 'collection view', 'table view', 'uicollectionview', 'uitableview']),
  s('animation', 'Animation', 'UI', /\banimations?\b|\bcore animation\b|\blottie\b/i, ['animation', 'animations', 'core animation', 'transition']),
  s('state', 'SwiftUI state & data flow', 'UI', /\bstate management\b|\bdata flow\b|\b@?observable\b|\bobservableobject\b/i, ['state', 'observable', 'observableobject', 'binding', 'environment', 'data flow']),
  s('design-system', 'Design systems', 'UI', /\bdesign systems?\b|\bcomponent librar(?:y|ies)\b/i, ['design system', 'design systems', 'component library']),
  s('accessibility', 'Accessibility', 'UI', /\baccessibility\b|\bvoice ?over\b|\ba11y\b|\bdynamic type\b/i, ['accessibility', 'voiceover', 'dynamic type']),
  s('localization', 'Localization', 'UI', /\blocali[sz]ation\b|\binternationali[sz]ation\b|\bi18n\b/i, ['localization', 'localisation', 'i18n']),
  s('hig', 'Human Interface Guidelines', 'UI', /\bhuman interface guidelines\b|\bhig\b/i, ['human interface guidelines', 'hig']),
  s('textkit', 'TextKit', 'UI', /\btextkit\b|\bcore text\b|\battributed strings?\b/i, ['textkit', 'core text', 'attributed string']),
  s('appkit', 'macOS / AppKit', 'Platform', /\bappkit\b|\bmacos app/i, ['appkit', 'macos']),
  s('sdui', 'Server-driven UI', 'UI', /\bserver[- ]driven ui\b|\bsdui\b/i, ['server driven ui', 'server-driven ui', 'sdui']),
  s('webview', 'Web views', 'UI', /\bwk ?web ?view\b|\bweb ?views?\b|\bhybrid apps?\b/i, ['webview', 'wkwebview', 'web view']),

  // ── Concurrency
  s('async-await', 'async/await', 'Concurrency', /\basync\s*\/\s*await\b|\basync[- ]await\b|\bstructured concurrency\b|\bswift concurrency\b/i, ['async', 'await', 'async await', 'structured concurrency', 'task group', 'swift concurrency']),
  s('actors', 'Actors & Sendable', 'Concurrency', /\bactors?\b|\bsendable\b|\bmainactor\b|\bdata races?\b/i, ['actor', 'actors', 'sendable', 'mainactor', 'data race']),
  s('gcd', 'GCD & OperationQueue', 'Concurrency', /\bgcd\b|\bgrand central dispatch\b|\bdispatch ?queues?\b|\boperation ?queues?\b/i, ['gcd', 'grand central dispatch', 'dispatchqueue', 'dispatch queue', 'operationqueue', 'operation queue']),
  s('multithreading', 'Multithreading', 'Concurrency', /\bmulti-?threading\b|\bconcurrency\b|\bthread[- ]safe(?:ty)?\b|\bthreads?\b/i, ['multithreading', 'concurrency', 'thread', 'threads', 'thread safety', 'race condition', 'deadlock']),
  s('combine', 'Combine', 'Concurrency', /\bcombine\b(?:\s+framework)?(?=[\s,./)]|$)/i, ['combine', 'publisher', 'publishers', 'subscriber']),
  s('rxswift', 'RxSwift', 'Concurrency', /\brx ?swift\b|\breactive programming\b|\bfrp\b/i, ['rxswift', 'reactive']),

  // ── Architecture
  s('mvvm', 'MVVM', 'Architecture', /\bmvvm\b/i, ['mvvm']),
  s('mvc', 'MVC', 'Architecture', /\bmvc\b/i, ['mvc']),
  s('viper', 'VIPER', 'Architecture', /\bviper\b/i, ['viper']),
  s('clean', 'Clean architecture', 'Architecture', /\bclean architecture\b|\bclean code\b|\bsolid\b/i, ['clean architecture', 'solid', 'clean code']),
  s('tca', 'The Composable Architecture', 'Architecture', /\btca\b|\bcomposable architecture\b|\bredux\b|\bunidirectional\b/i, ['tca', 'composable architecture', 'redux', 'unidirectional']),
  s('coordinator', 'Coordinators & navigation', 'Architecture', /\bcoordinators?\b|\bnavigation\b|\brouting\b|\bdeep ?links?\b|\buniversal links?\b/i, ['coordinator', 'navigation', 'router', 'routing', 'deep link', 'deep linking', 'navigationstack']),
  s('di', 'Dependency injection', 'Architecture', /\bdependency injection\b|\bdi container\b|\binversion of control\b/i, ['dependency injection', 'di']),
  s('design-patterns', 'Design patterns', 'Architecture', /\bdesign patterns?\b|\bdelegat(?:e|ion) pattern\b|\bsingletons?\b|\bobserver pattern\b|\bfactory pattern\b/i, ['design pattern', 'design patterns', 'delegate', 'delegation', 'singleton', 'observer', 'factory', 'builder pattern', 'strategy pattern']),
  s('modular', 'Modularization', 'Architecture', /\bmodulari[sz](?:ation|ed|e)\b|\bmodular architecture\b|\bfeature modules?\b|\bmicro-?features?\b/i, ['modularization', 'modularisation', 'modular', 'module', 'modules']),
  s('oop', 'OOP', 'Fundamentals', /\bobject[- ]oriented\b|\boop\b/i, ['oop', 'oops', 'object oriented', 'inheritance', 'polymorphism', 'encapsulation', 'abstraction']),

  // ── Data
  s('coredata', 'Core Data', 'Data', /\bcore ?data\b/i, ['core data', 'coredata', 'nsmanagedobject']),
  s('swiftdata', 'SwiftData', 'Data', /\bswift ?data\b/i, ['swiftdata']),
  s('realm', 'Realm', 'Data', /\brealm\b/i, ['realm']),
  s('sqlite', 'SQLite & SQL', 'Data', /\bsqlite\b|\bgrdb\b|\bsql\b/i, ['sqlite', 'sql', 'grdb']),
  s('databases', 'Databases (DBMS)', 'Fundamentals', /\bdatabases?\b|\bdbms\b|\bnormali[sz]ation\b|\bindex(?:es|ing)\b|\btransactions?\b/i, ['database', 'dbms', 'normalization', 'normalisation', 'index', 'indexing', 'transaction', 'acid']),
  s('keychain', 'Keychain', 'Data', /\bkeychain\b/i, ['keychain']),
  s('userdefaults', 'UserDefaults', 'Data', /\buser ?defaults\b/i, ['userdefaults', 'user defaults']),
  s('cloudkit', 'CloudKit', 'Data', /\bcloudkit\b|\bicloud\b/i, ['cloudkit', 'icloud']),
  s('caching', 'Caching', 'Data', /\bcach(?:e|ing)\b/i, ['cache', 'caching', 'nscache', 'image cache']),
  s('offline', 'Offline-first & sync', 'Data', /\boffline[- ]first\b|\boffline\b|\bsync(?:hroni[sz]ation)?\b/i, ['offline', 'sync', 'offline first']),
  s('firebase', 'Firebase', 'Data', /\bfirebase\b|\bfirestore\b|\bcrashlytics\b/i, ['firebase', 'firestore', 'crashlytics']),

  // ── Networking
  s('rest', 'REST APIs', 'Networking', /\brest(?:ful)?\b(?:\s*apis?)?|\bapis?\b(?= integration)/i, ['rest api', 'rest apis', 'restful', 'api', 'apis', 'http', 'api calls']),
  s('urlsession', 'URLSession', 'Networking', /\burl ?session\b|\bnetworking layer\b|\bnetwork layer\b/i, ['urlsession', 'networking', 'network layer', 'networking layer']),
  s('alamofire', 'Alamofire', 'Networking', /\balamofire\b|\bmoya\b/i, ['alamofire']),
  s('graphql', 'GraphQL', 'Networking', /\bgraph ?ql\b|\bapollo\b/i, ['graphql']),
  s('websocket', 'WebSockets & realtime', 'Networking', /\bweb ?sockets?\b|\breal[- ]?time\b|\bsocket\.io\b|\bmqtt\b/i, ['websocket', 'websockets', 'realtime', 'real time']),
  s('grpc', 'gRPC / Protobuf', 'Networking', /\bgrpc\b|\bprotobufs?\b|\bprotocol buffers\b/i, ['grpc', 'protobuf']),
  s('api-design', 'API design', 'Networking', /\bapi design\b|\bdesign(?:ing)? apis\b|\bapi contracts?\b/i, ['api design']),
  // Not "backend" alone: "work with backend engineers" is every mobile job.
  s('backend', 'Backend', 'Networking', /\bback-?end (?:development|engineering|experience|services development)\b|\bfull[- ]stack\b|\bserver[- ]side (?:development|code|swift)\b|\bnode\.?js\b|\bvapor\b/i, ['backend', 'server']),
  s('security', 'Security', 'Platform', /\b(?:app|mobile|application|data|ios) security\b|\bsecure (?:coding|storage)\b|\bencrypt(?:ion|ed)\b|\bssl pinning\b|\bcertificate pinning\b|\bowasp\b/i, ['security', 'encryption', 'ssl pinning', 'certificate pinning', 'jailbreak']),
  s('auth', 'Auth (OAuth, tokens)', 'Platform', /\boauth\b|\buser authentication\b|\bauthentication (?:flows?|sdk)\b|\bjwt\b|\bsign in with apple\b|\bsso\b/i, ['oauth', 'authentication', 'jwt', 'token', 'login']),
  // Not "privacy" alone: every job ad's footer links its privacy policy.
  s('privacy', 'Privacy', 'Platform', /\bprivacy (?:by design|engineering|preserving|first|manifests?|labels?)\b|\bdata privacy\b|\buser privacy\b|\bgdpr\b|\bapp tracking transparency\b/i, ['privacy']),
  s('biometrics', 'Face ID / biometrics', 'Platform', /\bbiometric|\bface ?id\b|\btouch ?id\b|\blocal ?authentication\b/i, ['biometrics', 'face id', 'touch id', 'localauthentication']),

  // ── Testing
  s('unit-tests', 'Unit testing', 'Testing', /\bunit tests?\b|\bunit testing\b|\bxctest\b|\bswift testing\b|\btest coverage\b/i, ['unit test', 'unit tests', 'unit testing', 'xctest', 'swift testing', 'mock', 'mocking']),
  s('ui-tests', 'UI testing', 'Testing', /\bui tests?\b|\bui testing\b|\bxcuitest\b|\bend[- ]to[- ]end tests?\b/i, ['ui test', 'ui testing', 'xcuitest']),
  s('snapshot', 'Snapshot testing', 'Testing', /\bsnapshot tests?\b|\bsnapshot testing\b/i, ['snapshot test', 'snapshot testing']),
  s('tdd', 'TDD', 'Testing', /\btdd\b|\btest[- ]driven\b/i, ['tdd', 'test driven']),

  // ── Tooling
  s('xcode', 'Xcode', 'Tooling', /\bxcode\b/i, ['xcode']),
  s('git', 'Git', 'Tooling', /\bgit\b|\bgithub\b|\bgitlab\b|\bversion control\b/i, ['git', 'version control']),
  s('ci', 'CI/CD', 'Tooling', /\bci\s*\/\s*cd\b|\bcontinuous (?:integration|delivery|deployment)\b|\bjenkins\b|\bbitrise\b|\bxcode cloud\b|\bgithub actions\b/i, ['ci', 'cd', 'ci/cd', 'continuous integration', 'pipeline']),
  s('fastlane', 'Fastlane', 'Tooling', /\bfastlane\b/i, ['fastlane']),
  s('spm', 'Swift Package Manager', 'Tooling', /\bswift package manager\b|\bspm\b|\bswift packages?\b/i, ['swift package manager', 'spm', 'swift package']),
  s('cocoapods', 'CocoaPods', 'Tooling', /\bcocoapods\b|\bcarthage\b/i, ['cocoapods', 'carthage']),
  s('build-systems', 'Build systems', 'Tooling', /\bbuild systems?\b|\bbazel\b|\btuist\b|\bbuck\b|\bbuild times?\b/i, ['build system', 'bazel', 'tuist', 'build time']),
  s('app-store', 'App Store & release', 'Tooling', /\bapp store\b|\btestflight\b|\brelease process\b|\bapp review\b/i, ['app store', 'testflight', 'release', 'app review', 'provisioning', 'code signing']),
  s('debugging', 'Debugging', 'Tooling', /\bdebugg(?:ing|er)\b|\blldb\b|\btroubleshoot/i, ['debugging', 'debugger', 'lldb', 'breakpoint']),

  // ── Performance
  // Not "performance" alone: "high-performance team", "performance reviews".
  s('performance', 'Performance', 'Performance', /\b(?:app|application|ui|rendering|runtime|scrolling|mobile) performance\b|\bperformance (?:optimi[sz]ation|tuning|issues|bottlenecks|profiling|improvements?|and (?:memory|reliability|stability))\b|\boptimi[sz]e (?:for )?(?:app |the )?performance\b|\bsmooth scrolling\b|\bjank\b|\b60\s?fps\b/i, ['performance', 'optimization', 'optimisation', 'scrolling performance', 'rendering']),
  s('instruments', 'Instruments & profiling', 'Performance', /\binstruments\b|\bprofil(?:ing|er)\b|\btime profiler\b/i, ['instruments', 'profiling', 'time profiler', 'allocations']),
  s('startup', 'App launch time', 'Performance', /\b(?:app )?(?:launch|startup|start-up) (?:time|performance)\b|\bcold start\b/i, ['launch time', 'startup time', 'app launch', 'cold start', 'startup']),
  s('binary-size', 'App size', 'Performance', /\b(?:app|binary) size\b/i, ['app size', 'binary size']),
  s('observability', 'Crash & observability', 'Performance', /\bcrash(?:es| reporting| rate| free)\b|\bobservability\b|\b(?:app|performance) monitoring\b|\bsentry\b|\bdatadog\b|\bcrashlytics\b/i, ['crash', 'crashes', 'observability', 'monitoring', 'logging']),

  // ── Platform frameworks
  s('push', 'Push notifications', 'Platform', /\bpush notifications?\b|\bapns\b|\bnotifications?\b/i, ['push notification', 'push notifications', 'apns', 'notification', 'notifications']),
  s('storekit', 'StoreKit & in-app purchase', 'Platform', /\bstorekit\b|\bin[- ]app purchases?\b|\biap\b|\bsubscriptions?\b/i, ['storekit', 'in-app purchase', 'in app purchase', 'iap', 'subscription']),
  s('payments', 'Payments', 'Platform', /\bpayments? (?:flows?|integration|sdks?|gateway|systems?)\b|\bapple pay\b|\bupi\b|\bin-app checkout\b/i, ['payment', 'payments', 'apple pay', 'upi']),
  s('healthkit', 'HealthKit', 'Platform', /\bhealthkit\b/i, ['healthkit']),
  s('location', 'Maps & location', 'Platform', /\bcore ?location\b|\bmapkit\b|\bgoogle maps\b|\bgeofenc/i, ['core location', 'corelocation', 'mapkit', 'location', 'maps', 'geofencing']),
  s('media', 'AVFoundation & media', 'Platform', /\bavfoundation\b|\bavkit\b|\bvideo (?:playback|streaming)\b|\bcamera\b|\baudio\b/i, ['avfoundation', 'avkit', 'video', 'audio', 'camera', 'player']),
  s('widgets', 'WidgetKit & extensions', 'Platform', /\bwidget ?kit\b|\bwidgets?\b|\bapp extensions?\b|\blive activities\b/i, ['widget', 'widgets', 'widgetkit', 'extension', 'live activity']),
  s('app-intents', 'App Intents & Siri', 'Platform', /\bapp intents?\b|\bsiri ?kit\b|\bshortcuts\b/i, ['app intents', 'siri', 'shortcuts']),
  s('background', 'Background tasks', 'Platform', /\bbackground (?:tasks?|fetch|processing|modes?)\b/i, ['background task', 'background fetch', 'background modes', 'bgtaskscheduler']),
  s('bluetooth', 'Bluetooth', 'Platform', /\bbluetooth\b|\bcore ?bluetooth\b|\bble\b/i, ['bluetooth', 'core bluetooth', 'ble']),
  s('arkit', 'ARKit & 3D', 'Platform', /\barkit\b|\brealitykit\b|\bscenekit\b|\baugmented reality\b/i, ['arkit', 'realitykit', 'scenekit']),
  s('metal', 'Metal & graphics', 'Platform', /\bmetal\b|\bopengl\b|\bcore graphics\b|\bshaders?\b/i, ['metal', 'core graphics', 'shader']),
  s('visionos', 'visionOS', 'Platform', /\bvision ?os\b|\bvision pro\b/i, ['visionos']),
  s('watchos', 'watchOS', 'Platform', /\bwatch ?os\b|\bapple watch\b/i, ['watchos', 'apple watch']),

  // ── AI
  s('ai-features', 'AI features in apps', 'AI', /\b(?:ai|ml)[- ]powered\b|\bgenerative ai\b|\bgen ?ai\b|\bai features?\b/i, ['ai', 'generative ai', 'genai']),
  s('llm', 'LLMs', 'AI', /\bllms?\b|\blarge language models?\b|\bgpt\b|\bopenai\b|\banthropic\b|\bclaude\b/i, ['llm', 'llms', 'large language model']),
  s('coreml', 'Core ML & on-device ML', 'AI', /\bcore ?ml\b|\bcreate ?ml\b|\bon[- ]device (?:ml|machine learning|models?)\b|\bfoundation models\b/i, ['core ml', 'coreml', 'on-device ml', 'foundation models']),
  s('ai-coding', 'AI coding tools', 'AI', /\bgithub copilot\b|\bcopilot\b|\bcursor (?:ai|ide)\b|\bclaude code\b|\bai[- ](?:assisted|coding|native) (?:development|tools|engineering)\b|\bcoding agents?\b/i, ['copilot', 'ai coding']),

  // ── Fundamentals
  s('dsa', 'Data structures & algorithms', 'Fundamentals', /\bdata structures?\b|\balgorithms?\b|\bdsa\b|\bproblem[- ]solving\b|\bleetcode\b/i, ['data structure', 'data structures', 'algorithm', 'algorithms', 'dsa', 'array', 'linked list', 'tree', 'graph', 'dynamic programming', 'sorting', 'binary search', 'hashing', 'recursion', 'stack', 'queue', 'heap']),
  s('system-design', 'System design', 'Fundamentals', /\bsystem design\b|\bscalab(?:le|ility)\b|\bdistributed systems?\b|\bhigh[- ]level design\b|\blow[- ]level design\b/i, ['system design', 'scalability', 'distributed', 'high level design', 'low level design', 'hld', 'lld']),
  s('machine-coding', 'Machine coding', 'Fundamentals', /\bmachine coding\b|\bbuild (?:an?|the) (?:app|feature) in\b|\btake[- ]home\b/i, ['machine coding', 'take home']),
  s('os', 'Operating systems', 'Fundamentals', /\boperating systems?\b|\bprocess(?:es)? and threads\b|\bvirtual memory\b|\bscheduling\b/i, ['operating system', 'operating systems', 'process', 'virtual memory', 'scheduling', 'kernel']),
  s('computer-networks', 'Computer networks', 'Fundamentals', /\bcomputer networks?\b|\btcp\b|\bdns\b|\bhttps?\/?\d?\b|\btls\b/i, ['tcp', 'udp', 'dns', 'tls', 'https', 'computer network', 'osi']),

  // ── Cross-platform
  s('react-native', 'React Native', 'Cross-platform', /\breact[- ]native\b/i, ['react native'], { side: true }),
  s('flutter', 'Flutter', 'Cross-platform', /\bflutter\b|\bdart\b/i, ['flutter', 'dart'], { side: true }),
  s('kmp', 'Kotlin Multiplatform', 'Cross-platform', /\bkotlin multiplatform\b|\bkmm\b|\bkmp\b/i, ['kotlin multiplatform', 'kmp'], { side: true }),

  // ── Product
  s('analytics', 'Analytics', 'Product', /\b(?:product|app|mobile) analytics\b|\banalytics (?:sdk|events|instrumentation|tools)\b|\bmixpanel\b|\bamplitude\b|\bevent tracking\b/i, ['analytics']),
  s('feature-flags', 'Feature flags & A/B tests', 'Product', /\bfeature flags?\b|\bfeature toggles?\b|\ba\s*\/\s*b test(?:s|ing)?\b|\bexperiment(?:s|ation)\b|\bremote config\b/i, ['feature flag', 'feature flags', 'a/b test', 'experiment', 'remote config']),
  s('product-sense', 'Product sense', 'Product', /\bproduct (?:sense|mindset|thinking)\b|\buser[- ]centric\b|\bcustomer obsess/i, undefined, { soft: true }),
  s('fintech', 'Fintech', 'Product', /\bfintech\b|\bbanking\b|\btrading\b|\binvest(?:ing|ment)\b|\blending\b/i, undefined, { soft: true }),
  s('ecommerce', 'E-commerce', 'Product', /\be-?commerce\b|\bmarketplace\b|\bquick commerce\b/i, undefined, { soft: true }),

  // ── Ways of working
  s('collaboration', 'Collaboration', 'Ways of working', /\bcollaborat(?:e|ion|ive)\b|\bcross[- ]functional\b|\bstakeholders?\b/i, undefined, { soft: true }),
  s('mentoring', 'Mentoring & ownership', 'Ways of working', /\bmentor(?:ing|ship)?\b|\bownership\b|\btechnical leadership\b/i, undefined, { soft: true }),
  s('code-review', 'Code review', 'Ways of working', /\bcode reviews?\b|\bpull requests?\b/i, undefined, { soft: true }),
  s('agile', 'Agile', 'Ways of working', /\bagile\b|\bscrum\b|\bsprints?\b|\bkanban\b/i, undefined, { soft: true }),
  s('writing', 'Written communication', 'Ways of working', /\bwritten communication\b|\btechnical writing\b|\bdocumentation\b|\bdesign docs?\b|\brfcs?\b/i, undefined, { soft: true }),
  s('open-source', 'Open source', 'Ways of working', /\bopen[- ]source\b/i, undefined, { soft: true }),
];

/**
 * The list in use: the iOS one, or the one made for the job the reader studies for. One
 * list at a time, swapped in place so every reader of it sees the swap.
 */
export const SKILLS: Skill[] = [...IOS_SKILLS];
export const SKILL = new Map(SKILLS.map(k => [k.id, k]));
let generation = 0;

/** Bumped on each swap, so what was worked out from the old list is worked out again. */
export function skillsGeneration(): number {
  return generation;
}

export function useSkills(list: Skill[]) {
  if (list.length === SKILLS.length && list.every((k, i) => k === SKILLS[i])) return;
  SKILLS.splice(0, SKILLS.length, ...list);
  SKILL.clear();
  for (const k of SKILLS) SKILL.set(k.id, k);
  generation++;
}

/** From the iOS list, what any software job asks for too: fundamentals, tools, ways of working. */
export const COMMON_TECH = ['dsa', 'system-design', 'os', 'computer-networks', 'oop', 'design-patterns', 'databases', 'git', 'ci',
  'rest', 'api-design', 'graphql', 'grpc', 'websocket', 'caching', 'unit-tests', 'tdd', 'security', 'auth', 'debugging', 'performance',
  'observability', 'python', 'typescript', 'go', 'rust', 'cpp', 'kotlin', 'llm', 'ai-coding', 'analytics', 'feature-flags', 'product-sense',
  'fintech', 'ecommerce', 'collaboration', 'mentoring', 'code-review', 'agile', 'writing', 'open-source'];

/** From the iOS list, what any job at all asks for: the ways of working. */
export const COMMON_ANY = ['collaboration', 'mentoring', 'agile', 'writing', 'product-sense'];

/** The skills a piece of text asks for, in the list's order, each once. */
export function skillsIn(text: string): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const k of SKILLS) if (k.re.test(text)) out.push(k.id);
  return out;
}

export function labelOf(id: string): string {
  return SKILL.get(id)?.label ?? id;
}

/** The words that find a skill among notes and headings, its label first. */
export function wordsOf(k: Skill): string[] {
  const label = k.label.toLowerCase();
  return [...new Set([label, ...(k.words || [])])];
}

/** The sentence of a text that shows a skill being asked for: the evidence a star carries. */
export function evidence(text: string, id: string, max = 200): string {
  const k = SKILL.get(id);
  if (!k || !text) return '';
  // Matched rather than split on a lookbehind, which older iOS cannot run.
  const parts = text.match(/[^.!?;\n]+[.!?;]?/g) || [];
  const hit = parts.find(p => k.re.test(p));
  if (!hit) return '';
  const t = hit.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
