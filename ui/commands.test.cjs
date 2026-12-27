// Run with node --test commands.test.cjs. Does not start the CLI.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { command, parseCatalog, parseResults } = require('./web/commands.js');
const user = 'Player_1';
const cases = [
  ['discover', {}, ['discover', '--json', '--watch']],
  [
    'preview',
    { host: '192.168.1.4:7878', name: 'coop' },
    ['preview', '192.168.1.4:7878', '--name', 'coop'],
  ],
  [
    'connect',
    { host: '192.168.1.4:7878', name: 'coop', user, review: 'digest' },
    ['run', '--connect', '192.168.1.4:7878', '--name', 'coop', '--username', user, '--review', 'digest'],
  ],
  [
    'share',
    { version: 'latest', user, visible: true, label: 'Mi partida' },
    ['run', 'latest', '--username', user, '--open', '--announce', 'Mi partida'],
  ],
  [
    'share',
    { version: 'latest', user, visible: false, label: 'Mi partida' },
    ['run', 'latest', '--username', user, '--open'],
  ],
  ['versions', {}, ['versions']],
  ['install', { version: 'latest' }, ['install', 'latest']],
  ['install', { version: '1.18', alias: 'Mis mods' }, ['install', '1.18', '--alias', 'Mis mods']],
  [
    'play',
    { version: '26.4.1', user, alias: 'dev' },
    ['run', '26.4.1', '--alias', 'dev', '--username', user],
  ],
  ['share', { version: 'latest', user }, ['run', 'latest', '--username', user, '--open']],
  [
    'share',
    { version: '1.18', alias: 'mods', user, host: '127.0.0.1:7878' },
    ['run', '1.18', '--alias', 'mods', '--username', user, '--open', '127.0.0.1:7878'],
  ],
  [
    'connect',
    { host: '192.168.1.2', name: 'red', user, alias: 'ignored' },
    ['run', '--connect', '192.168.1.2', '--name', 'red', '--username', user],
  ],
  ['create', { name: 'demo' }, ['create', 'mod', 'demo']],
  [
    'create',
    { name: 'demo', version: 'latest', fabric: '0.20.1' },
    ['create', 'mod', 'demo', '--version', 'latest', '--fabric', '0.20.1'],
  ],
  ['clone', { url: 'git@github.com:user/demo.git' }, ['clone', 'mod', 'git@github.com:user/demo.git']],
  ['build', { name: 'demo', bump: 'major' }, ['build', 'mod', 'demo', '--major']],
  ['build', { cwd: 'C:/demo', bump: 'minor' }, ['build', 'mod', '--minor']],
  ['build', { cwd: 'C:/demo' }, ['build', 'mod']],
  ['deploy', { name: 'demo', alias: 'mi mundo' }, ['install', 'mod', 'demo', '--alias', 'mi mundo']],
  ['deploy', { cwd: 'C:/demo' }, ['install', 'mod']],
  ['test', { cwd: 'C:/demo' }, ['test', 'mod']],
  ['test', { name: 'demo' }, ['test', 'mod', 'demo']],
  [
    'search',
    { term: 'a b', target: 'dev', all: true },
    ['search', 'mod', 'a b', '--version', 'dev', '--mod-versions'],
  ],
  [
    'download',
    { term: 'a', target: 'dev', release: '1.2+26' },
    ['download', 'mod', 'a', '--version', 'dev', '--mod-version', '1.2+26'],
  ],
  ['download', { term: 'a' }, ['download', 'mod', 'a']],
  ['list', {}, ['list', 'mods']],
  ['list', { target: 'dev' }, ['list', 'mods', '--version', 'dev']],
  ['remove', { term: 'a.jar', target: 'dev' }, ['uninstall', 'mod', 'a.jar', '--version', 'dev']],
  ['configure-path', {}, ['configure-path']],
  ['unset-path', {}, ['unset-path']],
  ['--help', {}, ['--help']],
];
for (const [action, args, expected] of cases) {
  test(expected.join(' '), () => assert.deepEqual(command(action, args), expected));
}
test('Invalid fields do not form commands', () => {
  for (const [a, p] of [
    ['play', { user: 'un espacio', version: 'latest' }],
    ['play', { user, version: '..' }],
    ['connect', { user, host: 'x' }],
    ['install', { version: '1.18', alias: '..\\a' }],
    ['clone', { url: '--upload-pack=abc' }],
    ['remove', { term: '../x' }],
    ['invalid', {}],
  ]) {
    assert.throws(() => command(a, p));
  }
});
test('Version output', () => {
  assert.deepEqual(parseCatalog(['Minecraft 1.2-rc-1 - Fabric 0.2.1']), [
    { version: '1.2-rc-1', fabric: '0.2.1' },
  ]);
});
test('Modrinth output', () => {
  assert.deepEqual(parseResults(['Mod (Fabric) (mod) - Compatible', 'description - versions: 1, 2']), [
    { title: 'Mod (Fabric)', slug: 'mod', description: 'Compatible description', versions: ['1', '2'] },
  ]);
});
