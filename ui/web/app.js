'use strict';
const $ = (s) => document.querySelector(s);
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  );
const icon = (name, size = 18) =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
  icons[name] +
  '</svg>';
function button(action, label, symbol = '', cls = '', value = '', title = '', disabled = false) {
  return (
    '<button type="button" data-act="' +
    action +
    '" data-value="' +
    esc(value) +
    '" class="' +
    cls +
    '" ' +
    (title ? 'title="' + esc(title) + '" aria-label="' + esc(title) + '" ' : '') +
    (disabled ? 'disabled' : '') +
    '>' +
    (symbol ? icon(symbol) : '') +
    esc(label) +
    '</button>'
  );
}
const ib = (action, symbol, title, value = '', cls = '') =>
  button(action, '', symbol, 'icon ' + cls, value, title);
const textInput = (name, label, placeholder = '', value = '', required = false, attrs = '') =>
  '<label>' +
  esc(label) +
  '<input autocomplete="off" spellcheck="false" name="' +
  name +
  '" placeholder="' +
  esc(placeholder) +
  '" value="' +
  esc(value) +
  '" ' +
  (required ? 'required ' : '') +
  attrs +
  '></label>';
const choose = (name, label, values, selected = '') =>
  '<label>' +
  esc(label) +
  '<select name="' +
  name +
  '">' +
  values
    .map(
      ([v, t]) =>
        '<option value="' +
        esc(v) +
        '" ' +
        (v === selected ? 'selected' : '') +
        '>' +
        esc(t) +
        '</option>',
    )
    .join('') +
  '</select></label>';
const check = (name, text, on = false) =>
  '<label class="check"><input type="checkbox" name="' +
  name +
  '" ' +
  (on ? 'checked' : '') +
  '>' +
  esc(text) +
  '</label>';
const note = (body, warn = false) =>
  '<div class="note' +
  (warn ? ' warn' : '') +
  '">' +
  icon(warn ? 'TriangleAlert' : 'CircleHelp', 17) +
  '<span>' +
  body +
  '</span></div>';
const tag = (t) => '<span class="tag">' + esc(t) + '</span>';
const empty = (sym, title, body = '', action = '') =>
  '<div class="empty">' +
  icon(sym, 34) +
  '<h3>' +
  esc(title) +
  '</h3><p>' +
  esc(body) +
  '</p>' +
  action +
  '</div>';
const intro = (title, body, actions = '') =>
  '<div class="intro"><div><h1>' +
  esc(title) +
  '</h1><p>' +
  esc(body) +
  '</p></div><div class="row">' +
  actions +
  '</div></div>';
const tabs = (act, values, current) =>
  '<div class="tabs">' +
  values.map(([id, label]) => button(act, label, '', current === id ? 'on' : '', id)).join('') +
  '</div>';
const info = (title, body) =>
  '<div class="info"><strong>' + esc(title) + '</strong><small>' + esc(body) + '</small></div>';
const macBridge = window.webkit?.messageHandlers?.clearLauncher;
const send = (type, values = {}) =>
  (macBridge ?? window.chrome.webview).postMessage({ type, ...values });
const load = (key, fallback = '') => localStorage.getItem(key) ?? fallback;
const save = (key, value) => localStorage.setItem(key, value);
const navItems = [
  ['home', 'Inicio', 'House'],
  ['versions', 'Versiones', 'Layers3'],
  ['mods', 'Mods', 'Blocks'],
  ['studio', 'Taller', 'Hammer'],
  ['lan', 'Red LAN', 'Radio'],
];
const titles = {
  preview: 'Revisando sesión LAN',
  versions: 'Consultando versiones',
  install: 'Instalando Minecraft',
  play: 'Minecraft',
  share: 'Minecraft en LAN',
  connect: 'Sesión en LAN',
  create: 'Creando proyecto',
  clone: 'Clonando proyecto',
  build: 'Compilando mod',
  deploy: 'Instalando mod',
  test: 'Prueba de mod',
  search: 'Buscando en Modrinth',
  download: 'Descargando mod',
  list: 'Leyendo mods',
  remove: 'Desinstalando mod',
  'configure-path': 'Configurando PATH',
  'unset-path': 'Quitando enlace',
  '--help': 'Ayuda',
};
let state = { games: [], projects: [], available: false },
  user = load('user'),
  key = load('game'),
  page = 'home';
let versionTab = 'installed',
  modTab = 'search',
  lanTab = 'host',
  filter = '',
  query = '',
  includeReleases = false;
let catalog = JSON.parse(load('catalog', '[]')),
  results = null,
  installed = null,
  selectedProject = '',
  modTarget = null;
let dialogAction = '',
  seq = 0,
  writeJob = null,
  toastTimer,
  lastError = '',
  history = [],
  initialized = false;
const jobs = new Map();
const current = () => state.games.find((g) => g.key === key);
const pending = (action) => [...jobs.values()].some((j) => j.action === action);
const fmt = (g) => g.version + ' · ' + g.alias;
const describe = (g) => 'Fabric ' + (g.fabric || '') + (g.alias === 'default' ? '' : '  ·  ' + g.alias);
const gameParams = () => ({
  version: current()?.version,
  alias: current()?.alias === 'default' ? '' : current()?.alias,
  user,
});
function targetFor(g) {
  if (!g) return '';
  return g.alias === 'default' ? g.version : g.alias;
}
function getTarget() {
  return modTarget ?? targetFor(current());
}
function applySelection(k) {
  key = k;
  save('game', k);
  modTarget = null;
  results = installed = null;
  lastError = '';
  render();
  if (page === 'mods' && modTab === 'installed') runList();
}
function toast(message, error = false) {
  const el = $('#toast');
  clearTimeout(toastTimer);
  el.hidden = false;
  el.className = error ? 'error' : '';
  el.innerHTML =
    icon(error ? 'CircleAlert' : 'CircleCheck') +
    '<span>' +
    esc(message) +
    '</span>' +
    ib('logs', 'SquareTerminal', 'Ver registro');
  toastTimer = setTimeout(() => (el.hidden = true), error ? 8500 : 4000);
}
function problem(message) {
  if ($('#modal').open && $('#form-error')) $('#form-error').textContent = message;
  else toast(message, true);
}
function log(line) {
  history.push(line.replace(/(https?:\/\/)[^/\s@]+@/g, '$1***@'));
  if (history.length > 2400) history.splice(0, 400);
}
function logs() {
  show(
    'Registro de actividad',
    'SquareTerminal',
    '<pre id="log"></pre><div class="actions">' +
      button('clear', 'Limpiar', 'Trash2') +
      button('help', 'Ayuda de la CLI', 'CircleHelp') +
      button('dismiss', 'Cerrar', '', 'primary') +
      '</div>',
    'logs',
  );
  updateLog();
}
function updateLog() {
  const box = $('#log');
  if (box) {
    box.textContent = history.join('\n') || 'Aquí aparecerá la salida de Clear Launcher.';
    box.scrollTop = box.scrollHeight;
  }
}
function run(action, params = {}, done) {
  const readonly = ['preview', 'versions', 'search', 'list', '--help'].includes(action);
  if (!state.available) return problem('No se encontró el ejecutable de Clear Launcher.');
  if (writeJob && !readonly) return problem('Espera a que termine la tarea activa o cierra el juego.');
  if (readonly && pending(action)) return problem('La consulta ya está en curso.');
  let args;
  try {
    args = command(action, params);
  } catch (e) {
    problem(e.message);
    return false;
  }
  if (dialogAction !== 'logs') closeDialog();
  const job = { id: ++seq, action, params, done, lines: [], err: '', readonly };
  if (!readonly) {
    writeJob = job;
    updateDiscovery();
  }
  jobs.set(seq, job);
  lastError = '';
  log('\n› clear-launcher ' + args.map((v) => (/\s/.test(v) ? JSON.stringify(v) : v)).join(' '));
  send('run', { id: seq, args, cwd: params.cwd || '' });
  renderStrip();
  renderBar();
  updateLog();
  return true;
}
function finish(job, event) {
  jobs.delete(job.id);
  if (writeJob === job) writeJob = null;
  log('← Código de salida ' + event.code);
  if (event.error) log(event.error);
  if (event.code !== 0) {
    lastError = event.error || job.err || 'El proceso finalizó con errores.';
    toast(lastError, true);
    if (!job.readonly) send('sync');
  } else {
    if (!job.readonly) {
      if (['deploy', 'connect', 'download', 'remove'].includes(job.action)) installed = null;
      if (job.action === 'install') {
        let m = /Installed (\S+)/.exec(job.lines.join(' '));
        if (m) {
          key = 'game/' + m[1] + '/' + (job.params.alias || 'default');
          modTarget = installed = results = null;
          versionTab = 'installed';
        }
      }
      send('sync');
      toast(
        {
          install: 'Instalación completada',
          play: 'Minecraft se cerró',
          share: 'Sesión finalizada',
          connect: 'Sesión finalizada',
          test: 'Prueba terminada',
          create: 'Proyecto creado',
          clone: 'Proyecto clonado',
          build: 'Compilación completada',
          deploy: 'Mod instalado',
          download: 'Mod descargado',
          remove: 'Mod desinstalado',
          'configure-path': 'Enlace configurado',
          'unset-path': 'Enlace eliminado',
        }[job.action],
      );
    }
    job.done?.(job.lines);
  }
  if (page === 'versions' || page === 'mods') renderScreen(true);
  if (page === 'lan') updateDiscovery();
  renderStrip();
  renderBar();
}
function receive({ data: m }) {
  if (m.type === 'state') {
    state = m;
    if (!user) user = state.user.replace(/[^a-z0-9_]/gi, '') || 'Jugador';
    if (!current()) key = (state.games.find((g) => g.complete) || state.games[0])?.key || '';
    if (key) save('game', key);
    if (!initialized && !current()) versionTab = 'catalog';
    initialized = true;
    render(true);
    if (
      page === 'mods' &&
      modTab === 'installed' &&
      installed === null &&
      !pending('list') &&
      !lastError
    )
      runList();
  }
  if (m.type === 'picked') {
    selectedProject = m.path;
    projectDialog();
  }
  if (m.type === 'error') problem(m.message);
  if (m.type === 'events') {
    for (const item of m.data) {
      if (item.id === watchId) {
        discoveryEvent(item);
        continue;
      }
      const job = jobs.get(item.id);
      if (!job) continue;
      if (item.code !== undefined) {
        finish(job, item);
        continue;
      }
      const line = item.line.replace(/\x1b\[[0-9;]*m/g, '');
      log(line);
      if (item.stderr && line.trim()) job.err = line.replace(/^clear-launcher:\s*/, '');
      else if (!item.stderr && ['preview', 'search', 'list', 'versions', 'install'].includes(job.action))
        job.lines.push(line);
    }
    updateLog();
  }
}
function render() {
  $('#nav').innerHTML = navItems
    .map(([id, name, iconName]) => button('nav', name, iconName, page === id ? 'active' : '', id))
    .join('');
  renderScreen(true);
  renderStrip();
  renderBar();
}
function renderBar() {
  const g = current();
  const running = writeJob && ['play', 'share', 'connect', 'test'].includes(writeJob.action);
  const playLabel = running ? 'EN JUEGO' : writeJob ? 'EN CURSO' : !g ? 'INSTALAR' : 'JUGAR';
  $('#bar').innerHTML =
    '<button class="slot player" data-act="player" title="Editar jugador">' +
    '<span class="portrait">' +
    fox +
    '</span><span><small>Jugador</small><b>' +
    esc(user || '…') +
    '</b></span>' +
    icon('Pencil', 16) +
    '</button>' +
    '<button class="slot version" data-act="picker" title="Seleccionar instalación">' +
    grass +
    '<span><small>' +
    (g ? esc(describe(g)) : 'Versión') +
    '</small><b>' +
    esc(g ? g.version : 'Seleccionar') +
    '</b></span>' +
    icon('ChevronDown', 19) +
    '</button>' +
    '<button class="play" data-act="play" ' +
    (writeJob || !state.available ? 'disabled' : '') +
    '>' +
    (writeJob
      ? icon('LoaderCircle', 24)
      : '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M4 3Q4 1 6 2L21 11Q23 12 21 13L6 22Q4 23 4 21Z"/></svg>') +
    playLabel +
    '</button>' +
    '<div class="quick">' +
    ib('folder', 'FolderOpen', 'Abrir carpeta de la instalación', g?.key || 'root') +
    ib('settings', 'Settings', 'Ajustes') +
    '</div>';
}
function renderStrip() {
  const job = writeJob || [...jobs.values()][0];
  const g = current();
  let label = job
    ? titles[job.action] +
      (['play', 'share', 'connect', 'test'].includes(job.action) ? ' en ejecución' : '…')
    : !initialized
      ? 'Leyendo instalaciones…'
      : !state.available
        ? 'Falta el ejecutable de la CLI'
        : lastError
          ? 'Error en la última tarea'
          : !g
            ? 'Selecciona una versión para instalar'
            : !g.complete
              ? 'Instalación incompleta'
              : 'Listo para jugar';
  $('#strip').className = job ? 'busy' : !state.available || lastError || !g?.complete ? 'warning' : '';
  $('#strip').innerHTML =
    '<div class="status" role="status"><i></i>' +
    esc(label) +
    '</div>' +
    button('logs', 'Registro', 'SquareTerminal', 'logbtn');
}
function go(next) {
  closeDialog();
  if (next !== 'lan') stopDiscovery();
  page = next;
  render();
  $('#screen').scrollTop = 0;
  if (page === 'versions' && versionTab === 'catalog' && !catalog.length && !pending('versions'))
    fetchCatalog();
  if (page === 'mods' && modTab === 'installed' && installed === null && !pending('list')) runList();
}
function renderScreen(preserve = false) {
  const box = $('#screen');
  box.hidden = page === 'home';
  $('#landscape').classList.toggle('dim', page !== 'home');
  if (box.hidden) {
    box.innerHTML = '';
    return;
  }
  const old = box.scrollTop;
  const before = box.contains(document.activeElement) ? document.activeElement : null;
  const pos = before?.selectionStart;
  const contents = { versions: versionsPage, mods: modsPage, studio: studioPage, lan: lanPage };
  box.innerHTML = '<section>' + contents[page]() + '</section>';
  updateDiscovery();
  if (preserve) {
    box.scrollTop = old;
    if (before?.name) {
      const after = box.querySelector('[name="' + before.name + '"]');
      if (after) {
        after.focus({ preventScroll: true });
        if (pos != null) after.setSelectionRange(pos, pos);
      }
    }
  } else box.scrollTop = 0;
}

function fetchCatalog() {
  if (
    run('versions', {}, (lines) => {
      catalog = parseCatalog(lines);
      save('catalog', JSON.stringify(catalog));
      if (!catalog.length) toast('La CLI no devolvió versiones reconocibles.', true);
    })
  )
    renderScreen(true);
}
function gameRows(picker = false) {
  return (
    state.games
      .map(
        (g) =>
          '<div class="item">' +
          grass +
          info('Minecraft ' + g.version, 'Fabric ' + (g.fabric || '—') + ' · ' + g.alias) +
          (!g.complete ? tag('Incompleta') : '') +
          (!picker ? ib('folder', 'FolderOpen', 'Abrir carpeta', g.key) : '') +
          button(
            'select',
            g.key === key ? 'Seleccionada' : 'Seleccionar',
            g.key === key ? 'Check' : '',
            g.key === key ? 'good' : '',
            g.key,
          ) +
          '</div>',
      )
      .join('') || empty('Layers3', 'Sin instalaciones', 'Elige una versión de Minecraft para empezar.')
  );
}
function versionRows() {
  if (pending('versions') && !catalog.length) return empty('LoaderCircle', 'Consultando Fabric…');
  const matches = catalog.filter((g) =>
    (g.version + ' ' + g.fabric).toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    matches
      .map(
        (g) =>
          '<div class="item">' +
          icon('Box', 24) +
          info('Minecraft ' + g.version, 'Fabric ' + g.fabric) +
          (state.games.some((v) => v.version === g.version) ? tag('Local') : '') +
          button('install', 'Instalar', 'Download', '', g.version) +
          '</div>',
      )
      .join('') ||
    empty(
      'Search',
      catalog.length ? 'Sin coincidencias' : 'Catálogo vacío',
      '',
      button('refresh', 'Actualizar', 'RefreshCw'),
    )
  );
}
function versionsPage() {
  const local = versionTab === 'installed';
  return (
    intro(
      'Versiones',
      'Gestiona tus instalaciones de Minecraft con Fabric.',
      button('launch', 'Iniciar por versión', 'Play') +
        button('install', 'Nueva instalación', 'Plus', 'primary', 'latest'),
    ) +
    '<div class="filters">' +
    tabs(
      'version-tab',
      [
        ['installed', 'Instaladas (' + state.games.length + ')'],
        ['catalog', 'Catálogo de Fabric'],
      ],
      versionTab,
    ) +
    (local ? '' : textInput('filter', '', 'Filtrar versiones', filter)) +
    ib('refresh', 'RefreshCw', 'Actualizar') +
    '</div>' +
    '<div class="list" id="versions-list">' +
    (local ? gameRows() : versionRows()) +
    '</div>'
  );
}
function runList() {
  const target = getTarget();
  installed = null;
  if (
    run('list', { target }, (lines) => {
      if (getTarget() === target) installed = lines.filter(Boolean);
    })
  )
    renderScreen(true);
}
function targetWarning() {
  const v = getTarget();
  if (!v) return 'La CLI elegirá la primera instalación con el alias default.';
  const games = state.games;
  if (
    games.filter((g) => g.alias === v).length > 1 ||
    (games.some((g) => g.alias === v) && games.some((g) => g.version === v))
  )
    return 'Destino ambiguo. La CLI prioriza versiones y elige la primera coincidencia de alias. Revisa la instalación antes de modificarla.';
  return '';
}
function destination() {
  return (
    '<div class="destination">' +
    icon('HardDrive', 17) +
    'Destino <b>' +
    esc(getTarget() || 'Automático') +
    '</b></div>' +
    (targetWarning() ? note(targetWarning(), true) : '')
  );
}
function modsPage() {
  let installedTab = modTab === 'installed';
  let body = '';
  if (installedTab) {
    body =
      '<div class="filters">' +
      button('list', 'Actualizar', 'RefreshCw') +
      button('remove', 'Quitar por nombre', 'Trash2') +
      (getTarget() === targetFor(current()) && current()
        ? button('folder', 'Carpeta de mods', 'FolderOpen', '', current().key + '/mods')
        : '') +
      '</div>';
    body += pending('list')
      ? empty('LoaderCircle', 'Leyendo instalación…')
      : installed === null
        ? empty('Package', 'No se pudo leer la lista', 'Consulta el registro o comprueba el destino.')
        : installed.length
          ? '<div class="list">' +
            installed
              .map(
                (mod) =>
                  '<div class="item">' +
                  icon('Package', 22) +
                  info(mod, getTarget() || 'Automático') +
                  button('remove', 'Desinstalar', 'Trash2', '', mod) +
                  '</div>',
              )
              .join('') +
            '</div>'
          : empty(
              'Blocks',
              'Todavía no hay mods',
              'Explora el catálogo o instala un proyecto del taller.',
              button('mod-tab', 'Buscar mods', 'Search', '', 'search'),
            );
  } else {
    body =
      '<form id="search" class="filters"><input name="term" aria-label="Buscar en Modrinth" placeholder="Buscar en Modrinth…" required value="' +
      esc(query) +
      '">' +
      check('all', 'Incluir versiones', includeReleases) +
      '<button class="primary" ' +
      (pending('search') ? 'disabled' : '') +
      '>' +
      icon('Search') +
      'Buscar</button></form>';
    body += pending('search')
      ? empty(
          'LoaderCircle',
          'Consultando Modrinth…',
          includeReleases ? 'Buscando también las versiones de cada resultado.' : '',
        )
      : results === null
        ? empty(
            'Compass',
            'Explora Modrinth',
            'Busca por nombre para ver mods compatibles con tu instalación.',
          )
        : !results.length
          ? empty('Search', 'No se encontraron mods', 'Prueba otro nombre o cambia el destino.')
          : '<div class="list">' +
            results
              .map(
                (r, i) =>
                  '<div class="item result">' +
                  icon('Blocks', 23) +
                  '<div class="info"><strong>' +
                  esc(r.title) +
                  '</strong><small>' +
                  esc(r.description) +
                  '</small>' +
                  (r.versions.length
                    ? '<details><summary>' +
                      r.versions.length +
                      ' versiones</summary>' +
                      esc(r.versions.join(' · ')) +
                      '</details>'
                    : '') +
                  '</div>' +
                  button('download', 'Descargar', 'Download', '', String(i)) +
                  '</div>',
              )
              .join('') +
            '</div>';
  }
  return (
    intro(
      'Mods',
      'Añade y administra mods de Fabric.',
      button('download', 'Descarga directa', 'Download', 'primary'),
    ) +
    '<div class="filters">' +
    tabs(
      'mod-tab',
      [
        ['search', 'Modrinth'],
        ['installed', 'Instalados'],
      ],
      modTab,
    ) +
    button('target', 'Destino · ' + (getTarget() || 'Automático'), 'HardDrive', 'target') +
    '</div>' +
    (targetWarning() ? note(targetWarning(), true) : '') +
    body
  );
}
function studioPage() {
  return (
    intro(
      'Taller',
      'Crea, compila y prueba tus propios mods.',
      button('clone', 'Clonar', 'GitBranch') + button('create', 'Nuevo proyecto', 'Plus', 'primary'),
    ) +
    '<div class="filters"><h3>Mis proyectos</h3>' +
    ib('refresh', 'RefreshCw', 'Actualizar proyectos') +
    button('pick', 'Abrir mod.yml', 'FolderOpen') +
    button('project', 'Usar nombre', 'FileBox') +
    '</div>' +
    (state.projects.length
      ? '<div class="list">' +
        state.projects
          .map(
            (p) =>
              '<div class="item">' +
              icon('FileBox', 24) +
              info(p.name, (p.version || 'Sin versión') + ' · ' + (p.build || 'Sin compilar')) +
              ib('folder', 'FolderOpen', 'Abrir carpeta', 'mod/' + p.name) +
              button('project', 'Gestionar', 'Wrench', '', p.name) +
              '</div>',
          )
          .join('') +
        '</div>'
      : empty(
          'Hammer',
          'Tu taller está vacío',
          'Crea un proyecto, clona un repositorio o abre un mod.yml existente.',
        )) +
    '<div class="path">' +
    esc(state.mods) +
    '</div>'
  );
}
let watchId = null;
let nearby = [];
let discoveryError = '';

function stopDiscovery() {
  if (watchId !== null) send('stopDiscovery');
  watchId = null;
  nearby = [];

  discoveryError = '';
}

function updateDiscovery() {
  const list = $('#nearby');
  if (!list || !state.available || writeJob) {
    stopDiscovery();
    if (list)
      list.innerHTML = note(
        writeJob ? 'Cierra la partida o espera a que termine la tarea para buscar.' : 'Falta la CLI.',
      );
    return;
  }
  if (watchId === null && !discoveryError) {
    watchId = ++seq;
    send('run', { id: watchId, args: command('discover') });
  }
  list.innerHTML = nearbyRows();
}

function discoveryEvent(item) {
  if (item.stderr) {
    discoveryError = item.line;
    log(item.line);
  } else if (item.code !== undefined) {
    discoveryError = item.error || discoveryError || 'La búsqueda se detuvo.';
    watchId = null;
  } else {
    try {
      const rows = JSON.parse(item.line);
      if (Array.isArray(rows)) nearby = rows;
    } catch {
      discoveryError = 'Respuesta LAN incompleta. Actualiza la lista.';
    }
  }
  if ($('#nearby')) $('#nearby').innerHTML = nearbyRows();
}

function nearbyRows() {
  if (discoveryError) return note(esc(discoveryError) + ' Puedes usar la dirección manual.', true);
  if (!nearby.length)
    return empty(
      'Radio',
      'Buscando en la red local…',
      'El anfitrión debe activar «Visible en esta red». Si no aparece, prueba la dirección manual.',
    );
  return (
    '<div class="list">' +
    nearby
      .map(({ session: s, host }) => {
        const canJoin = s.quick && s.gamePort;
        return (
          '<div class="item lan-peer">' +
          icon(s.gamePort ? 'Gamepad2' : 'Package', 24) +
          info(
            s.name,
            'Minecraft ' + s.version + ' · Fabric ' + s.fabric + ' · ' + s.mods + ' mods · ' + host,
          ) +
          tag(s.gamePort ? 'Mundo abierto' : 'Solo archivos') +
          button(
            'review-peer',
            canJoin ? 'Unirme' : 'Sincronizar y jugar',
            canJoin ? 'Play' : 'Download',
            'primary',
            s.id,
            '',
            pending('preview'),
          ) +
          '</div>'
        );
      })
      .join('') +
    '</div>'
  );
}

function reviewPeer(id, alias) {
  const peer = nearby.find((p) => p.session.id === id);
  if (!peer) return problem('La sesión ya no está disponible.');
  const { session, host } = peer;
  const base =
    'lan-' +
    (session.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 32) || 'amigos');
  let name = alias || base;
  if (!alias)
    for (
      let i = 2;
      state.games.some(
        (g) => g.version === session.version && g.alias.toLowerCase() === name.toLowerCase(),
      );
      i++
    )
      name = base + '-' + i;
  run('preview', { host, name }, (lines) => {
    if (page !== 'lan' || lanTab !== 'join') return;
    let review;
    try {
      review = JSON.parse(lines.join(''));
    } catch {
      return problem('No se pudo leer el manifiesto.');
    }
    const s = review.session;
    if (
      s.id !== id ||
      s.version !== session.version ||
      s.name !== session.name ||
      s.fabric !== session.fabric ||
      s.mods !== session.mods
    )
      return problem('El anfitrión cambió. Actualiza la lista y vuelve a intentarlo.');
    const summary = (label, files) =>
      files.length
        ? '<details><summary>' +
          label +
          ' (' +
          files.length +
          ')</summary>' +
          files.map(esc).join('<br>') +
          '</details>'
        : '';
    const canJoin = s.quick && s.gamePort;
    const game = s.gamePort ? host.slice(0, host.lastIndexOf(':') + 1) + s.gamePort : '';
    form(
      'reviewed',
      'Revisar instalación',
      'Network',
      info(
        s.name + ' · ' + host,
        'Minecraft ' + s.version + ' · Fabric ' + s.fabric + ' · ' + s.mods + ' mods',
      ) +
        '<div class="filters">' +
        info(name, review.exists ? 'Actualizar copia existente' : 'Crear copia nueva') +
        button('change-alias', 'Cambiar', 'Pencil') +
        '</div>' +
        '<div class="mod-diff">' +
        (summary('Añadir', review.add) +
          summary('Reemplazar', review.change) +
          summary('Quitar', review.remove) || 'Sin cambios en los mods') +
        '</div>' +
        note(
          game
            ? (canJoin ? 'Entrada directa al mundo en ' : 'Conéctate desde Multijugador a ') + esc(game)
            : 'El mundo aún no está abierto. Se iniciará Minecraft en el menú.',
        ) +
        note(
          'El anfitrión proporciona código ejecutable por HTTP sin autenticar. ' +
            (review.exists ? 'Se sustituirán el cliente y el perfil de esta copia.' : ''),
          true,
        ) +
        check('trust', 'Confío en este anfitrión y sus archivos'),
      canJoin ? 'Unirme' : 'Sincronizar y jugar',
    );
    const task = $('#task');
    task.launchOptions = { host, name, user, review: review.review };
    task.peerId = id;
    task.elements.trust.required = true;
  });
}

function lanPage() {
  const host = lanTab === 'host';
  const header =
    intro('Red LAN', 'Comparte una instalación o encuentra partidas en tu red.') +
    '<div class="filters">' +
    tabs(
      'lan-tab',
      [
        ['host', 'Compartir'],
        ['join', 'Conectarse'],
        ['manual', 'Dirección manual'],
      ],
      lanTab,
    ) +
    (lanTab === 'join' ? button('rescan', 'Actualizar', 'RefreshCw') : '') +
    '</div>';
  if (lanTab === 'join')
    return header + '<div id="nearby" aria-live="polite">' + nearbyRows() + '</div>';
  return (
    header +
    '<div class="lan"><form id="lan" class="panel">' +
    (host
      ? '<div class="pair">' +
        textInput('version', 'Minecraft', 'Versión o latest', current()?.version || 'latest', true) +
        textInput('alias', 'Alias', 'default', gameParams().alias) +
        '</div>' +
        '<div class="pair">' +
        textInput(
          'label',
          'Nombre visible',
          'Mi partida',
          current()?.alias !== 'default' ? current()?.alias || '' : '',
          false,
          'maxlength="40"',
        ) +
        textInput('host', 'Escuchar en', '0.0.0.0:7878') +
        '</div>' +
        check('visible', 'Visible en esta red', true)
      : '<h3>Conexión manual</h3>' +
        textInput('host', 'Dirección del anfitrión', '192.168.1.20:7878', '', true) +
        textInput('name', 'Nombre de la copia local', 'amigos', '', true)) +
    '<button class="primary">' +
    icon(host ? 'Radio' : 'LogIn') +
    (host ? 'Compartir y jugar' : 'Sincronizar y jugar') +
    '</button></form>' +
    '<aside class="panel"><h3>' +
    esc(user) +
    '</h3><p>' +
    (host
      ? 'Al compartir, tus amigos podrán sincronizar el perfil y los mods. Después usa «Abrir en LAN» dentro del mundo para que puedan entrar.'
      : 'Para anfitriones antiguos o redes sin detección automática. El puerto de sincronización predeterminado es 7878.') +
    '</p>' +
    note(
      host
        ? 'El servidor HTTP no usa autenticación ni cifrado. Comparte solo en redes de confianza.'
        : 'La conexión manual descarga el cliente y puede quitar mods de la copia local. Usa un alias nuevo para conservar otra instalación.',
      true,
    ) +
    '</aside></div>'
  );
}
function show(title, sym, body, kind = '') {
  const d = $('#modal');
  dialogAction = kind;
  d.className = kind;
  d.innerHTML =
    '<div class="dialog-head">' +
    icon(sym, 22) +
    '<h2 id="dialog-title">' +
    esc(title) +
    '</h2>' +
    ib('dismiss', 'X', 'Cerrar') +
    '</div><div class="dialog-body">' +
    body +
    '</div>';
  if (!d.open) d.showModal();
  const field = d.querySelector('input:not([type=checkbox]),select');
  if (field) {
    field.focus();
    if (field.select) field.select();
  } else d.querySelector('button').focus();
}
function closeDialog() {
  if ($('#modal').open) $('#modal').close();
  dialogAction = '';
}
function form(action, title, sym, fields, submit, danger = false) {
  show(
    title,
    sym,
    '<form id="task">' +
      fields +
      '<div id="form-error" role="alert"></div><div class="actions">' +
      button('dismiss', 'Cancelar') +
      '<button class="' +
      (danger ? 'danger' : 'primary') +
      '">' +
      esc(submit) +
      '</button></div></form>',
    action,
  );
}
function settings() {
  show(
    'Ajustes',
    'Settings',
    '<div class="list">' +
      '<div class="item">' +
      info('Carpeta de Clear Launcher', state.root) +
      ib('folder', 'FolderOpen', 'Abrir datos', 'root') +
      '</div>' +
      '<div class="item">' +
      info('Ejecutable', state.cli) +
      ib('folder', 'FolderOpen', 'Abrir carpeta del programa', 'repo') +
      '</div>' +
      '<div class="item">' +
      info('Editor de mods', state.editor || 'code') +
      button('help', 'Comandos', 'Terminal') +
      '</div>' +
      '<div class="item">' +
      info('Enlace del PATH', state.link || 'Sin configurar') +
      button('path', 'Configurar', 'Plug', '', 'configure-path') +
      button('path', 'Quitar', 'Unplug', '', 'unset-path') +
      '</div></div>' +
      note(
        'La CLI controla el enlace del PATH. El sistema puede exigir permisos para crear enlaces simbólicos.',
      ) +
      '<div class="actions">' +
      button('sync', 'Volver a leer carpetas', 'RefreshCw') +
      button('logs', 'Registro', 'SquareTerminal') +
      '</div>',
    'settings',
  );
}
function projectDialog(name = '') {
  const extra = selectedProject
    ? '<p class="path">' + esc(selectedProject) + '</p>'
    : textInput('name', 'Nombre del proyecto', 'mi-mod', name, true);
  form(
    'project',
    'Gestionar proyecto',
    'Wrench',
    extra +
      choose('mode', 'Acción', [
        ['build', 'Compilar'],
        ['deploy', 'Instalar en Minecraft'],
        ['test', 'Probar en una copia aislada'],
      ]) +
      '<div id="project-options"></div>' +
      note('Compila solo código de confianza. Gradle ejecuta las instrucciones del proyecto.', true),
    'Ejecutar',
  );
  projectOptions();
}
function projectOptions() {
  const mode = $('#task').elements.mode.value;
  $('#project-options').innerHTML =
    mode === 'build'
      ? choose('bump', 'Incremento de versión', [
          ['', 'Sin cambios'],
          ['minor', 'Menor (--minor)'],
          ['major', 'Mayor (--major)'],
        ])
      : mode === 'deploy'
        ? textInput('alias', 'Alias de destino', 'default', gameParams().alias) +
          note('Usa la versión de Minecraft de mod.yml y reemplaza la copia anterior del mod.')
        : note('El juego se iniciará en la carpeta .minecraft del proyecto con este mod.');
}
function openTask(action, value) {
  switch (action) {
    case 'player':
      return form(
        'player',
        'Jugador local',
        'User',
        textInput('user', 'Nombre de jugador', 'Jugador', user, true) +
          note('Se usa al jugar sin cuenta. Admite letras A-Z, números y guion bajo.'),
        'Guardar',
      );
    case 'picker':
      return show(
        'Seleccionar instalación',
        'Layers3',
        '<div class="list">' +
          gameRows(true) +
          '</div><div class="actions">' +
          button('nav', 'Ver versiones', 'Layers3', '', 'versions') +
          button('install', 'Nueva instalación', 'Plus', 'primary', 'latest') +
          '</div>',
        'picker',
      );
    case 'install':
    case 'launch': {
      const install = action === 'install';
      return form(
        action,
        install ? 'Nueva instalación' : 'Iniciar por versión',
        install ? 'Download' : 'Play',
        textInput('version', 'Versión de Minecraft', 'latest, 1.18 o 26.4.1', value || 'latest', true) +
          textInput('alias', 'Alias opcional', 'default') +
          note(
            'Usa latest para la última versión estable, una serie como 1.18 o una versión exacta.' +
              (install ? ' Otro alias crea una instalación separada.' : ''),
          ),
        install ? 'Instalar' : 'Jugar',
      );
    }
    case 'target': {
      const values = Array.from(new Set(state.games.map(targetFor)));
      return form(
        'target',
        'Destino de los mods',
        'HardDrive',
        textInput('target', 'Versión o alias', 'Automático', getTarget(), false, 'list="targets"') +
          '<datalist id="targets">' +
          values.map((v) => '<option value="' + esc(v) + '"></option>').join('') +
          '</datalist>' +
          note(
            'Indica una versión para su instalación default, un alias único o deja el campo vacío para que la CLI elija.',
          ),
        'Seleccionar',
      );
    }
    case 'download': {
      const r = value !== '' ? results[Number(value)] : null;
      return form(
        'download',
        'Descargar mod',
        'Download',
        destination() +
          textInput('term', 'Nombre o identificador', 'Nombre del mod', r?.slug || '', true) +
          textInput('release', 'Versión del mod', 'Última compatible', '', false, 'list="releases"') +
          '<datalist id="releases">' +
          (r?.versions || []).map((v) => '<option value="' + esc(v) + '"></option>').join('') +
          '</datalist>',
        'Descargar',
      );
    }
    case 'remove':
      return form(
        'remove',
        'Desinstalar mod',
        'Trash2',
        destination() +
          textInput('term', 'Nombre o archivo JAR', 'mod.jar', value, true) +
          note('Se eliminarán los archivos del mod que coincidan con este nombre.', true),
        'Desinstalar',
        true,
      );
    case 'create':
      return form(
        'create',
        'Crear proyecto',
        'FileBox',
        textInput('name', 'Nombre', 'mi-mod', '', true) +
          textInput('version', 'Minecraft', 'latest') +
          textInput('fabric', 'Fabric Loader', 'Última compatible') +
          note(
            'La CLI inicializará Git e intentará abrir el proyecto en ' +
              esc(state.editor || 'code') +
              '.',
          ),
        'Crear',
      );
    case 'clone':
      return form(
        'clone',
        'Clonar proyecto',
        'GitBranch',
        textInput(
          'url',
          'URL del repositorio Git',
          'https://github.com/usuario/proyecto.git',
          '',
          true,
        ) +
          note(
            'El repositorio debe incluir mod.yml. Usa tu gestor de credenciales de Git para repositorios privados.',
          ),
        'Clonar',
      );
    case 'project':
      selectedProject = '';
      return projectDialog(value);
    case 'path':
      return form(
        value,
        value === 'configure-path' ? 'Configurar PATH' : 'Quitar enlace',
        'Terminal',
        note(
          value === 'configure-path'
            ? 'La CLI intentará crear un enlace en una carpeta de tu PATH.'
            : 'La CLI quitará el enlace registrado en config.yml.',
          true,
        ),
        'Continuar',
      );
  }
}

document.addEventListener('click', (event) => {
  const el = event.target.closest('button[data-act]');
  if (!el) return;
  const { act, value = '' } = el.dataset;
  switch (act) {
    case 'min':
    case 'max':
    case 'close':
    case 'pick':
      send(act);
      break;
    case 'nav':
      go(value);
      break;
    case 'dismiss':
      closeDialog();
      break;
    case 'logs':
      $('#toast').hidden = true;
      logs();
      break;
    case 'clear':
      history = [];
      updateLog();
      break;
    case 'help':
      logs();
      run('--help');
      break;
    case 'settings':
      settings();
      break;
    case 'folder':
      send('folder', { key: value });
      break;
    case 'sync':
      closeDialog();
      send('sync');
      break;
    case 'refresh':
      if (page === 'versions' && versionTab === 'catalog') fetchCatalog();
      else send('sync');
      break;
    case 'select':
      closeDialog();
      applySelection(value);
      break;
    case 'play':
      if (!current()) openTask('install', 'latest');
      else if (!current().complete)
        toast('Falta el perfil o el JAR del juego. Instala la versión con otro alias.', true);
      else run('play', gameParams());
      break;
    case 'version-tab':
      versionTab = value;
      go('versions');
      break;
    case 'mod-tab':
      modTab = value;
      go('mods');
      break;
    case 'rescan':
      stopDiscovery();
      updateDiscovery();
      break;
    case 'review-peer':
      reviewPeer(value);
      break;
    case 'change-alias': {
      const task = $('#task'),
        id = task.peerId;
      form(
        'new-alias',
        'Elegir copia local',
        'HardDrive',
        textInput('name', 'Alias', 'amigos', task.launchOptions.name, true),
        'Revisar cambios',
      );
      $('#task').peerId = id;
      break;
    }
    case 'lan-tab':
      lanTab = value;
      renderScreen();
      break;
    case 'list':
      runList();
      break;
    default:
      openTask(act, value);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.name === 'filter') {
    filter = e.target.value;
    $('#versions-list').innerHTML = versionRows();
  }
  if (e.target.form?.id === 'search') {
    query = $('#search').elements.term.value;
    includeReleases = $('#search').elements.all.checked;
  }
});
document.addEventListener('change', (e) => {
  if (e.target.name === 'mode') projectOptions();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  for (const k in f) f[k] = f[k].trim();
  if (e.target.id === 'search') {
    const target = getTarget();
    if (
      run('search', { ...f, target }, (lines) => {
        if (target === getTarget()) results = parseResults(lines);
      })
    ) {
      results = null;
      renderScreen();
    }
    return;
  }
  if (e.target.id === 'lan') {
    const share = lanTab === 'host';
    const args = { ...f, user };
    try {
      command(share ? 'share' : 'connect', args);
    } catch (err) {
      return problem(err.message);
    }
    form(
      share ? 'approve-share' : 'approve-connect',
      share ? 'Compartir por LAN' : 'Sincronizar instalación',
      'Radio',
      '<p>' +
        esc(
          share
            ? f.version + ' · ' + (f.alias || 'default') + ' en ' + (f.host || '0.0.0.0:7878')
            : f.host + ' → ' + f.name,
        ) +
        '</p>' +
        note(
          share
            ? 'Tu perfil, cliente y mods quedarán disponibles por HTTP mientras el juego esté abierto.' +
                (f.visible ? ' La sesión se anunciará en la red local.' : ' La conexión será manual.')
            : 'Se descargarán y ejecutarán archivos del anfitrión. Los mods locales de esta copia que no coincidan se eliminarán.',
          true,
        ),
      share ? 'Compartir y jugar' : 'Sincronizar y jugar',
    );
    $('#task').launchOptions = args;
    return;
  }
  switch (dialogAction) {
    case 'new-alias':
      return reviewPeer(e.target.peerId, f.name);
    case 'reviewed': {
      const params = e.target.launchOptions;
      if (!f.trust || !nearby.some((p) => p.session.id === e.target.peerId && p.host === params.host))
        return problem('Revisa la sesión y el anfitrión.');
      return run('connect', params);
    }
    case 'approve-share':
    case 'approve-connect':
      return run(dialogAction === 'approve-share' ? 'share' : 'connect', e.target.launchOptions);
    case 'player':
      if (!/^[a-zA-Z0-9_]+$/.test(f.user)) return problem('Usa letras A-Z, números y guion bajo.');
      user = f.user;
      save('user', user);
      closeDialog();
      render();
      break;
    case 'project':
      return run(f.mode, { ...f, cwd: selectedProject });
    case 'launch':
      return run('play', { ...f, user });
    case 'target':
      try {
        command('list', f);
      } catch (err) {
        return problem(err.message);
      }
      modTarget = f.target;
      results = installed = null;
      closeDialog();
      go('mods');
      break;
    case 'download':
    case 'remove': {
      const target = getTarget();
      return run(dialogAction, { ...f, target }, () => {
        if (target === getTarget() && page === 'mods' && modTab === 'installed') runList();
      });
    }
    default:
      run(dialogAction, f);
  }
});
$('#modal').addEventListener('cancel', () => (dialogAction = ''));
$('#modal').addEventListener('click', (e) => {
  if (e.target === $('#modal')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      closeDialog();
  }
});
$('#logo').innerHTML = wordmark();
$('#win').innerHTML =
  ib('min', 'Minus', 'Minimizar') +
  ib('max', 'Square', 'Maximizar o restaurar') +
  ib('close', 'X', 'Cerrar');
render();
if (macBridge) {
  document.documentElement.classList.add('mac');
  window.clearReceive = (data) => receive({ data });
  send('sync');
} else if (window.chrome?.webview) {
  window.chrome.webview.addEventListener('message', receive);
  send('sync');
} else toast('Abre Clear Launcher desde Iniciar.cmd para conectar con la CLI.', true);
