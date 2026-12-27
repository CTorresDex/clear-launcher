// The only mapping between UI actions and Rust argument lists.
function command(action, p = {}) {
  const required = (v, label) => {
    const s = String(v ?? '').trim();
    if (!s || /^[\-]/.test(s) || /[\x00-\x1f]/.test(s)) throw Error('Revisa el campo «' + label + '».');
    return s;
  };
  const segment = (v, label) => {
    const s = required(v, label);
    if (/[/\\:*?"<>|]|[. ]$/.test(s) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s))
      throw Error('«' + label + '» no es un nombre de archivo válido.');
    return s;
  };
  const version = (v) => {
    const token = segment(v, 'Versión');
    if (/\s/.test(token)) throw Error('La versión o el alias no admite espacios en este comando.');
    return token;
  };
  const option = (key, v, validate) => (v ? ['--' + key, validate(v)] : []);
  const target = () => option('version', p.target, version);
  const alias = () => option('alias', p.alias, (v) => segment(v, 'Alias'));
  const mod = () => (p.cwd ? [] : [segment(p.name, 'Proyecto')]);
  const user = () => {
    if (!/^[a-z0-9_]+$/i.test(p.user))
      throw Error('Usa solo letras A-Z, números y guion bajo en tu nombre.');
    return ['--username', required(p.user, 'Jugador')];
  };
  const host = (v) => {
    const address = required(v, 'Dirección');
    if (/\s/.test(address)) throw Error('La dirección no puede contener espacios.');
    return address;
  };
  switch (action) {
    case 'versions':
    case 'configure-path':
    case 'unset-path':
    case '--help':
      return [action];
    case 'discover':
      return ['discover', '--json', '--watch'];
    case 'preview':
      return ['preview', host(p.host), '--name', segment(p.name, 'Nombre de la copia')];
    case 'install':
      return ['install', version(p.version), ...alias()];
    case 'play':
    case 'share':
      return [
        'run',
        version(p.version),
        ...alias(),
        ...user(),
        ...(action === 'share' ? ['--open', ...(p.host ? [host(p.host)] : [])] : []),
        ...(action === 'share' && p.visible
          ? ['--announce', required(p.label || p.alias || 'Minecraft ' + p.version, 'Nombre visible')]
          : []),
      ];
    case 'connect':
      return [
        'run',
        '--connect',
        host(p.host),
        '--name',
        segment(p.name, 'Nombre local'),
        ...user(),
        ...option('review', p.review, (v) => required(v, 'Revisión')),
      ];
    case 'create':
      return [
        'create',
        'mod',
        segment(p.name, 'Proyecto'),
        ...option('version', p.version, version),
        ...option('fabric', p.fabric, version),
      ];
    case 'clone': {
      const url = required(p.url, 'URL Git');
      if (!/^(https?:\/\/|ssh:\/\/|git:\/\/|[\w.-]+@[^:]+:)/i.test(url) || url.includes('::'))
        throw Error('Indica una URL Git HTTPS o SSH válida.');
      return ['clone', 'mod', url];
    }
    case 'build':
      return ['build', 'mod', ...mod(), ...(['minor', 'major'].includes(p.bump) ? ['--' + p.bump] : [])];
    case 'deploy':
      return ['install', 'mod', ...mod(), ...alias()];
    case 'test':
      return ['test', 'mod', ...mod()];
    case 'search':
      return [
        'search',
        'mod',
        required(p.term, 'Búsqueda'),
        ...target(),
        ...(p.all ? ['--mod-versions'] : []),
      ];
    case 'download':
      return [
        'download',
        'mod',
        required(p.term, 'Mod'),
        ...target(),
        ...option('mod-version', p.release, (v) => required(v, 'Versión del mod')),
      ];
    case 'list':
      return ['list', 'mods', ...target()];
    case 'remove':
      return ['uninstall', 'mod', segment(p.term, 'Mod'), ...target()];
    default:
      throw Error('Acción desconocida');
  }
}
function parseCatalog(lines) {
  return lines
    .map((line) => /^Minecraft (.+) - Fabric (.+)$/.exec(line))
    .filter(Boolean)
    .map(([, version, fabric]) => ({ version, fabric }));
}
function parseResults(lines) {
  const rows = [];
  for (const line of lines) {
    const m = /^(.+) \(([\w.-]+)\) - (.*)$/.exec(line);
    if (m) rows.push({ title: m[1], slug: m[2], description: m[3] });
    else if (rows.length) rows.at(-1).description += ' ' + line;
  }
  for (const row of rows) {
    const [text, versions] = row.description.split(' - versions: ');
    row.description = text;
    row.versions = versions ? versions.split(', ') : [];
  }
  return rows;
}
if (typeof module !== 'undefined') module.exports = { command, parseCatalog, parseResults };
