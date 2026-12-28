/**
 * The id of every rule in the default set of the pinned gitleaks, 8.21.2, read
 * out of the image's embedded configuration (R85, D-R85-06). A rule a
 * configuration holds under one of these ids replaces the default rule, so
 * the secret the runtime seeds, which one default rule reports, shows nothing
 * of it. A conformance assertion reads the ids out of the pinned image and
 * fails when this list differs, so it moves with `SECRET_SCAN_IMAGE`.
 */
export const SECRET_SCAN_DEFAULT_RULES: readonly string[] = Object.freeze([
  '1password-service-account-token', 'adafruit-api-key', 'adobe-client-id', 'adobe-client-secret', 'age-secret-key', 'airtable-api-key',
  'algolia-api-key', 'alibaba-access-key-id', 'alibaba-secret-key', 'asana-client-id', 'asana-client-secret', 'atlassian-api-token',
  'authress-service-client-access-key', 'aws-access-token', 'azure-ad-client-secret', 'beamer-api-token', 'bitbucket-client-id',
  'bitbucket-client-secret', 'bittrex-access-key', 'bittrex-secret-key', 'clojars-api-token', 'cloudflare-api-key', 'cloudflare-global-api-key',
  'cloudflare-origin-ca-key', 'codecov-access-token', 'cohere-api-token', 'coinbase-access-token', 'confluent-access-token', 'confluent-secret-key',
  'contentful-delivery-api-token', 'curl-auth-header', 'curl-auth-user', 'databricks-api-token', 'datadog-access-token',
  'defined-networking-api-token', 'digitalocean-access-token', 'digitalocean-pat', 'digitalocean-refresh-token', 'discord-api-token',
  'discord-client-id', 'discord-client-secret', 'doppler-api-token', 'droneci-access-token', 'dropbox-api-token', 'dropbox-long-lived-api-token',
  'dropbox-short-lived-api-token', 'duffel-api-token', 'dynatrace-api-token', 'easypost-api-token', 'easypost-test-api-token', 'etsy-access-token',
  'facebook-access-token', 'facebook-page-access-token', 'facebook-secret', 'fastly-api-token', 'finicity-api-token', 'finicity-client-secret',
  'finnhub-access-token', 'flickr-access-token', 'flutterwave-encryption-key', 'flutterwave-public-key', 'flutterwave-secret-key',
  'flyio-access-token', 'frameio-api-token', 'freshbooks-access-token', 'gcp-api-key', 'generic-api-key', 'github-app-token',
  'github-fine-grained-pat', 'github-oauth', 'github-pat', 'github-refresh-token', 'gitlab-cicd-job-token', 'gitlab-deploy-token',
  'gitlab-feature-flag-client-token', 'gitlab-feed-token', 'gitlab-incoming-mail-token', 'gitlab-kubernetes-agent-token', 'gitlab-oauth-app-secret',
  'gitlab-pat', 'gitlab-ptt', 'gitlab-rrt', 'gitlab-runner-authentication-token', 'gitlab-scim-token', 'gitlab-session-cookie',
  'gitter-access-token', 'gocardless-api-token', 'grafana-api-key', 'grafana-cloud-api-token', 'grafana-service-account-token', 'harness-api-key',
  'hashicorp-tf-api-token', 'hashicorp-tf-password', 'heroku-api-key', 'hubspot-api-key', 'huggingface-access-token',
  'huggingface-organization-api-token', 'infracost-api-token', 'intercom-api-key', 'intra42-client-secret', 'jfrog-api-key', 'jfrog-identity-token',
  'jwt', 'jwt-base64', 'kraken-access-token', 'kubernetes-secret-yaml', 'kucoin-access-token', 'kucoin-secret-key', 'launchdarkly-access-token',
  'linear-api-key', 'linear-client-secret', 'linkedin-client-id', 'linkedin-client-secret', 'lob-api-key', 'lob-pub-api-key', 'mailchimp-api-key',
  'mailgun-private-api-token', 'mailgun-pub-key', 'mailgun-signing-key', 'mapbox-api-token', 'mattermost-access-token', 'messagebird-api-token',
  'messagebird-client-id', 'microsoft-teams-webhook', 'netlify-access-token', 'new-relic-browser-api-token', 'new-relic-insert-key',
  'new-relic-user-api-id', 'new-relic-user-api-key', 'npm-access-token', 'nuget-config-password', 'nytimes-access-token', 'octopus-deploy-api-key',
  'okta-access-token', 'openai-api-key', 'openshift-user-token', 'plaid-api-token', 'plaid-client-id', 'plaid-secret-key', 'planetscale-api-token',
  'planetscale-oauth-token', 'planetscale-password', 'postman-api-token', 'prefect-api-token', 'private-key', 'privateai-api-token',
  'pulumi-api-token', 'pypi-upload-token', 'rapidapi-access-token', 'readme-api-token', 'rubygems-api-token', 'scalingo-api-token',
  'sendbird-access-id', 'sendbird-access-token', 'sendgrid-api-token', 'sendinblue-api-token', 'sentry-access-token', 'shippo-api-token',
  'shopify-access-token', 'shopify-custom-access-token', 'shopify-private-app-access-token', 'shopify-shared-secret', 'sidekiq-secret',
  'sidekiq-sensitive-url', 'slack-app-token', 'slack-bot-token', 'slack-config-access-token', 'slack-config-refresh-token', 'slack-legacy-bot-token',
  'slack-legacy-token', 'slack-legacy-workspace-token', 'slack-user-token', 'slack-webhook-url', 'snyk-api-token', 'square-access-token',
  'squarespace-access-token', 'stripe-access-token', 'sumologic-access-id', 'sumologic-access-token', 'telegram-bot-api-token',
  'travisci-access-token', 'twilio-api-key', 'twitch-api-token', 'twitter-access-secret', 'twitter-access-token', 'twitter-api-key',
  'twitter-api-secret', 'twitter-bearer-token', 'typeform-api-token', 'vault-batch-token', 'vault-service-token', 'yandex-access-token',
  'yandex-api-key', 'yandex-aws-access-token', 'zendesk-secret-key',
]);

/** What the runtime holds of a gitleaks rule: the fields its report depends on, and nothing that hides a match. */
export interface SecretRule {
  readonly id: string;
  readonly regex: string;
  readonly entropy: number;
  readonly keywords: readonly string[];
  /** Read against the secret alone, as an allowlist with no `regexTarget` is (R113). */
  readonly stopwords: readonly string[];
}

/**
 * `generic-api-key` of the pinned gitleaks, 8.21.2, under an id of the
 * runtime's own, without the default rule's regexes, which read the rule's
 * whole match and so the name written before a secret (R118). With them,
 * `author_token = "…"` and `public_key = "…"` hide a value that
 * `service_token = "…"` shows. The runtime writes this rule into the
 * configuration of every secret scan, beside the default set. The id holds
 * `generic`: gitleaks drops a finding of such a rule where a rule whose id
 * does not hold it reports, on the same line, a secret that contains the
 * finding's, as it does for the default rule. So a GitHub token stays one
 * finding under `github-pat`, and another value beside it is still reported
 * (D-R118-01, D-R118-05). A
 * conformance assertion reads the default rule out of the pinned image and
 * fails when a field here differs, so this moves with `SECRET_SCAN_IMAGE`.
 * The stopwords leave out the two of the image's that are Greek names,
 * which no code may hold (I10): a value holding one is reported here where
 * the default rule would skip it, so the copy reports more, never less
 * (D-R118-04).
 */
export const GENERIC_SECRET_RULE: SecretRule = Object.freeze({
  id: 'generic-api-key-any-name',
  regex: String.raw`(?i)[\w.-]{0,10}?(?:access|auth|(?-i:[Aa]pi|API)|credential|creds|key|passwd|password|secret|token)(?:[ \t\w.-]{0,20})(?:[\s|']|[\s|"]){0,3}(?:=|>|:{1,3}=|\|\|:|<=|=>|:|\?=)(?:'|\"|\s|=|\x60){0,5}([\w.=-]{10,150})(?:['|\"|\n|\r|\s|\x60|;]|$)`,
  entropy: 3.5,
  keywords: Object.freeze([
    'access', 'api', 'auth', 'key', 'credential', 'creds', 'passwd', 'password', 'secret', 'token',
  ]),
  stopwords: Object.freeze([
    '000000', 'aaaaaa', 'about', 'abstract', 'academy', 'acces', 'account', 'act-', 'act.', 'act_', 'action', 'active', 'actively', 'activity',
    'adapter', 'add-', 'add.', 'add_', 'add-on', 'addon', 'addres', 'admin', 'adobe', 'advanced', 'adventure', 'agent', 'agile', 'air-',
    'air.', 'air_', 'ajax', 'akka', 'alert', 'alfred', 'algorithm', 'all-', 'all.', 'all_', 'alloy', 'alpha', 'amazon', 'amqp', 'analysi',
    'analytic', 'analyzer', 'android', 'angular', 'angularj', 'animate', 'animation', 'another', 'ansible', 'answer', 'ant-', 'ant.', 'ant_',
    'any-', 'any.', 'any_', 'apache', 'app-', 'app-', 'app.', 'app.', 'app_', 'app_', 'apple', 'arch', 'archive', 'archived', 'arduino',
    'array', 'art-', 'art.', 'art_', 'article', 'asp-', 'asp.', 'asp_', 'asset', 'async', 'atom', 'attention', 'audio', 'audit', 'aura',
    'auth', 'author', 'author', 'authorize', 'auto', 'automated', 'automatic', 'awesome', 'aws_', 'azure', 'back', 'backbone', 'backend',
    'backup', 'bar-', 'bar.', 'bar_', 'base', 'based', 'bash', 'basic', 'batch', 'been', 'beer', 'behavior', 'being', 'benchmark', 'best',
    'beta', 'better', 'big-', 'big.', 'big_', 'binary', 'binding', 'bit-', 'bit.', 'bit_', 'bitcoin', 'block', 'blog', 'board', 'book',
    'bookmark', 'boost', 'boot', 'bootstrap', 'bosh', 'bot-', 'bot.', 'bot_', 'bower', 'box-', 'box.', 'box_', 'boxen', 'bracket', 'branch',
    'bridge', 'browser', 'brunch', 'buffer', 'bug-', 'bug.', 'bug_', 'build', 'builder', 'building', 'buildout', 'buildpack', 'built',
    'bundle', 'busines', 'but-', 'but.', 'but_', 'button', 'cache', 'caching', 'cakephp', 'calendar', 'call', 'camera', 'campfire', 'can-',
    'can.', 'can_', 'canva', 'captcha', 'capture', 'card', 'carousel', 'case', 'cat-', 'cat.', 'cat_', 'category', 'center',
    'cento', 'challenge', 'change', 'changelog', 'channel', 'chart', 'chat', 'cheat', 'check', 'checker', 'chef', 'ches', 'chinese', 'chosen',
    'chrome', 'ckeditor', 'clas', 'classe', 'classic', 'clean', 'cli-', 'cli.', 'cli_', 'client', 'client', 'clojure', 'clone', 'closure',
    'cloud', 'club', 'cluster', 'cms-', 'cms_', 'coco', 'code', 'coding', 'coffee', 'color', 'combination', 'combo', 'command', 'commander',
    'comment', 'commit', 'common', 'community', 'compas', 'compiler', 'complete', 'component', 'composer', 'computer', 'computing', 'con-',
    'con.', 'con_', 'concept', 'conf', 'config', 'config', 'connect', 'connector', 'console', 'contact', 'container', 'contao', 'content',
    'contest', 'context', 'control', 'convert', 'converter', 'conway\'', 'cookbook', 'cookie', 'cool', 'copy', 'cordova', 'core', 'couchbase',
    'couchdb', 'countdown', 'counter', 'course', 'craft', 'crawler', 'create', 'creating', 'creator', 'credential', 'crm-', 'crm.', 'crm_',
    'cros', 'crud', 'csv-', 'csv.', 'csv_', 'cube', 'cucumber', 'cuda', 'current', 'currently', 'custom', 'daemon', 'dark', 'dart', 'dash',
    'dashboard', 'data', 'database', 'date', 'day-', 'day.', 'day_', 'dead', 'debian', 'debug', 'debug', 'debugger', 'deck', 'define', 'del-',
    'del.', 'del_', 'delete', 'demo', 'deploy', 'design', 'designer', 'desktop', 'detection', 'detector', 'dev-', 'dev.', 'dev_', 'develop',
    'developer', 'device', 'devise', 'diff', 'digital', 'directive', 'directory', 'discovery', 'display', 'django', 'dns-', 'dns_', 'doc-',
    'doc-', 'doc.', 'doc.', 'doc_', 'doc_', 'docker', 'docpad', 'doctrine', 'document', 'doe-', 'doe.', 'doe_', 'dojo', 'dom-', 'dom.', 'dom_',
    'domain', 'done', 'don\'t', 'dot-', 'dot.', 'dot_', 'dotfile', 'download', 'draft', 'drag', 'drill', 'drive', 'driven', 'driver', 'drop',
    'dropbox', 'drupal', 'dsl-', 'dsl.', 'dsl_', 'dynamic', 'easy', '_ec2_', 'ecdsa', 'eclipse', 'edit', 'editing', 'edition', 'editor',
    'element', 'emac', 'email', 'embed', 'embedded', 'ember', 'emitter', 'emulator', 'encoding', 'endpoint', 'engine', 'english', 'enhanced',
    'entity', 'entry', 'env_', 'episode', 'erlang', 'error', 'espresso', 'event', 'evented', 'example', 'example', 'exchange', 'exercise',
    'experiment', 'expire', 'exploit', 'explorer', 'export', 'exporter', 'expres', 'ext-', 'ext.', 'ext_', 'extended', 'extension', 'external',
    'extra', 'extractor', 'fabric', 'facebook', 'factory', 'fake', 'fast', 'feature', 'feed', 'fewfwef', 'ffmpeg', 'field', 'file', 'filter',
    'find', 'finder', 'firefox', 'firmware', 'first', 'fish', 'fix-', 'fix_', 'flash', 'flask', 'flat', 'flex', 'flexible', 'flickr', 'flow',
    'fluent', 'fluentd', 'fluid', 'folder', 'font', 'force', 'foreman', 'fork', 'form', 'format', 'formatter', 'forum', 'foundry', 'framework',
    'free', 'friend', 'friendly', 'front-end', 'frontend', 'ftp-', 'ftp.', 'ftp_', 'fuel', 'full', 'fun-', 'fun.', 'fun_', 'func', 'future',
    'gallery', 'game', 'gateway', 'gem-', 'gem.', 'gem_', 'gen-', 'gen.', 'gen_', 'general', 'generator', 'generic', 'genetic', 'get-',
    'get.', 'get_', 'getenv', 'getting', 'ghost', 'gist', 'git-', 'git.', 'git_', 'github', 'gitignore', 'gitlab', 'glas', 'gmail', 'gnome',
    'gnu-', 'gnu.', 'gnu_', 'goal', 'golang', 'gollum', 'good', 'google', 'gpu-', 'gpu.', 'gpu_', 'gradle', 'grail', 'graph', 'graphic',
    'great', 'grid', 'groovy', 'group', 'grunt', 'guard', 'gui-', 'gui.', 'gui_', 'guide', 'guideline', 'gulp', 'gwt-', 'gwt.', 'gwt_', 'hack',
    'hackathon', 'hacker', 'hacking', 'hadoop', 'haml', 'handler', 'hardware', 'has-', 'has_', 'hash', 'haskell', 'have', 'haxe', 'hello',
    'help', 'helper', 'here', 'hero', 'heroku', 'high', 'hipchat', 'history', 'home', 'homebrew', 'homepage', 'hook', 'host', 'hosting',
    'hot-', 'hot.', 'hot_', 'house', 'how-', 'how.', 'how_', 'html', 'http', 'hub-', 'hub.', 'hub_', 'hubot', 'human', 'icon', 'ide-', 'ide.',
    'ide_', 'idea', 'identity', 'idiomatic', 'image', 'impact', 'import', 'important', 'importer', 'impres', 'index', 'infinite', 'info',
    'injection', 'inline', 'input', 'inside', 'inspector', 'instagram', 'install', 'installer', 'instant', 'intellij', 'interface', 'internet',
    'interview', 'into', 'intro', 'ionic', 'iphone', 'ipython', 'irc-', 'irc_', 'iso-', 'iso.', 'iso_', 'issue', 'jade', 'jasmine', 'java',
    'jbos', 'jekyll', 'jenkin', 'jetbrains', 'job-', 'job.', 'job_', 'joomla', 'jpa-', 'jpa.', 'jpa_', 'jquery', 'json', 'just', 'kafka',
    'karma', 'kata', 'kernel', 'keyboard', 'kindle', 'kit-', 'kit.', 'kit_', 'kitchen', 'knife', 'koan', 'kohana', 'lab-', 'lab-', 'lab.',
    'lab.', 'lab_', 'lab_', 'lambda', 'lamp', 'language', 'laravel', 'last', 'latest', 'latex', 'launcher', 'layer', 'layout', 'lazy', 'ldap',
    'leaflet', 'league', 'learn', 'learning', 'led-', 'led.', 'led_', 'leetcode', 'les-', 'les.', 'les_', 'level', 'leveldb', 'lib-', 'lib.',
    'lib_', 'librarie', 'library', 'license', 'life', 'liferay', 'light', 'lightbox', 'like', 'line', 'link', 'linked', 'linkedin', 'linux',
    'lisp', 'list', 'lite', 'little', 'load', 'loader', 'local', 'location', 'lock', 'log-', 'log.', 'log_', 'logger', 'logging', 'logic',
    'login', 'logstash', 'longer', 'look', 'love', 'lua-', 'lua.', 'lua_', 'mac-', 'mac.', 'mac_', 'machine', 'made', 'magento', 'magic',
    'mail', 'make', 'maker', 'making', 'man-', 'man.', 'man_', 'manage', 'manager', 'manifest', 'manual', 'map-', 'map-', 'map.', 'map.',
    'map_', 'map_', 'mapper', 'mapping', 'markdown', 'markup', 'master', 'math', 'matrix', 'maven', 'md5', 'mean', 'media', 'mediawiki',
    'meetup', 'memcached', 'memory', 'menu', 'merchant', 'message', 'messaging', 'meta', 'metadata', 'meteor', 'method', 'metric', 'micro',
    'middleman', 'migration', 'minecraft', 'miner', 'mini', 'minimal', 'mirror', 'mit-', 'mit.', 'mit_', 'mobile', 'mocha', 'mock', 'mod-',
    'mod.', 'mod_', 'mode', 'model', 'modern', 'modular', 'module', 'modx', 'money', 'mongo', 'mongodb', 'mongoid', 'mongoose', 'monitor',
    'monkey', 'more', 'motion', 'moved', 'movie', 'mozilla', 'mqtt', 'mule', 'multi', 'multiple', 'music', 'mustache', 'mvc-', 'mvc.', 'mvc_',
    'mysql', 'nagio', 'name', 'native', 'need', 'neo-', 'neo.', 'neo_', 'nest', 'nested', 'net-', 'net.', 'net_', 'nette', 'network', 'new-',
    'new-', 'new.', 'new.', 'new_', 'new_', 'next', 'nginx', 'ninja', 'nlp-', 'nlp.', 'nlp_', 'node', 'nodej', 'nosql', 'not-', 'not.', 'not_',
    'note', 'notebook', 'notepad', 'notice', 'notifier', 'now-', 'now.', 'now_', 'number', 'oauth', 'object', 'objective', 'obsolete', 'ocaml',
    'octopres', 'official', 'old-', 'old.', 'old_', 'onboard', 'online', 'only', 'open', 'opencv', 'opengl', 'openshift', 'openwrt', 'option',
    'oracle', 'org-', 'org.', 'org_', 'origin', 'original', 'orm-', 'orm.', 'orm_', 'osx-', 'osx_', 'our-', 'our.', 'our_', 'out-', 'out.',
    'out_', 'output', 'over', 'overview', 'own-', 'own.', 'own_', 'pack', 'package', 'packet', 'page', 'page', 'panel', 'paper', 'paperclip',
    'para', 'parallax', 'parallel', 'parse', 'parser', 'parsing', 'particle', 'party', 'password', 'patch', 'path', 'pattern', 'payment',
    'paypal', 'pdf-', 'pdf.', 'pdf_', 'pebble', 'people', 'perl', 'personal', 'phalcon', 'phoenix', 'phone', 'phonegap', 'photo', 'php-',
    'php.', 'php_', 'physic', 'picker', 'pipeline', 'platform', 'play', 'player', 'please', 'plu-', 'plu.', 'plu_', 'plug-in', 'plugin',
    'plupload', 'png-', 'png.', 'png_', 'poker', 'polyfill', 'polymer', 'pool', 'pop-', 'pop.', 'pop_', 'popcorn', 'popup', 'port', 'portable',
    'portal', 'portfolio', 'post', 'power', 'powered', 'powerful', 'prelude', 'pretty', 'preview', 'principle', 'print', 'pro-', 'pro.',
    'pro_', 'problem', 'proc', 'product', 'profile', 'profiler', 'program', 'progres', 'project', 'protocol', 'prototype', 'provider', 'proxy',
    'public', 'pull', 'puppet', 'pure', 'purpose', 'push', 'pusher', 'pyramid', 'python', 'quality', 'query', 'queue', 'quick', 'rabbitmq',
    'rack', 'radio', 'rail', 'railscast', 'random', 'range', 'raspberry', 'rdf-', 'rdf.', 'rdf_', 'react', 'reactive', 'read', 'reader',
    'readme', 'ready', 'real', 'reality', 'real-time', 'realtime', 'recipe', 'recorder', 'red-', 'red.', 'red_', 'reddit', 'redi', 'redmine',
    'reference', 'refinery', 'refresh', 'registry', 'related', 'release', 'remote', 'rendering', 'repo', 'report', 'request', 'require',
    'required', 'requirej', 'research', 'resource', 'response', 'resque', 'rest', 'restful', 'resume', 'reveal', 'reverse', 'review', 'riak',
    'rich', 'right', 'ring', 'robot', 'role', 'room', 'router', 'routing', 'rpc-', 'rpc.', 'rpc_', 'rpg-', 'rpg.', 'rpg_', 'rspec', 'ruby-',
    'ruby.', 'ruby_', 'rule', 'run-', 'run.', 'run_', 'runner', 'running', 'runtime', 'rust', 'rvm-', 'rvm.', 'rvm_', 'salt', 'sample',
    'sample', 'sandbox', 'sas-', 'sas.', 'sas_', 'sbt-', 'sbt.', 'sbt_', 'scala', 'scalable', 'scanner', 'schema', 'scheme', 'school',
    'science', 'scraper', 'scratch', 'screen', 'script', 'scroll', 'scs-', 'scs.', 'scs_', 'sdk-', 'sdk.', 'sdk_', 'sdl-', 'sdl.', 'sdl_',
    'search', 'secure', 'security', 'see-', 'see.', 'see_', 'seed', 'select', 'selector', 'selenium', 'semantic', 'sencha', 'send',
    'sentiment', 'serie', 'server', 'service', 'session', 'set-', 'set.', 'set_', 'setting', 'setting', 'setup', 'sha1', 'sha2', 'sha256',
    'share', 'shared', 'sharing', 'sheet', 'shell', 'shield', 'shipping', 'shop', 'shopify', 'shortener', 'should', 'show', 'showcase', 'side',
    'silex', 'simple', 'simulator', 'single', 'site', 'skeleton', 'sketch', 'skin', 'slack', 'slide', 'slider', 'slim', 'small', 'smart',
    'smtp', 'snake', 'snapshot', 'snippet', 'soap', 'social', 'socket', 'software', 'solarized', 'solr', 'solution', 'solver', 'some', 'soon',
    'source', 'space', 'spark', 'spatial', 'spec', 'sphinx', 'spine', 'spotify', 'spree', 'spring', 'sprite', 'sql-', 'sql.', 'sql_', 'sqlite',
    'ssh-', 'ssh.', 'ssh_', 'stack', 'staging', 'standard', 'stanford', 'start', 'started', 'starter', 'startup', 'stat', 'statamic', 'state',
    'static', 'statistic', 'statsd', 'statu', 'steam', 'step', 'still', 'stm-', 'stm.', 'stm_', 'storage', 'store', 'storm', 'story',
    'strategy', 'stream', 'streaming', 'string', 'stripe', 'structure', 'studio', 'study', 'stuff', 'style', 'sublime', 'sugar', 'suite',
    'summary', 'super', 'support', 'supported', 'svg-', 'svg.', 'svg_', 'svn-', 'svn.', 'svn_', 'swagger', 'swift', 'switch', 'switcher',
    'symfony', 'symphony', 'sync', 'synopsi', 'syntax', 'system', 'system', 'tab-', 'tab-', 'tab.', 'tab.', 'tab_', 'tab_', 'table', 'tag-',
    'tag-', 'tag.', 'tag.', 'tag_', 'tag_', 'talk', 'target', 'task', 'tcp-', 'tcp.', 'tcp_', 'tdd-', 'tdd.', 'tdd_', 'team', 'tech',
    'template', 'term', 'terminal', 'testing', 'tetri', 'text', 'textmate', 'theme', 'theory', 'three', 'thrift', 'time', 'timeline', 'timer',
    'tiny', 'tinymce', 'tip-', 'tip.', 'tip_', 'title', 'todo', 'todomvc', 'token', 'tool', 'toolbox', 'toolkit', 'top-', 'top.', 'top_',
    'tornado', 'touch', 'tower', 'tracker', 'tracking', 'traffic', 'training', 'transfer', 'translate', 'transport', 'tree', 'trello', 'try-',
    'try.', 'try_', 'tumblr', 'tut-', 'tut.', 'tut_', 'tutorial', 'tweet', 'twig', 'twitter', 'type', 'typo', 'ubuntu', 'uiview', 'ultimate',
    'under', 'unit', 'unity', 'universal', 'unix', 'update', 'updated', 'upgrade', 'upload', 'uploader', 'uri-', 'uri.', 'uri_', 'url-',
    'url.', 'url_', 'usage', 'usb-', 'usb.', 'usb_', 'use-', 'use.', 'use_', 'used', 'useful', 'user', 'using', 'util', 'utilitie', 'utility',
    'vagrant', 'validator', 'value', 'variou', 'varnish', 'version', 'via-', 'via.', 'via_', 'video', 'view', 'viewer', 'vim-', 'vim.', 'vim_',
    'vimrc', 'virtual', 'vision', 'visual', 'vpn', 'want', 'warning', 'watch', 'watcher', 'wave', 'way-', 'way.', 'way_', 'weather', 'web-',
    'web_', 'webapp', 'webgl', 'webhook', 'webkit', 'webrtc', 'website', 'websocket', 'welcome', 'welcome', 'what', 'what\'', 'when', 'where',
    'which', 'why-', 'why.', 'why_', 'widget', 'wifi', 'wiki', 'win-', 'win.', 'win_', 'window', 'wip-', 'wip.', 'wip_', 'within', 'without',
    'wizard', 'word', 'wordpres', 'work', 'worker', 'workflow', 'working', 'workshop', 'world', 'wrapper', 'write', 'writer', 'writing',
    'written', 'www-', 'www.', 'www_', 'xamarin', 'xcode', 'xml-', 'xml.', 'xml_', 'xmpp', 'xxxxxx', 'yahoo', 'yaml', 'yandex', 'yeoman',
    'yet-', 'yet.', 'yet_', 'yii-', 'yii.', 'yii_', 'youtube', 'yui-', 'yui.', 'yui_', 'zend', 'zero', 'zip-', 'zip.', 'zip_', 'zsh-', 'zsh.',
    'zsh_',
  ]),
});
