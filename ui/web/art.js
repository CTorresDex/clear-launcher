// Original, grid-drawn artwork for the launcher.
function wordmark() {
  const glyphs = {
    C: 'M1 0H10V3H3V9H10V12H1V11H0V1H1Z',
    L: 'M0 0H3V9H10V12H0Z',
    E: 'M0 0H10V3H3V5H9V7H3V9H10V12H0Z',
    A: 'M1 0H9V1H10V12H7V8H3V12H0V1H1ZM3 3V5.5H7V3Z',
    R: 'M0 0H9V1H10V7H8V8H9V9H10V12H7V10H6V9H5V8H3V12H0ZM3 3V5H7V3Z',
    U: 'M0 0H3V9H7V0H10V11H9V12H1V11H0Z',
    N: 'M0 0H3V2H4V3H5V4H6V5H7V0H10V12H7V9H6V8H5V7H4V6H3V12H0Z',
    H: 'M0 0H3V5H7V0H10V12H7V8H3V12H0Z',
  };
  function letters(word, step, fill, dark, side, size) {
    let paths = '';
    for (const [dy, color, stroke] of [
      [size + 0.3, dark, 1.5],
      [0, dark, 1.5],
      [size, side, 0],
      [0, 'url(#' + fill + ')', 0],
    ]) {
      paths += [...word]
        .map(
          (c, i) =>
            '<path transform="translate(' +
            i * step +
            ' ' +
            dy +
            ')" d="' +
            glyphs[c] +
            '" fill="' +
            color +
            '" stroke="' +
            color +
            '" stroke-width="' +
            stroke +
            '" fill-rule="evenodd"/>',
        )
        .join('');
    }
    return paths;
  }
  return `<svg viewBox="0 0 600 277" aria-hidden="true">
    <defs>
      <linearGradient id="white" x2="0" y2="1"><stop stop-color="#fff"/><stop offset=".13" stop-color="#fff"/><stop offset=".14" stop-color="#f5f8ff"/><stop offset=".51" stop-color="#f5f8ff"/><stop offset=".52" stop-color="#e4ebf3"/><stop offset=".91" stop-color="#dbe4ef"/><stop offset=".92" stop-color="#b7c5d4"/></linearGradient>
      <linearGradient id="gold" x2="0" y2="1"><stop stop-color="#fff3a2"/><stop offset=".16" stop-color="#ffe36a"/><stop offset=".51" stop-color="#ffdb4b"/><stop offset=".52" stop-color="#ffc538"/><stop offset="1" stop-color="#ffad21"/></linearGradient>
    </defs>
    <g transform="translate(20 9) scale(10 11)">${letters('CLEAR', 11.5, 'white', '#16202d', '#748298', 1.85)}</g>
    <g transform="translate(86 184) scale(4.6 5.1)">${letters('LAUNCHER', 11.86, 'gold', '#1b2029', '#a95a1c', 2)}</g>
    <path fill="#ffdb4b" stroke="#192333" stroke-width="6" d="M6 203H70V227H42V221H24V215H6Z M594 203H530V227H558V221H576V215H594Z"/>
  </svg>`;
}
function sprite(rows, colors) {
  let art = '';
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (colors[c])
        art += '<rect width="1" height="1" x="' + x + '" y="' + y + '" fill="#' + colors[c] + '"/>';
    }),
  );
  return (
    '<svg class="sprite" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">' +
    art +
    '</svg>'
  );
}
const fox = sprite(
  [
    '................',
    '.kkk........kkk.',
    '.koook....koook.',
    '.kwwookkkkoowwk.',
    '.koowoooooowook.',
    '.oooooooooooooo.',
    '.oooyyooooyyooo.',
    '.ooyyyyyyyyyyoo.',
    '.oyykkoyyokkyyo.',
    '.wyykkoyyokkyyw.',
    '.wwoyyyyyyyyoww.',
    '.wwwwwyyyywwwww.',
    '..wwwwkkkkwwww..',
    '....wwkkkkww....',
    '......dddd......',
    '................',
  ],
  { k: '222031', o: 'ed701f', w: 'fff6dc', y: 'ffae43', d: 'dfc7b1' },
);
const grass = sprite(
  [
    '................',
    '..ggGgllgGGggg..',
    '.gGllggGgGllggg.',
    '.GGggGllgGGgGgG.',
    '.ggGgggGgGgeggg.',
    '.eGgegGeeggeGeG.',
    '.DededegDDgeDde.',
    '.bdDddDedbeDbdD.',
    '.dddbDddDDddDdb.',
    '.bDdDddbbddgDdd.',
    '.ddbdhddDddDdDb.',
    '.DbdDddbdhhdbdd.',
    '.ddDbbddDddDdDd.',
    '.bdbddDdbDdbddd.',
    '..DDddDddDddDD..',
    '................',
  ],
  {
    l: 'b6ee55',
    G: '95d942',
    g: '69b535',
    e: '427532',
    D: '61402b',
    b: '875236',
    d: 'af7246',
    h: '9c9785',
  },
);
