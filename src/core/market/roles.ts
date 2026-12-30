// The job one studies for, as the engine needs it: what to search the boards for, which
// titles are that job, and the skills its postings ask for.
//
// iOS has the hand-made engine this was built around. A few other software jobs have a
// short hand-made list here. Any other job comes from ESCO, the European Union's open list
// of occupations, which says for each one its other names and the skills it needs; that is
// enough to run with no help. With AI search on, the Claude CLI reads real postings for the
// job and writes a sharper profile, which takes the place of the one from ESCO.
//
// Profiles are plain data, kept in the settings: titles and aliases are phrases, never
// regular expressions, so a profile written by a model cannot break the matching.

import { COMMON_ANY, COMMON_TECH, IOS_SKILLS, type Skill } from './skills.ts';
import { roleOf, type RoleMatch } from './jobs.ts';
import type { Req } from './sources.ts';

/** One skill of a profile: how a posting says it, and the words a note about it uses. */
export interface SkillSpec {
  id: string;
  label: string;
  group: string;
  /** Phrases a posting uses for it, lower case. */
  aliases: string[];
  /** Words in a note's name or heading that teach it; the aliases when not given. */
  words?: string[];
  soft?: boolean;
  baseline?: boolean;
  side?: boolean;
}

export interface RoleProfile {
  /** 'ios', a built-in id, `esco:<id>`, or `job:<slug>` for one typed in. */
  id: string;
  title: string;
  how: 'ios' | 'built-in' | 'esco' | 'typed' | 'ai';
  /** What to search the boards for, the best first. */
  queries: string[];
  /** Phrases a posting's title has when it is this job. */
  titles: string[];
  /** Phrases that rule a title out even so. */
  not?: string[];
  skills: SkillSpec[];
  /** Skills of the iOS list this job shares, by id. */
  reuse?: string[];
  /** The shared list it draws on as well: any software job's, or any job's. */
  common: 'tech' | 'any';
  /** What to search interview write-ups for. */
  interview: string[];
}

const k = (id: string, label: string, group: string, aliases: string[], extra: Partial<SkillSpec> = {}): SkillSpec => ({ id, label, group, aliases, ...extra });

export const IOS_PROFILE: RoleProfile = {
  id: 'ios', title: 'iOS Developer', how: 'ios', queries: ['iOS', 'mobile'], titles: ['ios', 'swift', 'iphone', 'mobile'], skills: [], common: 'tech',
  interview: [],
};

// ── a few software jobs, by hand ─────────────────────────────────────────

const REACT = k('react', 'React', 'UI', ['react', 'react.js', 'reactjs', 'react hooks']);
const NEXT = k('nextjs', 'Next.js', 'UI', ['next.js', 'nextjs']);
const NODE = k('node', 'Node.js', 'Backend', ['node.js', 'nodejs', 'node', 'express.js', 'expressjs', 'nestjs']);
const SQL = k('sql', 'SQL', 'Data', ['sql', 'postgres', 'postgresql', 'mysql']);
const NOSQL = k('nosql', 'NoSQL databases', 'Data', ['nosql', 'mongodb', 'cassandra', 'dynamodb', 'couchbase']);
const DOCKER = k('docker', 'Docker & containers', 'Infrastructure', ['docker', 'containers', 'containerization']);
const K8S = k('kubernetes', 'Kubernetes', 'Infrastructure', ['kubernetes', 'k8s', 'helm']);
const CLOUD = k('cloud', 'Cloud (AWS, GCP, Azure)', 'Infrastructure', ['aws', 'amazon web services', 'gcp', 'google cloud', 'azure', 'cloud platforms']);
const QUEUES = k('queues', 'Kafka & message queues', 'Backend', ['kafka', 'rabbitmq', 'sqs', 'message queue', 'message queues', 'pub/sub', 'event streaming']);
const JAVA = k('java', 'Java', 'Languages', ['java']);
const STATS = k('statistics', 'Statistics', 'Maths', ['statistics', 'statistical', 'hypothesis testing', 'probability', 'regression analysis']);
const ML = k('ml', 'Machine learning', 'ML', ['machine learning', 'scikit-learn', 'sklearn', 'xgboost', 'supervised learning', 'classification models']);
const DL = k('deep-learning', 'Deep learning', 'ML', ['deep learning', 'pytorch', 'tensorflow', 'keras', 'neural networks', 'transformers']);
const NLP = k('nlp', 'NLP', 'ML', ['nlp', 'natural language processing', 'text classification']);
const SPARK = k('spark', 'Spark & big data', 'Data', ['spark', 'pyspark', 'hadoop', 'big data', 'databricks']);
const PANDAS = k('pandas', 'pandas & NumPy', 'Data', ['pandas', 'numpy', 'dataframes']);
const VIZ = k('viz', 'Data visualisation', 'Data', ['tableau', 'power bi', 'looker', 'matplotlib', 'data visualization', 'data visualisation', 'dashboards']);
const LINUX = k('linux', 'Linux', 'Infrastructure', ['linux', 'unix', 'bash', 'shell scripting']);
const RESEARCH = k('user-research', 'User research', 'Research', ['user research', 'usability testing', 'user interviews', 'customer interviews', 'research synthesis']);

export const BUILT_IN: RoleProfile[] = [
  {
    id: 'android', title: 'Android Developer', how: 'built-in', common: 'tech',
    queries: ['Android', 'Android developer'], titles: ['android'], not: ['ios only'],
    interview: ['Android interview', 'Android developer'],
    reuse: ['mvvm', 'clean', 'di', 'design-patterns', 'modular', 'offline', 'firebase', 'push', 'accessibility', 'animation', 'ui-tests', 'snapshot', 'react-native', 'flutter', 'kmp', 'payments', 'location', 'media', 'background'],
    skills: [
      JAVA,
      k('compose', 'Jetpack Compose', 'UI', ['jetpack compose', 'compose ui', 'compose']),
      k('android-views', 'Android Views & XML', 'UI', ['xml layouts', 'recyclerview', 'constraintlayout', 'android views', 'custom views']),
      k('coroutines', 'Coroutines & Flow', 'Concurrency', ['coroutines', 'kotlin flow', 'stateflow', 'sharedflow']),
      k('rxjava', 'RxJava', 'Concurrency', ['rxjava', 'rxkotlin']),
      k('jetpack', 'Architecture components', 'Architecture', ['viewmodel', 'livedata', 'android jetpack', 'architecture components', 'navigation component', 'workmanager']),
      k('hilt', 'Hilt & Dagger', 'Architecture', ['hilt', 'dagger', 'koin']),
      k('room', 'Room & SQLite', 'Data', ['room database', 'room persistence', 'android room', 'sqlite']),
      k('retrofit', 'Retrofit & OkHttp', 'Networking', ['retrofit', 'okhttp', 'ktor']),
      k('gradle', 'Gradle', 'Tooling', ['gradle']),
      k('play-store', 'Play Store & release', 'Tooling', ['google play', 'play store', 'play console']),
      k('android-tests', 'Android testing', 'Testing', ['espresso', 'robolectric', 'junit', 'mockk', 'mockito']),
      k('android-perf', 'Android performance', 'Performance', ['android profiler', 'anr', 'anrs', 'memory leaks', 'leakcanary', 'baseline profiles']),
      k('android-sdk', 'Android SDK', 'Platform', ['android sdk', 'android framework', 'activities', 'fragments', 'intents', 'services'], { baseline: true }),
    ],
  },
  {
    id: 'frontend', title: 'Frontend Developer', how: 'built-in', common: 'tech',
    queries: ['frontend', 'react developer'], titles: ['frontend', 'front end', 'front-end', 'ui developer', 'ui engineer', 'react', 'web developer', 'javascript developer', 'angular', 'vue'],
    not: ['designer', 'react native'], interview: ['frontend interview', 'react interview'], reuse: ['accessibility', 'design-system', 'animation', 'localization', 'webview'],
    skills: [
      REACT, NEXT,
      k('html-css', 'HTML & CSS', 'UI', ['html', 'css', 'html5', 'css3', 'responsive design', 'flexbox'], { baseline: true }),
      k('css-tools', 'Tailwind & Sass', 'UI', ['tailwind', 'sass', 'scss', 'styled-components', 'css modules']),
      k('vue', 'Vue', 'UI', ['vue', 'vue.js', 'vuejs', 'nuxt']),
      k('angular', 'Angular', 'UI', ['angular']),
      k('web-state', 'State management', 'Architecture', ['redux', 'zustand', 'mobx', 'react query', 'tanstack query', 'state management']),
      k('browser', 'Browser & DOM', 'Fundamentals', ['dom', 'browser apis', 'web apis', 'event loop', 'service workers']),
      k('web-perf', 'Web performance', 'Performance', ['core web vitals', 'lighthouse', 'web performance', 'lazy loading', 'code splitting']),
      k('bundlers', 'Bundlers & build', 'Tooling', ['webpack', 'vite', 'babel', 'esbuild', 'rollup']),
      k('web-tests', 'Frontend testing', 'Testing', ['jest', 'vitest', 'cypress', 'playwright', 'testing library', 'react testing library']),
      k('ssr', 'Server-side rendering', 'Architecture', ['server-side rendering', 'ssr', 'static site generation', 'hydration']),
      k('seo', 'SEO', 'Product', ['seo', 'search engine optimization']),
      NODE,
    ],
  },
  {
    id: 'backend', title: 'Backend Developer', how: 'built-in', common: 'tech',
    queries: ['backend', 'backend engineer'], titles: ['backend', 'back end', 'back-end', 'server engineer', 'api engineer', 'java developer', 'golang', 'python developer', 'node.js developer'],
    interview: ['backend interview', 'backend engineer'], reuse: [],
    skills: [
      JAVA, NODE, SQL, NOSQL, DOCKER, K8S, CLOUD, QUEUES,
      k('spring', 'Spring Boot', 'Backend', ['spring', 'spring boot', 'springboot']),
      k('py-web', 'Django & FastAPI', 'Backend', ['django', 'fastapi', 'flask']),
      k('microservices', 'Microservices', 'Architecture', ['microservices', 'micro-services', 'service-oriented', 'event-driven']),
      k('redis', 'Redis', 'Data', ['redis', 'memcached']),
      k('concurrency', 'Concurrency', 'Fundamentals', ['concurrency', 'multithreading', 'multi-threading', 'thread safety']),
      LINUX,
    ],
  },
  {
    id: 'fullstack', title: 'Full-stack Developer', how: 'built-in', common: 'tech',
    queries: ['full stack', 'fullstack developer'], titles: ['full stack', 'full-stack', 'fullstack', 'mern', 'mean stack'],
    interview: ['full stack interview'], reuse: ['accessibility', 'design-system'],
    skills: [
      REACT, NEXT, NODE, SQL, NOSQL, DOCKER, CLOUD,
      k('html-css', 'HTML & CSS', 'UI', ['html', 'css', 'responsive design'], { baseline: true }),
      k('web-state', 'State management', 'Architecture', ['redux', 'zustand', 'react query', 'state management']),
      k('microservices', 'Microservices', 'Architecture', ['microservices', 'event-driven']),
      k('web-tests', 'Testing', 'Testing', ['jest', 'cypress', 'playwright', 'testing library']),
      k('py-web', 'Django & FastAPI', 'Backend', ['django', 'fastapi', 'flask']),
    ],
  },
  {
    id: 'data-scientist', title: 'Data Scientist', how: 'built-in', common: 'tech',
    queries: ['data scientist', 'data science'], titles: ['data scientist', 'data science', 'applied scientist', 'decision scientist'],
    interview: ['data scientist interview', 'data science interview'], reuse: ['feature-flags'],
    skills: [STATS, ML, DL, NLP, SQL, SPARK, PANDAS, VIZ,
      k('experiments', 'Experimentation & A/B tests', 'Product', ['a/b testing', 'experimentation', 'causal inference', 'uplift']),
      k('forecasting', 'Forecasting & time series', 'ML', ['forecasting', 'time series', 'time-series']),
      k('recsys', 'Recommender systems', 'ML', ['recommender systems', 'recommendation systems', 'recommendations', 'ranking models']),
    ],
  },
  {
    id: 'ml-engineer', title: 'Machine Learning Engineer', how: 'built-in', common: 'tech',
    queries: ['machine learning engineer', 'AI engineer'], titles: ['machine learning', 'ml engineer', 'ai engineer', 'mlops', 'deep learning', 'llm engineer', 'genai', 'generative ai', 'computer vision engineer', 'nlp engineer'],
    interview: ['machine learning engineer interview', 'ML engineer interview'], reuse: [],
    skills: [ML, DL, NLP, SPARK, DOCKER, K8S, CLOUD, PANDAS,
      k('mlops', 'MLOps & serving', 'ML', ['mlops', 'mlflow', 'kubeflow', 'model serving', 'model deployment', 'sagemaker', 'vertex ai']),
      k('rag', 'RAG & vector search', 'AI', ['rag', 'retrieval augmented generation', 'retrieval-augmented', 'vector database', 'vector search', 'embeddings', 'langchain', 'llamaindex']),
      k('fine-tuning', 'Fine-tuning', 'AI', ['fine-tuning', 'fine tuning', 'lora', 'rlhf']),
      k('cv', 'Computer vision', 'ML', ['computer vision', 'opencv', 'image classification', 'object detection']),
      k('gpu', 'GPUs & CUDA', 'ML', ['cuda', 'gpu', 'gpus', 'triton']),
    ],
  },
  {
    id: 'data-engineer', title: 'Data Engineer', how: 'built-in', common: 'tech',
    queries: ['data engineer'], titles: ['data engineer', 'analytics engineer', 'etl', 'big data engineer', 'data platform'],
    interview: ['data engineer interview'], reuse: [],
    skills: [SQL, SPARK, QUEUES, CLOUD,
      k('airflow', 'Airflow & orchestration', 'Data', ['airflow', 'dagster', 'prefect', 'orchestration']),
      k('dbt', 'dbt', 'Data', ['dbt']),
      k('warehouse', 'Data warehouses', 'Data', ['snowflake', 'bigquery', 'redshift', 'data warehouse', 'lakehouse', 'delta lake']),
      k('etl', 'ETL pipelines', 'Data', ['etl', 'elt', 'data pipelines', 'data pipeline']),
      k('modeling', 'Data modelling', 'Data', ['data modeling', 'data modelling', 'dimensional modeling', 'star schema']),
    ],
  },
  {
    id: 'devops', title: 'DevOps Engineer', how: 'built-in', common: 'tech',
    queries: ['devops', 'site reliability engineer'], titles: ['devops', 'site reliability', 'sre', 'platform engineer', 'infrastructure engineer', 'cloud engineer'],
    interview: ['devops interview', 'SRE interview'], reuse: [],
    skills: [DOCKER, K8S, CLOUD, LINUX,
      k('iac', 'Terraform & IaC', 'Infrastructure', ['terraform', 'ansible', 'pulumi', 'cloudformation', 'infrastructure as code']),
      k('monitoring', 'Monitoring', 'Infrastructure', ['prometheus', 'grafana', 'datadog', 'new relic', 'elk', 'opentelemetry']),
      k('incident', 'Incident response', 'Ways of working', ['on-call', 'incident response', 'incident management', 'postmortems', 'slos', 'slis']),
      k('scripting', 'Scripting', 'Languages', ['bash', 'shell scripting', 'scripting']),
    ],
  },
  {
    id: 'qa', title: 'QA / Test Engineer', how: 'built-in', common: 'tech',
    queries: ['QA engineer', 'SDET'], titles: ['qa', 'quality assurance', 'sdet', 'test engineer', 'automation engineer', 'software tester', 'test automation'],
    interview: ['SDET interview', 'QA interview'], reuse: ['unit-tests', 'ui-tests'],
    skills: [JAVA,
      k('selenium', 'Selenium', 'Testing', ['selenium', 'webdriver']),
      k('e2e', 'Cypress & Playwright', 'Testing', ['cypress', 'playwright']),
      k('appium', 'Mobile testing', 'Testing', ['appium', 'xcuitest', 'espresso']),
      k('api-tests', 'API testing', 'Testing', ['postman', 'rest assured', 'api testing']),
      k('manual', 'Test design', 'Testing', ['test cases', 'test plans', 'regression testing', 'manual testing', 'exploratory testing']),
      k('load', 'Performance testing', 'Testing', ['jmeter', 'load testing', 'performance testing', 'gatling', 'k6']),
    ],
  },
  {
    id: 'product-designer', title: 'Product Designer', how: 'built-in', common: 'any',
    queries: ['product designer', 'UX designer'], titles: ['product designer', 'ux designer', 'ui designer', 'ui/ux', 'ux/ui', 'interaction designer', 'visual designer', 'ux researcher'],
    interview: ['product designer interview'], reuse: ['accessibility', 'design-system', 'hig'],
    skills: [RESEARCH,
      k('figma', 'Figma', 'Tools', ['figma', 'sketch', 'adobe xd']),
      k('prototyping', 'Prototyping', 'Design', ['prototyping', 'prototypes', 'protopie', 'framer']),
      k('interaction', 'Interaction design', 'Design', ['interaction design', 'user flows', 'journey maps']),
      k('visual', 'Visual design', 'Design', ['visual design', 'typography', 'color theory', 'layout']),
      k('wireframes', 'Wireframing', 'Design', ['wireframes', 'wireframing', 'low-fidelity']),
      k('ia', 'Information architecture', 'Design', ['information architecture']),
      k('motion', 'Motion design', 'Design', ['motion design', 'micro-interactions', 'microinteractions']),
      k('portfolio', 'Portfolio & case studies', 'Craft', ['portfolio', 'case studies'], { soft: true }),
    ],
  },
  {
    id: 'product-manager', title: 'Product Manager', how: 'built-in', common: 'any',
    queries: ['product manager'], titles: ['product manager', 'product owner', 'product lead', 'group product manager'],
    interview: ['product manager interview'], reuse: ['analytics', 'feature-flags'],
    skills: [RESEARCH, SQL,
      k('roadmap', 'Roadmaps & prioritisation', 'Product', ['roadmap', 'roadmaps', 'prioritization', 'prioritisation', 'backlog']),
      k('metrics', 'Metrics & OKRs', 'Product', ['kpis', 'okrs', 'metrics', 'north star']),
      k('gtm', 'Go-to-market', 'Product', ['go-to-market', 'gtm', 'launches', 'product launches']),
      k('specs', 'PRDs & specs', 'Product', ['prd', 'prds', 'product requirements', 'user stories']),
      k('technical', 'Technical fluency', 'Product', ['apis', 'technical background', 'engineering teams']),
    ],
  },
];

/** The jobs offered before any search: iOS and the hand-made ones. */
export const OFFERED: RoleProfile[] = [IOS_PROFILE, ...BUILT_IN];

export function profileById(id: string): RoleProfile | undefined {
  return OFFERED.find(p => p.id === id);
}

// ── turning a profile into what the engine reads ─────────────────────────

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** Phrases as one pattern that matches each as a whole word, "c++" and ".net" included. */
export function phrases(list: string[]): RegExp | null {
  const words = [...new Set(list.map(w => w.trim().toLowerCase()).filter(w => w.length >= 2))].sort((a, b) => b.length - a.length);
  if (!words.length) return null;
  return new RegExp(`(?:^|[^a-z0-9+#])(?:${words.map(esc).join('|')})(?![a-z0-9+#])`, 'i');
}

/** The skill list a profile reads postings with. */
export function skillsOf(p: RoleProfile): Skill[] {
  if (p.how === 'ios') return IOS_SKILLS;
  const byId = new Map(IOS_SKILLS.map(s => [s.id, s]));
  const out = new Map<string, Skill>();
  for (const s of p.skills) {
    const re = phrases(s.aliases.length ? s.aliases : [s.label]);
    if (!re) continue;
    out.set(s.id, { id: s.id, label: s.label, group: s.group, re, words: (s.words?.length ? s.words : s.aliases).map(w => w.toLowerCase()), soft: s.soft, baseline: s.baseline, side: s.side });
  }
  for (const id of [...(p.reuse || []), ...(p.common === 'tech' ? COMMON_TECH : COMMON_ANY)]) {
    const s = byId.get(id);
    if (s && !out.has(id)) out.set(id, s);
  }
  return [...out.values()];
}

/** Titles that name a job of another kind, whatever else they say. */
const NOT_THE_JOB = /\b(?:recruit\w*|talent acquisition|sales|account executive|marketing)\b/i;

/** What says which postings are this job. */
export function matcherOf(p: RoleProfile): RoleMatch {
  if (p.how === 'ios') return roleOf;
  const yes = phrases(p.titles.length ? p.titles : [p.title]);
  const no = phrases(p.not || []);
  const own = NOT_THE_JOB.test(p.title);
  return title => {
    if (!yes || !yes.test(title)) return null;
    if (no?.test(title) || (!own && NOT_THE_JOB.test(title))) return null;
    return 'main';
  };
}

/** The pattern that finds the job in free text, as Hacker News's thread is read with. */
export function wordsOfJob(p: RoleProfile): RegExp | undefined {
  return p.how === 'ios' ? undefined : phrases(p.titles.length ? p.titles : [p.title]) || undefined;
}

/** A job as it was saved: the hand-made ones as this version writes them, any other as it was
 *  kept, and null for what is not a job. */
export function savedProfile(j: RoleProfile | null | undefined): RoleProfile | null {
  if (!j || typeof j.id !== 'string' || typeof j.title !== 'string' || !Array.isArray(j.titles)) return null;
  if (j.how === 'ios' || j.how === 'built-in') return profileById(j.id) || null;
  return { ...j, skills: Array.isArray(j.skills) ? j.skills : [], queries: Array.isArray(j.queries) && j.queries.length ? j.queries : [j.title], interview: Array.isArray(j.interview) ? j.interview : [] };
}

/** The roles of a profile a target can hold. */
export function rolesOf(p: RoleProfile): string[] {
  return p.how === 'ios' ? ['ios', 'mobile'] : ['main'];
}

/** The file a profile's jobs are kept in, so going back to a job finds them again. */
export function feedName(p: RoleProfile): string {
  return p.id === 'ios' ? '' : `-${slug(p.id)}`;
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'job';
}

/** A job typed in that is on no list: its own words are all there is to go on. */
export function typedProfile(title: string): RoleProfile {
  const t = title.trim();
  return { id: `job:${slug(t)}`, title: t, how: 'typed', queries: [t], titles: [t.toLowerCase()], skills: [], common: 'any', interview: [`${t} interview`] };
}

// ── ESCO ────────────────────────────────────────────────────────────────

const ESCO = 'https://ec.europa.eu/esco/api';

/** Occupations whose names start with what was typed, other names included. */
export function escoSuggestReq(text: string): Req {
  return { url: `${ESCO}/suggest2?text=${encodeURIComponent(text)}&type=occupation&language=en&limit=12&alt=true` };
}

/** Occupations that match what was typed anywhere in their names. */
export function escoSearchReq(text: string): Req {
  return { url: `${ESCO}/search?text=${encodeURIComponent(text)}&type=occupation&language=en&limit=12&full=false` };
}

export interface EscoHit { uri: string; title: string; hit: string }

export function readEscoHits(body: unknown): EscoHit[] {
  const rs = (body as { _embedded?: { results?: Record<string, unknown>[] } } | null)?._embedded?.results || [];
  const out: EscoHit[] = [];
  for (const r of rs) {
    if (typeof r.uri !== 'string' || typeof r.title !== 'string') continue;
    out.push({ uri: r.uri, title: r.title, hit: typeof r.searchHit === 'string' ? r.searchHit : r.title });
  }
  return out;
}

export function escoDetailReq(uri: string): Req {
  return { url: `${ESCO}/resource/occupation?uri=${encodeURIComponent(uri)}&language=en` };
}

/** "Swift (computer programming)" as a posting would write it: "swift". */
function cleanSkill(t: string): string {
  return t.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** An occupation read into a profile: its names to search and match by, its skills to read
 *  postings with. ESCO writes skills as tasks ("perform data cleansing"); the short ones,
 *  the names of things, are the ones a posting writes the same way. */
export function profileFromEsco(body: unknown, title?: string): RoleProfile | null {
  const d = body as { uri?: string; preferredLabel?: Record<string, string>; alternativeLabel?: Record<string, string[]>; _links?: Record<string, { title?: string; uri?: string }[]> } | null;
  if (!d?.uri) return null;
  const name = (title || d.preferredLabel?.en || '').trim();
  if (!name) return null;
  const alt = (d.alternativeLabel?.en || []).filter(a => a.split(' ').length <= 4);
  const skills: SkillSpec[] = [];
  const seen = new Set<string>();
  for (const [rel, group] of [['hasEssentialSkill', 'Essential'], ['hasOptionalSkill', 'Useful']] as const) {
    for (const s of d._links?.[rel] || []) {
      const label = cleanSkill(s.title || '');
      if (!label || label.split(' ').length > 3 || seen.has(label)) continue;
      seen.add(label);
      skills.push(k(`esco-${slug(label)}`, label.replace(/^\w/, c => c.toUpperCase()), group, [label]));
    }
  }
  const id = d.uri.split('/').pop() || slug(name);
  return {
    id: `esco:${id}`, title: name.replace(/^\w/, c => c.toUpperCase()), how: 'esco',
    // The shortest names search best: "district nurse" finds more than "nurse responsible
    // for general care".
    queries: [...new Set([name, ...alt].map(a => a.toLowerCase()))].filter((a, _i, all) => !(a.endsWith('s') && all.includes(a.slice(0, -1)))).sort((a, b) => a.split(' ').length - b.split(' ').length || a.length - b.length).slice(0, 2),
    titles: [...new Set([name, ...alt].map(a => a.toLowerCase().replace(/s$/, '')))],
    skills, common: 'any', interview: [`${name} interview`],
  };
}

// ── AI search ───────────────────────────────────────────────────────────

export const PROFILE_SYSTEM = [
  'You describe one job for a job-search engine. Search the web for current postings for it',
  'and read them. Report what the postings really say; never invent. Answer with one JSON',
  'object and nothing else.',
].join(' ');

export function profilePrompt(title: string, level: string, places: string): string {
  return [
    `The job: ${title}, at ${level} level, in ${places}.`,
    'Read 10 or more current postings for it, then answer with:',
    '{"queries": [2 short search terms a job board understands, best first],',
    ' "titles": [up to 12 lower-case phrases a posting title for this job contains, e.g. "data engineer"],',
    ' "not": [lower-case phrases of titles that look alike but are another job],',
    ' "interview": [2 search terms for interview write-ups],',
    ' "tech": true if it is a software job,',
    ' "skills": [30 to 45 of {"id": kebab-case, "label": short name, "group": short group name,',
    '   "aliases": [lower-case phrases postings use for it, 1 to 6],',
    '   "words": [lower-case words a study note about it would have in its title],',
    '   "soft": true for a way of working rather than a subject, "baseline": true for what every posting asks}]}',
    'The skills most asked for first.',
  ].join('\n');
}

const strs = (v: unknown, n: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim().slice(0, 80)).slice(0, n) : []);

/** The CLI's answer read into a profile for the job it was asked about, or null. */
export function readProfile(answer: string, base: RoleProfile): RoleProfile | null {
  const m = answer.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let d: Record<string, unknown>;
  try { d = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  const skills: SkillSpec[] = [];
  const seen = new Set<string>();
  for (const s of Array.isArray(d.skills) ? (d.skills as Record<string, unknown>[]) : []) {
    const label = typeof s.label === 'string' ? s.label.trim().slice(0, 50) : '';
    const aliases = strs(s.aliases, 6).map(a => a.toLowerCase());
    if (!label || !aliases.length) continue;
    const id = `ai-${slug(typeof s.id === 'string' ? s.id : label)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    skills.push(k(id, label, typeof s.group === 'string' && s.group.trim() ? s.group.trim().slice(0, 30) : 'Skills', aliases, {
      words: strs(s.words, 8).map(w => w.toLowerCase()), soft: s.soft === true, baseline: s.baseline === true,
    }));
  }
  const titles = strs(d.titles, 12).map(t => t.toLowerCase());
  if (skills.length < 5 || !titles.length) return null;
  return {
    id: base.id, title: base.title, how: 'ai',
    queries: strs(d.queries, 3).length ? strs(d.queries, 3) : base.queries,
    titles, not: strs(d.not, 12).map(t => t.toLowerCase()), skills,
    common: d.tech === true ? 'tech' : 'any',
    interview: strs(d.interview, 3).length ? strs(d.interview, 3) : base.interview,
  };
}

export const JOBS_SYSTEM = [
  'You find open job postings for one candidate. Search the web and open the postings.',
  'Report only postings you opened that are open now, with their real links. Never invent',
  'a company, a posting or a link. Answer with one JSON array and nothing else.',
].join(' ');

export function jobsPrompt(title: string, level: string, places: string, known: string[]): string {
  return [
    `Find up to 20 open postings for ${title}, at ${level} level, that someone in ${places} can take.`,
    'Look on company careers pages, LinkedIn, Naukri, Wellfound, Indeed and Instahyre. Newest first.',
    known.length ? `Leave out these companies' postings already known:\n${known.slice(0, 40).join(', ')}` : '',
    'Each item: {"company": string, "title": string, "place": string, "remote": boolean,',
    '"url": the posting itself, "posted": "YYYY-MM-DD" or "", "text": the requirements as written, up to 1200 characters}.',
  ].filter(Boolean).join('\n');
}

export interface FoundJob { company: string; title: string; place: string; remote: boolean; url: string; posted: number; text: string }

/** The CLI's answer read into postings. Anything without a company, a title and a link is left out. */
export function readJobs(answer: string): FoundJob[] {
  const m = answer.match(/\[[\s\S]*\]/);
  if (!m) return [];
  let rows: unknown;
  try { rows = JSON.parse(m[0]); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  const out: FoundJob[] = [];
  for (const r of rows as Record<string, unknown>[]) {
    const company = typeof r.company === 'string' ? r.company.trim() : '';
    const title = typeof r.title === 'string' ? r.title.trim() : '';
    const url = typeof r.url === 'string' ? r.url.trim() : '';
    if (!company || !title || !/^https?:\/\//.test(url)) continue;
    const posted = typeof r.posted === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.posted) ? Date.parse(r.posted) || 0 : 0;
    out.push({
      company: company.slice(0, 80), title: title.slice(0, 120), place: typeof r.place === 'string' ? r.place.slice(0, 120) : '',
      remote: r.remote === true, url, posted, text: typeof r.text === 'string' ? r.text.slice(0, 2000) : '',
    });
  }
  return out;
}
