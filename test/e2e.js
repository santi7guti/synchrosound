/* Pruebas de extremo a extremo con Spotify y Dropbox simulados (ver falsos.js).
   Uso:  NODE_PATH=<carpeta con playwright> CHROME=/ruta/a/chrome node test/e2e.js
   Comprueba, entre otras cosas, que a Spotify no sale nada que no sea GET salvo las escrituras de la sincronización:
   POST /playlists/{id}/items a playlists «NS - …» y «OG - …» del mapa, las marcadas, y solo tras confirmarlo. */
'use strict';
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const { Mundo, SITIO } = require('./falsos.js');
const D = require('./datos.js');
const C = require('../core.js');

let ok = 0, mal = 0;
// PRIMERA=1 corta en el primer fallo (para comprobar deprisa que un cambio a propósito en el código se detecta).
function es(cond, texto) { if (cond) ok++; else { mal++; console.log('  FALLA: ' + texto); if (process.env.PRIMERA) { console.log('Extremo a extremo: parado en el primer fallo, tras ' + ok + ' comprobaciones bien.'); process.exit(1); } } }
const SALIDA = process.env.SALIDA || '';
const LECTURA = 'playlist-read-private playlist-read-collaborative user-library-read';
const PEDIDOS = LECTURA + ' playlist-modify-public playlist-modify-private';
// Llama a la puerta de Spotify de la app como lo haría cualquier otro trozo de código: dice si pasó o por qué no.
const intenta = (page, it) => page.evaluate(([m, r, o]) => window.SS.spotify(m, r, o).then(() => 'pasó', e => e.message), it);

let navegador;
async function nuevo(opc, ctxOpc) {
  const mundo = new Mundo(opc);
  const ctx = await navegador.newContext(Object.assign({ locale: 'es-ES', timezoneId: 'Europe/Madrid' }, ctxOpc || {}));
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await mundo.instala(ctx);
  const page = await ctx.newPage();
  const consola = [];
  // Dropbox contesta 409 a «ese archivo no existe» y Spotify 429 a «espera»: el navegador los apunta como
  // recursos fallidos aunque la app los espera. Aquí solo cuentan los errores del propio código.
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) consola.push(m.text()); });
  page.on('pageerror', e => consola.push('pageerror: ' + e.message));
  await page.goto(SITIO);
  await page.waitForSelector('.cab');
  return { mundo, ctx, page, consola };
}
const boton = (page, nombre) => page.getByRole('button', { name: nombre, exact: true });
const cuerpo = page => page.innerText('body');
async function conecta(page, quien) {
  await boton(page, 'Conectar ' + quien).click();
  await page.waitForFunction(q => document.body.innerText.indexOf(q + ' conectado.') >= 0 || !!document.querySelector('.aviso.error'), quien, { timeout: 15000 });
}
async function eligeXml(page) {
  await boton(page, 'Ver archivos de la carpeta').click();
  await boton(page, 'Usar este').click();
  await page.waitForFunction(() => /Archivo: \/rekordbox\.xml/.test(document.body.innerText), null, { timeout: 15000 });
}
/* v0.7.0: las pantallas de antes se siguen llamando aquí como en la v0.6 (sus pestañas), y se llega a ellas como lo
   haría él: pestañas abajo (Inicio, Sin repartir, Más); A y B desde su tarjeta de Inicio; lo demás, desde Más. */
const RUTAS = { 'Inicio': ['Inicio'], 'Sin repartir': ['Sin repartir'], 'Más': ['Más'],
  'rekordbox a Spotify': ['Inicio', 'Abrir rekordbox → Spotify'], 'Soundeo a Spotify': ['Inicio', 'Abrir Soundeo → Spotify'],
  'Cuentas': ['Más', 'Cuentas y ajustes'], 'Copia': ['Más', 'Copia completa de Spotify'], 'Diagnóstico': ['Más', 'Diagnóstico'],
  'Mapa de playlists': ['Más', 'Mapa de playlists'], 'Playlists de Soundeo': ['Más', 'Playlists de Soundeo'] };
async function pestana(page, nombre) {
  const [pest, dentro] = RUTAS[nombre] || [nombre];
  // en los pasos de A y de B no hay pestañas: «‹» vuelve a Inicio
  if (!(await page.locator('nav.pestanas .pestana', { hasText: pest }).count())) await page.locator('.cab .volver').click();
  await page.locator('nav.pestanas .pestana', { hasText: pest }).click();
  if (dentro) await page.getByRole('button', { name: dentro, exact: true }).click();
}
/* Tras «Comprobar», la v0.7.0 abre «Revisar» con la lista «Por revisar» (o, si no queda nada que revisar, ya la
   pantalla de confirmar). Las pruebas de la v0.6 partían de la pantalla con las listas y su lista de siempre: se deja
   así (la de antes, o «Se añadirían»; «Dudosas» si no hay ninguna que añadir), que es como la enseñaba la v0.6. */
async function trasSimular(page, clave, antes) {
  const volver = page.getByRole('button', { name: 'Volver a revisar', exact: true });
  if (await volver.count()) await volver.click();
  const n = await numeros(page);
  let f = !antes || antes === 'rev' ? 'add' : antes;
  if (!n.add && n.duda) f = 'duda';
  if (f === 'pend' && !n.pend) f = 'add';
  const t = page.locator('.filtro.cat-' + f);
  if (await t.count()) await t.click();
}
const filtroDe = (page, clave) => page.evaluate(k => window.SS.estado[k], clave);
async function simula(page, nombreBoton) {
  await pestana(page, 'rekordbox a Spotify');
  const antes = await filtroDe(page, 'simFiltro');
  await boton(page, nombreBoton || 'Comprobar cambios').click();
  await page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.sim, null, { timeout: 120000 });
  await trasSimular(page, 'simFiltro', antes);
}
const numeros = page => page.evaluate(() => { const o = {}; document.querySelectorAll('.filtro').forEach(f => { o[f.className.match(/cat-(\w+)/)[1]] = Number(f.querySelector('.filtro-num').textContent); }); return o; });
const estados = page => page.evaluate(() => window.SS.estado.sim.unicas.map(u => ({ n: u.rb.nombre, e: u.estado, sp: u.elegida ? u.elegida.sp.id : (u.destinos.find(d => d.ya) ? u.destinos.find(d => d.ya).ya.sp.id : (u.dudosas[0] ? u.dudosas[0].sp.id : null)), nota: u.elegida ? u.elegida.r.nota : '' })));
const foto = async (page, nombre) => { if (SALIDA) await page.screenshot({ path: path.join(SALIDA, nombre + '.png'), fullPage: true }); };

async function flujoCompleto(titulo, ctxOpc, sufijo) {
  console.log(titulo);
  const { mundo, ctx, page, consola } = await nuevo({}, ctxOpc);
  const xmlAntes = mundo.archivos.get('/rekordbox.xml').texto, revAntes = mundo.archivos.get('/rekordbox.xml').rev;

  // --- arranque ---
  let t = await cuerpo(page);
  es(/v0\.8\.0/.test(t), 'se ve el número de versión');
  es(/Solo lectura/.test(t), 'se ve el indicador de solo lectura');
  es(/Sin conectar en este dispositivo/.test(t), 'empieza sin conectar');
  await foto(page, 'cuentas-vacio' + sufijo);

  // --- cuentas ---
  await conecta(page, 'Dropbox');
  es(page.url() === SITIO, 'tras conectar Dropbox la dirección queda limpia (sin code)');
  es(mundo.autoriza.db.token_access_type === 'offline' && mundo.autoriza.db.code_challenge_method === 'S256' && mundo.autoriza.db.redirect_uri === SITIO, 'Dropbox: PKCE con acceso offline y la redirección exacta');
  es(mundo.autoriza.db.client_id === 'd614ryq07qvpgkj', 'Dropbox: clave de la app');
  await conecta(page, 'Spotify');
  es(mundo.autoriza.sp.scope === PEDIDOS, 'Spotify: se piden exactamente los tres permisos de lectura y los dos de modificar playlists (' + mundo.autoriza.sp.scope + ')');
  es(!/library-modify/.test(mundo.autoriza.sp.scope), 'Spotify: no se pide el permiso de tocar los likes');
  es(mundo.autoriza.sp.code_challenge_method === 'S256' && mundo.autoriza.sp.redirect_uri === SITIO && mundo.autoriza.sp.response_type === 'code', 'Spotify: PKCE y la redirección exacta');
  es(mundo.autoriza.sp.client_id === '6251c56f9a7e49d4891a1531e89735ad', 'Spotify: Client ID');
  es(mundo.autoriza.sp.state !== mundo.autoriza.db.state && /^sp\./.test(mundo.autoriza.sp.state) && /^db\./.test(mundo.autoriza.db.state), 'el state distingue Spotify de Dropbox');
  await page.waitForFunction(() => /como Prueba/.test(document.body.innerText) && /como Cuenta de Prueba/.test(document.body.innerText), null, { timeout: 10000 });
  t = await cuerpo(page);
  es(t.indexOf('Permisos concedidos: ' + PEDIDOS + '.') >= 0, 'enseña los permisos que Spotify ha concedido');
  es(/Escritura limitada/.test(await page.locator('.candado').innerText()), 'con el permiso de escritura concedido el indicador deja de decir «Solo lectura»');
  es(t.indexOf('no-debe-salir@ejemplo.test') < 0, 'no enseña el correo de Dropbox');

  await eligeXml(page);
  t = await cuerpo(page);
  es(/Notas\.txt/.test(t) === false, 'la lista de XML no enseña archivos que no lo son');
  es(/33 entradas/.test(t) && /4 playlists New School y 2 Old Gems/.test(t), 'lee la colección y las playlists del mapa');
  es(/Ignoradas: 1 de SoundCloud y 1 sample\./.test(t), 'ignora SoundCloud y samples');
  es(/Archivo: \/rekordbox\.xml, último cambio el 23\/11\/2026 14:05 \(comprobado a las \d\d:\d\d\)/.test(t) && /Si cierras rekordbox sin haber cambiado nada, esa fecha no se mueve/.test(t), 'del XML dice cuándo cambió por última vez y cuándo se ha comprobado');
  await foto(page, 'cuentas' + sufijo);

  // --- copia ---
  await pestana(page, 'Copia');
  await boton(page, 'Hacer una copia ahora').click();
  await page.waitForFunction(() => /Guardada: \/copias\//.test(document.body.innerText), null, { timeout: 60000 });
  let copias = Array.from(mundo.archivos.values()).filter(a => a.ruta.startsWith('/copias/'));
  es(copias.length === 1 && /^\/copias\/spotify-completa-\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.json$/.test(copias[0].ruta), 'la copia es un archivo nuevo con fecha (' + (copias[0] && copias[0].ruta) + ')');
  const copia = JSON.parse(copias[0].texto);
  es(copia.playlists.length === D.playlists.length && copia.likes.length === D.likes.length, 'la copia lleva todas las playlists y todos los likes');
  const larga = copia.playlists.find(p => p.nombre === 'VARIOS - Larga');
  es(larga.canciones.length === 120 && larga.canciones[119].uri === D.relleno[119].uri, 'una playlist de 120 se lee entera aunque Spotify dé páginas de 30');
  es(copia.likes.length === 75 && copia.likes[0].agregada === '2026-10-20T09:00:00Z', 'los likes llevan su fecha');
  const ajena = copia.playlists.find(p => p.nombre === 'Lista ajena');
  es(ajena && ajena.contenido_guardado === false && ajena.canciones.length === 0, 'de una playlist ajena se guarda el nombre y se avisa de que no hay contenido');
  es(copia.resumen.avisos.length === 0, 'los totales leídos coinciden con los que dice Spotify');
  es(!/acceso|refresco/.test(copias[0].texto), 'la copia no lleva tokens');
  await page.waitForFunction(() => !window.SS.estado.tarea);
  es(mundo.archivos.has('/memoria/cache-biblioteca.json') && !/acceso|refresco/.test(mundo.archivos.get('/memoria/cache-biblioteca.json').texto), 'lo leído de Spotify se guarda en Dropbox, sin tokens');
  es(/playlists releídas 10, sin cambios 0; likes releídos; \d+ peticiones a Spotify/.test(copia.resumen.lectura), 'la primera lectura lo lee todo: ' + copia.resumen.lectura);
  await page.waitForTimeout(1100); // otro segundo: otro nombre
  const gCopia = mundo.spGets;
  await boton(page, 'Hacer una copia ahora').click();
  await page.waitForFunction(n => window.SS.estado.copias && window.SS.estado.copias.length === n && !window.SS.estado.tarea, 2, { timeout: 60000 });
  copias = Array.from(mundo.archivos.values()).filter(a => a.ruta.startsWith('/copias/'));
  es(copias.length === 2 && copias[0].texto.length > 1000, 'una segunda copia no pisa la primera');
  const copia2 = JSON.parse(copias[1].texto);
  es(mundo.spGets - gCopia <= 2 && /playlists releídas 0, sin cambios 10; likes sin cambios; 2 peticiones a Spotify/.test(copia2.resumen.lectura), 'la segunda lectura solo comprueba: ' + (mundo.spGets - gCopia) + ' peticiones (' + copia2.resumen.lectura + ')');
  es(JSON.stringify(copia2.playlists) === JSON.stringify(copia.playlists) && JSON.stringify(copia2.likes) === JSON.stringify(copia.likes), 'y la copia hecha con lo guardado es idéntica a la leída entera');
  await foto(page, 'copia' + sufijo);

  // --- simulación del botón A ---
  const busAntes = mundo.busquedas;
  await simula(page);
  let n = await numeros(page);
  const E = D.esperado;
  const nA = Object.keys(E.add).length, nD = Object.keys(E.duda).length, nN = E.no.length, nY = E.ya.length;
  // recuento respecto al de partida: (se añadirían, dudosas, no están, ya están)
  const cuadra = (n, a, d, no, y) => n.add === nA + a && n.duda === nD + d && n.no === nN + no && n.ya === nY + y;
  es(cuadra(n, 0, 0, 0, 0), 'recuento de la simulación: ' + JSON.stringify(n));
  let est = await estados(page);
  es(est.length === E.unicas, 'canciones distintas: ' + est.length);
  const de = k => est.find(x => x.n === D.R[k].name);
  for (const k of Object.keys(E.add)) es(de(k).e === 'add' && de(k).sp === D.cat[E.add[k]].id, 'se añadiría ' + E.add[k] + ' para ' + k);
  for (const k of Object.keys(E.duda)) es(de(k).e === 'duda' && de(k).sp === D.cat[E.duda[k]].id, 'dudosa ' + k);
  for (const k of E.no) es(de(k).e === 'no', 'no está ' + k);
  for (const k of E.ya) es(de(k).e === 'ya', 'ya está ' + k);
  es(!est.find(x => x.n === 'Algo de SoundCloud') && !est.find(x => x.n === 'Canción Vieja'), 'no entra lo de SoundCloud ni lo de fuera de New School');
  es(/Sin Extended en Spotify: se usa la Original/.test(de('paper').nota), 'anota cuando no hay Extended');
  es(de('larga').sp === D.cat.largaExt.id, 'si la de Spotify sale más de un minuto más corta, busca la Extended a propósito y se queda con ella');
  es(/Artista con una letra distinta \(martan \/ marten\)/.test(de('wait').nota), 'una letra distinta en el artista: segura, con nota');
  es((await page.evaluate(() => window.SS.estado.cont.ext)) >= 2, 'búsquedas de Extended hechas');
  es(mundo.busquedas > busAntes && mundo.busquedas - busAntes < 70, 'búsquedas hechas: ' + (mundo.busquedas - busAntes));
  es(mundo.sp429 === 0, 'en el uso normal Spotify no corta');
  t = await cuerpo(page);
  es(/1 playlist de rekordbox sin pareja en Spotify/.test(t), 'avisa de la playlist sin pareja');
  es(/no se ha cambiado nada en Spotify/.test(t), 'dice que es una simulación');
  await pestana(page, 'Mapa de playlists');
  const mapa = await page.evaluate(() => { const o = {}; document.querySelectorAll('.mapa select').forEach(s => { o[s.getAttribute('aria-label')] = s.options[s.selectedIndex].textContent; }); return o; });
  es(mapa['Playlist de Spotify para Raw/UK Garage'] === 'NS - Raw / UK Garage' && mapa['Playlist de Spotify para ALL'] === 'OG - All', 'el mapa empareja por nombre');
  es(/Sin pareja \(esperada: NS - Chill\)/.test(mapa['Playlist de Spotify para Chill']), 'dice qué nombre espera para la que falta');
  es(await page.locator('.mapa select option', { hasText: 'Lista ajena' }).count() === 0, 'en el mapa solo se pueden elegir playlists propias');
  await pestana(page, 'rekordbox a Spotify');
  await foto(page, 'simulacion' + sufijo);

  // el cobalt está en NS/House y en OG/ALL: iría a las dos
  await page.locator('.filtro.cat-add').click();
  const filaCobalt = page.locator('.fila.cat-add', { hasText: 'Cobalt Avenue (Extended Mix)' });
  es(/Iría a: NS - House, OG - All/.test(await filaCobalt.innerText()), 'una Old Gem que también está en New School va a las dos playlists');
  es(/Cobalt Avenue - Extended Mix/.test(await filaCobalt.innerText()), 'enseña la versión de Spotify elegida');
  // las seguras con aviso van arriba, y primero la que en Spotify dura más que el archivo
  const orden = await page.evaluate(() => Array.from(document.querySelectorAll('.lista:not(.mapa) > li')).map(li => (li.classList.contains('corte') ? 'corte:' + li.textContent : (li.querySelector('.fila-nota') ? 'aviso:' : 'limpia:') + li.querySelector('.fila-titulo').textContent)));
  const iCorte = orden.findIndex(x => /^corte:Sin aviso/.test(x)), nAv = iCorte - 1;
  es(orden[0] === 'corte:Con aviso: ' + nAv && nAv > 0 && orden.slice(1, iCorte).every(x => /^aviso:/.test(x)) && orden.slice(iCorte + 1).every(x => /^limpia:/.test(x)), 'las seguras con aviso van arriba, con un rótulo para cada grupo (' + orden[0] + ')');
  es(/^aviso:Selva Nord — Río Arriba/.test(orden[1]), 'la primera es la que en Spotify dura más que el archivo (' + orden[1] + ')');
  es((await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.corte')).fontSize))) >= 18, 'los rótulos de grupo se leen bien');
  const fRio = page.locator('.fila.cat-add', { hasText: 'Río Arriba' });
  es(await fRio.locator('a.app').getAttribute('href') === 'spotify:track:' + D.cat.rioLarga.id && (await fRio.locator('a.app').getAttribute('target')) === null && await fRio.locator('a.app').innerText() === 'Abrir en la app',
    'cada canción lleva un enlace que abre la app de Spotify en esa canción, sin pestaña nueva');
  es(await fRio.locator('a[href="https://open.spotify.com/track/' + D.cat.rioLarga.id + '"]').count() === 1, 'y al lado el enlace a la web');
  es(/Artista y título cambiados de sitio; la duración coincide/.test(await page.locator('.fila.cat-add', { hasText: 'Novia Techno Rara' }).innerText()), 'artista y título cambiados con la misma duración: segura, con nota');
  es(orden.findIndex(x => /No Puedo Esperar/.test(x)) < orden.findIndex(x => /Paper Lanterns/.test(x)), 'después las de texto ambiguo confirmado por la duración, y luego el resto de avisos');
  t = await cuerpo(page);
  es(new RegExp('Arriba van las ' + nAv + ' que llevan aviso').test(t) && new RegExp('Sin aviso: ' + (nA - nAv)).test(t), 'la lista dice cuántas llevan aviso');
  es(/«No es» descarta esa canción de Spotify para tu archivo/.test(t), 'y explica el «No es» de las seguras');
  // otra versión ya presente
  await page.locator('.filtro.cat-ya').click();
  es(/Es otra versión de la misma canción/.test(await page.locator('.fila.cat-ya', { hasText: 'Radio Silence' }).innerText()), 'otra versión en la playlist cuenta como ya está y se dice');

  // --- «No es» en lo que la app daba por bueno ---
  // una que «ya está»: deja de contar, y se puede deshacer
  await page.locator('.fila.cat-ya', { hasText: 'Radio Silence' }).getByRole('button', { name: 'No es', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 0, 0, 1, -1), '«No es» en una que ya está: deja de contar como que está: ' + JSON.stringify(n));
  es(/Descartada\. «Radio Silence \(Extended Mix\)» pasa a «No están en Spotify»; ahí puedes deshacerlo/.test(await cuerpo(page)), 'y dice adónde ha ido');
  await page.locator('.filtro.cat-no').click();
  await page.locator('.fila.cat-no', { hasText: 'Radio Silence' }).getByRole('button', { name: 'Deshacer mi respuesta', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 0, 0, 0, 0), 'y al deshacerlo vuelve a estar: ' + JSON.stringify(n));
  // una segura: pasa a preguntarse por la siguiente candidata; se deja así hasta después de recargar
  await page.locator('.filtro.cat-add').click();
  await page.locator('.fila.cat-add', { hasText: 'Mill Life Extra' }).getByRole('button', { name: 'No es', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, -1, 1, 0, 0), '«No es» en una segura la saca de «Se añadirían»: ' + JSON.stringify(n));
  es(/Descartada\. «Mill Life Extra» pasa a «Dudosas»/.test(await cuerpo(page)), 'y dice adónde ha ido');

  // --- dudosas: Añadir y No es ---
  await page.locator('.filtro.cat-duda').click();
  await foto(page, 'dudosas' + sufijo);
  es(/«Añadir» guarda tu respuesta y pasa la canción a «Se añadirían»; no cambia nada en Spotify hasta que sincronices/.test(await cuerpo(page)), 'explica que «Añadir» no escribe: solo guarda la respuesta');
  await page.locator('.fila.cat-duda', { hasText: 'Midnigth Train' }).getByRole('button', { name: 'Añadir', exact: true }).click();
  await page.locator('.fila.cat-duda', { hasText: 'Cumbia del Túnel' }).getByRole('button', { name: 'No es', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 0, -1, 1, 0), 'tras responder dos dudosas: ' + JSON.stringify(n));
  // todas las candidatas a la vista y «Ninguna es»
  const fHumo = page.locator('.fila.cat-duda', { hasText: 'Vera Luz — Humo' });
  es(await fHumo.locator('.cand').count() === 4, 'una dudosa enseña todas sus candidatas, no solo tres');
  es(await page.locator('.fila.cat-duda', { hasText: 'Marea Baja' }).getByRole('button', { name: 'Ninguna es', exact: true }).count() === 0, 'con una sola candidata no hace falta «Ninguna es»');
  await fHumo.getByRole('button', { name: 'Ninguna es', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 0, -2, 2, 0), '«Ninguna es» las descarta todas de una vez: ' + JSON.stringify(n));
  es(/«Humo» pasa a «No están en Spotify» y no se volverá a preguntar/.test(await cuerpo(page)), 'y dice qué ha pasado');
  es(/sin decir de quién/.test(await page.locator('.fila.cat-duda', { hasText: 'Veneno Remix' }).innerText()), 'remix sin nombre: sale como dudosa y lo explica');
  es(await page.locator('.fila.cat-duda', { hasText: 'Veneno Remix' }).locator('.cand').count() === 2 && /dura 6:02 en Spotify y 4:38 en rekordbox/.test(await page.locator('.fila.cat-duda', { hasText: 'Veneno Remix' }).innerText()), 'y enseña las dos mezclas, con la duración que no cuadra');
  es(/el artista se escribe con una letra distinta \(brandt \/ brendt\); dura 2:56 en Spotify y 6:21 en rekordbox/.test(await page.locator('.fila.cat-duda', { hasText: 'Marea Baja' }).innerText()), 'artista con una letra distinta y otra duración: se pregunta');
  es(await page.locator('.fila.cat-duda', { hasText: 'Mila Ros' }).locator('.cand').count() === 1, 'la misma candidata en dos discos se enseña una vez');
  await page.waitForFunction(() => true, null, { timeout: 1 }).catch(() => {});
  await page.waitForTimeout(2500); // la memoria se guarda sola al cabo de un momento
  const mem = JSON.parse(mundo.archivos.get('/memoria/memoria.json').texto);
  const clDis = Object.keys(mem.decisiones).find(k => /midnigth/.test(k)), clOpen = Object.keys(mem.decisiones).find(k => /cumbia/.test(k)), clHumo = Object.keys(mem.decisiones).find(k => /humo/.test(k));
  es(clDis && mem.decisiones[clDis].si === D.cat.conErrata.uri, 'la respuesta «Añadir» queda en la memoria de Dropbox');
  es(clOpen && mem.decisiones[clOpen].no[0] === D.cat.cumbia.uri && !mem.decisiones[clOpen].si, 'la respuesta «No es» queda en la memoria');
  es(clHumo && mem.decisiones[clHumo].nada === true && mem.decisiones[clHumo].no.length === 4, '«Ninguna es» queda en la memoria, con las cuatro descartadas');
  const clExtra = Object.keys(mem.decisiones).find(k => /mill life extra/.test(k)), clSil = Object.keys(mem.decisiones).find(k => /radio silence/.test(k));
  es(clExtra && mem.decisiones[clExtra].no.indexOf(D.cat.extra.uri) >= 0, 'el «No es» de una segura queda en la memoria');
  es(clSil && mem.decisiones[clSil].no.length === 0 && !mem.decisiones[clSil].si, 'y uno deshecho no deja nada');
  es(Object.keys(mem.pares).length >= 14, 'los emparejamientos seguros quedan apuntados (' + Object.keys(mem.pares).length + ')');
  es(mundo.archivos.has('/memoria/cache-busquedas.json'), 'la caché de búsquedas se guarda en Dropbox');
  es(!/acceso|refresco/.test(mundo.archivos.get('/memoria/memoria.json').texto), 'la memoria no lleva tokens');

  // --- recargar: todo sigue y no se vuelve a buscar ---
  const gRecarga = mundo.spGets;
  await page.reload();
  await page.waitForSelector('.cab');
  es(await page.locator('.cab-titulo').innerText() === 'rekordbox → Spotify', 'al recargar vuelve a la misma pantalla');
  await pestana(page, 'Cuentas');
  await page.waitForFunction(() => /Archivo: \/rekordbox\.xml/.test(document.body.innerText) && /como Prueba/.test(document.body.innerText), null, { timeout: 15000 });
  es(true, 'al recargar sigue conectado y vuelve a leer el XML solo');
  es(mundo.spGets === gRecarga, 'al cargar la página no se le pide nada a Spotify');
  const bus2 = mundo.busquedas;
  await simula(page);
  n = await numeros(page);
  es(cuadra(n, 0, -2, 2, 0), 'tras recargar, las respuestas siguen: ' + JSON.stringify(n));
  es(mundo.busquedas === bus2, 'la segunda simulación no repite búsquedas (caché): ' + (mundo.busquedas - bus2));
  es(mundo.spGets - gRecarga <= 2 && /Spotify leído el [^.]*: playlists releídas 0, sin cambios 10; likes sin cambios; 2 peticiones a Spotify/.test(await cuerpo(page)), 'una simulación tras recargar gasta 2 peticiones a Spotify en vez de releerlo todo (' + (mundo.spGets - gRecarga) + ')');
  est = await estados(page);
  es(est.find(x => x.n === 'Mill Life Extra').e === 'duda' && est.find(x => x.n === 'Mill Life Extra').sp === D.cat.xtra.id, 'la segura rechazada sigue rechazada tras recargar y simular');
  await page.locator('.filtro.cat-duda').click();
  await page.locator('.fila.cat-duda', { hasText: 'Mill Life Extra' }).getByRole('button', { name: 'Deshacer mi respuesta', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 1, -3, 2, 0), 'y al deshacerlo vuelve a «Se añadirían»: ' + JSON.stringify(n));
  es(est.find(x => x.n === 'Humo').e === 'no', 'la de «Ninguna es» sigue sin preguntarse tras recargar y simular');
  await page.locator('.filtro.cat-no').click();
  const fHumoNo = page.locator('.fila.cat-no', { hasText: 'Vera Luz — Humo' });
  es(/Dijiste que ninguna de las de Spotify es la tuya/.test(await fHumoNo.innerText()), 'en «No están» recuerda que dijiste que ninguna');
  es(await fHumoNo.locator('a.app').getAttribute('href') === 'spotify:search:' + encodeURIComponent('Vera Luz Humo'), 'y la búsqueda también se puede abrir en la app');
  await fHumoNo.getByRole('button', { name: 'Deshacer mi respuesta', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 1, -2, 1, 0), 'y se puede deshacer: vuelve a preguntarse: ' + JSON.stringify(n));
  await page.locator('.filtro.cat-add').click();
  es(/Confirmada por ti/.test(await page.locator('.fila.cat-add', { hasText: 'Midnigth Train' }).innerText()), 'la confirmada por ti se distingue');
  await page.locator('.fila.cat-add', { hasText: 'Midnigth Train' }).getByRole('button', { name: 'Deshacer mi respuesta', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 0, -1, 1, 0), 'se puede deshacer una respuesta: ' + JSON.stringify(n));
  await page.locator('.filtro.cat-duda').click();
  await page.locator('.fila.cat-duda', { hasText: 'Mila Ros' }).getByRole('button', { name: 'No es', exact: true }).click();
  n = await numeros(page);
  es(cuadra(n, 0, -2, 2, 0), 'un solo «No es» descarta también la copia idéntica: ' + JSON.stringify(n));

  // --- cambiar el mapa a mano ---
  await pestana(page, 'Mapa de playlists');
  await page.locator('select[aria-label="Playlist de Spotify para Chill"]').selectOption({ label: 'VARIOS - Otra' });
  await page.waitForFunction(() => !window.SS.estado.sim);
  es(/Las 6 playlists de rekordbox tienen pareja/.test(await cuerpo(page)), 'el mapa se puede cambiar a mano');
  await page.locator('select[aria-label="Playlist de Spotify para Chill"]').selectOption({ index: 0 });
  await page.waitForFunction(() => /1 playlist de rekordbox sin pareja/.test(document.body.innerText));
  await simula(page);
  n = await numeros(page);
  es(cuadra(n, 0, -2, 2, 0) && mundo.busquedas === bus2, 'tras tocar el mapa se simula de nuevo sin búsquedas nuevas: ' + JSON.stringify(n));

  // --- solo se relee lo que cambia ---
  const plT = D.playlists.find(p => p.name === 'NS - Techno'), snapT = plT.snapshot_id, itemsAntes = Object.assign({}, mundo.itemsDe);
  plT.pistas.push({ added_at: '2026-11-22T10:00:00Z', t: D.cat.likeViejo }); plT.snapshot_id = snapT + 'b';
  D.likes.unshift({ added_at: '2026-11-22T11:00:00Z', t: D.cat.s3 });
  let g0 = mundo.spGets, lec;
  try {
    await simula(page, 'Comprobar releyendo Spotify');
    lec = await page.evaluate(() => window.SS.estado.lib.lectura);
    es(lec.releidas === 1 && lec.iguales === 9 && lec.likes === '1 nuevo', 'tras cambiar una playlist y dar un like, solo se relee esa playlist y el like nuevo: ' + JSON.stringify(lec));
    es(Object.keys(mundo.itemsDe).filter(id => mundo.itemsDe[id] !== (itemsAntes[id] || 0)).join() === plT.id && mundo.spGets - g0 === 3, 'a Spotify solo se le pide la lista, esa playlist y la primera página de likes (' + (mundo.spGets - g0) + ' peticiones)');
    es((await page.evaluate(() => window.SS.estado.lib.likes.length)) === D.likes.length && (await page.evaluate(id => window.SS.estado.lib.playlists.find(p => p.id === id).items.length, plT.id)) === plT.pistas.length, 'y lo leído queda completo');
  } finally { plT.pistas.pop(); plT.snapshot_id = snapT; D.likes.shift(); } // los datos de prueba son comunes a los tres flujos
  await simula(page, 'Comprobar releyendo Spotify');
  lec = await page.evaluate(() => window.SS.estado.lib.lectura);
  es(lec.releidas === 1 && lec.likes === 'releídos', 'si desaparece un like se releen los likes enteros: ' + JSON.stringify(lec));
  n = await numeros(page);
  es(cuadra(n, 0, -2, 2, 0) && mundo.busquedas === bus2, 'y la simulación vuelve a dar lo mismo, sin búsquedas nuevas: ' + JSON.stringify(n));

  // --- botón C ---
  await pestana(page, 'Sin repartir');
  await boton(page, 'Calcular').click();
  await page.waitForFunction(() => !!window.SS.estado.c && !window.SS.estado.tarea, null, { timeout: 60000 });
  let filas = await page.evaluate(() => window.SS.estado.c.filas.map(f => ({ id: f.id, o: f.origenes.join('+') })));
  es(filas.length === 3 && E.sinRepartir.every(k => filas.find(f => f.id === D_cat(k))), 'sin repartir: ' + filas.length);
  function D_cat(k) { return D.cat[k].id; }
  es(filas.find(f => f.id === D.cat.s2.id).o === 'Like+Try' && filas.find(f => f.id === D.cat.s1.id).o === 'Down' && filas.find(f => f.id === D.cat.like1.id).o === 'Like', 'cada canción lleva su origen');
  t = await cuerpo(page);
  es(/3 sin repartir/.test(t) && /Cuenta como repartido lo que está en: NS - House/.test(t), 'dice qué playlists cuentan como repartidas');
  es(!/Favorita Ya Repartida/.test(t.split('3 sin repartir')[1] || ''), 'lo que ya está en una NS no sale');
  es(!/Like Antiguo/.test(t) && !/Faro Azul/.test(t), 'no salen los likes anteriores a la fecha ni otra versión de una ya repartida');
  await foto(page, 'sin-repartir' + sufijo);
  await page.locator('.fila', { hasText: 'Solo Me Gusta' }).getByRole('button', { name: 'Ocultar', exact: true }).click();
  es(/2 sin repartir/.test(await cuerpo(page)), 'Ocultar quita la canción de la lista');
  await boton(page, 'Ver la oculta').click();
  es(await page.locator('.fila', { hasText: 'Solo Me Gusta' }).count() === 1, 'las ocultas se pueden ver');
  await boton(page, 'Ver las que no están ocultas').click();
  // cambiar la fecha: entran los likes de julio (70 de relleno) y el de agosto
  await page.locator('input[type="date"]').fill('2026-07-01');
  await page.waitForFunction(() => window.SS.estado.c && window.SS.estado.c.desde === '2026-07-01');
  es((await page.evaluate(() => window.SS.estado.c.filas.length)) === 74, 'la fecha de los likes es ajustable');
  await page.locator('input[type="date"]').fill('2026-09-01');
  await page.waitForTimeout(2500);
  const mem2 = JSON.parse(mundo.archivos.get('/memoria/memoria.json').texto);
  es(mem2.ocultas[D.cat.like1.uri] && mem2.ocultas[D.cat.like1.uri].o === true, 'lo oculto queda en la memoria');
  es(!mem2.decisiones[clDis].si && mem2.decisiones[clOpen] && mem2.decisiones[clOpen].no.length === 1 && mem2.decisiones[clHumo].nada === false, 'la memoria se actualiza sin perder lo anterior');
  const usoMem = Object.keys(mem2.uso || {});
  es(usoMem.length === 1 && /^\d{4}-\d\d-\d\d\|/.test(usoMem[0]) && mem2.uso[usoMem[0]].n > 10 && mem2.uso[usoMem[0]].n <= mundo.spGets, 'las peticiones del día quedan apuntadas en la memoria común (' + (usoMem[0] && mem2.uso[usoMem[0]].n) + ')');

  // --- diagnóstico ---
  await pestana(page, 'Diagnóstico');
  const diag = await page.locator('#diag').inputValue();
  es(/Permiso de escritura en este dispositivo: sí/.test(diag) && /Sincronización: sin hacer/.test(diag) && /añade a «NS -» y «OG -» y quita de ellas lo que muevas en rekordbox; añade y quita en Sound All, Sound Down y Sound Try; todo con confirmación/.test(diag), 'el diagnóstico dice si hay permiso de escritura y si se ha sincronizado');
  es(/SynchroSound 0\.8\.0/.test(diag) && /buscador v5/.test(diag) && /escrituras enviadas: 0/.test(diag) && /Simulación/.test(diag) && diag.indexOf('Dudosas (' + (nD - 2) + ')') >= 0, 'el diagnóstico lleva versión, recuentos y dudosas');
  const usoLs = await page.evaluate(() => JSON.parse(localStorage.getItem('ss.uso')).n);
  es(usoLs === mundo.spGets && diag.indexOf('Peticiones a Spotify hoy: ' + usoLs + ' entre todos tus dispositivos (este: ' + usoLs + ')') >= 0, 'el contador del día coincide con lo que ha recibido Spotify (' + usoLs + ' y ' + mundo.spGets + ')');
  es(/; \d+ peticiones a Spotify\n  playlists releídas: «NS - Techno»\n/.test(diag), 'el diagnóstico dice qué playlists se han releído');
  es(/Último corte de Spotify: ninguno apuntado/.test(diag) && /XML: \/rekordbox\.xml \(\d+ KB\), último cambio 23\/11\/2026 14:05, comprobado \d\d:\d\d/.test(diag), 'el diagnóstico dice si ha habido cortes y de cuándo es el XML');
  es(diag.indexOf('Se añadirían (' + nA + '):') >= 0 && Object.keys(E.add).every(k => diag.indexOf(D.R[k].name) >= 0), 'el diagnóstico lista todas las que se añadirían');
  es(/Se añadirían \(\d+\):\n  con aviso \d+, que van primero[^\n]*\n  r3 Selva Nord — Río Arriba \[3:34\] -> Selva Nord — Río Arriba \[5:01\] \| dura 5:01 en Spotify y 3:34 en rekordbox/.test(diag), 'y las ordena igual que la pantalla, con su nivel de aviso');
  es(/\? Grupo Luna, Hermanos Jota — Veneno - Remix \[6:02\] p=\d+ t=exact a=letra v=sin-nombre/.test(diag), 'el diagnóstico dice por qué una pareja ambigua es dudosa');
  es(/RB Mira Sol — Open Water \(Juno Park Remix\) \[5:40\][^\n]*\n     ~ Mira Sol — Open Water \[5:38\] t=exact a=fuerte v=falta-remix/.test(diag), 'un remix de otra persona con solo la original en Spotify va a «No están», y el diagnóstico lo enseña');
  es(diag.indexOf('Ya están (' + nY + '):') >= 0 && /Radio Silence.*otra versión/.test(diag), 'el diagnóstico lista las que ya están');
  es(diag.indexOf('No están (' + (nN + 2) + ')') >= 0 && /~ Banda Equis — B\.E\.S\.O\.S \[5:15\] t=exact a=sin v=falta-remix/.test(diag), 'el diagnóstico enseña lo más parecido a las que no están y por qué no valió');
  const secretos = await page.evaluate(() => [window.SS.estado.sp.a, window.SS.estado.sp.r, window.SS.estado.db.a, window.SS.estado.db.r]);
  es(secretos.every(s => s && diag.indexOf(s) < 0) && !/refresco-secreto|acceso-\d/.test(diag), 'el diagnóstico no lleva tokens');
  es(diag.indexOf('usuario_prueba') < 0 && diag.indexOf('ejemplo.test') < 0, 'el diagnóstico no lleva el usuario ni el correo');
  await boton(page, 'Copiar').click();
  const porta = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  if (porta !== null) es(porta.indexOf('SynchroSound 0.8.0') === 0, 'el botón Copiar copia el diagnóstico');
  await foto(page, 'diagnostico' + sufijo);

  // --- el candado ---
  await page.locator('.candado').click();
  t = await page.locator('.candado-panel').innerText();
  es(/0 escrituras/.test(t) && t.indexOf(PEDIDOS.split(' ').join(', ')) >= 0, 'el panel del indicador enseña permisos y escrituras');
  es(/solo deja salir tres cosas/.test(t) && /añadir canciones al final de tus playlists «NS - …» y «OG - …» del mapa/.test(t) && /y de tus «NS - …» y «OG - …» del mapa, solo las que has movido en rekordbox a otra playlist de New School u Old Gems/.test(t) && /De cualquier otra playlist no puede quitar nada, y ninguna otra la puede ordenar/.test(t) && /ya no es Spotify quien impide/.test(t) && /user-library-modify/.test(t), 'y dice qué es lo único que puede escribir, quién lo garantiza ahora y que los likes no se pueden tocar');
  es(/Peticiones a Spotify hoy: \d+ entre todos tus dispositivos/.test(t), 'y cuántas peticiones a Spotify se llevan hoy');

  // --- la puerta: aun con el permiso de escritura concedido, nada que no sea GET sale hacia Spotify ---
  const antes = mundo.peticiones.length;
  const idH = D.playlists.find(p => p.name === 'NS - House').id, uriX = D.cat.like1.uri;
  const intentos = [
    ['POST', '/playlists/x/items'], ['PUT', '/playlists/x/items'], ['DELETE', '/playlists/x/items'], ['PATCH', '/playlists/x/items'],
    ['POST', '/playlists/' + idH + '/items', { cuerpo: { uris: [uriX] } }],
    ['PUT', '/playlists/' + idH + '/items', { cuerpo: { uris: [uriX] } }],
    ['DELETE', '/playlists/' + idH + '/items', { cuerpo: { items: [{ uri: uriX }] } }],
    ['PUT', '/playlists/' + idH, { cuerpo: { name: 'Otro nombre' } }],
    ['POST', '/me/playlists', { cuerpo: { name: 'Nueva' } }],
    ['PUT', '/me/tracks', { cuerpo: { ids: ['x'] } }], ['DELETE', '/me/tracks', { cuerpo: { ids: ['x'] } }],
    ['HEAD', '/me'], ['get', '/me'],
  ];
  for (const it of intentos) es(/^Bloqueado/.test(await intenta(page, it)), 'la app corta un ' + it[0] + ' ' + it[1].replace(idH, '<playlist>') + ' antes de que salga');
  es(mundo.peticiones.length === antes && mundo.escrituras.length === 0, 'los intentos bloqueados no llegan a la red');
  es((await page.evaluate(() => window.SS.estado.cont.spBloqueadas)) === intentos.length && (await page.evaluate(() => window.SS.estado.cont.spEscr)) === 0, 'y quedan contados como bloqueados, no como enviados');

  // --- ancho de pantalla ---
  for (const v of ['Inicio', 'Cuentas', 'rekordbox a Spotify', 'Soundeo a Spotify', 'Sin repartir', 'Más', 'Mapa de playlists', 'Playlists de Soundeo', 'Copia', 'Diagnóstico']) {
    await pestana(page, v);
    const desborda = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    es(desborda <= 1, 'la pantalla «' + v + '» no se sale de ancho (' + desborda + ' px)');
  }

  // --- resumen de red ---
  const sp = mundo.peticiones.filter(p => p.host === 'api.spotify.com');
  const noGet = sp.filter(p => p.metodo !== 'GET' && p.metodo !== 'OPTIONS');
  es(noGet.length === 0 && mundo.spotifyNoGet.length === 0, 'a Spotify no ha salido ninguna petición que no sea GET (' + noGet.length + ')');
  es(sp.filter(p => p.metodo === 'GET').length > 20, 'lecturas a Spotify: ' + sp.filter(p => p.metodo === 'GET').length);
  es(mundo.fuera.length === 0, 'ninguna petición a otros sitios: ' + mundo.fuera.join(' | '));
  const hosts = Array.from(new Set(mundo.peticiones.map(p => p.host))).sort().join(' ');
  es(hosts === 'accounts.spotify.com api.dropboxapi.com api.spotify.com content.dropboxapi.com santi7guti.github.io www.dropbox.com', 'solo habla con: ' + hosts);
  const permitidos = ['oauth2/token', 'files/list_folder', 'files/download', 'files/upload', 'files/get_metadata', 'users/get_current_account'];
  es(mundo.sp429 === 0, 'y Spotify no ha cortado en ningún momento');
  es(Array.from(mundo.dbEndpoints).every(e => permitidos.indexOf(e) >= 0 || e === '/oauth2/token'), 'Dropbox: solo listar, bajar y subir; nada de borrar ni mover (' + Array.from(mundo.dbEndpoints).join(', ') + ')');
  es(mundo.archivos.get('/rekordbox.xml').texto === xmlAntes && mundo.archivos.get('/rekordbox.xml').rev === revAntes, 'el XML de rekordbox no se ha tocado');
  es(Array.from(mundo.archivos.keys()).every(k => k === '/rekordbox.xml' || k === '/notas.txt' || k.startsWith('/copias/') || k.startsWith('/memoria/')), 'en Dropbox solo se escribe en copias/ y memoria/');
  es(consola.length === 0, 'sin errores en la consola: ' + consola.slice(0, 3).join(' | '));
  await ctx.close();
}

async function casos() {
  console.log('Casos sueltos');
  // vuelta con un state que no es el nuestro
  let x = await nuevo();
  await x.page.goto(SITIO + '?code=robado&state=sp.loquesea');
  await x.page.waitForSelector('.aviso.error');
  es(/no corresponde a lo que se pidió/.test(await cuerpo(x.page)) && !(await x.page.evaluate(() => window.SS.estado.sp)), 'una vuelta con otro state se rechaza y no guarda nada');
  es(x.page.url() === SITIO, 'y la dirección queda limpia');
  es(!x.mundo.peticiones.find(p => p.ruta === '/api/token'), 'ni siquiera se intenta canjear el código');
  await x.ctx.close();

  // el usuario dice que no
  x = await nuevo({ denegar: 'sp' });
  await conecta(x.page, 'Spotify');
  es(/Spotify no se ha conectado \(access_denied\)/.test(await cuerpo(x.page)), 'si se deniega el permiso, lo dice');
  await x.ctx.close();

  // Spotify concede más de lo pedido (tocar los likes): no se guarda
  x = await nuevo({ scopeSpotify: PEDIDOS + ' user-library-modify' });
  await conecta(x.page, 'Spotify');
  es(/permisos que esta versión no debe tener \(user-library-modify\)/.test(await cuerpo(x.page)), 'si Spotify concediese el permiso de tocar los likes, la conexión no se guarda');
  es(!(await x.page.evaluate(() => window.SS.estado.sp || localStorage.getItem('ss.sp'))), 'y no queda ningún token');
  await x.ctx.close();

  // token caducado: se renueva solo
  x = await nuevo();
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
  await x.page.waitForFunction(() => /como Prueba/.test(document.body.innerText), null, { timeout: 15000 }); // el nombre se pide una vez, al conectar
  await x.page.evaluate(() => { for (const k of ['ss.sp', 'ss.db']) { const t = JSON.parse(localStorage.getItem(k)); t.exp = Date.now() - 1000; localStorage.setItem(k, JSON.stringify(t)); } });
  await x.page.reload();
  await x.page.waitForFunction(() => /como Prueba/.test(document.body.innerText) && /como Cuenta de Prueba/.test(document.body.innerText), null, { timeout: 15000 });
  es(x.mundo.refrescos.db === 1 && x.mundo.refrescos.sp === 0, 'al recargar con los tokens caducados se renueva el de Dropbox y a Spotify no se le pide nada');
  await x.page.evaluate(() => window.SS.spotify('GET', '/me'));
  es(x.mundo.refrescos.sp === 1, 'y el de Spotify se renueva solo en la primera lectura');
  // token revocado en el servidor (401): también se renueva
  x.mundo.tokens.sp.clear(); x.mundo.tokens.db.clear();
  await eligeXml(x.page);
  es(x.mundo.refrescos.db === 2, 'ante un 401 de Dropbox renueva y reintenta');
  await x.ctx.close();

  // cuenta no dada de alta en la app de Spotify
  x = await nuevo({ prohibido: true });
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
  await x.page.waitForSelector('.aviso.error');
  es(/User Management/.test(await cuerpo(x.page)), 'un 403 de Spotify explica lo de User Management');
  await x.ctx.close();

  // archivo que no es de rekordbox
  x = await nuevo({ xml: '<?xml version="1.0"?><otra_cosa/>' });
  await conecta(x.page, 'Dropbox');
  await boton(x.page, 'Ver archivos de la carpeta').click();
  await boton(x.page, 'Usar este').click();
  await x.page.waitForSelector('.aviso.error');
  es(/no es un XML de rekordbox/.test(await cuerpo(x.page)), 'un XML que no es de rekordbox se rechaza');
  await x.ctx.close();

  // XML sin las carpetas esperadas
  x = await nuevo({ xml: '<?xml version="1.0"?><DJ_PLAYLISTS Version="1.0.0"><COLLECTION Entries="0"></COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="0"></NODE></PLAYLISTS></DJ_PLAYLISTS>' });
  await conecta(x.page, 'Dropbox');
  await eligeXml(x.page);
  es(/no encuentro las carpetas/.test(await cuerpo(x.page)), 'un XML vacío avisa de que faltan las carpetas');
  await x.ctx.close();

  // a Dropbox le falta el permiso de listar
  x = await nuevo({ sinPermisoLista: true });
  await conecta(x.page, 'Dropbox');
  await boton(x.page, 'Ver archivos de la carpeta').click();
  await x.page.waitForSelector('.aviso.error');
  es(/le falta el permiso «files\.metadata\.read»/.test(await cuerpo(x.page)), 'si falta un permiso de Dropbox dice cuál');
  await x.ctx.close();

  // Spotify corta a media simulación sin decir motivo ni plazo: se para a la primera y no insiste
  x = await nuevo({ corte: { desde: 24 } });
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await simula(x.page);
  let t = await cuerpo(x.page);
  es(/Spotify ha cortado las peticiones de la app por haber hecho demasiadas\. No dice cuánto hay que esperar/.test(t), 'un corte de Spotify para la simulación y dice lo que se sabe, sin inventar un plazo');
  es(x.mundo.sp429 === 1, 'se para al primer 429, sin reintentar (' + x.mundo.sp429 + ')');
  es(/Simulación incompleta/.test(t), 'y lo ya resuelto se enseña como incompleto');
  es(x.mundo.archivos.has('/memoria/cache-busquedas.json') && x.mundo.archivos.has('/memoria/cache-biblioteca.json'), 'y lo buscado y lo leído hasta ahí quedan guardados');
  let g = x.mundo.spGets;
  await boton(x.page, 'Comprobar otra vez').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  es(x.mundo.spGets === g && /No se ha enviado nada a Spotify/.test(await cuerpo(x.page)), 'mientras dura la guarda, volver a pulsar no envía nada a Spotify');
  es(await x.page.locator('.corte-sp').count() === 1, 'y el corte se ve en pantalla');
  x.mundo.opc.corte = null; // Spotify vuelve a dejar pasar
  await boton(x.page, 'Probar ahora (gasta 1 petición)').click();
  await x.page.waitForFunction(() => /Spotify vuelve a responder/.test(document.body.innerText) && !window.SS.estado.tarea);
  es(x.mundo.spGets === g + 1 && await x.page.locator('.corte-sp').count() === 0, 'la prueba a mano gasta una sola petición y, si va bien, quita el aviso');
  const pBus = x.mundo.peticiones.filter(p => p.host === 'api.spotify.com').slice(-1)[0];
  es(pBus.ruta === '/v1/search' && /limit=1/.test(pBus.q) && /[?&]q=[^&]+/.test(pBus.q), 'y prueba la llamada que se cortó (una búsqueda, con texto que buscar), no el perfil (' + pBus.ruta + pBus.q + ')');
  await simula(x.page, 'Comprobar otra vez');
  es(!(await x.page.evaluate(() => window.SS.estado.sim.incompleta)), 'y la simulación ya termina');
  await pestana(x.page, 'Diagnóstico');
  es(/Último corte de Spotify: [^\n]* en \/search; motivo: no lo dice; plazo: no legible; volvió a responder el /.test(await x.page.locator('#diag').inputValue()), 'el diagnóstico guarda cuándo cortó y cuándo volvió');
  await x.ctx.close();

  // corte mientras lee la biblioteca: lo leído se conserva y no se vuelve a pedir
  x = await nuevo({ corte: { desde: 6, cuota: true } });
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await pestana(x.page, 'rekordbox a Spotify');
  await boton(x.page, 'Comprobar cambios').click();
  await x.page.waitForSelector('.aviso.error');
  t = await cuerpo(x.page);
  es(/se ha agotado la cuota del modo desarrollo/.test(t) && /Lo ya leído se conserva/.test(t), 'si es la cuota, lo dice con su nombre');
  es(x.mundo.sp429 === 1, 'también ahí se para al primer rechazo');
  const leidas = D.playlists.slice(0, 3).map(p => p.id);
  es(leidas.every(id => x.mundo.itemsDe[id] === 1), 'antes del corte había leído tres playlists');
  await pestana(x.page, 'Diagnóstico');
  es(/motivo: QUOTA_EXCEEDED; plazo: no legible; los botones no envían nada hasta [^\n]*\(la app nunca prueba sola\)/.test(await x.page.locator('#diag').inputValue()), 'y el diagnóstico apunta el motivo que da Spotify');
  x.mundo.opc.corte = null;
  await pestana(x.page, 'rekordbox a Spotify');
  await boton(x.page, 'Probar ahora (gasta 1 petición)').click();
  await x.page.waitForFunction(() => /Spotify vuelve a responder/.test(document.body.innerText) && !window.SS.estado.tarea);
  await simula(x.page);
  es(leidas.every(id => x.mundo.itemsDe[id] === 1) && !(await x.page.evaluate(() => window.SS.estado.sim.incompleta)), 'al seguir, las playlists ya leídas no se vuelven a pedir');
  await x.ctx.close();

  // corte parcial (Spotify corta por grupos de llamadas): el perfil responde y las playlists no
  x = await nuevo({ corte: { desde: 1, cuota: true, rutas: ['/me/playlists'] } });
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await x.page.waitForFunction(() => /como Prueba/.test(document.body.innerText), null, { timeout: 15000 });
  es(x.mundo.sp429 === 0, 'corte parcial: el perfil sí responde');
  await pestana(x.page, 'rekordbox a Spotify');
  await boton(x.page, 'Comprobar cambios').click();
  await x.page.waitForSelector('.corte-sp');
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  es(x.mundo.sp429 === 1 && /se ha agotado la cuota/.test(await cuerpo(x.page)), 'las playlists dan 429 y se para');
  t = await x.page.locator('.corte-sp').innerText();
  es(/los botones no envían nada a Spotify/.test(t) && /La app no prueba sola/.test(t) && !/no lo intentará/.test(t), 'el aviso no da a entender que la app vaya a probar sola');
  es(/Prueba la misma llamada que rechazó Spotify \(\/me\/playlists\)/.test(t), 'y dice qué llamada se prueba');
  const aSp = () => x.mundo.peticiones.filter(p => p.host === 'api.spotify.com');
  let nSp = aSp().length;
  await boton(x.page, 'Probar ahora (gasta 1 petición)').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  const pr = aSp().slice(nSp);
  es(pr.length === 1 && pr[0].ruta === '/v1/me/playlists' && pr[0].q === '?limit=1', '«Probar ahora» pide la llamada rechazada, con lo mínimo (' + pr.map(p => p.ruta + p.q).join(', ') + ')');
  es(x.mundo.sp429 === 2 && !/Spotify vuelve a responder/.test(await cuerpo(x.page)) && await x.page.locator('.corte-sp').count() === 1, 'si sigue cortada, no dice que Spotify ha vuelto y el aviso sigue');
  await x.page.evaluate(() => window.SS.spotify('GET', '/me', { aunque: true }));
  es(!(await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')).fin)), 'que responda el perfil no termina un corte de las playlists');
  // el plazo escrito a mano
  const campo = x.page.locator('#retry-mano');
  es(await campo.count() === 1 && /F12 → Network → la última fila en rojo → Headers → Response headers → Retry-After/.test(await x.page.locator('.corte-sp').innerText()), 'el aviso lleva la casilla del plazo y cómo leerlo');
  await campo.fill('abc');
  await boton(x.page, 'Guardar plazo').click();
  es(/Escribe solo el número entero que pone en Retry-After/.test(await cuerpo(x.page)) && !(await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')).mano)), 'un plazo que no es un número no se guarda');
  const lsCorte = () => x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')));
  const malos = ['', ' ', '0', '00', '-5', '+90', '9000s', 's9000', '1.5', '9.000', '9,000', '9 000', '1e3', '0x10', '604801', '9999999', '９０００'];
  const colados = [];
  for (const v of malos) {
    await campo.fill(v);
    await boton(x.page, 'Guardar plazo').click();
    if ((await lsCorte()).mano || await boton(x.page, 'Sí, es correcto').count()) colados.push(JSON.stringify(v));
  }
  es(colados.length === 0 && await x.page.locator('.corte-sp').count() === 1, 'no se guarda ni se reinterpreta nada que no sea un número entero de segundos entre 1 y 7 días (' + (colados.join(' ') || 'ninguno colado') + ')');
  await campo.fill(' 9600 ');
  await campo.press('Enter');
  es((await lsCorte()).mano && (await lsCorte()).mano.s === 9600 && /Según el plazo que escribiste/.test(await x.page.locator('.corte-sp').innerText()), 'la tecla Enter también guarda el plazo');
  // se puede corregir: mientras se escribe, la pantalla no se repinta; al soltar la casilla, sí
  await campo.fill('90');
  await x.page.evaluate(() => { window.SS.estado.candado = true; window.SS.pinta(); });
  es(await x.page.evaluate(() => !!document.activeElement && document.activeElement.id === 'retry-mano' && document.activeElement.value === '90') && await x.page.locator('.candado-panel').count() === 0, 'si la pantalla se repinta mientras se escribe, no se pierde lo escrito');
  await x.page.keyboard.type('00');
  await x.page.evaluate(() => document.activeElement.blur());
  await x.page.waitForTimeout(600);
  es(await x.page.locator('.candado-panel').count() === 1 && await campo.inputValue() === '9000', 'al soltar la casilla se hace la repintada pendiente, con lo escrito');
  // en el iPhone, tocar un botón no le quita el foco a un campo: la pantalla tiene que cambiar igual
  await campo.focus();
  await x.page.evaluate(() => document.querySelector('.cab .volver').click());
  es((await x.page.evaluate(() => window.SS.estado.vista)) === 'inicio' && /Inicio/.test(await x.page.locator('.pestana.activa').innerText()), 'un botón pulsado con el foco aún en la casilla cambia la pantalla');
  await pestana(x.page, 'Copia');
  // los demás botones tampoco envían nada durante el corte
  g = x.mundo.spGets;
  await boton(x.page, 'Hacer una copia ahora').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  await pestana(x.page, 'Sin repartir');
  await boton(x.page, 'Leer Spotify y calcular').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  es(x.mundo.spGets === g && !Array.from(x.mundo.archivos.keys()).some(k => k.startsWith('/copias/')), 'durante el corte, ni «Hacer una copia» ni «Leer Spotify y calcular» envían nada a Spotify');
  await pestana(x.page, 'rekordbox a Spotify');
  es(await campo.inputValue() === '9000', 'y lo escrito en la casilla sigue ahí al volver');
  await boton(x.page, 'Guardar plazo').click();
  const cm = await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')));
  es(cm.mano && cm.mano.s === 9000 && cm.hasta === cm.t + 9000000 && cm.mano.hasta === cm.hasta, 'el plazo a mano cuenta desde la hora del rechazo, no desde que se escribe, y se puede corregir (9600 → 9000)');
  es(cm.e > 0, 'cada vez que se apunta el corte queda la hora en que se escribió');
  const hora = await x.page.evaluate(v => { const d = new Date(v), z = n => String(n).padStart(2, '0'); return z(d.getHours()) + ':' + z(d.getMinutes()); }, cm.hasta);
  t = await x.page.locator('.corte-sp').innerText();
  es(t.indexOf('Según el plazo que escribiste, Spotify vuelve a las ' + hora) >= 0 && t.indexOf('Hasta las ' + hora) >= 0 && /Guardado: Spotify vuelve a las /.test(await cuerpo(x.page)), 'y enseña la hora real (' + hora + ')');
  await x.page.waitForTimeout(1700);
  const memC = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto).ajustes.corteSp.v;
  es(memC.mano && memC.mano.s === 9000 && memC.hasta === cm.hasta, 'el plazo a mano queda en la memoria común, para el otro dispositivo');
  g = x.mundo.spGets;
  await boton(x.page, 'Comprobar cambios').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  es(x.mundo.spGets === g && /No se ha enviado nada a Spotify/.test(await cuerpo(x.page)), 'con el plazo a mano, los botones siguen sin enviar nada');
  await boton(x.page, 'Probar ahora (gasta 1 petición)').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  const cm2 = await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')));
  es(x.mundo.sp429 === 3 && cm2.t > cm.t && cm2.hasta === cm.hasta && cm2.mano && cm2.mano.s === 9000, 'un rechazo nuevo no acorta el plazo escrito a mano');
  es(await boton(x.page, 'Probar ahora (gasta 1 petición)').count() === 1, '«Probar ahora» sigue a la vista aunque haya plazo a mano');
  x.mundo.opc.corte = null;
  await boton(x.page, 'Probar ahora (gasta 1 petición)').click();
  await x.page.waitForFunction(() => /Spotify vuelve a responder a la llamada que había rechazado \(\/me\/playlists\)/.test(document.body.innerText) && !window.SS.estado.tarea);
  es(await x.page.locator('.corte-sp').count() === 0 && (await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')).fin)) > 0, 'cuando la llamada rechazada responde, el corte se da por terminado');
  await pestana(x.page, 'Diagnóstico');
  es(/en \/me\/playlists; motivo: QUOTA_EXCEEDED; plazo: no legible; a mano: Retry-After 9000 s \(escrito el [^)]+\), vuelve el [^;]+; volvió a responder el /.test(await x.page.locator('#diag').inputValue()), 'el diagnóstico lleva el plazo escrito a mano y cuándo volvió');
  // un corte nuevo no hereda el plazo de uno que ya terminó
  x.mundo.opc.corte = { desde: 1, cuota: true, rutas: ['/me/playlists'] };
  await pestana(x.page, 'rekordbox a Spotify');
  await boton(x.page, 'Comprobar cambios').click();
  await x.page.waitForSelector('.corte-sp');
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  const cm3 = await lsCorte();
  es(!cm3.mano && !cm3.fin && Math.abs(cm3.hasta - cm3.t - 3600000) < 5 && !/Según el plazo que escribiste/.test(await x.page.locator('.corte-sp').innerText()), 'un corte nuevo no hereda el plazo a mano de uno que ya terminó');
  // en la consola solo pueden estar los rechazos de Spotify que la prueba provoca; nada de fallos al pintar
  const raros = x.consola.filter(m => !/Límite de peticiones de Spotify/.test(m));
  es(raros.length === 0 && !/Error al pintar/.test(await cuerpo(x.page)), 'corte parcial sin errores propios en la consola: ' + raros.slice(0, 3).join(' | '));
  await x.ctx.close();

  // la casilla del plazo: pulsación lenta, plazo que ya ha pasado, aviso caducado y recarga
  x = await nuevo({ corte: { desde: 1, cuota: true, rutas: ['/me/playlists'] } });
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  const lsC = () => x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')));
  const corta = async () => { await pestana(x.page, 'rekordbox a Spotify'); await boton(x.page, 'Comprobar cambios').click(); await x.page.waitForSelector('.corte-sp'); await x.page.waitForFunction(() => !window.SS.estado.tarea); };
  await corta();
  const casilla = x.page.locator('#retry-mano');
  await casilla.fill('9000');
  await x.page.evaluate(() => window.SS.pinta()); // queda una repintada pendiente
  const caja = await boton(x.page, 'Guardar plazo').boundingBox();
  await x.page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
  await x.page.mouse.down();
  await x.page.waitForTimeout(700);
  await x.page.mouse.up();
  await x.page.waitForTimeout(300);
  es((await lsC()).mano && (await lsC()).mano.s === 9000, 'una pulsación lenta sobre «Guardar plazo» con una repintada pendiente no se pierde');
  // un plazo que ya habría pasado (p. ej. una errata) no suelta los botones sin preguntar
  await x.page.waitForTimeout(1100);
  await casilla.fill('1');
  await boton(x.page, 'Guardar plazo').click();
  t = await x.page.locator('.corte-sp').innerText();
  es(/Con 1 s, Spotify habría vuelto a [^,]+, que ya ha pasado\. Si el número está bien, los botones volverán a enviar ya\. ¿Es correcto\?/.test(t) && (await lsC()).mano.s === 9000, 'un plazo que ya habría pasado no se guarda sin preguntar');
  g = x.mundo.spGets;
  await boton(x.page, 'Corregir').click();
  es(await casilla.inputValue() === '1' && await boton(x.page, 'Sí, es correcto').count() === 0 && (await lsC()).mano.s === 9000, '«Corregir» vuelve a la casilla con lo escrito, sin guardar nada');
  await boton(x.page, 'Guardar plazo').click();
  await boton(x.page, 'Sí, es correcto').click();
  es((await lsC()).mano.s === 1 && await x.page.locator('.corte-sp').count() === 0 && /los botones ya vuelven a enviar/.test(await cuerpo(x.page)) && x.mundo.spGets === g, 'confirmado, se guarda, lo dice y la app no envía nada por su cuenta');
  await corta();
  es(x.mundo.spGets === g + 1 && !(await lsC()).mano, 'después los botones vuelven a enviar; y un plazo ya vencido no pasa al rechazo siguiente');
  // el aviso sigue en pantalla pero la espera de la app ya terminó: el plazo aún se puede escribir
  await x.page.evaluate(() => { const c = JSON.parse(localStorage.getItem('ss.corte')); c.hasta = Date.now() - 1; localStorage.setItem('ss.corte', JSON.stringify(c)); });
  await casilla.fill('9000');
  await boton(x.page, 'Guardar plazo').click();
  const cV = await lsC();
  es(cV.mano && cV.mano.s === 9000 && cV.hasta === cV.t + 9000000 && /Según el plazo que escribiste/.test(await x.page.locator('.corte-sp').innerText()), 'con la espera de la app ya vencida y el aviso aún en pantalla, el plazo se guarda y vuelve a frenar');
  // si ese corte ya terminó, lo dice en vez de no hacer nada
  await x.page.evaluate(() => { const c = JSON.parse(localStorage.getItem('ss.corte')); c.fin = Date.now(); c.e = Date.now(); localStorage.setItem('ss.corte', JSON.stringify(c)); });
  await casilla.fill('9000');
  await boton(x.page, 'Guardar plazo').click();
  es(/Ya no hay ningún corte de Spotify pendiente/.test(await cuerpo(x.page)) && await x.page.locator('.corte-sp').count() === 0, 'y si el corte ya terminó, «Guardar plazo» lo dice y quita el aviso');
  // recargar justo después de guardar: el plazo no se queda solo en este dispositivo
  await corta();
  await x.page.waitForTimeout(1800); // que suba el corte nuevo
  await casilla.fill('9000');
  await boton(x.page, 'Guardar plazo').click();
  await x.page.reload();
  const enMem = () => JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto).ajustes.corteSp.v;
  const antesDeSubir = !!enMem().mano;
  await x.page.waitForFunction(() => !!(window.SS && window.SS.estado.memLista), null, { timeout: 15000 });
  await x.page.waitForTimeout(2500);
  es(!antesDeSubir && enMem().mano && enMem().mano.s === 9000 && enMem().t === (await lsC()).t, 'si se recarga antes de que el plazo suba a Dropbox, se sube al volver a cargar');
  const raros2 = x.consola.filter(m => !/Límite de peticiones de Spotify/.test(m));
  es(raros2.length === 0 && !/Error al pintar/.test(await cuerpo(x.page)), 'la casilla, sin errores propios en la consola: ' + raros2.slice(0, 3).join(' | '));
  await x.ctx.close();

  // un corte guardado sin la llamada (datos ajenos): se prueba la lista de playlists y esa prueba lo cierra
  x = await nuevo();
  await x.page.evaluate(() => localStorage.setItem('ss.corte', JSON.stringify({ t: Date.now() - 1000, cuota: true, motivo: 'QUOTA_EXCEEDED', espera: null, hasta: Date.now() + 3600000 })));
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
  await x.page.waitForSelector('.corte-sp');
  es(await x.page.locator('.aviso.error').count() === 0 && x.mundo.spGets === 0, 'conectar Spotify durante un corte no pide nada ni deja un aviso de error');
  t = await x.page.locator('.corte-sp').innerText();
  es(/Prueba la misma llamada que rechazó Spotify \(\/me\/playlists\)/.test(t) && !/undefined/.test(await cuerpo(x.page)) && !/undefined/.test(await x.page.evaluate(() => window.SS.diagnostico())), 'un corte sin la llamada apuntada no enseña «undefined»');
  await boton(x.page, 'Probar ahora (gasta 1 petición)').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  const pSin = x.mundo.peticiones.filter(p => p.host === 'api.spotify.com').slice(-1)[0];
  es(pSin.ruta === '/v1/me/playlists' && pSin.q === '?limit=1' && (await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')).fin)) > 0 && await x.page.locator('.corte-sp').count() === 0, 'y «Probar ahora» lo cierra aunque no se sepa qué llamada era');
  await x.ctx.close();

  // el mismo corte visto desde dos dispositivos: el plazo a mano y el «fin» del otro se ven aquí
  x = await nuevo();
  const T = Date.now() - 600000;
  const base = { t: T, cuota: true, motivo: 'QUOTA_EXCEEDED', espera: null, hasta: T + 3600000, ruta: '/me/playlists', e: T };
  const mano = { s: 9000, t: T + 60000, hasta: T + 9000000 };
  const memCon = v => JSON.stringify({ v: 1, mapa: {}, soundeo: {}, decisiones: {}, ocultas: {}, pares: {}, ajustes: { corteSp: { v, t: v.e } }, uso: {} });
  const ponLs = c => x.page.evaluate(v => localStorage.setItem('ss.corte', JSON.stringify(v)), c);
  await ponLs(base);
  x.mundo.pon('/memoria/memoria.json', memCon(Object.assign({}, base, { hasta: mano.hasta, mano, e: T + 60000 })));
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
  await x.page.waitForSelector('.corte-sp');
  // el aviso sale primero con lo de este navegador; lo de la memoria común llega al cargarla
  await x.page.waitForFunction(() => window.SS.estado.memLista && /Según el plazo que escribiste/.test((document.querySelector('.corte-sp') || {}).innerText || ''), null, { timeout: 15000 }).catch(() => {});
  es(/Según el plazo que escribiste/.test(await x.page.locator('.corte-sp').innerText()) && x.mundo.spGets === 0, 'el plazo escrito en el otro dispositivo sobre el mismo corte se ve aquí');
  x.mundo.pon('/memoria/memoria.json', memCon(Object.assign({}, base, { hasta: mano.hasta, mano, fin: T + 120000, e: T + 120000 })));
  await x.page.reload();
  await x.page.waitForFunction(() => !!(window.SS && window.SS.estado.memLista), null, { timeout: 15000 });
  es(await x.page.locator('.corte-sp').count() === 0, 'y si el otro dispositivo vio que Spotify había vuelto, aquí tampoco frena');
  await ponLs(Object.assign({}, base, { fin: T + 120000, e: T + 120000 }));
  x.mundo.pon('/memoria/memoria.json', memCon(Object.assign({}, base, { hasta: mano.hasta, mano, e: T + 180000 })));
  await x.page.reload();
  await x.page.waitForFunction(() => !!(window.SS && window.SS.estado.memLista), null, { timeout: 15000 });
  es(await x.page.locator('.corte-sp').count() === 0 && /volvió a responder el /.test(await x.page.evaluate(() => window.SS.diagnostico())), 'un «fin» apuntado aquí no se pierde aunque el otro escribiera después sobre el mismo corte');
  // con el plazo ya pasado, una llamada que responde solo cierra el corte si es la misma ruta
  const ya = await x.page.evaluate(() => Date.now());
  await ponLs({ t: ya - 300000, cuota: true, motivo: 'QUOTA_EXCEEDED', espera: null, hasta: ya - 60000, ruta: '/playlists/otra/items', e: ya - 300000 });
  es(/en \/playlists\/otra\/items; [^\n]*; la espera terminó a las \d\d:\d\d; todavía no se ha visto responder a esa llamada/.test(await x.page.evaluate(() => window.SS.diagnostico())), 'el diagnóstico de un corte con la espera vencida no habla en presente');
  await x.page.evaluate(() => window.SS.spotify('GET', '/me'));
  await x.page.evaluate(() => window.SS.spotify('GET', '/me/playlists?limit=1'));
  es(!(await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')).fin)), 'que respondan el perfil o la lista de playlists no termina un corte de otra llamada');
  await x.page.evaluate(id => window.SS.spotify('GET', '/playlists/' + id + '/items?limit=1'), D.playlists.find(p => p.owner.id === D.YO.id).id);
  es((await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')).fin)) > 0, 'sí lo termina que responda esa misma llamada (aunque sea de otra playlist)');
  // las reglas para unir el corte de este navegador con el de la memoria común, una a una
  const U = await x.page.evaluate(() => {
    const u = window.SS.uneCortes, t = 1000000, m = { s: 50, t: t + 5, hasta: t + 50000 }, r = {};
    const A = { t, hasta: t + 10000, ruta: '/me/playlists', e: t }, con = o => Object.assign({}, A, o);
    r['sin nada o con uno solo'] = u(null, null) === null && u(A, null) === A && u(null, A) === A && u({}, A) === A;
    r['de dos rechazos manda el más reciente'] = u(A, { t: t + 1, hasta: t + 20000 }).t === t + 1 && u({ t: t + 1, hasta: t + 20000 }, A).t === t + 1;
    const h1 = u(con({ mano: m, hasta: m.hasta }), { t: t + 1, hasta: t + 20000, e: t + 1 });
    r['un rechazo nuevo conserva el plazo a mano que acaba más tarde'] = h1.t === t + 1 && h1.hasta === m.hasta && h1.mano.s === 50;
    const h2 = u(con({ mano: m, hasta: m.hasta, fin: t + 9 }), { t: t + 1, hasta: t + 20000 });
    r['no lo conserva si aquel corte ya terminó'] = !h2.mano && h2.hasta === t + 20000;
    const h3 = u(con({ mano: m, hasta: m.hasta }), { t: t + 1, hasta: t + 90000 });
    r['ni si el plazo a mano acaba antes'] = !h3.mano && h3.hasta === t + 90000;
    const h4 = u(con({ mano: m, hasta: m.hasta }), { t: t + 1, hasta: t + 20000, fin: t + 30 });
    r['ni si el rechazo nuevo ya terminó'] = !h4.mano && h4.fin === t + 30;
    r['mismo rechazo: gana lo último escrito'] = !!u(con({ e: t + 2, mano: m, hasta: m.hasta }), con({ e: t + 1 })).mano && !!u(con({ e: t + 1 }), con({ e: t + 2, mano: m, hasta: m.hasta })).mano;
    r['mismo rechazo: un fin no se pierde'] = u(con({ e: t + 2 }), con({ e: t + 1, fin: t + 7 })).fin === t + 7;
    const h7 = u(A, con({ mano: m, hasta: m.hasta }));
    r['mismo rechazo escrito a la vez: el plazo no se pierde'] = !!h7.mano && h7.hasta === m.hasta;
    const sinE = { t, hasta: t + 10000 };
    r['cortes de la v0.1.5 (sin hora de escritura)'] = u(sinE, Object.assign({}, sinE, { fin: t + 3 })).fin === t + 3 && u(sinE, sinE) === sinE;
    const m2 = { s: 20, t: t + 8, hasta: t + 20000 };
    const h8 = u(con({ e: t + 5, mano: m, hasta: m.hasta }), con({ e: t + 8, mano: m2, hasta: m2.hasta }));
    r['un plazo corregido a uno más corto se respeta'] = h8.mano.s === 20 && h8.hasta === m2.hasta;
    return r;
  });
  for (const k of Object.keys(U)) es(U[k] === true, 'unir cortes: ' + k);
  await x.ctx.close();

  // un rechazo nuevo aquí no borra el plazo que se escribió en el otro dispositivo y que aquí aún no se había bajado
  x = await nuevo({ corte: { desde: 1, cuota: true, rutas: ['/me/playlists'] } });
  const T1 = Date.now() - 60000;
  const c1 = { t: T1, cuota: true, motivo: 'QUOTA_EXCEEDED', espera: null, hasta: T1 + 3600000, ruta: '/me/playlists', e: T1 };
  const mOtro = { s: 9000, t: T1 + 30000, hasta: T1 + 9000000 };
  x.mundo.pon('/memoria/memoria.json', memCon(c1));
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
  await x.page.waitForFunction(() => window.SS.estado.memLista && !!document.querySelector('.corte-sp'), null, { timeout: 15000 });
  x.mundo.pon('/memoria/memoria.json', memCon(Object.assign({}, c1, { hasta: mOtro.hasta, mano: mOtro, e: T1 + 30000 }))); // el otro dispositivo escribe el plazo
  await boton(x.page, 'Probar ahora (gasta 1 petición)').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea);
  await x.page.waitForFunction(() => /Según el plazo que escribiste/.test((document.querySelector('.corte-sp') || {}).innerText || ''), null, { timeout: 8000 }).catch(() => {});
  const cU = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto).ajustes.corteSp.v;
  es(x.mundo.sp429 === 1 && cU.t > T1 && !!cU.mano && cU.mano.s === 9000 && cU.hasta === mOtro.hasta, 'un rechazo nuevo en este dispositivo no acorta en la memoria común el plazo escrito en el otro (' + JSON.stringify({ nuevo: cU.t > T1, mano: cU.mano && cU.mano.s, min: Math.round((cU.hasta - Date.now()) / 60000) }) + ')');
  es(/Según el plazo que escribiste/.test(await x.page.locator('.corte-sp').innerText()), 'y este dispositivo pasa a verlo sin recargar');
  await x.ctx.close();

  // si Spotify dice el plazo y el navegador lo puede leer, se enseña y se respeta
  x = await nuevo({ corte: { desde: 3, retry: 7200, expone: true } });
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await pestana(x.page, 'rekordbox a Spotify');
  await boton(x.page, 'Comprobar cambios').click();
  await x.page.waitForSelector('.aviso.error');
  es(/Pide esperar 2 h\./.test(await cuerpo(x.page)), 'con plazo legible, dice el que da Spotify');
  const ct = await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')));
  es(ct.espera === 7200 && Math.abs(ct.hasta - ct.t - 7200000) < 5 && ct.cuota === false, 'y no reintenta hasta entonces');
  await x.ctx.close();

  // primera vez con esta versión: sin lo leído guardado, se parte de la última copia completa
  x = await nuevo();
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await pestana(x.page, 'Copia');
  await boton(x.page, 'Hacer una copia ahora').click();
  await x.page.waitForFunction(() => /Guardada: \/copias\//.test(document.body.innerText) && !window.SS.estado.tarea, null, { timeout: 60000 });
  const foto1 = () => x.page.evaluate(() => JSON.stringify([window.SS.estado.lib.playlists.map(p => [p.id, p.nombre, p.total, p.contenido, p.motivo, p.items]), window.SS.estado.lib.likes]));
  const entera = await foto1();
  x.mundo.archivos.delete('/memoria/cache-biblioteca.json'); // como si viniera de una versión que aún no lo guardaba
  await x.page.reload();
  await x.page.waitForFunction(() => !!(window.SS && window.SS.estado.xml), null, { timeout: 15000 });
  g = x.mundo.spGets;
  await simula(x.page);
  const lecS = await x.page.evaluate(() => window.SS.estado.lib.lectura);
  es(lecS.peticiones === 2 && lecS.releidas === 0 && lecS.iguales === 10 && lecS.likes === 'sin cambios' && /partiendo de la copia spotify-completa-/.test(await cuerpo(x.page)), 'sin lo leído guardado se parte de la última copia y la biblioteca solo se comprueba: ' + JSON.stringify(lecS));
  es(x.mundo.spGets - g === 2 + x.mundo.busquedas, 'el resto de peticiones son las búsquedas de canciones, que se hacen una vez (' + x.mundo.busquedas + ')');
  es((await foto1()) === entera, 'y lo reconstruido desde la copia es idéntico a lo leído de Spotify');
  es(x.mundo.archivos.has('/memoria/cache-biblioteca.json') && !JSON.parse(x.mundo.archivos.get('/memoria/cache-biblioteca.json').texto).semilla, 'a partir de ahí queda guardado como lectura normal');
  // y siempre se puede releer todo a propósito
  await pestana(x.page, 'Diagnóstico');
  g = x.mundo.spGets;
  await boton(x.page, 'Releer todo Spotify').click();
  es(x.mundo.spGets === g && !(await x.page.evaluate(() => window.SS.estado.tarea)) && /¿Releer todo Spotify\? Vuelve a pedir todas tus playlists y likes: unas \d+ peticiones/.test(await cuerpo(x.page)), '«Releer todo Spotify» pide confirmación y dice cuánto gasta, sin enviar nada');
  await boton(x.page, 'Cancelar').click();
  await x.page.waitForTimeout(600);
  es(x.mundo.spGets === g && await boton(x.page, 'Sí, releer todo').count() === 0 && await boton(x.page, 'Releer todo Spotify').count() === 1, 'y se puede cancelar: no se envía nada');
  await boton(x.page, 'Releer todo Spotify').click();
  await pestana(x.page, 'Copia'); await pestana(x.page, 'Diagnóstico');
  es(await boton(x.page, 'Sí, releer todo').count() === 0 && x.mundo.spGets === g, 'la confirmación no se queda abierta al cambiar de pestaña');
  await boton(x.page, 'Releer todo Spotify').click();
  await boton(x.page, 'Sí, releer todo').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea && window.SS.estado.lib && window.SS.estado.lib.lectura.releidas > 0, null, { timeout: 60000 });
  const lecT = await x.page.evaluate(() => window.SS.estado.lib.lectura);
  es(lecT.releidas === 10 && lecT.iguales === 0 && lecT.likes === 'releídos' && (await foto1()) === entera, '«Releer todo Spotify» no se fía de lo guardado y da lo mismo: ' + JSON.stringify(lecT));
  es(/\n  playlists releídas: todas \(10\)\n/.test(await x.page.locator('#diag').inputValue()), 'y el diagnóstico dice que se han releído todas');
  // una relectura completa que no termina no deja guardado menos de lo que había
  const guardado = () => { const j = JSON.parse(x.mundo.archivos.get('/memoria/cache-biblioteca.json').texto); return { pls: Object.keys(j.pls).length, likes: j.likes ? j.likes.items.length : null, rev: x.mundo.archivos.get('/memoria/cache-biblioteca.json').rev }; };
  const relee = async () => { await boton(x.page, 'Releer todo Spotify').click(); await boton(x.page, 'Sí, releer todo').click(); await x.page.waitForSelector('.corte-sp'); await x.page.waitForFunction(() => !window.SS.estado.tarea); };
  const quitaCorte = async () => { x.mundo.opc.corte = null; await boton(x.page, 'Probar ahora (gasta 1 petición)').click(); await x.page.waitForFunction(() => !window.SS.estado.tarea && !document.querySelector('.corte-sp')); };
  const g0 = guardado();
  es(g0.pls === 10 && g0.likes === 75, 'lo leído guardado: 10 playlists y 75 likes');
  x.mundo.opc.corte = { desde: x.mundo.spGets + 1, cuota: true }; // Spotify corta en la primera petición de la relectura
  await relee();
  let g1 = guardado();
  es(g1.pls === 10 && g1.likes === 75 && g1.rev === g0.rev, 'si «Releer todo» se corta sin haber leído nada, lo guardado no se toca (' + JSON.stringify(g1) + ')');
  t = await cuerpo(x.page);
  es(await boton(x.page, 'Releer todo Spotify').isDisabled() && /Mientras dura el corte de Spotify no se puede releer/.test(t) && await x.page.locator('.corte-sp').count() === 1, 'durante un corte, Diagnóstico enseña el aviso y «Releer todo Spotify» está apagado');
  await quitaCorte();
  x.mundo.opc.corte = { desde: x.mundo.spGets + 6, cuota: true }; // ahora corta a media relectura
  await relee();
  g1 = guardado();
  es(g1.pls === 10 && g1.likes === 75, 'si se corta a media relectura, se conserva lo que había y lo releído va encima (' + JSON.stringify(g1) + ')');
  await quitaCorte();
  await simula(x.page, 'Comprobar releyendo Spotify');
  const lecD = await x.page.evaluate(() => window.SS.estado.lib.lectura);
  es(lecD.peticiones === 2 && lecD.releidas === 0 && lecD.iguales === 10 && lecD.likes === 'sin cambios' && (await foto1()) === entera, 'y la lectura normal siguiente sigue costando 2 peticiones y da lo mismo: ' + JSON.stringify(lecD));
  await x.ctx.close();

  // el otro dispositivo se entera del corte por la memoria común y no gasta ni una petición
  x = await nuevo();
  const dia = await x.page.evaluate(() => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); });
  x.mundo.pon('/memoria/memoria.json', JSON.stringify({ v: 1, mapa: {}, soundeo: {}, decisiones: {}, ocultas: {}, pares: {},
    ajustes: { corteSp: { v: { t: Date.now(), hasta: Date.now() + 3600000, cuota: true, motivo: 'QUOTA_EXCEEDED', espera: null, ruta: '/me/playlists' }, t: Date.now() } },
    uso: { [dia + '|otro']: { n: 500, t: Date.now() } } }));
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
  await x.page.waitForSelector('.corte-sp');
  es(x.mundo.spGets === 0 && /se ha agotado la cuota del modo desarrollo/.test(await x.page.locator('.corte-sp').innerText()), 'un corte apuntado por otro dispositivo se respeta también aquí, sin gastar peticiones');
  es(await x.page.locator('.aviso.error').count() === 0, 'y conectar Spotify con ese corte activo no deja un aviso de error');
  await pestana(x.page, 'Diagnóstico');
  es(/Peticiones a Spotify hoy: 500 entre todos tus dispositivos \(este: 0\)/.test(await x.page.locator('#diag').inputValue()), 'y el contador del día suma lo de todos los dispositivos');
  await x.ctx.close();

  // otra pestaña / otro dispositivo guardó memoria antes: se une, no se pisa
  x = await nuevo();
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await x.page.waitForTimeout(1800);
  const m0 = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto);
  m0.ocultas['spotify:track:deotro'] = { o: true, t: Date.now() };
  x.mundo.pon('/memoria/memoria.json', JSON.stringify(m0)); // otro dispositivo escribe
  await x.page.evaluate(() => { window.SS.estado.mem.ocultas['spotify:track:mio'] = { o: true, t: Date.now() }; });
  await pestana(x.page, 'Sin repartir');
  await x.page.locator('input[type="date"]').fill('2026-08-15');
  await x.page.waitForTimeout(2800);
  const m1 = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto);
  es(m1.ocultas['spotify:track:deotro'] && m1.ocultas['spotify:track:mio'] && m1.ajustes.likesDesde.v === '2026-08-15', 'si otro dispositivo guardó antes, la memoria se une en vez de pisarse');
  await x.ctx.close();

  // versión nueva publicada
  x = await nuevo();
  await x.page.evaluate(() => { window.SS.estado.nueva = '9.9.9'; });
  await pestana(x.page, 'Copia');
  es(/Hay una versión nueva \(9\.9\.9\)/.test(await cuerpo(x.page)), 'avisa cuando hay una versión nueva');
  await x.ctx.close();
}

// Tope diario de búsquedas nuevas (v0.4.0) y plazo de las búsquedas sin resultado («no están»: dos o tres semanas).
async function casosTope() {
  console.log('Tope de búsquedas');
  const E = D.esperado;
  const nA = Object.keys(E.add).length, nD = Object.keys(E.duda).length, nN = E.no.length, nY = E.ya.length;
  const hoyDe = page => page.evaluate(() => { const d = new Date(), dos = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); });
  const otraVez = async page => { const antes = await filtroDe(page, 'simFiltro'); await boton(page, 'Comprobar otra vez').click(); await page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.sim, null, { timeout: 120000 }); await trasSimular(page, 'simFiltro', antes); };
  const diag = async page => { await pestana(page, 'Diagnóstico'); const t = await page.locator('#diag').inputValue(); await pestana(page, 'rekordbox a Spotify'); return t; };

  // ---------- Hoy ya se han hecho 140 de las 150: solo salen 10 búsquedas y el resto queda «sin buscar» ----------
  let x = await nuevo();
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  const dia = await hoyDe(x.page);
  await x.page.evaluate(d => { const u = JSON.parse(localStorage.getItem('ss.uso')) || { dia: d, n: 0 }; u.dia = d; u.b = 140; localStorage.setItem('ss.uso', JSON.stringify(u)); }, dia);
  await pestana(x.page, 'rekordbox a Spotify');
  es(/Búsquedas nuevas en Spotify hoy: 140 de 150 como mucho/.test(await cuerpo(x.page)), 'antes de simular, la pestaña A dice cuántas búsquedas van hoy y el tope');
  await simula(x.page);
  let n = await numeros(x.page);
  let sim = await x.page.evaluate(() => ({ inc: window.SS.estado.sim.incompleta, hechas: window.SS.estado.sim.hechas, total: window.SS.estado.sim.unicas.length, tope: window.SS.estado.cont.tope }));
  es(x.mundo.busquedas === 10, 'con 140 hechas y tope de 150 solo salen 10 búsquedas nuevas: ' + x.mundo.busquedas);
  es(n.pend > 0 && n.ya + n.add + n.duda + n.no + n.pend === E.unicas, 'lo que no se pudo buscar queda en su propia lista, «Sin buscar»: ' + JSON.stringify(n));
  es(n.ya === nY, 'lo que ya está en las playlists no necesita búsquedas y sale igual: ' + n.ya);
  es(n.no <= nN && n.add <= nA && n.duda <= nD, 'nada se da por «no está» ni se propone sin haberlo buscado');
  es(!sim.inc && sim.hechas === sim.total && sim.tope === n.pend, 'la simulación no queda incompleta: se recorren todas y se cuentan las que esperan: ' + JSON.stringify(sim));
  es(await x.page.locator('#tope-aviso').count() === 1 && /sin buscar: hoy se ha llegado al tope de 150 búsquedas nuevas/.test(await x.page.locator('#tope-aviso').innerText()), 'y un aviso lo explica');
  es(x.mundo.sp429 === 0 && x.consola.length === 0, 'sin cortes de Spotify ni errores');
  await x.page.locator('.filtro.cat-pend').click();
  es(await x.page.locator('.fila.cat-pend').count() === n.pend && /Sin buscar todavía: hoy se llegó al tope/.test(await x.page.locator('.fila.cat-pend').first().innerText()), 'la lista enseña esas canciones y por qué');
  let d = await diag(x.page);
  es(/Búsquedas nuevas hoy: 150 de 150 como mucho \(tope diario\); canciones que se quedaron sin buscar en esta sesión: \d+/.test(d) && d.indexOf('sin buscar por el tope ' + n.pend) >= 0, 'el diagnóstico lo cuenta');
  es(await boton(x.page, 'Seguir a confirmar').isEnabled(), 'lo que sí se resolvió se puede sincronizar');
  // otra simulación el mismo día: ni una búsqueda más
  await otraVez(x.page);
  let n2 = await numeros(x.page);
  es(x.mundo.busquedas === 10 && JSON.stringify(n2) === JSON.stringify(n), 'simular otra vez el mismo día no gasta ninguna búsqueda y da lo mismo: ' + x.mundo.busquedas);
  // el uso del día viaja a la memoria común
  await x.page.waitForFunction(() => { const u = window.SS.estado.mem.uso; return Object.keys(u).some(k => u[k].b === 150); }, null, { timeout: 5000 }).catch(() => {});
  es(await x.page.evaluate(() => { const u = window.SS.estado.mem.uso; return Object.keys(u).some(k => u[k].b === 150 && u[k].n > 0); }), 'las búsquedas del día se apuntan en la memoria común, junto a las peticiones');

  // ---------- Subir el tope en Cuentas: se guarda y la siguiente simulación termina lo pendiente ----------
  await pestana(x.page, 'Cuentas');
  es(await x.page.locator('#tope-busq').inputValue() === '150' && /Hoy llevas 150 de 150\./.test(await cuerpo(x.page)), 'Cuentas enseña el tope (150 de fábrica) y lo que va hoy');
  await x.page.selectOption('#tope-busq', '500');
  es(await x.page.evaluate(() => window.SS.estado.mem.ajustes.topeBusq.v) === 500 && /Hoy llevas 150 de 500\./.test(await cuerpo(x.page)), 'al elegir otro tope se guarda como ajuste');
  await x.page.waitForTimeout(1600);
  es(JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto).ajustes.topeBusq.v === 500, 'y llega a la memoria de Dropbox, común al PC y al iPhone');
  await pestana(x.page, 'rekordbox a Spotify');
  await otraVez(x.page);
  n = await numeros(x.page);
  es(n.pend === undefined && n.add === nA && n.duda === nD && n.no === nN && n.ya === nY, 'con el tope subido, la siguiente simulación busca lo que faltaba y cuadra con la de siempre: ' + JSON.stringify(n));
  es(x.mundo.busquedas > 10 && x.mundo.busquedas < 80 && await x.page.locator('#tope-aviso').count() === 0, 'gastando solo las búsquedas que faltaban (' + x.mundo.busquedas + ' en total)');
  const total = x.mundo.busquedas;

  // ---------- Las búsquedas sin resultado valen dos o tres semanas (antes, de tres a cinco días) ----------
  const RUTA = '/memoria/cache-busquedas.json';
  const envejece = dias => { // todas las búsquedas guardadas pasan a tener «dias» días
    const c = JSON.parse(x.mundo.archivos.get(RUTA).texto);
    for (const k of Object.keys(c.q)) c.q[k].t = Date.now() - dias * 864e5;
    x.mundo.pon(RUTA, JSON.stringify(c));
    return Object.values(c.q).filter(e => !e.r.length).length;
  };
  const recarga = async () => { await x.page.reload(); await x.page.waitForFunction(() => !!(window.SS && window.SS.estado.xml), null, { timeout: 15000 }); };
  let vacias = envejece(6);
  es(vacias > 0, 'hay búsquedas guardadas que no dieron nada: ' + vacias);
  await recarga();
  await simula(x.page);
  es(x.mundo.busquedas === total, 'a los 6 días una búsqueda sin resultado sigue valiendo: ninguna petición nueva (' + (x.mundo.busquedas - total) + ')');
  vacias = envejece(13.9);
  await recarga();
  await simula(x.page);
  es(x.mundo.busquedas === total, 'y a punto de cumplir dos semanas, también');
  vacias = envejece(21.1);
  await recarga();
  await simula(x.page);
  n = await numeros(x.page);
  es(x.mundo.busquedas - total === vacias, 'pasadas tres semanas se repiten las que no dieron nada, y solo esas (' + (x.mundo.busquedas - total) + ' de ' + vacias + '); las que dieron resultado valen un mes');
  es(n.add === nA && n.duda === nD && n.no === nN && n.ya === nY, 'y el resultado es el mismo: ' + JSON.stringify(n));
  await x.ctx.close();

  // ---------- El tope es de todos los dispositivos: si otro ya lo gastó hoy, aquí no sale ninguna búsqueda ----------
  x = await nuevo();
  const dia2 = await hoyDe(x.page);
  x.mundo.pon('/memoria/memoria.json', JSON.stringify({ v: 1, uso: { [dia2 + '|otro']: { n: 310, b: 150, t: Date.now() } } }));
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await simula(x.page);
  n = await numeros(x.page);
  es(x.mundo.busquedas === 0 && n.pend > 0 && n.ya === nY, 'con las 150 gastadas en otro dispositivo, aquí no sale ninguna búsqueda: ' + JSON.stringify(n));
  es(/Búsquedas nuevas en Spotify hoy: 150 de 150 como mucho/.test(await cuerpo(x.page)), 'y la pantalla cuenta las del otro dispositivo');
  // un ajuste que no es de la lista (memoria tocada a mano o de otra versión) no desactiva el tope
  await x.page.evaluate(() => { window.SS.estado.mem.ajustes.topeBusq = { v: 99999, t: Date.now() }; window.SS.pinta(); });
  await otraVez(x.page);
  es(x.mundo.busquedas === 0 && /de 150 como mucho/.test(await cuerpo(x.page)), 'un tope que no es de los ofrecidos no vale: se queda en 150');
  await x.ctx.close();
}

// Botón B (v0.4.0): el lector de Soundeo (userscript/), la vuelta con la lista y la simulación, contra un Soundeo
// de mentira (falsos.js). El cargador se inyecta como lo haría la extensión Userscripts: solo en soundeo.com.
async function casosSoundeo() {
  console.log('Soundeo (botón B)');
  const CARGADOR = fs.readFileSync(path.join(__dirname, '..', 'userscript', 'synchrosound-lector.user.js'), 'utf8');
  const soloEnSoundeo = codigo => "if (location.hostname === 'soundeo.com') {\n" + codigo + '\n}';
  // Un doble de Soundeo Feed: hace en la página lo que hace el de verdad y podría estorbar al lector (visto en su
  // código publicado): guarda sus cosas, envuelve fetch, oculta lo que cuelga de <body> y reescribe el «#» a los 350 ms.
  const FEED = `(function () {
    localStorage.setItem('sxfeed:app:code', 'codigo de feed');
    localStorage.setItem('sxfeed:app:checkedAt', '1700000000000');
    localStorage.setItem('prefs', '{"ui2":true}');
    var F = window.fetch; window.__feedFetch = 0;
    window.fetch = function () { window.__feedFetch++; return F.apply(this, arguments); };
    document.addEventListener('DOMContentLoaded', function () {
      var st = document.createElement('style');
      st.textContent = '#sx-host{position:fixed;left:0;top:0;width:0;height:0;z-index:2147483000}html.sx-open body>*:not(#sx-host){display:none!important}html.sx-open,html.sx-open body{overflow:hidden!important;height:100%!important}';
      document.head.appendChild(st);
      var host = document.createElement('div'); host.id = 'sx-host'; document.body.appendChild(host);
      document.documentElement.classList.add('sx-open');
      setTimeout(function () { history.replaceState(history.state, '', location.pathname + location.search + '#sx=feed&id=1'); }, 350);
    });
  })();`;
  const E = D.sxEsperado;
  const IPHONE = Object.assign({}, devices['iPhone 14'], { defaultBrowserType: undefined });
  const abre = async (opc, conFeed, ctxOpc) => {
    const x = await nuevo(opc, ctxOpc);
    await x.ctx.addInitScript({ content: soloEnSoundeo(CARGADOR) });
    if (conFeed) await x.ctx.addInitScript({ content: soloEnSoundeo(FEED) });
    return x;
  };
  const enPanel = (page, fn) => page.evaluate(fn);
  const textoPanel = page => page.evaluate(() => document.getElementById('ssync-lector').shadowRoot.querySelector('.caja').innerText);
  // pulsa «Leer Soundeo» y espera a que el lector termine (cuando ofrece el enlace de vuelta)
  const leeSoundeo = async x => {
    await pestana(x.page, 'Soundeo a Spotify');
    await boton(x.page, 'Leer Soundeo').click();
    await x.page.waitForURL(/^https:\/\/soundeo\.com\//, { timeout: 15000 });
    await x.page.waitForFunction(() => { const h = document.getElementById('ssync-lector'); return !!h && !!h.shadowRoot.querySelector('#ssync-volver'); }, null, { timeout: 20000 });
    return textoPanel(x.page);
  };
  const enlaceVuelta = page => page.evaluate(() => document.getElementById('ssync-lector').shadowRoot.querySelector('#ssync-volver').href);
  const vuelve = async x => {
    await x.page.locator('#ssync-volver').click();
    await x.page.waitForURL(u => u.toString().startsWith(SITIO), { timeout: 15000 });
    await x.page.waitForSelector('.cab');
  };
  const guardada = page => page.waitForFunction(() => !!window.SS && !!window.SS.estado.sx && !window.SS.estado.sxLlegada && !window.SS.sxMirando(), null, { timeout: 15000 });
  const listas = m => Array.from(m.archivos.keys()).filter(k => k.startsWith('/soundeo/')).sort();
  const soloLee = m => m.sxFavor.length === 0 && m.sxPet.every(p => /^GET \/(account\/(favorites|downloads)(\?page=\d+)?|account\/logoreg|favicon\.ico)$/.test(p));
  const simulaB = async page => { const antes = await filtroDe(page, 'simBFiltro'); await boton(page, await boton(page, 'Comprobar cambios').count() ? 'Comprobar cambios' : 'Comprobar otra vez').click(); await page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.simB, null, { timeout: 120000 }); await trasSimular(page, 'simBFiltro', antes); };
  const diag = async page => { await pestana(page, 'Diagnóstico'); const t = await page.locator('#diag').inputValue(); await pestana(page, 'Soundeo a Spotify'); return t; };
  // un enlace de vuelta hecho a mano, sin comprimir (formato «j»)
  const enlaceCon = (n, datos, opc) => {
    const o = Object.assign({ v: 1, n, t: Date.now(), lector: 'prueba', fav: [], dow: [], pag: [1, 1], mal: [] }, datos);
    const json = JSON.stringify(o);
    return SITIO + '#soundeo=1.' + n + '.j.' + (opc && opc.cuenta != null ? opc.cuenta : o.fav.length) + '.' + ((opc && opc.suma) || C.sxSuma(json)) + '.' + Buffer.from(json, 'utf8').toString('base64url');
  };
  const pide = (page, n, haceMin) => page.evaluate(([n, m]) => localStorage.setItem('ss.sx.pide', JSON.stringify({ n, t: Date.now() - m * 60000 })), [n, haceMin || 0]);
  const llega = async (page, enlace) => { await page.goto('about:blank'); await page.goto(enlace); await page.waitForSelector('.cab'); await page.waitForSelector('.aviso'); };
  const MARCA = 'AbCdEfGhIjKlMnOpQrStUv';

  // ---------- El recorrido entero en un iPhone con Soundeo Feed puesto: leer, volver, guardar y simular ----------
  let x = await abre(null, true, IPHONE);
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify'); await eligeXml(x.page);
  await pestana(x.page, 'Cuentas');
  es(await x.page.locator('#sx-instalar').getAttribute('href') === 'userscript/synchrosound-lector.user.js' && /Solo arranca cuando llegas a Soundeo desde SynchroSound/.test(await cuerpo(x.page)) && /lo único que puede cambiar allí es quitar la estrella de las canciones que marques aquí, y solo de la que toques en su panel, una a una\. Nunca da estrellas ni descarga\./.test(await cuerpo(x.page)), 'Cuentas explica el lector, lo único que puede cambiar en Soundeo, y da el enlace para instalarlo');
  await pestana(x.page, 'Soundeo a Spotify');
  await x.page.waitForFunction(() => /Todavía no hay ninguna lista de Soundeo guardada/.test(document.body.innerText), null, { timeout: 15000 });
  es(await boton(x.page, 'Comprobar cambios').isDisabled() && /Comprobar no cambia nada/.test(await cuerpo(x.page)), 'sin lista de Soundeo no se puede simular, y la pantalla dice que comprobar no cambia nada');
  let panel = await leeSoundeo(x);
  es(/Favoritos leídos/.test(panel) && /Favoritos: 10 \(3 descargados, 1 sin publicar\)\./.test(panel) && /Descargas: 5\./.test(panel) && /Listo: todo leído\. En Soundeo no se ha cambiado nada\./.test(panel), 'el lector lee favoritos y descargas y lo cuenta: ' + panel.replace(/\n+/g, ' | ').slice(0, 200));
  es(x.mundo.sxPet.filter(p => !/favicon/.test(p)).join(' ; ') === 'GET /account/favorites ; GET /account/favorites ; GET /account/downloads' && soloLee(x.mundo), 'a Soundeo solo salen la página que se abre y dos lecturas (GET): ' + x.mundo.sxPet.join(' ; '));
  await x.page.waitForTimeout(500); // el doble de Feed reescribe el «#» a los 350 ms
  let enSx = await x.page.evaluate(() => { const h = document.getElementById('ssync-lector'), r = h.shadowRoot.querySelector('.fondo').getBoundingClientRect(), b = h.shadowRoot.querySelector('#ssync-volver').getBoundingClientRect();
    return { padre: h.parentElement.tagName, ancho: r.width, alto: r.height, vw: innerWidth, vh: innerHeight, arriba: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === h,
      claves: Object.keys(localStorage).sort().join(','), code: localStorage.getItem('sxfeed:app:code'), at: localStorage.getItem('sxfeed:app:checkedAt'), prefs: localStorage.getItem('prefs'),
      sesion: Object.keys(sessionStorage).length, hash: location.hash, cookies: document.cookie, feedAbierto: document.documentElement.classList.contains('sx-open'), feedFetch: window.__feedFetch }; });
  es(enSx.padre === 'HTML' && enSx.ancho >= enSx.vw - 1 && enSx.alto >= enSx.vh - 1 && enSx.arriba, 'con Soundeo Feed abierto, el panel del lector se ve entero y encima (cuelga de <html>): ' + JSON.stringify([enSx.ancho, enSx.alto, enSx.vw, enSx.vh]));
  es(enSx.claves === 'prefs,sxfeed:app:checkedAt,sxfeed:app:code' && enSx.code === 'codigo de feed' && enSx.at === '1700000000000' && enSx.prefs === '{"ui2":true}' && enSx.sesion === 0 && enSx.cookies === '',
    'lo que guarda Soundeo Feed queda igual y el lector no guarda nada en Soundeo: ' + enSx.claves);
  es(enSx.hash === '#sx=feed&id=1' && enSx.feedAbierto && enSx.feedFetch >= 2, 'Feed sigue a lo suyo (reescribe el «#» y ve pasar las lecturas): el lector ya había leído su marca: ' + JSON.stringify([enSx.hash, enSx.feedAbierto, enSx.feedFetch]));
  await foto(x.page, 'lector-iphone');
  const enlace1 = await enlaceVuelta(x.page);
  es(enlace1.indexOf(SITIO + '#soundeo=1.') === 0 && enlace1.length < 4000, 'el enlace de vuelta va a SynchroSound con la lista en el «#»: ' + enlace1.length + ' caracteres');
  await vuelve(x);
  await guardada(x.page);
  es(x.page.url() === SITIO, 'al volver, la dirección queda limpia');
  let t = await cuerpo(x.page);
  es(/Lista de Soundeo recibida: 10 favoritos, 4 descargados\./.test(t) && /Lista de Soundeo guardada en Dropbox: \/soundeo\/soundeo-\d{8}-\d{6}\.json\./.test(t), 'la app la recibe, la comprueba y la guarda en Dropbox');
  es(/Favoritos de Soundeo leídos el \d\d\/\d\d\/\d{4}.* 10 favoritos, 4 descargados\./.test(t) && await x.page.locator('#sx-avisos').count() === 0, 'y enseña de cuándo es, sin avisos: es una lista completa');
  let ls1 = listas(x.mundo);
  let guard = JSON.parse(x.mundo.archivos.get(ls1[0]).texto);
  es(ls1.length === 1 && guard.v === 1 && guard.fav.length === 10 && guard.dow.length === 5 && guard.mal.length === 0 && guard.pag.join() === '1,1' && guard.lector === '1.1.0' && /^SynchroSound /.test(guard.app) && guard.n === undefined,
    'el archivo guardado lleva los 10 favoritos, las 5 descargas y de dónde sale');
  es(JSON.stringify(guard.fav[9]) === JSON.stringify([9000010, 'Rita Polo - Sube Sube (Extended Mix)', 370, 0]) && guard.fav[7][3] === 2, 'cada favorito con su id, su texto, su duración y su estado');
  es(await x.page.evaluate(() => localStorage.getItem('ss.sx.pide') === null && localStorage.getItem('ss.sx.llegada') === null), 'la marca queda gastada y no queda nada pendiente en el navegador');
  const petSx = x.mundo.sxPet.length, busB = x.mundo.busquedas;
  await simulaB(x.page);
  let n = await numeros(x.page);
  es(n.ya === E.ya.length && n.add === E.add.length && n.duda === E.duda.length && n.no === E.no.length && n.pend === undefined, 'recuento de la simulación de B: ' + JSON.stringify(n));
  let est = await x.page.evaluate(() => window.SS.estado.simB.unicas.map(u => ({ id: u.sx.id, e: u.estado, baj: u.sx.baj, sp: u.elegida ? u.elegida.sp.id : null, dest: u.destinos.map(d => d.clave + (d.ya ? '=' : '+')).join(' ') })));
  const de = id => est.find(e => e.id === id);
  for (const k of ['ya', 'add', 'duda', 'no']) for (const id of E[k]) es(de(id).e === k, 'el favorito ' + id + ' sale como «' + k + '» (' + de(id).e + ')');
  es(est.filter(e => e.baj).map(e => e.id).join() === E.descargadas.join(), 'descargadas: las que marca Soundeo y la que solo está en «Mis descargas»');
  es(de(9000003).dest === 'all= down+' && de(9000004).dest === 'all+ try+' && de(9000005).dest === 'all+ down+' && de(9000002).dest === 'all= try=', 'cada favorito va a Sound All y a Down o Try según esté descargado: ' + de(9000003).dest + ' | ' + de(9000004).dest);
  es(de(9000004).sp === D.cat.paper.id && de(9000005).sp === D.cat.cobaltExt.id && de(9000009).sp === D.cat.like1.id && de(9000010).sp === D.cat.largaExt.id, 'y se empareja con la canción de Spotify que toca');
  await pestana(x.page, 'Playlists de Soundeo');
  const filasMapa = await x.page.evaluate(() => Array.from(document.querySelectorAll('.lista.mapa .fila')).map(f => f.querySelector('.fila-titulo').firstChild.textContent + ': ' + (f.querySelector('.fila-sub') || {}).textContent));
  const linea = k => 'Ya están ' + E[k].ya + ', se añadirían ' + E[k].add + ', dudosas ' + E[k].duda + ', no están ' + E[k].no + '.';
  es(filasMapa.join(' | ') === 'Sound All: ' + linea('all') + ' | Sound Down: ' + linea('down') + ' | Sound Try: ' + linea('try'), 'el recuento por playlist: ' + filasMapa.join(' | '));
  await pestana(x.page, 'Soundeo a Spotify');
  t = await cuerpo(x.page);
  es(/10 favoritos de Soundeo\. Simulación del .*: no se ha cambiado nada en Spotify\./.test(t) && /Iría a: Sound Down\n/.test(t + '\n') && /Iría a: Sound All, Sound Try/.test(t) && /Descargada/.test(t) && /Sin descargar/.test(t), 'la lista de «Se añadirían» dice a qué playlists iría cada una y si está descargada');
  es(x.mundo.escrituras.length === 0 && x.mundo.sxPet.length === petSx, 'simular no escribe nada en Spotify ni pide nada a Soundeo');
  es(/Sin Extended en Spotify: se usa la Original; dura 3:35 en Spotify y 6:35 en Soundeo/.test(t) && !/en rekordbox/.test(await x.page.locator('.lista:not(.mapa)').innerText()), 'las notas del buscador hablan de Soundeo, no de rekordbox');
  await foto(x.page, 'b-iphone');
  es(x.mundo.busquedas - busB > 0 && x.mundo.busquedas - busB < 25, 'búsquedas de la simulación de B: ' + (x.mundo.busquedas - busB));
  let d = await diag(x.page);
  es(/Soundeo: lista \/soundeo\/soundeo-\d{8}-\d{6}\.json, leída el .* \(lector 1\.1\.0\): 10 favoritos, 4 descargados; sin publicar 1; en «Mis descargas» 5; páginas 1\+1; completa/.test(d) && /Quitar ★: marcadas 0; ningún viaje desde este navegador/.test(d) &&
    /Simulación B .*: favoritos 10; ya están 2; se añadirían 5; dudosas 1; no están 2/.test(d) && d.indexOf('  Sound Down: ya 1, añadir 3, dudosas 0, no están 0') > 0, 'el diagnóstico cuenta la lista y la simulación de B');
  // la simulación de A no se ve afectada, y una respuesta dada en B vale para la misma canción en A
  await simula(x.page);
  n = await numeros(x.page);
  es(n.add === Object.keys(D.esperado.add).length && n.ya === D.esperado.ya.length, 'la simulación de A sigue dando lo suyo: ' + JSON.stringify(n));
  await pestana(x.page, 'Soundeo a Spotify');
  await x.page.locator('.fila.cat-add', { hasText: 'Paper Lanterns' }).getByRole('button', { name: 'No es', exact: true }).click();
  es(await x.page.evaluate(() => { const S = window.SS.estado, cl = 'nora vex|paper lanterns extended mix'; return S.simB.unicas.find(u => u.rb.clave === cl).estado !== 'add' && S.sim.unicas.find(u => u.rb.clave === cl).estado !== 'add' && S.mem.decisiones[cl].no.length > 0; }),
    'un «No es» dado en B vale también para el archivo de rekordbox de esa misma canción');
  await x.page.locator('.filtro.cat-no').click();
  await x.page.locator('.fila', { hasText: 'Paper Lanterns' }).getByRole('button', { name: 'Deshacer mi respuesta', exact: true }).click();
  es(await x.page.evaluate(() => window.SS.estado.simB.unicas.find(u => u.sx.id === 9000004).estado === 'add' && window.SS.estado.sim.unicas.find(u => u.rb.clave === 'nora vex|paper lanterns extended mix').estado === 'add'), 'y deshacerlo, también');
  es(x.consola.length === 0, 'sin errores en la consola: ' + x.consola.join(' | '));

  // ---------- Otro dispositivo (el PC) encuentra la lista en Dropbox, sin pasar por Soundeo ----------
  const ctx2 = await navegador.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid' });
  await x.mundo.instala(ctx2);
  const p2 = await ctx2.newPage();
  await p2.goto(SITIO); await p2.waitForSelector('.cab');
  await conecta(p2, 'Dropbox'); await conecta(p2, 'Spotify');
  await pestana(p2, 'Soundeo a Spotify');
  await p2.waitForFunction(() => /Favoritos de Soundeo leídos el/.test(document.body.innerText), null, { timeout: 15000 });
  es(/10 favoritos, 4 descargados\./.test(await cuerpo(p2)) && x.mundo.sxPet.length === petSx && listas(x.mundo).length === 1, 'en otro dispositivo la lista sale de Dropbox, sin tocar Soundeo ni guardar otra copia');
  await simulaB(p2);
  await foto(p2, 'b-pc');
  n = await numeros(p2);
  es(n.ya === E.ya.length && n.add === E.add.length && n.duda === E.duda.length && n.no === E.no.length, 'y la simulación da lo mismo: ' + JSON.stringify(n));
  await ctx2.close();

  // ---------- Lo que no se acepta: enlaces repetidos, cortados, viejos o no pedidos ----------
  await llega(x.page, enlace1);
  t = await cuerpo(x.page);
  es(/La lista de Soundeo no se ha aceptado: no corresponde a una lectura pedida desde este navegador\./.test(t) && listas(x.mundo).length === 1 && x.page.url() === SITIO, 'el mismo enlace por segunda vez no vale: la marca era de un solo uso');
  const favs2 = [[9000001, 'Soundero - Favorita Bajada (Original Mix)', 300, 1], [9000004, 'Nora Vex - Paper Lanterns (Extended Mix)', 395, 0]];
  await llega(x.page, enlaceCon(MARCA, { fav: favs2 }));
  es(/no corresponde a una lectura pedida desde este navegador/.test(await cuerpo(x.page)) && listas(x.mundo).length === 1, 'una lista que nadie ha pedido desde este navegador no se acepta');
  await pide(x.page, MARCA);
  await llega(x.page, enlaceCon(MARCA, { fav: favs2 }, { suma: '00000000' }));
  es(/la suma de control no cuadra/.test(await cuerpo(x.page)) && listas(x.mundo).length === 1 && await x.page.evaluate(() => localStorage.getItem('ss.sx.pide') === null), 'con la suma de control cambiada se rechaza, y la marca queda gastada');
  await pide(x.page, MARCA);
  await llega(x.page, enlaceCon(MARCA, { fav: favs2 }, { cuenta: 3 }));
  es(/el recuento no cuadra/.test(await cuerpo(x.page)) && listas(x.mundo).length === 1, 'si el recuento no cuadra, se rechaza entera');
  await pide(x.page, MARCA);
  await llega(x.page, enlaceCon(MARCA, { fav: favs2 }).slice(0, -30));
  es(/La lista de Soundeo no se ha aceptado/.test(await cuerpo(x.page)) && listas(x.mundo).length === 1, 'un enlace cortado se rechaza');
  await pide(x.page, MARCA, 31);
  await llega(x.page, enlaceCon(MARCA, { fav: favs2 }));
  es(/se pidió hace más de media hora/.test(await cuerpo(x.page)) && listas(x.mundo).length === 1, 'una marca de hace más de media hora ya no vale');
  await pide(x.page, MARCA);
  await llega(x.page, enlaceCon(MARCA, { fav: [[9000001, 'A - B', 300, 1], [9000001, 'A - B', 300, 1]] }));
  es(/un favorito viene repetido/.test(await cuerpo(x.page)) && listas(x.mundo).length === 1, 'una lista con la forma mal (un favorito repetido) se rechaza');
  await pide(x.page, MARCA);
  await llega(x.page, enlaceCon(MARCA, { fav: favs2, t: Date.now() - 3 * 3600000 }));
  es(/la hora de la lectura no cuadra con la petición/.test(await cuerpo(x.page)) && listas(x.mundo).length === 1, 'una lista leída antes de pedirla tampoco');
  await pide(x.page, MARCA);
  await llega(x.page, SITIO + '#soundeo=1.' + MARCA + '.j.2');
  es(/el enlace no tiene la forma esperada/.test(await cuerpo(x.page)) && await x.page.evaluate(() => localStorage.getItem('ss.sx.pide') !== null), 'un enlace sin la forma esperada se rechaza sin gastar la marca');
  // y una bien hecha, sin comprimir (un navegador sin compresión), sí: pasa a ser la lista vigente
  await llega(x.page, enlaceCon(MARCA, { fav: favs2, t: Date.now() + 2000, texto: '<img src=x onerror=alert(1)>' }));
  await guardada(x.page);
  t = await cuerpo(x.page);
  es(/Lista de Soundeo recibida: 2 favoritos, 1 descargado\./.test(t) && listas(x.mundo).length === 2 && /Favoritos de Soundeo leídos el .* 2 favoritos, 1 descargado\./.test(t), 'una lista sin comprimir y bien formada se acepta y pasa a ser la vigente');
  es(JSON.parse(x.mundo.archivos.get(listas(x.mundo)[1]).texto).texto === undefined && await x.page.evaluate(() => window.SS.estado.simB === null), 'lo que no está previsto en la lista no se guarda, y la simulación anterior deja de valer');
  await x.ctx.close();

  // ---------- Más de una página: 230 favoritos son tres lecturas; 200 justos, una cuarta para asegurarse ----------
  x = await abre({ soundeo: { fav: D.sxMuchos(230), dow: [] } });
  await conecta(x.page, 'Dropbox');
  panel = await leeSoundeo(x);
  es(/Favoritos: 230 \(77 descargados\)\./.test(panel) && /Favoritos leídos/.test(panel), 'con 230 favoritos lee las tres páginas: ' + panel.replace(/\n+/g, ' | ').slice(0, 120));
  es(x.mundo.sxPet.filter(p => /favorites/.test(p)).join(' ; ') === 'GET /account/favorites ; GET /account/favorites ; GET /account/favorites?page=2 ; GET /account/favorites?page=3' && soloLee(x.mundo), 'pide las páginas 2 y 3 y ninguna más: ' + x.mundo.sxPet.join(' ; '));
  const largo230 = (await enlaceVuelta(x.page)).length;
  await vuelve(x); await guardada(x.page);
  guard = JSON.parse(x.mundo.archivos.get(listas(x.mundo)[0]).texto);
  es(guard.fav.length === 230 && new Set(guard.fav.map(f => f[0])).size === 230 && guard.pag.join() === '3,1' && guard.mal.length === 0 && /230 favoritos, 77 descargados/.test(await cuerpo(x.page)), 'y llegan los 230, sin repetir (enlace de ' + largo230 + ' caracteres)');
  await x.ctx.close();
  x = await abre({ soundeo: { fav: D.sxMuchos(200), dow: [] } });
  await conecta(x.page, 'Dropbox');
  panel = await leeSoundeo(x);
  es(/Favoritos: 200 /.test(panel) && /Favoritos leídos/.test(panel) && x.mundo.sxPet.filter(p => /favorites\?page/.test(p)).join(' ; ') === 'GET /account/favorites?page=2 ; GET /account/favorites?page=3',
    'con 200 justos (la última página viene llena) mira si hay una tercera, y que no exista no es un fallo: ' + x.mundo.sxPet.join(' ; '));
  await x.ctx.close();

  // ---------- Una página que no llega: la lista viaja marcada como incompleta ----------
  x = await abre({ soundeo: { fav: D.sxMuchos(230), dow: [], falla: { lista: 'favorites', pagina: 2, estado: 500 } } });
  await conecta(x.page, 'Dropbox');
  panel = await leeSoundeo(x);
  es(/Leído, con avisos/.test(panel) && /no se han podido leer todas las páginas de favoritos/.test(panel) && /Favoritos: 100 /.test(panel), 'si una página falla, el lector lo dice: ' + panel.replace(/\n+/g, ' | ').slice(0, 160));
  await vuelve(x); await guardada(x.page);
  es(/Ojo con esta lista: no se pudieron leer todas las páginas de favoritos\./.test(await x.page.locator('#sx-avisos').innerText()) && JSON.parse(x.mundo.archivos.get(listas(x.mundo)[0]).texto).mal.join() === 'fav-paginas', 'y la app la guarda con ese aviso a la vista');
  await x.ctx.close();

  // ---------- Filtros puestos en Soundeo, y descargas que no se pueden leer ----------
  x = await abre({ soundeo: { filtros: 'fav', falla: { lista: 'downloads', pagina: 1, estado: 500 } } });
  await conecta(x.page, 'Dropbox');
  panel = await leeSoundeo(x);
  es(/Soundeo tiene filtros puestos en tus favoritos/.test(panel) && /no se ha podido leer la lista de descargas/.test(panel) && /Descargas: no se han podido leer/.test(panel), 'filtros puestos y descargas sin leer: los dos avisos');
  await vuelve(x); await guardada(x.page);
  t = await x.page.locator('#sx-avisos').innerText();
  es(/Soundeo tenía filtros puestos en tus favoritos; no se pudo leer la lista de descargas/.test(t) && /10 favoritos, 3 descargados/.test(await cuerpo(x.page)), 'la app lo enseña; lo descargado sale entonces solo de lo que marca la lista de favoritos');
  await x.ctx.close();

  // ---------- Sin sesión en Soundeo: no se lee nada y la vuelta no lleva lista ----------
  x = await abre({ soundeo: { sesion: false } });
  await conecta(x.page, 'Dropbox');
  panel = await leeSoundeo(x);
  es(/No has iniciado sesión en Soundeo/.test(panel) && /No se ha leído ni cambiado nada/.test(panel) && await enlaceVuelta(x.page) === SITIO && soloLee(x.mundo), 'sin sesión el lector lo dice y la vuelta no lleva ninguna lista: ' + x.mundo.sxPet.join(' ; '));
  await x.page.locator('#ssync-lector').getByRole('button', { name: 'Cerrar y quedarme en Soundeo' }).click();
  es(await x.page.locator('#ssync-lector').count() === 0, '«Cerrar» quita el panel y deja Soundeo como estaba');
  await x.ctx.close();

  // ---------- Usando Soundeo con normalidad (sin la marca) el cargador no hace nada ----------
  x = await abre(null, true);
  for (const dir of ['https://soundeo.com/account/favorites', 'https://soundeo.com/account/favorites#sx=feed&id=3', 'https://soundeo.com/account/favorites#synchrosound=corta', 'https://soundeo.com/account/favorites#synchrosound=' + MARCA + '&otra=cosa']) {
    await x.page.goto('about:blank'); await x.page.goto(dir);
    await x.page.waitForTimeout(700);
  }
  es(await x.page.locator('#ssync-lector').count() === 0 && !x.mundo.peticiones.find(p => /synchrosound-lector/.test(p.ruta)) && x.mundo.sxPet.filter(p => !/favicon/.test(p)).length === 4 && await x.page.evaluate(() => window.__SSYNC_LECTOR__ === undefined && window.__feedFetch === 0),
    'sin la marca exacta de SynchroSound no hay panel, ni descarga del lector, ni una sola petición de más');
  await x.ctx.close();

  // ---------- Una lista de hace días se avisa como vieja; un archivo estropeado no se usa ----------
  x = await abre();
  const vieja = { v: 1, t: Date.now() - 3 * 86400000, lector: '1.0.0', fav: D.sxFav.map(f => [f.id, f.texto, f.dur, f.estado]), dow: D.sxDow, pag: [1, 1], mal: [] };
  x.mundo.pon('/soundeo/soundeo-20261101-100000.json', JSON.stringify(vieja));
  x.mundo.pon('/soundeo/otra-cosa.json', '{"no":"es una lista"}');
  await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
  await pestana(x.page, 'Soundeo a Spotify');
  await x.page.waitForSelector('#sx-avisos', { timeout: 15000 });
  es(/Ojo con esta lista: se leyó hace más de 24 horas\./.test(await x.page.locator('#sx-avisos').innerText()) && await boton(x.page, 'Comprobar cambios').isEnabled(), 'una lista de hace tres días se avisa como vieja (y se puede simular con ella)');
  x.mundo.pon('/soundeo/soundeo-20261120-100000.json', '{"v":1,"t":"mal"}');
  await boton(x.page, 'Mirar en Dropbox').click();
  await x.page.waitForSelector('.aviso.error', { timeout: 15000 });
  es(/La lista «\/soundeo\/soundeo-20261120-100000\.json» no se puede usar: no dice cuándo se leyó\./.test(await cuerpo(x.page)), 'un archivo de lista estropeado no se usa, y se dice cuál es');
  await x.ctx.close();
}

// «Quitar ★» (v0.6.0): marcar en «Quitadas a mano», ir a Soundeo con los ids en la marca, y allí quitar la estrella
// de la canción que él toque, una a una. Lo único que la app puede cambiar en Soundeo.
async function casosEstrella() {
  console.log('Quitar ★ en Soundeo');
  const CARGADOR = fs.readFileSync(path.join(__dirname, '..', 'userscript', 'synchrosound-lector.user.js'), 'utf8');
  const soloEnSoundeo = codigo => "if (location.hostname === 'soundeo.com') {\n" + codigo + '\n}';
  const FEED = `(function () {
    localStorage.setItem('sxfeed:app:code', 'codigo de feed');
    localStorage.setItem('prefs', '{"ui2":true}');
    var F = window.fetch; window.__feedFetch = 0;
    window.fetch = function () { window.__feedFetch++; return F.apply(this, arguments); };
    document.addEventListener('DOMContentLoaded', function () {
      var st = document.createElement('style');
      st.textContent = '#sx-host{position:fixed;left:0;top:0;width:0;height:0;z-index:2147483000}html.sx-open body>*:not(#sx-host){display:none!important}';
      document.head.appendChild(st);
      var host = document.createElement('div'); host.id = 'sx-host'; document.body.appendChild(host);
      document.documentElement.classList.add('sx-open');
      setTimeout(function () { history.replaceState(history.state, '', location.pathname + location.search + '#sx=feed&id=1'); }, 350);
    });
  })();`;
  const c = D.cat, U = k => c[k].uri;
  const pis = ts => ts.map(t => ({ added_at: '2026-11-01T10:00:00Z', t }));
  const IPHONE = Object.assign({}, devices['iPhone 14'], { defaultBrowserType: undefined });
  const libre = x => x.page.waitForFunction(() => !window.SS.estado.tarea, null, { timeout: 90000 });
  const hayLista = x => x.page.waitForFunction(() => !!window.SS && !!window.SS.estado.sx && !window.SS.estado.sxLlegada && !window.SS.sxMirando(), null, { timeout: 15000 });
  // En Sound All están las cinco; de Sound Try él ha quitado a mano tres que la app había puesto.
  const CAMBIOS = { 'Sound All': { pistas: pis([c.s1, c.s2, c.s3, c.like1, c.paper]) }, 'Sound Try': { pistas: pis([]) } };
  const REG = { 9000002: { t: 1, n: 'Soundero - Favorita Por Probar (Original Mix)', p: { all: U('s2'), try: U('s2') } }, 9000009: { t: 1, n: 'Iris Mar - Solo Me Gusta (Original Mix)', p: { all: U('like1'), try: U('like1') } },
    9000004: { t: 1, n: 'Nora Vex - Paper Lanterns (Extended Mix)', p: { all: U('paper'), try: U('paper') } } };
  const conEst = ids => { const r = JSON.parse(JSON.stringify(REG)); ids.forEach(id => { r[id] = Object.assign(r[id] || { t: 1, n: 'x', p: {} }, { est: 1 }); }); return r; };
  const abre = async o => {
    const P = D.copiaBiblio(null, o.cambios || CAMBIOS);
    const x = await nuevo(Object.assign({ playlists: P }, o.mundo), o.ctx || IPHONE);
    await x.ctx.addInitScript({ content: soloEnSoundeo(CARGADOR) });
    if (o.feed) await x.ctx.addInitScript({ content: soloEnSoundeo(FEED) });
    const favs = o.favs || D.sxFav;
    x.mundo.pon('/soundeo/soundeo-20261127-100000.json', JSON.stringify({ v: 1, t: Date.now() - 60000, lector: '1.1.0', fav: favs.map(f => [f.id, f.texto, f.dur, f.estado]), dow: D.sxDow, pag: [1, 1], mal: [] }));
    const ids = { all: P.find(p => p.name === 'Sound All').id, down: P.find(p => p.name === 'Sound Down').id, try: P.find(p => p.name === 'Sound Try').id };
    const sx = JSON.parse(JSON.stringify(o.sx || REG));
    Object.keys(sx).forEach(id => { const r = sx[id]; r.q = {}; r.o = {}; Object.keys(r.p || {}).forEach(k => { r.q[k] = ids[k]; r.o[k] = 1; }); });
    x.mundo.pon('/memoria/memoria.json', JSON.stringify({ v: 1, sx }));
    await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
    await x.page.waitForFunction(() => /como Prueba/.test(document.body.innerText), null, { timeout: 15000 });
    await pestana(x.page, 'Soundeo a Spotify');
    await hayLista(x);
    x.P = P;
    return x;
  };
  const simulaB = async x => { const antes = await filtroDe(x.page, 'simBFiltro'); await boton(x.page, await boton(x.page, 'Comprobar cambios').count() ? 'Comprobar cambios' : 'Comprobar otra vez').click(); await x.page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.simB, null, { timeout: 120000 }); await trasSimular(x.page, 'simBFiltro', antes); };
  const sxMem = x => x.page.evaluate(() => JSON.parse(JSON.stringify(window.SS.estado.mem.sx)));
  const panel = page => page.evaluate(() => document.getElementById('ssync-lector').shadowRoot.querySelector('.caja').innerText);
  const canciones = page => page.evaluate(() => Array.from(document.getElementById('ssync-lector').shadowRoot.querySelectorAll('.cancion')).map(e => ({ id: Number(e.getAttribute('data-id')), nombre: e.querySelector('.nombre').textContent, res: e.querySelector('.res') ? e.querySelector('.res').textContent : '', boton: !!e.querySelector('button.quita') })));
  const de = (cs, id) => cs.find(q => q.id === id) || {};
  const btnQuita = (page, id) => page.locator('.cancion[data-id="' + id + '"] button.quita');
  const hecho = (page, id) => page.waitForFunction(i => { const h = window.__SSYNC_LECTOR__ && window.__SSYNC_LECTOR__.hecho; const q = h && h.quita && h.quita.find(x => x[0] === i); return !!q && q[1] === 'hecha'; }, id, { timeout: 30000 });
  // pulsa «Ir a Soundeo a quitar ★» y espera al panel del lector
  const vaASoundeo = async x => {
    await x.page.locator('#sx-estrellas .acciones .btn', { hasText: /^Ir a Soundeo a quitar ★/ }).click();
    await x.page.waitForURL(/^https:\/\/soundeo\.com\//, { timeout: 15000 });
    await x.page.waitForFunction(() => { const h = document.getElementById('ssync-lector'); return !!h && !!h.shadowRoot.querySelector('#ssync-volver'); }, null, { timeout: 20000 });
  };
  const vuelve = async x => {
    await x.page.locator('#ssync-volver').click();
    await x.page.waitForURL(u => u.toString().startsWith(SITIO), { timeout: 15000 });
    await x.page.waitForSelector('.cab');
    await hayLista(x);
  };
  const posts = m => m.sxPet.filter(p => !/^GET /.test(p));
  const idsFav = m => m.sx.fav.map(f => f.id).sort().join();
  // con las estrellas ya marcadas en la memoria (como si las hubiese marcado en el PC), directo al panel de Soundeo
  const hastaPanel = async (marcadas, o) => { const x = await abre(Object.assign({ sx: conEst(marcadas) }, o)); await x.page.waitForSelector('#sx-estrellas'); await vaASoundeo(x); return x; };

  // ---------- El camino entero, en un iPhone y con Soundeo Feed en la página ----------
  let x = await abre({ feed: true });
  es(await x.page.locator('#sx-estrellas').count() === 0, 'sin nada marcado no hay bloque de «Quitar ★ en Soundeo»');
  await simulaB(x);
  es(await x.page.locator('#sx-mano li.fila').count() === 3, 'las tres que quitó a mano de Sound Try salen en «Quitadas a mano»');
  const filaMano = t => x.page.locator('#sx-mano li.fila', { hasText: t });
  es(await filaMano('Solo Me Gusta').getByRole('button', { name: 'Quitar ★', exact: true }).isEnabled(), '«Quitar ★» ya se puede pulsar');
  await filaMano('Solo Me Gusta').getByRole('button', { name: 'Quitar ★', exact: true }).click();
  await libre(x);
  let M = await sxMem(x);
  es(M['9000009'].est === 1 && M['9000009'].p.all === U('like1') && !M['9000002'].est, '«Quitar ★» marca ese favorito en el registro y no toca lo demás de su apunte');
  es(/Marcada para quitarle la ★\. Se quita en Soundeo, en el iPhone/.test(await filaMano('Solo Me Gusta').innerText()) && await filaMano('Solo Me Gusta').getByRole('button', { name: 'Desmarcar ★', exact: true }).count() === 1, 'la fila dice que está marcada y deja desmarcarla');
  es(x.mundo.sxPet.length === 0 && x.mundo.escrituras.length === 0, 'marcar no toca Soundeo ni Spotify');
  let t = await x.page.locator('#sx-estrellas').innerText();
  es(/Iris Mar - Solo Me Gusta \(Original Mix\)/.test(t) && /Ir a Soundeo a quitar ★ \(1\)/.test(t) && /la estrella solo se le quita a la que toques allí, una a una/.test(t), 'el bloque «Quitar ★ en Soundeo» lista lo marcado y explica cómo se quita');
  await filaMano('Favorita Por Probar').getByRole('button', { name: 'Quitar ★', exact: true }).click();
  await libre(x);
  es(await x.page.locator('#sx-marcadas li.fila').count() === 2, 'se pueden marcar varias');
  await x.page.locator('#sx-marcadas li.fila', { hasText: 'Favorita Por Probar' }).getByRole('button', { name: 'Desmarcar', exact: true }).click();
  await libre(x);
  M = await sxMem(x);
  es(await x.page.locator('#sx-marcadas li.fila').count() === 1 && !M['9000002'].est && M['9000002'].p.try === U('s2'), 'y desmarcar desde el bloque');
  await filaMano('Favorita Por Probar').getByRole('button', { name: 'Quitar ★', exact: true }).click();
  await libre(x);
  await x.page.waitForTimeout(1800);
  es(JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto).sx['9000009'].est === 1, 'lo marcado queda en la memoria común de Dropbox (se puede marcar en el PC y quitar en el iPhone)');
  await foto(x.page, 'estrella-bloque-iphone');
  const favAntes = idsFav(x.mundo);
  await vaASoundeo(x);
  const marca = decodeURIComponent(x.page.url().split('#synchrosound=')[1] || '');
  es(/^[A-Za-z0-9]{16}-q-5cwg2-5cwg9$/.test(marca) && marca.length <= 64 && /^https:\/\/soundeo\.com\/account\/favorites#synchrosound=/.test(x.page.url()), 'el viaje lleva los ids dentro de la marca, con la forma que deja pasar el cargador instalado: ' + marca.slice(16));
  let cs = await canciones(x.page);
  t = await panel(x.page);
  es(/^Quitar ★ de favoritos/.test(t) && cs.length === 2 && de(cs, 9000009).nombre === 'Iris Mar - Solo Me Gusta (Original Mix)' && de(cs, 9000002).nombre === 'Soundero - Favorita Por Probar (Original Mix)' && cs.every(q => q.boton && !q.res) &&
    /SynchroSound pide quitar la estrella de estas 2 canciones\. Toca «Quitar ★» en cada una/.test(t) && /Nunca da estrellas, no descarga y no cambia nada más en Soundeo\./.test(t),
    'en Soundeo el lector enseña las canciones pedidas con su nombre de allí, cada una con su botón, y dice qué puede hacer');
  await foto(x.page, 'estrella-lector-iphone');
  es(x.mundo.sxFavor.length === 0 && posts(x.mundo).length === 0 && idsFav(x.mundo) === favAntes, 'llegar al panel no quita nada: sin un toque no sale ninguna llamada');
  // un «clic» fabricado por otro código de la página (no un toque suyo) no vale
  await x.page.evaluate(() => { const b = document.getElementById('ssync-lector').shadowRoot.querySelector('.cancion button.quita'); b.click(); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await x.page.waitForTimeout(600);
  es(x.mundo.sxFavor.length === 0 && (await canciones(x.page)).every(q => q.boton), 'un clic fabricado por la página (no un toque de verdad) no quita nada');
  const nPet = x.mundo.sxPet.length;
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  const tramo = x.mundo.sxPet.slice(nPet);
  es(x.mundo.sxFavor.length === 1 && x.mundo.sxFavor[0].id === 9000009 && x.mundo.sxFavor[0].antes === true && x.mundo.sxFavor[0].cab.xrw === 'XMLHttpRequest' && x.mundo.sxFavor[0].cuerpo === '' &&
    JSON.stringify(tramo) === JSON.stringify(['GET /account/favorites', 'POST /tracks/favor/9000009', 'GET /account/favorites']),
    'un toque: se leen los favoritos, sale UNA llamada de la estrella para esa canción y se vuelven a leer: ' + JSON.stringify(tramo));
  es(de(cs, 9000009).res === 'Estrella quitada. Comprobado: ya no está en tus favoritos.' && !de(cs, 9000009).boton && de(cs, 9000002).boton && !de(cs, 9000002).res, 'el panel dice que está quitada y comprobada; la otra sigue con su botón, sin tocar');
  es(x.mundo.sx.fav.length === 9 && !x.mundo.sx.fav.some(f => f.id === 9000009) && idsFav(x.mundo) === favAntes.split(',').filter(i => i !== '9000009').join(), 'en Soundeo solo ha perdido la estrella esa canción; las demás, igual');
  es(/Favoritos: 9 /.test(await panel(x.page)), 'y el recuento del panel ya es el nuevo');
  await vuelve(x);
  t = await cuerpo(x.page);
  es(/Viaje a Soundeo para quitar ★: de 2 canciones, 1 ya no es favorita y 1 sigue siéndolo\. Simula: saldrán para quitar de las playlists donde sigan\./.test(t) && /Lista de Soundeo guardada en Dropbox/.test(t) && /9 favoritos/.test(await x.page.locator('#sx-lista').innerText()),
    'de vuelta, la app recibe la lista nueva y dice qué ha pasado con las pedidas');
  await x.page.waitForFunction(() => { const r = window.SS.estado.mem && window.SS.estado.mem.sx['9000009']; return !!r && !r.est; }, null, { timeout: 10000 });
  M = await sxMem(x);
  es(!M['9000009'].est && M['9000009'].p.all === U('like1') && M['9000002'].est === 1, 'la que ya no es favorita deja de estar marcada (su apunte sigue: aún está en Sound All); la que no tocó sigue marcada');
  es(await x.page.locator('#sx-marcadas li.fila').count() === 1 && /Último viaje/.test(await x.page.locator('#sx-viaje').innerText()), 'el bloque enseña el último viaje y lo que queda marcado');
  await simulaB(x);
  await boton(x.page, 'Seguir a confirmar').click();
  await x.page.waitForSelector('#sincb-conf');
  t = await x.page.locator('#sincb-conf').innerText();
  const marcadasConf = await x.page.locator('#sincb-conf input.marca:checked').count();
  await x.page.getByRole('button', { name: 'Volver a revisar', exact: true }).click(); // «Quitadas a mano» está en el paso «Revisar»
  es(/Quitar de Sound All: Iris Mar — Solo Me Gusta/.test(t) && /Por qué: ya no es favorita en Soundeo \(tu favorito: Iris Mar - Solo Me Gusta \(Original Mix\)\)\./.test(t) && marcadasConf === 0 &&
    await x.page.locator('#sx-mano li.fila').count() === 2, 'y al simular, la canción sale para quitar de Sound All (sin marcar), como cualquier otra que pierde la estrella');
  const dg = await x.page.evaluate(() => window.SS.diagnostico());
  es(/Quitar ★: marcadas 1; último viaje .*: pedidas 2, ya no son favoritas 1, siguen 1/.test(dg) && /en Soundeo solo quita la ★ que toques allí/.test(dg), 'el diagnóstico lo cuenta');
  await x.page.goto('https://soundeo.com/');
  es(await x.page.evaluate(() => localStorage.getItem('sxfeed:app:code') === 'codigo de feed' && localStorage.getItem('prefs') === '{"ui2":true}' && Object.keys(localStorage).every(k => /^sxfeed:|^prefs$/.test(k))), 'en soundeo.com no queda nada guardado por el lector, y lo de Soundeo Feed sigue igual');
  es(x.mundo.escrituras.length === 0 && x.mundo.sxFavor.length === 1 && posts(x.mundo).length === 1, 'en todo el camino: una sola llamada a Soundeo que no es leer, y ninguna escritura en Spotify');
  es(x.consola.length === 0, 'sin errores en la consola: ' + x.consola.join(' | '));
  await x.ctx.close();

  // ---------- Dos toques seguidos: una sola llamada. Y cada canción, un solo intento por viaje ----------
  x = await hastaPanel([9000009]);
  await btnQuita(x.page, 9000009).dblclick();
  await hecho(x.page, 9000009);
  es(x.mundo.sxFavor.length === 1 && (await canciones(x.page))[0].res === 'Estrella quitada. Comprobado: ya no está en tus favoritos.', 'dos toques seguidos en la misma canción: una sola llamada');
  await x.ctx.close();

  // ---------- Soundeo dice que no ----------
  x = await hastaPanel([9000009], { mundo: { soundeo: { favor: { rechaza: 'You are <b>not</b> allowed' } } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 1 && cs[0].res === 'Soundeo no lo ha aceptado: You are not allowed. Sigue en tus favoritos. No se repite.' && !cs[0].boton && x.mundo.sx.fav.some(f => f.id === 9000009),
    'si Soundeo la rechaza: se dice con su mensaje (como texto), sigue en favoritos y no se repite: ' + cs[0].res);
  await vuelve(x);
  M = await sxMem(x);
  es(/de 1 canción, 0 ya no son favoritas y 1 sigue siéndolo\./.test(await cuerpo(x.page)) && M['9000009'].est === 1, 'de vuelta, la app dice que sigue siendo favorita y la deja marcada');
  await x.ctx.close();
  // ---------- Error 500: no se sabe si llegó; manda lo que se lee después ----------
  x = await hastaPanel([9000009], { mundo: { soundeo: { favor: { estado: 500 } } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 1 && cs[0].res === 'No se sabe si la llamada llegó (Soundeo respondió 500); al volver a leer, sigue en tus favoritos. No se repite.', 'un error 500 que no llegó: se dice, sigue en favoritos, una sola llamada: ' + cs[0].res);
  await x.ctx.close();
  x = await hastaPanel([9000009], { mundo: { soundeo: { favor: { estado: 500, llega: true } } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  es(x.mundo.sxFavor.length === 1 && (await canciones(x.page))[0].res === 'Estrella quitada. Comprobado: ya no está en tus favoritos.', 'un error 500 que sí llegó: al volver a leer ya no está, y eso es lo que cuenta');
  await x.ctx.close();
  // ---------- Se corta la conexión ----------
  x = await hastaPanel([9000009], { mundo: { soundeo: { favor: { red: true } } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 1 && /^No se sabe si la llamada llegó \(.+\); al volver a leer, sigue en tus favoritos\. No se repite\.$/.test(cs[0].res), 'si se corta la conexión: una sola llamada, se relee y se dice lo que hay: ' + cs[0].res);
  await x.ctx.close();
  // ---------- Responde algo que no es JSON, pero la quita ----------
  x = await hastaPanel([9000009], { mundo: { soundeo: { favor: { noJson: true } } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  es(x.mundo.sxFavor.length === 1 && (await canciones(x.page))[0].res === 'Estrella quitada. Comprobado: ya no está en tus favoritos.', 'una respuesta ilegible no importa si al releer ya no está');
  await x.ctx.close();
  // ---------- Dice que sí y no hace nada ----------
  x = await hastaPanel([9000009], { mundo: { soundeo: { favor: { sinEfecto: true } } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 1 && cs[0].res === 'Soundeo ha contestado que sí, pero al volver a leer sigue en tus favoritos. No se repite: mírala tú en Soundeo.', 'si Soundeo dice que sí y la canción sigue: se dice y no se insiste');
  await x.ctx.close();

  // ---------- La llamada es un interruptor: nunca se envía si la canción no lleva la estrella ----------
  x = await hastaPanel([9000009, 9000002]);
  x.mundo.sx.fav = x.mundo.sx.fav.filter(f => f.id !== 9000009); // él le quita la estrella por su cuenta mientras el panel está abierto
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 0 && posts(x.mundo).length === 0 && de(cs, 9000009).res === 'Ya no está en tus favoritos. No se ha enviado nada.' && !x.mundo.sx.fav.some(f => f.id === 9000009),
    'si al comprobarlo justo antes ya no es favorita, no se envía nada (la llamada le DARÍA la estrella)');
  x.mundo.sx.sesion = false;
  await btnQuita(x.page, 9000002).click();
  await hecho(x.page, 9000002);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 0 && de(cs, 9000002).res === 'Soundeo ha cerrado tu sesión. No se ha enviado nada.', 'sin sesión no se envía nada');
  await x.ctx.close();
  x = await hastaPanel([9000009]);
  x.mundo.sx.falla = { lista: 'favorites', pagina: 1, estado: 500 };
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 0 && /^No se han podido leer tus favoritos para comprobarlo.*No se ha enviado nada\.$/.test(cs[0].res), 'si no se pueden leer los favoritos para comprobarlo, no se envía nada: ' + cs[0].res);
  await x.ctx.close();
  // Alguien le quita la estrella entre la comprobación y la llamada: Soundeo se la da. Se dice y no se toca más.
  x = await hastaPanel([9000009], { mundo: { soundeo: { favor: { carrera: true } } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  cs = await canciones(x.page);
  es(x.mundo.sxFavor.length === 1 && posts(x.mundo).length === 1 && /^Ojo: Soundeo contesta que ahora SÍ es favorita/.test(cs[0].res) && /No la toco más/.test(cs[0].res) && !cs[0].boton,
    'si por una carrera Soundeo contesta que ha quedado CON estrella, el lector lo dice y no envía nada más (ni para deshacerlo)');
  await x.ctx.close();

  // ---------- Una pedida que ya no es favorita al llegar: sin botón ----------
  x = await hastaPanel([9000009, 9000002], { mundo: { soundeo: { fav: D.sxFav.filter(f => f.id !== 9000002) } } });
  cs = await canciones(x.page);
  es(cs.length === 2 && de(cs, 9000009).boton && !de(cs, 9000002).boton && de(cs, 9000002).res === 'No está en tus favoritos (quizá ya le quitaste la estrella). No se toca.', 'una canción pedida que ya no está en favoritos sale sin botón: ' + JSON.stringify(cs));
  await vuelve(x);
  es(/de 2 canciones, 1 ya no es favorita y 1 sigue siéndolo/.test(await cuerpo(x.page)) && x.mundo.sxFavor.length === 0, 'y de vuelta cuenta como que ya no es favorita, sin haber enviado nada');
  await x.ctx.close();

  // ---------- Más de seis marcadas: seis por viaje ----------
  const ocho = D.sxFav.slice(0, 8).map(f => f.id);
  x = await abre({ sx: conEst(ocho) });
  await x.page.waitForSelector('#sx-estrellas');
  t = await x.page.locator('#sx-estrellas').innerText();
  es(await x.page.locator('#sx-marcadas li.fila').count() === 8 && /En cada viaje caben 6: irán las 6 primeras y las demás, en otro viaje\./.test(t) && /Ir a Soundeo a quitar ★ \(6\)/.test(t), 'con más de seis marcadas, el bloque dice que van de seis en seis');
  await vaASoundeo(x);
  const m6 = decodeURIComponent(x.page.url().split('#synchrosound=')[1] || '');
  cs = await canciones(x.page);
  es(m6.length <= 64 && /^[A-Za-z0-9_-]{16,64}$/.test(m6) && cs.length === 6 && cs.map(q => q.id).join() === ocho.slice(0, 6).join(), 'y al lector le llegan seis, en una marca de ' + m6.length + ' letras');
  await x.ctx.close();

  // ---------- La lista vuelve con filtros: no se puede saber qué ha perdido la estrella ----------
  x = await hastaPanel([9000009], { mundo: { soundeo: { filtros: 'fav' } } });
  await btnQuita(x.page, 9000009).click();
  await hecho(x.page, 9000009);
  await vuelve(x);
  M = await sxMem(x);
  es(/la lista ha vuelto incompleta, así que no se puede saber cuáles han perdido la estrella\. Lee Soundeo otra vez\./.test(await cuerpo(x.page)) && M['9000009'].est === 1, 'si la lista vuelve con filtros, la app no da nada por quitado y lo deja marcado');
  await x.ctx.close();

  // ---------- Un enlace a Soundeo hecho por otro, con ids que SynchroSound no ha pedido ----------
  x = await abre({});
  await x.page.goto('https://soundeo.com/account/favorites#synchrosound=AAAAAAAAAAAAAAAA-q-' + (9000001).toString(36));
  await x.page.waitForFunction(() => { const h = document.getElementById('ssync-lector'); return !!h && !!h.shadowRoot.querySelector('#ssync-volver'); }, null, { timeout: 20000 });
  await x.page.waitForTimeout(800);
  es(x.mundo.sxFavor.length === 0 && (await canciones(x.page)).length === 1, 'un enlace ajeno con una marca de quitar enseña el panel, pero sin su toque no sale ninguna llamada');
  await x.page.locator('#ssync-volver').click();
  await x.page.waitForURL(u => u.toString().startsWith(SITIO), { timeout: 15000 });
  await x.page.waitForSelector('.cab');
  es(/La lista de Soundeo no se ha aceptado: no corresponde a una lectura pedida desde este navegador\./.test(await cuerpo(x.page)), 'y SynchroSound no acepta la lista de un viaje que no pidió');
  await x.ctx.close();
}

// Botón B (v0.5.0): sincronizar Sound All, Sound Down y Sound Try. Añadir, quitar con su propia puerta, el registro
// de lo que puso la app, lo quitado a mano y las protecciones. La lista de Soundeo se deja ya guardada en Dropbox.
async function casosSincB(soloOrden) {
  console.log(soloOrden ? 'Ordenar las playlists de Soundeo (botón B, v0.7.1)' : 'Sincronización de Soundeo (botón B)');
  const c = D.cat, U = k => c[k].uri;
  const pis = ts => ts.map(t => ({ added_at: '2026-11-01T10:00:00Z', t }));
  const lista = (favs, dow, mas) => Object.assign({ v: 1, t: Date.now() - 60000, lector: '1.0.0', fav: favs.map(f => [f.id, f.texto, f.dur, f.estado]), dow: dow || [], pag: [1, 1], mal: [] }, mas || {});
  let nLista = 0;
  const ponLista = (x, favs, dow, mas) => { nLista++; x.mundo.pon('/soundeo/soundeo-20261127-1' + String(nLista).padStart(5, '0') + '.json', JSON.stringify(lista(favs, dow, mas))); };
  const libre = x => x.page.waitForFunction(() => !window.SS.estado.tarea, null, { timeout: 90000 });
  const hayLista = x => x.page.waitForFunction(() => !!window.SS.estado.sx && !window.SS.sxMirando(), null, { timeout: 15000 });
  const abre = async o => {
    const P = D.copiaBiblio(null, o.cambios);
    const x = await nuevo(Object.assign({ playlists: P }, o.mundo), o.ctx);
    ponLista(x, o.favs || D.sxFav, o.dow || D.sxDow, o.mas);
    if (o.sx) {
      const ids = { all: P.find(p => p.name === 'Sound All').id, down: P.find(p => p.name === 'Sound Down').id, try: P.find(p => p.name === 'Sound Try').id };
      const sx = JSON.parse(JSON.stringify(o.sx));
      Object.keys(sx).forEach(id => { const r = sx[id]; if (!r.q) { r.q = {}; if (!r.sinO) r.o = {}; Object.keys(r.p || {}).forEach(k => { r.q[k] = ids[k]; if (!r.sinO) r.o[k] = 1; }); } delete r.sinO; });
      x.mundo.pon('/memoria/memoria.json', JSON.stringify(Object.assign({ v: 1, sx }, o.mem || {})));
    }
    await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
    await x.page.waitForFunction(() => /como Prueba/.test(document.body.innerText), null, { timeout: 15000 });
    await pestana(x.page, 'Soundeo a Spotify');
    await hayLista(x);
    x.P = P;
    return x;
  };
  const simulaB = async x => { await pestana(x.page, 'Soundeo a Spotify'); const antes = await filtroDe(x.page, 'simBFiltro'); await boton(x.page, await boton(x.page, 'Comprobar cambios').count() ? 'Comprobar cambios' : 'Comprobar otra vez').click(); await x.page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.simB, null, { timeout: 120000 }); await trasSimular(x.page, 'simBFiltro', antes); };
  // como cuando él ha tocado Spotify a mano y quiere que la app lo vea: simula leyendo Spotify de nuevo
  const simulaFresca = async x => { const l0 = await x.page.evaluate(() => window.SS.estado.lib.leida), antes = await filtroDe(x.page, 'simBFiltro'); await boton(x.page, 'Comprobar releyendo Spotify').click(); await x.page.waitForFunction(l => !window.SS.estado.tarea && !!window.SS.estado.simB && window.SS.estado.lib.leida !== l, l0, { timeout: 120000 }); await trasSimular(x.page, 'simBFiltro', antes); };
  const prepara = async x => { await boton(x.page, 'Seguir a confirmar').click(); await x.page.waitForSelector('#sincb-conf'); };
  const filaB = (x, nombre) => x.page.locator('#sincb-conf ul.plan > li.fila').filter({ has: x.page.locator('.fila-titulo', { hasText: new RegExp('^' + nombre + ' → ') }) });
  const marcaAnadir = (x, nombre) => filaB(x, nombre).locator('> input.marca').click();
  const marcaQuitar = (x, nombre, cancion) => filaB(x, nombre).locator('.plan-quita li', { hasText: cancion }).locator('input.marca').click();
  const confirma = async x => { await x.page.locator('#sincb-conf .acciones .btn', { hasText: /^Confirmar/ }).click(); await libre(x); };
  const pl = (x, nombre) => x.P.find(p => p.name === nombre);
  const uris = p => p.pistas.map(e => e.t.uri);
  const rutaDe = p => '/v1/playlists/' + p.id + '/items';
  const resultado = x => x.page.locator('#sinc-res').innerText();
  const sxMem = x => x.page.evaluate(() => JSON.parse(JSON.stringify(window.SS.estado.mem.sx)));
  const planQ = x => x.page.evaluate(() => { const o = {}; window.SS.estado.planB.filas.forEach(f => { o[f.clave] = { add: f.uris.length, q: f.lineasQ.map(l => l.motivo + (l.trasDown ? '*' : '')).join(','), bloqueo: f.bloqueo }; }); return o; });
  const otras = x => JSON.stringify(x.P.filter(p => !/^Sound /.test(p.name)).map(p => [p.name, uris(p)]));
  const intentaQ = (page, it) => page.evaluate(([m, r, o]) => window.SS.spotify(m, r, o).then(() => 'pasó', e => e.message), it);
  const cambiaA = (p, ts) => { p.pistas = pis(ts); p.snapshot_id += 'm'; }; // como si él tocase la playlist a mano en Spotify

  // ---------- v0.7.1: ordenar Sound All, Sound Down y Sound Try (lo más nuevo arriba) y añadir cada canción en su sitio ----------
  // (SOLO=orden pasa solo esto; SOLO=sincb y la pasada entera, también lo demás de B)
  const ordenB = async () => {
    const IPH = Object.assign({}, devices['iPhone 14'], { defaultBrowserType: undefined });
    const marcaOrden = (x, nombre) => filaB(x, nombre).locator('.plan-orden input.marca').click();
    const ordenes = x => x.page.evaluate(() => { const o = {}; window.SS.estado.planB.filas.forEach(f => { o[f.clave] = f.orden; }); return o; });
    const puts = x => x.mundo.escrituras.filter(e => e.metodo === 'PUT');
    const botonConf = x => x.page.locator('#sincb-conf .acciones .btn', { hasText: /^Confirmar/ }).innerText();
    const ultimo = (x, re) => JSON.parse(Array.from(x.mundo.archivos.values()).filter(a => re.test(a.ruta)).pop().texto);
    const tarjetaB = async x => { await pestana(x.page, 'Inicio'); const t = await x.page.locator('.tarjeta', { hasText: 'Soundeo → Spotify' }).innerText(); await pestana(x.page, 'Soundeo a Spotify'); return t; };
    const sus = x => ['Sound All', 'Sound Down', 'Sound Try'].map(n => rutaDe(pl(x, n)));
    // Como las tiene él: lo más viejo arriba. Sound All y Sound Down, al revés; Sound Try, con una sola, ya está en su orden.
    // (Nueva cada vez: el Spotify de mentira añade sobre la misma lista.)
    const desorden = () => ({ 'Sound All': { pistas: pis([c.s3, c.s2, c.s1]) }, 'Sound Down': { pistas: pis([c.s3, c.s1]) } });

    // ---- Sin marcar ordenar, no se ordena: solo se añade (cada una en su sitio) ----
    let x = await abre({ cambios: desorden(), ctx: IPH });
    const fuera0 = otras(x);
    await simulaB(x);
    let t = await tarjetaB(x);
    es(/2 por ordenar/.test(t), 'Inicio dice cuántas de las tres no están en su orden: ' + t.replace(/\s+/g, ' ').slice(0, 140));
    await prepara(x);
    let o = await ordenes(x);
    t = await x.page.locator('#sincb-conf').innerText();
    es(o.all.fuera === 2 && o.all.puede && o.down.fuera === 2 && o.down.puede && !o.try.cambia && await x.page.locator('#sincb-conf .plan-orden input.marca').count() === 2 && await x.page.locator('#sincb-conf input.marca:checked').count() === 0 &&
      /Ordenar Sound All: lo más nuevo arriba/.test(t) && /Ordenar Sound Down: lo más nuevo arriba/.test(t) && !/Ordenar Sound Try/.test(t) && /No está en su orden: 2 canciones están fuera de su sitio\./.test(await filaB(x, 'Sound All').innerText()),
      'Sound All y Sound Down, al revés: cada una con su casilla de ordenar, sin marcar; Sound Try ya está en su orden y no la tiene');
    await boton(x.page, 'Marcar todas').click();
    es(await x.page.locator('#sincb-conf .plan-orden input.marca:checked').count() === 0 && /^Confirmar: añadir 8 y quitar 0$/.test(await botonConf(x)), '«Marcar todas» no marca ordenar');
    await confirma(x);
    let w = x.mundo.escrituras;
    // todo lo que se añade es más viejo que lo que ya estaba: va detrás, al final (sin posición)
    es(w.length === 3 && !puts(x).length && w.every(e => e.metodo === 'POST' && !/position/.test(e.cuerpo)) &&
      JSON.stringify(uris(pl(x, 'Sound All'))) === JSON.stringify(['s3', 's2', 's1', 'paper', 'cobaltExt', 'like1', 'largaExt'].map(U)) && JSON.stringify(uris(pl(x, 'Sound Down'))) === JSON.stringify(['s3', 's1', 'cobaltExt', 'largaExt'].map(U)),
      'sin marcar ordenar no sale ninguna petición de ordenar: solo las tres de añadir, y lo de antes sigue en su sitio: ' + w.map(e => e.metodo).join(','));
    es(ultimo(x, /^\/copias\/antes-de-sincronizar-/).playlists.every(p => p.se_va_a_ordenar === false) && ultimo(x, /^\/registro\/sincronizacion-/).playlists.every(p => p.ordenada === undefined), 'la copia y el registro dicen que esta vez no se ordenaba nada');

    // ---- Marcando ordenar: una petición por playlist, con las mismas canciones en su orden ----
    await simulaB(x);
    await prepara(x);
    o = await ordenes(x);
    es(o.all.fuera === 2 && o.down.fuera === 2 && !o.try.cambia && /Nada que añadir\./.test(await filaB(x, 'Sound All').innerText()) && await filaB(x, 'Sound All').locator('> input.marca').count() === 0, 'siguen sin estar en su orden; sin nada que añadir, la fila solo tiene la casilla de ordenar');
    await marcaOrden(x, 'Sound All');
    await marcaOrden(x, 'Sound Down');
    t = await x.page.locator('#sincb-total').innerText();
    es(/^Marcado: añadir 0 canciones, quitar 0 y ordenar 2 playlists, en 2 playlists\. Gasta 2 escrituras/.test(t) && /^Confirmar: ordenar 2$/.test(await botonConf(x)), 'el total y el botón cuentan las playlists que se van a ordenar: ' + t);
    await x.page.locator('#sincb-conf').getByRole('button', { name: 'Qué pasa al confirmar', exact: true }).click();
    es(/Si marcas ordenar una playlist, primero se pone en su orden: las mismas canciones, ni una más ni una menos/.test(await x.page.locator('#sincb-conf').innerText()), '«Qué pasa al confirmar» explica el orden');
    await foto(x.page, 'sincb-ordenar-iphone');
    const n1 = x.mundo.escrituras.length;
    await confirma(x);
    w = x.mundo.escrituras.slice(n1);
    const ordAll = ['s1', 's2', 's3', 'paper', 'cobaltExt', 'like1', 'largaExt'].map(U), ordDown = ['s1', 's3', 'cobaltExt', 'largaExt'].map(U);
    es(w.length === 2 && w.every(e => e.metodo === 'PUT' && e.q === '') && w[0].ruta === rutaDe(pl(x, 'Sound All')) && w[0].cuerpo === JSON.stringify({ uris: ordAll }) && w[1].ruta === rutaDe(pl(x, 'Sound Down')) && w[1].cuerpo === JSON.stringify({ uris: ordDown }),
      'salen dos peticiones de ordenar, una por playlist, con las mismas canciones en su orden: ' + w.map(e => e.metodo + ' ' + e.cuerpo.length).join(' ; '));
    es(JSON.stringify(uris(pl(x, 'Sound All'))) === JSON.stringify(ordAll) && JSON.stringify(uris(pl(x, 'Sound Down'))) === JSON.stringify(ordDown) && JSON.stringify(uris(pl(x, 'Sound Try'))) === JSON.stringify(['s2', 'paper', 'like1'].map(U)),
      'y quedan con lo más nuevo arriba: Sound All por tus favoritos, Sound Down por «Mis descargas»; Sound Try no se toca');
    t = await resultado(x);
    es(/«Sound All»: ordenada, lo más nuevo arriba; añadidas 0 \(7 antes, 7 ahora\)\. Comprobado releyendo la playlist\./.test(t) && /«Sound Down»: ordenada, lo más nuevo arriba; añadidas 0 \(4 antes, 4 ahora\)/.test(t) &&
      /Sincronización de Soundeo completa: añadidas 0 y quitadas 0 \(y 2 playlists ordenadas, lo más nuevo arriba\) en 2 playlists/.test(await cuerpo(x.page)), 'el resultado dice que quedaron ordenadas, comprobado releyéndolas');
    let ja = ultimo(x, /^\/copias\/antes-de-sincronizar-/), jr = ultimo(x, /^\/registro\/sincronizacion-/);
    es(ja.playlists.length === 2 && ja.playlists.every(p => p.se_va_a_ordenar === true) && JSON.stringify(ja.playlists[0].canciones.map(q => q.uri)) === JSON.stringify(['s3', 's2', 's1', 'paper', 'cobaltExt', 'like1', 'largaExt'].map(U)) &&
      jr.final === 'completa' && jr.playlists.every(p => p.ordenada === true && p.lotes.length === 1 && p.lotes[0].ordenar === true && p.lotes[0].cuadra_al_releer === true),
      'antes de ordenar, la copia guarda cada playlist en el orden que tenía; el registro dice que quedaron ordenadas');
    let dg = await x.page.evaluate(() => window.SS.diagnostico());
    es(/  Sound All \([^)]*\): ok; pedidas 0; antes 7; después 7; añadidas 0; ordenar: hecho/.test(dg) && /    lote 1 \(ordenar\): 7; enviado: sí, una vez; respuesta: 200/.test(dg), 'el diagnóstico cuenta la petición de ordenar');
    es(otras(x) === fuera0 && puts(x).every(e => sus(x).indexOf(e.ruta) >= 0), 'nada sale hacia otra playlist: las «NS -», las «OG -» y las demás siguen igual');
    await simulaB(x);
    dg = await x.page.evaluate(() => window.SS.diagnostico());
    es(/  Sound All: ya 7, añadir 0, .*, en su orden/.test(dg) && /  Sound Down: ya 4, añadir 0, .*, en su orden/.test(dg) && !/por ordenar/.test(await tarjetaB(x)), 'al comprobar otra vez, las tres están en su orden: ya no se propone ordenar');
    await x.ctx.close();

    // ---- Ya en su orden, lo nuevo entra en su sitio: el favorito más nuevo, arriba (posición 0) ----
    const favP = [D.sxFav[3]].concat(D.sxFav.filter((f, i) => i !== 3)); // «Paper Lanterns» es ahora el favorito más nuevo
    x = await abre({ favs: favP });
    await simulaB(x);
    await prepara(x);
    o = await ordenes(x);
    es(!o.all.cambia && !o.down.cambia && !o.try.cambia && await x.page.locator('#sincb-conf .plan-orden').count() === 0, 'si ya están en su orden, no sale nada de ordenar');
    await boton(x.page, 'Marcar todas').click();
    es(/Marcado: añadir 9 canciones y quitar 0, en 3 playlists\. Gasta 5 escrituras/.test(await x.page.locator('#sincb-total').innerText()), 'lo que va en dos sitios gasta una escritura por sitio, y el total lo cuenta: ' + await x.page.locator('#sincb-total').innerText());
    await confirma(x);
    w = x.mundo.escrituras;
    const cu = (us, pos) => JSON.stringify(pos === undefined ? { uris: us.map(U) } : { uris: us.map(U), position: pos });
    es(w.length === 5 && w.every(e => e.metodo === 'POST' && e.q === '') && w[0].ruta === rutaDe(pl(x, 'Sound All')) && w[0].cuerpo === cu(['paper'], 0) && w[1].cuerpo === cu(['cobaltExt', 'like1', 'largaExt']) &&
      w[2].ruta === rutaDe(pl(x, 'Sound Down')) && w[2].cuerpo === cu(['s3', 'cobaltExt', 'largaExt']) && w[3].ruta === rutaDe(pl(x, 'Sound Try')) && w[3].cuerpo === cu(['paper'], 0) && w[4].cuerpo === cu(['like1']),
      'el favorito más nuevo entra arriba (posición 0) y lo más viejo, detrás de lo que ya estaba: ' + w.map(e => e.cuerpo.length + (/position/.test(e.cuerpo) ? '@0' : '')).join(' ; '));
    es(JSON.stringify(uris(pl(x, 'Sound All'))) === JSON.stringify(['paper', 's1', 's2', 's3', 'cobaltExt', 'like1', 'largaExt'].map(U)) && JSON.stringify(uris(pl(x, 'Sound Try'))) === JSON.stringify(['paper', 's2', 'like1'].map(U)) &&
      JSON.stringify(uris(pl(x, 'Sound Down'))) === JSON.stringify(['s1', 's3', 'cobaltExt', 'largaExt'].map(U)), 'y las tres quedan en su orden, lo más nuevo arriba');
    es(/«Sound All»: añadidas 4 \(3 antes, 7 ahora\)\. Comprobado releyendo la playlist\./.test(await resultado(x)), 'y el resultado lo da por comprobado');
    await simulaB(x);
    es(!/por ordenar/.test(await tarjetaB(x)), 'y al comprobar otra vez siguen en su orden');
    await x.ctx.close();

    // ---- Spotify rechaza ordenar: no se repite, se relee, se para y no se añade nada ----
    x = await abre({ cambios: desorden(), mundo: { orden: { estado: 403, mensaje: 'No puedes' } } });
    await simulaB(x);
    await prepara(x);
    await boton(x.page, 'Marcar todas').click();
    await marcaOrden(x, 'Sound All');
    await confirma(x);
    t = await resultado(x);
    es(x.mundo.escrituras.length === 1 && puts(x).length === 1 && /«Sound All»: Spotify ha rechazado ordenarla: Spotify respondió 403: No puedes[^.]*\. Al releer siguen todas sus canciones \(3 antes, 3 ahora\)\. La petición no se ha repetido\./.test(t) &&
      /«Sound Down»: no se ha tocado/.test(t) && /Sincronización de Soundeo parada\. Spotify ha rechazado ordenar «Sound All»\./.test(await cuerpo(x.page)) && JSON.stringify(uris(pl(x, 'Sound All'))) === JSON.stringify(['s3', 's2', 's1'].map(U)),
      'si Spotify rechaza ordenar: una sola petición, se relee, se para y no se añade nada: ' + x.mundo.escrituras.length + ' | ' + t.slice(0, 300));
    await x.ctx.close();

    // ---- Spotify dice que sí pero «se come» una canción: se ve al releer, se dice y se para ----
    x = await abre({ cambios: desorden(), mundo: { orden: { pierde: 1 } } });
    await simulaB(x);
    await prepara(x);
    await boton(x.page, 'Marcar todas').click();
    await marcaOrden(x, 'Sound All');
    await confirma(x);
    t = await resultado(x);
    es(x.mundo.escrituras.length === 1 && /«Sound All»: Spotify respondió 200 al ordenarla, pero al releer no está como se pidió \(3 antes, 2 ahora\)\. Ojo: al releer falta 1 de las 3 canciones que tenía; está en la copia previa de Dropbox\. La petición no se ha repetido\./.test(t) &&
      /Sincronización de Soundeo parada\. Lo releído de «Sound All» no está como se pidió ordenarla\./.test(await cuerpo(x.page)), 'si al releer falta alguna, la app lo dice (y dónde está la copia), no insiste y no sigue: ' + x.mundo.escrituras.length + ' | ' + t.slice(0, 300));
    await x.ctx.close();

    // ---- La playlist cambió desde la simulación: no se ordena ----
    x = await abre({ cambios: desorden() });
    await simulaB(x);
    await prepara(x);
    await marcaOrden(x, 'Sound All');
    cambiaA(pl(x, 'Sound All'), [c.s3, c.s1, c.s2]);
    await confirma(x);
    es(x.mundo.escrituras.length === 0 && /«Sound All»: no se ha tocado\. Al releerla justo antes de escribir no era la misma que vio la simulación/.test(await resultado(x)), 'si la playlist cambió desde la simulación, no sale la petición de ordenar');
    await x.ctx.close();

    // ---- Más de 100 canciones, o algo que no es una canción: no se propone ordenar ----
    x = await abre({ cambios: { 'Sound All': { pistas: pis(D.relleno.slice(0, 100).concat([c.s3, c.s2, c.s1])) }, 'Sound Down': { pistas: pis([c.s3, c.s1]).concat([{ added_at: '2026-11-01T10:00:00Z', t: null }]) } } });
    await simulaB(x);
    await prepara(x);
    o = await ordenes(x);
    es(o.all.cambia && o.all.grande && !o.all.puede && /No se puede ordenar: tiene más de 100 canciones y no se puede ordenar de una vez\./.test(await filaB(x, 'Sound All').innerText()) &&
      o.down.cambia && o.down.raras === 1 && !o.down.puede && /No se puede ordenar: tiene 1 elemento que no es una canción de Spotify/.test(await filaB(x, 'Sound Down').innerText()) && await x.page.locator('#sincb-conf .plan-orden input.marca').count() === 0 && !/por ordenar/.test(await tarjetaB(x)),
      'con más de 100 canciones o con algo que no es una canción no hay casilla de ordenar, y se dice por qué');
    await x.ctx.close();

    // ---- Con la lista de Soundeo incompleta, tampoco (el puesto de lo que falta no se sabe) ----
    x = await abre({ cambios: desorden(), mas: { mal: ['fav-paginas'] } });
    await simulaB(x);
    await prepara(x);
    o = await ordenes(x);
    es(o.all.cambia && o.all.vieja && !o.all.puede && /No se puede ordenar: la lista de Soundeo está incompleta o es de hace más de 24 horas: léela otra vez\./.test(await filaB(x, 'Sound All').innerText()) &&
      await x.page.locator('#sincb-conf .plan-orden input.marca').count() === 0 && /Esta vez no se propone quitar ni ordenar nada/.test(await x.page.locator('#sincb-sinquitar').innerText()),
      'con la lista de Soundeo incompleta no se propone ordenar, y se dice por qué');
    await x.ctx.close();
  };
  if (soloOrden) { await ordenB(); return; }

  // ---------- Primera carga: solo añade; nada marcado de entrada; registro de lo que hay de cada favorito ----------
  // este caso, el más largo, va en un iPhone emulado: es donde lo usa él
  let x = await abre({ ctx: Object.assign({}, devices['iPhone 14'], { defaultBrowserType: undefined }) });
  const fuera0 = otras(x);
  await simulaB(x);
  es(/Primero simula/.test(await cuerpo(x.page)) === false && await boton(x.page, 'Seguir a confirmar').isEnabled(), 'con la simulación hecha se puede preparar la sincronización de Soundeo');
  await prepara(x);
  await x.page.locator('#sincb-conf').getByRole('button', { name: 'Qué pasa al confirmar', exact: true }).click();
  let t = await x.page.locator('#sincb-conf').innerText();
  es(await x.page.locator('#sincb-conf input.marca:checked').count() === 0 && /Nada marcado: no se envía nada\./.test(t) && await x.page.locator('#sincb-conf .acciones .btn', { hasText: /^Confirmar/ }).isDisabled(), 'la pantalla de confirmación sale sin nada marcado y sin poder confirmar');
  let pq = await planQ(x);
  es(pq.all.add === 4 && pq.down.add === 3 && pq.try.add === 2 && pq.all.q === '' && pq.down.q === '' && pq.try.q === '' && await x.page.locator('.plan-quita li').count() === 0, 'la primera vez solo hay cosas que añadir (4, 3 y 2); nada que quitar: ' + JSON.stringify(pq));
  es(/Sound All → Sound All/.test(t) && /Se añadirían 4 \(1 con aviso\)\./.test(t) && /Solo se quita lo que marcas aquí, canción a canción, y solo canciones que la app tiene apuntadas como pareja de un favorito tuyo/.test(t), 'cada playlist con lo que se añadiría, y las reglas a la vista');
  await boton(x.page, 'Marcar todas').click();
  es(/Marcado: añadir 9 canciones y quitar 0, en 3 playlists\. Gasta 3 escrituras/.test(await x.page.locator('#sincb-total').innerText()), 'el total dice cuánto se añade, cuánto se quita y cuánto gasta');
  await confirma(x);
  let w = x.mundo.escrituras;
  // v0.7.1: cada una en su sitio, lo más nuevo arriba. Aquí las tres que ya estaban son los favoritos más nuevos, así que lo
  // nuevo va detrás de ellas (al final, sin posición), del favorito más nuevo al más antiguo; en Sound Down, por «Mis descargas».
  const espAll = ['paper', 'cobaltExt', 'like1', 'largaExt'].map(U), espDown = ['s3', 'cobaltExt', 'largaExt'].map(U), espTry = ['paper', 'like1'].map(U);
  es(w.length === 3 && w.every(e => e.metodo === 'POST' && e.q === '') && w[0].ruta === rutaDe(pl(x, 'Sound All')) && w[0].cuerpo === JSON.stringify({ uris: espAll }) && w[1].ruta === rutaDe(pl(x, 'Sound Down')) && w[1].cuerpo === JSON.stringify({ uris: espDown }) &&
    w[2].ruta === rutaDe(pl(x, 'Sound Try')) && w[2].cuerpo === JSON.stringify({ uris: espTry }), 'salen tres escrituras, una por playlist, con lo confirmado y cada una en su sitio (aquí detrás de las que ya estaban, que son más nuevas): ' + w.map(e => e.metodo + ' ' + e.cuerpo.length).join(' ; '));
  es(JSON.stringify(uris(pl(x, 'Sound All'))) === JSON.stringify(['s1', 's2', 's3'].map(U).concat(espAll)) && JSON.stringify(uris(pl(x, 'Sound Down'))) === JSON.stringify([U('s1')].concat(espDown)) && JSON.stringify(uris(pl(x, 'Sound Try'))) === JSON.stringify([U('s2')].concat(espTry)), 'y las tres playlists quedan como tenían que quedar');
  es(/Sincronización de Soundeo completa: añadidas 9 y quitadas 0 en 3 playlists, comprobado releyendo cada playlist\./.test(await cuerpo(x.page)) && /«Sound Down»: añadidas 3 \(1 antes, 4 ahora\)\. Comprobado releyendo la playlist\./.test(await resultado(x)), 'el resultado lo cuenta, playlist por playlist');
  es(otras(x) === fuera0, 'ninguna otra playlist ha cambiado');
  let copias = Array.from(x.mundo.archivos.values()).filter(a => /^\/copias\/antes-de-sincronizar-/.test(a.ruta)), regs = Array.from(x.mundo.archivos.values()).filter(a => /^\/registro\/sincronizacion-/.test(a.ruta));
  let ja = JSON.parse(copias[0].texto), jr = JSON.parse(regs[0].texto);
  es(copias.length === 1 && /Copia antes de sincronizar Soundeo/.test(ja.tipo) && ja.playlists.length === 3 && ja.playlists[0].soundeo === 'Sound All' && ja.playlists[0].canciones.length === 3 && ja.playlists[0].se_van_a_anadir.length === 4 && ja.playlists[0].se_van_a_quitar.length === 0 && /^\/soundeo\/soundeo-/.test(ja.lista_soundeo),
    'antes de escribir se guardó la copia de las tres playlists, con lo que se iba a añadir y a quitar');
  es(regs.length === 1 && /Soundeo a Spotify \(añadir y quitar/.test(jr.tipo) && jr.final === 'completa' && jr.playlists[1].anadidas.length === 3 && jr.playlists[1].quitadas.length === 0 && jr.playlists[1].soundeo === 'Sound Down', 'y al terminar, el registro');
  let M = await sxMem(x);
  es(Object.keys(M).length === 7 && M['9000001'].p.all === U('s1') && M['9000001'].p.down === U('s1') && M['9000001'].d === 1 && M['9000002'].p.try === U('s2') && M['9000004'].p.all === U('paper') && M['9000004'].p.try === U('paper') && !M['9000004'].d &&
    M['9000010'].p.down === U('largaExt') && M['9000003'].p.down === U('s3') && !M['9000006'] && M['9000009'].n === 'Iris Mar - Solo Me Gusta (Original Mix)',
    'la app apunta qué canción hay de cada favorito en cada playlist: las que añadió y las que ya estaban (' + Object.keys(M).length + ' favoritos)');
  es(M['9000004'].q.all === pl(x, 'Sound All').id && M['9000004'].q.try === pl(x, 'Sound Try').id && M['9000004'].o.all === 1 && M['9000004'].o.try === 1 && M['9000001'].q.down === pl(x, 'Sound Down').id && !M['9000001'].o.all && !M['9000001'].o.down,
    'cada apunte dice en qué playlist se hizo y si la canción la añadió la app o ya estaba: ' + JSON.stringify([M['9000004'].o, M['9000001'].o]));
  es(JSON.stringify(await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.sx.reg')))) === JSON.stringify(M), 'y el registro queda también guardado en este navegador');
  await x.page.waitForTimeout(300);
  es(Object.keys(JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto).sx).length === 7, 'y ese registro queda en la memoria común de Dropbox');
  await simulaB(x);
  let n = await numeros(x.page);
  es(n.ya === 7 && n.add === 0 && n.duda === 1 && n.no === 2, 'la simulación siguiente ya no tiene nada que añadir: ' + JSON.stringify(n));
  let dg = await x.page.evaluate(() => window.SS.diagnostico());
  es(/Registro de B: 7 favoritos apuntados\. Quitar: se puede proponer/.test(dg) && /    Sound All: añadir 0; quitar 0; quitadas a mano 0/.test(dg) && /No están B \(2\); con ~ lo más parecido que devolvió Spotify:/.test(dg) && !/en rekordbox/.test(dg.slice(dg.indexOf('Simulación B'))),
    'el diagnóstico cuenta el registro de B y lo que haría con cada playlist, y ya no habla de rekordbox al hablar de Soundeo');
  await prepara(x);
  pq = await planQ(x);
  es(/no hay nada que añadir ni que quitar/.test(pq.all.bloqueo) && /no hay nada/.test(pq.down.bloqueo) && /no hay nada/.test(pq.try.bloqueo) && await x.page.locator('#sincb-conf input.marca').count() === 0 &&
    (await x.page.locator('#sincb-conf').innerText()).split('Nada que añadir ni que quitar.').length === 4, 'ni nada que marcar: no sale ninguna casilla');
  await boton(x.page, 'Cancelar').click();

  // ---------- Descarga un favorito y quita la estrella a otro: se propone quitar, canción a canción ----------
  const favs2 = D.sxFav.filter(f => f.id !== 9000009).map(f => (f.id === 9000004 ? Object.assign({}, f, { estado: 1 }) : f)); // sin «Solo Me Gusta»; «Paper Lanterns», descargada
  ponLista(x, favs2, D.sxDow.concat([9000004]));
  await boton(x.page, 'Mirar en Dropbox').click();
  await x.page.waitForFunction(() => /9 favoritos, 5 descargados/.test(document.body.innerText), null, { timeout: 15000 });
  await simulaB(x);
  await prepara(x);
  pq = await planQ(x);
  es(pq.all.add === 0 && pq.all.q === 'sin-estrella' && pq.down.add === 1 && pq.down.q === '' && pq.try.add === 0 && pq.try.q === 'descargada*,sin-estrella', 'al descargar una y quitar la estrella a otra: a Down se añade una; de All sale una y de Try, dos: ' + JSON.stringify(pq));
  t = await x.page.locator('#sincb-conf').innerText();
  es(await x.page.locator('.plan-quita li').count() === 3 && await x.page.locator('#sincb-conf input.marca:checked').count() === 0 && /Quitar de Sound Try: Nora Vex — Paper Lanterns/.test(t) && /Por qué: ya la has descargado: pasa a Sound Down \(tu favorito: Nora Vex — Paper Lanterns \(Extended Mix\)\)\./.test(t) &&
    /Todavía no está en Sound Down: solo saldrá de aquí si en esta misma sincronización se añade allí/.test(t) && /Quitar de Sound All: Iris Mar — Solo Me Gusta/.test(t) && /Por qué: ya no es favorita en Soundeo \(tu favorito: Iris Mar - Solo Me Gusta \(Original Mix\)\)\./.test(t),
    'cada canción que se quitaría sale con su playlist, su motivo y su casilla, sin marcar');
  // la casilla de la fila es la de añadir: donde no hay nada que añadir, no sale (solo quedan las de quitar)
  es(await filaB(x, 'Sound All').locator('> input.marca').count() === 0 && await filaB(x, 'Sound All').locator('> .marca-hueco').count() === 1 && await filaB(x, 'Sound All').locator('.plan-quita input.marca').count() === 1 &&
    /Nada que añadir\. Se propone quitar 1: tiene su casilla, aquí abajo\./.test(await filaB(x, 'Sound All').innerText()) && await filaB(x, 'Sound Try').locator('> input.marca').count() === 0 &&
    /Se propone quitar 2: cada una tiene su casilla, aquí abajo\./.test(await filaB(x, 'Sound Try').innerText()), 'en una playlist sin nada que añadir no sale la casilla de añadir, solo las de quitar, y se dice');
  es(await filaB(x, 'Sound Down').locator('> input.marca').count() === 1 && /Se añadiría 1( \(1 con aviso\))?\. Para añadirla, marca la casilla de esta fila\./.test(await filaB(x, 'Sound Down').innerText()), 'donde sí hay algo que añadir, la casilla está y la fila dice para qué es');
  dg = await x.page.evaluate(() => window.SS.diagnostico());
  es(/    Sound Try: añadir 0; quitar 2 \(descargadas 1, sin estrella 1, «No es» 0\); quitadas a mano 0/.test(dg) && /    Sound Down: añadir 1; quitar 0;/.test(dg), 'y el diagnóstico dice cuántas se quitarían de cada playlist y por qué');
  // solo marca quitar de Try la descargada, sin añadirla a Down: no sale (todavía no está en Down)
  await marcaQuitar(x, 'Sound Try', 'Paper Lanterns');
  es(/Marcado: añadir 0 canciones y quitar 1, en 1 playlist\./.test(await x.page.locator('#sincb-total').innerText()), 'se puede marcar una sola canción para quitar');
  const nW = x.mundo.escrituras.length;
  await confirma(x);
  es(x.mundo.escrituras.length === nW && uris(pl(x, 'Sound Try')).indexOf(U('paper')) >= 0 && /«Sound Try»: añadidas 0 y quitadas 0 de 1 \(1 no se han quitado porque todavía no están en Sound Down\)/.test(await resultado(x)) &&
    /añadidas 0 y quitadas 0 \(1 sin quitar de Sound Try: todavía no está en Sound Down\) en 1 playlist/.test(await cuerpo(x.page)), 'una descargada no sale de Sound Try mientras no esté en Sound Down: no se envía nada, y se dice');
  await simulaB(x);
  await prepara(x);
  // v0.7.2: «Marcar todas» marca de una vez añadir y quitar (todas las casillas); «Desmarcar todo» las quita todas
  await boton(x.page, 'Marcar todas').click();
  es(await x.page.locator('#sincb-conf input.marca:not(:checked)').count() === 0 && await x.page.locator('#sincb-conf .plan-quita input.marca:checked').count() === 3 &&
    /Marcado: añadir 1 canción y quitar 3, en 3 playlists\./.test(await x.page.locator('#sincb-total').innerText()) && /^Confirmar: añadir 1 y quitar 3$/.test(await x.page.locator('#sincb-conf .acciones .btn', { hasText: /^Confirmar/ }).innerText()) &&
    await boton(x.page, 'Marcar todas').isDisabled() && x.mundo.escrituras.length === nW, '«Marcar todas» marca todas las casillas, las de añadir y las de quitar, sin enviar nada');
  await boton(x.page, 'Desmarcar todo').click();
  es(await x.page.locator('#sincb-conf input.marca:checked').count() === 0 && /Nada marcado: no se envía nada\./.test(await x.page.locator('#sincb-total').innerText()), '«Desmarcar todo» deja todo sin marcar');
  await marcaAnadir(x, 'Sound Down');
  await marcaQuitar(x, 'Sound Try', 'Paper Lanterns');
  await marcaQuitar(x, 'Sound Try', 'Solo Me Gusta');
  await marcaQuitar(x, 'Sound All', 'Solo Me Gusta');
  await foto(x.page, 'sincb-confirma-iphone');
  es(/Marcado: añadir 1 canción y quitar 3, en 3 playlists\. Gasta 3 escrituras/.test(await x.page.locator('#sincb-total').innerText()) && /^Confirmar: añadir 1 y quitar 3$/.test(await x.page.locator('#sincb-conf .acciones .btn', { hasText: /^Confirmar/ }).innerText()), 'el botón de confirmar dice exactamente qué va a pasar');
  await confirma(x);
  w = x.mundo.escrituras.slice(nW);
  es(w.length === 3 && w[0].metodo === 'DELETE' && w[0].ruta === rutaDe(pl(x, 'Sound All')) && w[0].q === '' && w[0].cuerpo === JSON.stringify({ items: [{ uri: U('like1') }] }) && w[1].metodo === 'POST' && w[1].ruta === rutaDe(pl(x, 'Sound Down')) && w[1].cuerpo === JSON.stringify({ uris: [U('paper')] }) &&
    w[2].metodo === 'DELETE' && w[2].ruta === rutaDe(pl(x, 'Sound Try')) && w[2].cuerpo === JSON.stringify({ items: [{ uri: U('paper') }, { uri: U('like1') }] }),
    'salen tres peticiones: quitar de All, añadir a Down y, después, quitar de Try; cada una con lo marcado y nada más: ' + w.map(e => e.metodo + ' ' + e.ruta.slice(-28, -6) + ' ' + e.cuerpo.length).join(' ; '));
  es(JSON.stringify(uris(pl(x, 'Sound All'))) === JSON.stringify(['s1', 's2', 's3', 'paper', 'cobaltExt', 'largaExt'].map(U)) && JSON.stringify(uris(pl(x, 'Sound Down'))) === JSON.stringify(['s1', 's3', 'cobaltExt', 'largaExt', 'paper'].map(U)) && JSON.stringify(uris(pl(x, 'Sound Try'))) === JSON.stringify([U('s2')]),
    'la descargada pasa de Try a Down y la que perdió la estrella sale de las que estaba');
  es(/Sincronización de Soundeo completa: añadidas 1 y quitadas 3 en 3 playlists/.test(await cuerpo(x.page)) && /«Sound Try»: añadidas 0 y quitadas 2 de 2 \(3 antes, 1 ahora\)\. Comprobado releyendo la playlist\./.test(await resultado(x)), 'y el resultado lo cuenta');
  dg = await x.page.evaluate(() => window.SS.diagnostico());
  es(/  Sound Try \([^)]*\): ok; pedidas 0; antes 3; después 1; añadidas 0; quitar 2; quitadas 2/.test(dg) && /    lote 1 \(quitar\): 2; enviado: sí, una vez; respuesta: 200; .*; cuadra: sí; siguen: 0 de 2/.test(dg) && /  Sound Down \([^)]*\): ok; pedidas 1; antes 4; después 5; añadidas 1\n    lote 1: 1; .*se ven: 1 de 1/.test(dg),
    'y el diagnóstico dice lo quitado como quitado (y lo añadido, como siempre)');
  es(otras(x) === fuera0, 'las «NS -», las «OG -» y las demás playlists siguen igual');
  M = await sxMem(x);
  es(JSON.stringify(M['9000009'].p) === '{}' && M['9000004'].p.down === U('paper') && M['9000004'].d === 1 && M['9000004'].p.try === undefined && M['9000004'].p.all === U('paper'), 'el registro apunta lo quitado y lo movido');
  jr = JSON.parse(Array.from(x.mundo.archivos.values()).filter(a => /^\/registro\/sincronizacion-/.test(a.ruta)).pop().texto);
  ja = JSON.parse(Array.from(x.mundo.archivos.values()).filter(a => /^\/copias\/antes-de-sincronizar-/.test(a.ruta)).pop().texto);
  es(jr.playlists[2].quitadas.length === 2 && jr.playlists[2].quitadas[0].motivo === 'ya la has descargado: pasa a Sound Down' && jr.playlists[2].lotes[0].quitar === true && ja.playlists[2].se_van_a_quitar.length === 2 && ja.playlists[2].canciones.length === 3,
    'la copia previa guarda la playlist como estaba y lo que se iba a quitar; el registro, lo quitado y por qué');
  // nunca vuelve de Down a Try: aunque Soundeo deje de marcarla como descargada
  ponLista(x, favs2.map(f => (f.id === 9000004 ? Object.assign({}, f, { estado: 0 }) : f)), D.sxDow);
  await boton(x.page, 'Mirar en Dropbox').click();
  await x.page.waitForFunction(() => /9 favoritos, 4 descargados/.test(document.body.innerText), null, { timeout: 15000 });
  await simulaB(x);
  await prepara(x);
  pq = await planQ(x);
  es(/no hay nada/.test(pq.all.bloqueo) && /no hay nada/.test(pq.down.bloqueo) && /no hay nada/.test(pq.try.bloqueo), 'una canción que estuvo en Sound Down no vuelve a Sound Try aunque Soundeo deje de darla por descargada: ' + JSON.stringify(pq));
  await boton(x.page, 'Cancelar').click();

  // ---------- Lo que él quita a mano en Spotify: no vuelve, y decide qué hacer ----------
  cambiaA(pl(x, 'Sound Try'), []);                                                   // quita «Favorita Por Probar» de Sound Try
  cambiaA(pl(x, 'Sound All'), ['s1', 's2', 's3', 'largaExt', 'paper'].map(k => c[k])); // y «Cobalt Avenue» de Sound All
  await simulaFresca(x);
  es(await x.page.locator('#sx-mano li.fila').count() === 2 && /La quitaste de Sound Try: Soundero — Favorita Por Probar\./.test(await x.page.locator('#sx-mano').innerText()) && /La quitaste de Sound All: Tom Río, Søren Falk — Cobalt Avenue - Extended Mix\./.test(await x.page.locator('#sx-mano').innerText()),
    'lo que quita a mano de una playlist de Soundeo sale en «Quitadas a mano»');
  n = await numeros(x.page);
  const tLista = await cuerpo(x.page);
  await pestana(x.page, 'Playlists de Soundeo'); // el recuento por playlist está en Más › Playlists de Soundeo
  const tMapaSx = await cuerpo(x.page);
  await pestana(x.page, 'Soundeo a Spotify');
  es(n.add === 0 && /2 no salen en las listas de abajo: los quitaste a mano de Spotify \(ver «Quitadas a mano»\)\./.test(tLista) && /dudosas 1, no están 2, quitadas a mano 1\./.test(tMapaSx), 'y no se vuelve a proponer añadirlo; el resultado y el mapa lo cuentan: ' + JSON.stringify(n));
  dg = await x.page.evaluate(() => window.SS.diagnostico());
  es(/Quitadas a mano B \(2\):/.test(dg) && /fuera de Sound Try/.test(dg) && /    Sound All: añadir 0; quitar 0; quitadas a mano 1/.test(dg), 'el diagnóstico lista lo quitado a mano');
  const tit = await x.page.locator('#sx-mano li.fila').first().locator('button').evaluateAll(bs => bs.map(b => b.textContent + '|' + b.title.slice(0, 24) + '|' + b.disabled));
  es(tit.length === 3 && /^No es\|«No es»: la app emparejó/.test(tit[0]) && /^Dejarla así\|«Dejarla así»: la pareja/.test(tit[1]) && /^Quitar ★\|«Quitar ★»: ya no te gu.*\|false$/.test(tit[2]), 'cada respuesta explica sus consecuencias al pasar el ratón, y «Quitar ★» ya se puede pulsar: ' + tit.join(' ; '));
  await x.page.locator('#mano-ayuda').click();
  await foto(x.page, 'sincb-mano-iphone');
  es(await x.page.locator('#mano-explica li').count() === 3 && /Conservas la estrella, la canción no vuelve a esa playlist y no se te pregunta más/.test(await x.page.locator('#mano-explica').innerText()), 'y el «?» las enseña escritas, para el móvil');
  await x.page.locator('#sx-mano li.fila', { hasText: 'Favorita Por Probar' }).getByRole('button', { name: 'Dejarla así', exact: true }).click();
  await libre(x);
  M = await sxMem(x);
  es(JSON.stringify(M['9000002'].asi) === '["try"]' && M['9000002'].p.try === U('s2') && /Dejadas así \(no vuelven y no se pregunta más\): 1\./.test(await x.page.locator('#sx-mano').innerText()) && await x.page.locator('#sx-mano li.fila.cat-pend').count() === 1, '«Dejarla así» se apunta y deja de preguntarse');
  await x.page.locator('#sx-mano li.fila', { hasText: 'Cobalt Avenue' }).getByRole('button', { name: 'No es', exact: true }).click();
  await x.page.waitForFunction(() => !!window.SS.estado.mem.decisiones['tom rio soren falk|cobalt avenue extended mix'], null, { timeout: 5000 });
  await prepara(x);
  pq = await planQ(x);
  t = await x.page.locator('#sincb-conf').innerText();
  es(pq.down.q === 'no-es' && /Quitar de Sound Down: Tom Río, Søren Falk — Cobalt Avenue - Extended Mix/.test(t) && /Por qué: dijiste que no es la canción de tu favorito/.test(t) && pq.try.add === 0 && await x.page.locator('#sx-mano li.fila.cat-pend').count() === 0,
    'tras «No es», la pareja descartada que sigue en otra playlist se propone quitar, y lo quitado a mano no vuelve: ' + JSON.stringify(pq));
  await boton(x.page, 'Cancelar').click();
  es(x.consola.length === 0, 'sin errores en la consola: ' + x.consola.join(' | '));
  await x.ctx.close();

  // Un registro ya hecho, para llegar deprisa a los casos de quitar: la app puso «Solo Me Gusta» en All y Try, y ese favorito ya no está.
  const REG = { 9000009: { t: 1, n: 'Iris Mar - Solo Me Gusta (Original Mix)', p: { all: U('like1'), try: U('like1') } }, 9000002: { t: 1, n: 'x', p: { all: U('s2'), try: U('s2') } } };
  const CAMBIOS = { 'Sound All': { pistas: pis([c.s1, c.s2, c.s3, c.like1, c.like1]) }, 'Sound Try': { pistas: pis([c.s2, c.like1]) } }; // en All, repetida
  const SIN9 = D.sxFav.filter(f => f.id !== 9000009);
  const hastaConfirma = async (o, marcar) => { const y = await abre(Object.assign({ favs: SIN9, sx: REG, cambios: CAMBIOS }, o)); await simulaB(y); await prepara(y); if (marcar) await marcar(y); return y; };

  // ---------- Repetida en la playlist: salen todas sus copias. Y lo que la app no puso no se toca ----------
  x = await hastaConfirma({}, async y => { await marcaQuitar(y, 'Sound All', 'Solo Me Gusta'); });
  await confirma(x);
  w = x.mundo.escrituras;
  es(w.length === 1 && w[0].metodo === 'DELETE' && w[0].cuerpo === JSON.stringify({ items: [{ uri: U('like1') }] }) && JSON.stringify(uris(pl(x, 'Sound All'))) === JSON.stringify(['s1', 's2', 's3'].map(U)) && /«Sound All»: añadidas 0 y quitadas 1 de 1 \(5 antes, 3 ahora\)/.test(await resultado(x)),
    'una canción repetida en la playlist sale entera (todas sus copias) con una sola petición');
  es(uris(pl(x, 'Sound Try')).indexOf(U('like1')) >= 0, 'lo que no se marcó (la misma canción en Sound Try) sigue en su sitio');
  await x.ctx.close();

  // ---------- Con la lista de Soundeo incompleta o vieja no se propone quitar nada ----------
  x = await hastaConfirma({ mas: { mal: ['fav-paginas'] } });
  pq = await planQ(x);
  es(pq.all.q === '' && pq.try.q === '' && await x.page.locator('.plan-quita li').count() === 0 && /Esta vez no se propone quitar ni ordenar nada: no se pudieron leer todas las páginas de favoritos\. Solo se añade\./.test(await x.page.locator('#sincb-sinquitar').innerText()),
    'con una lista incompleta no se propone quitar nada, y se dice por qué: ' + JSON.stringify(pq));
  await x.ctx.close();
  x = await hastaConfirma({ mas: { t: Date.now() - 30 * 3600000 } });
  pq = await planQ(x);
  es(pq.all.q === '' && pq.try.q === '' && /Esta vez no se propone quitar ni ordenar nada: se leyó hace más de 24 horas\. Solo se añade\./.test(await x.page.locator('#sincb-sinquitar').innerText()), 'con una lista de hace más de 24 horas, tampoco');
  await x.ctx.close();

  // ---------- Muchas estrellas quitadas de golpe: se avisa (puede ser una lectura corta de Soundeo) ----------
  const seis = ['glass', 'cumbia', 'signal', 'perdon', 'ladrillo', 'wait'], REG6 = {};
  seis.forEach((k, i) => { REG6[9100001 + i] = { t: 1, n: 'Alguien - Favorita Vieja ' + (i + 1), p: { all: U(k) } }; });
  x = await hastaConfirma({ favs: D.sxFav, sx: REG6, cambios: { 'Sound All': { pistas: pis([c.s1, c.s2, c.s3].concat(seis.map(k => c[k]))) } } });
  pq = await planQ(x);
  es(pq.all.q === 'sin-estrella,sin-estrella,sin-estrella,sin-estrella,sin-estrella,sin-estrella' && /Ojo: 6 canciones saldrían por «ya no es favorita en Soundeo», más de la cuarta parte de las 6 que la app tiene apuntadas/.test(await x.page.locator('#sincb-muchas').innerText()) &&
    await x.page.locator('#sincb-conf input.marca:checked').count() === 0, 'si de golpe saldrían muchas por «ya no es favorita», la pantalla avisa de que la lectura puede estar corta; y nada sale marcado');
  es(/Quitar de Sound All: .*\n?.*Por qué: ya no es favorita en Soundeo \(tu favorito: Alguien - Favorita Vieja 1\)\./.test(await x.page.locator('#sincb-conf').innerText()), 'cada una dice de qué favorito era');
  await x.ctx.close();

  // ---------- Si el mapa apunta a una playlist que no se llama así, no se puede escribir en ella ----------
  x = await abre({ favs: SIN9, sx: REG, cambios: CAMBIOS });
  await simulaB(x);
  await pestana(x.page, 'Playlists de Soundeo');
  await x.page.locator('select[aria-label="Playlist de Spotify para Sound Try"]').selectOption({ label: 'NS - House' });
  await simulaB(x);
  await prepara(x);
  pq = await planQ(x);
  es(/«NS - House» no se llama «Sound Try»/.test(pq.try.bloqueo) && await filaB(x, 'Sound Try').locator('input.marca:not([disabled])').count() === 0 && /No se puede marcar: «NS - House» no se llama «Sound Try»\./.test(await filaB(x, 'Sound Try').innerText()),
    'si en el mapa se pone otra playlist en el sitio de Sound Try, la app no escribe en ella ni le quita nada: ' + pq.try.bloqueo);
  // y fuera de una sincronización confirmada, ningún DELETE sale, tampoco hacia una playlist de Soundeo
  const idAll = pl(x, 'Sound All').id, idH = pl(x, 'NS - House').id;
  const nPet = x.mundo.spotifyNoGet.length;
  for (const it of [['DELETE', '/playlists/' + idAll + '/items', { cuerpo: { items: [{ uri: U('s1') }] }, leida: Date.now() }], ['DELETE', '/playlists/' + idH + '/items', { cuerpo: { items: [{ uri: U('glass') }] }, leida: Date.now() }], ['PUT', '/playlists/' + idAll + '/items', { cuerpo: { uris: [] } }],
    ['PUT', '/playlists/' + idH + '/items', { cuerpo: { uris: [U('s3'), U('glass')] }, leida: Date.now(), actual: [U('glass'), U('s3')] }]]) {
    es(/^Bloqueado: esta versión no envía esa escritura a Spotify/.test(await intentaQ(x.page, it)), 'bloqueado sin confirmación: ' + it[0] + ' ' + it[1].slice(0, 14));
  }
  es(x.mundo.spotifyNoGet.length === nPet, 'y nada de eso llega a Spotify');
  await x.ctx.close();

  // ---------- Spotify rechaza una petición de quitar: no se repite, se relee y se para ----------
  x = await hastaConfirma({ mundo: { quita: { estado: 403, mensaje: 'No puedes' } } }, async y => { await marcaQuitar(y, 'Sound All', 'Solo Me Gusta'); await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && /Spotify ha rechazado quitar: Spotify respondió 403: No puedes/.test(t) && /de las 1 que se pidió quitar siguen 1 \(5 antes, 5 ahora\)\. La petición no se ha repetido\./.test(t) && /«Sound Try»: no se ha tocado/.test(t) &&
    /Sincronización de Soundeo parada\. Spotify ha rechazado quitar de «Sound All»\./.test(await cuerpo(x.page)), 'un rechazo al quitar: una sola petición, se relee, se para y la siguiente playlist no se toca');
  M = await sxMem(x);
  es(M['9000009'].p.all === U('like1'), 'y el registro no da por quitado lo que sigue ahí');
  await x.ctx.close();
  // ---------- Spotify dice que sí pero solo quita una parte: se ve al releer y se para ----------
  x = await hastaConfirma({ favs: SIN9.filter(f => f.id !== 9000002), mundo: { quita: { parcial: 1 } } }, async y => { await marcaQuitar(y, 'Sound All', 'Solo Me Gusta'); await marcaQuitar(y, 'Sound All', 'Favorita Por Probar'); });
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && /Spotify respondió 200 al quitar, pero al releer no cuadra: de las 2 que se pidió quitar siguen 1/.test(t) && /Sincronización de Soundeo parada\. Lo releído de «Sound All» no cuadra con lo que se pidió quitar\./.test(await cuerpo(x.page)),
    'si Spotify acepta y no quita todo, se ve al releer y no se insiste');
  M = await sxMem(x);
  es(M['9000002'].p.all === undefined && M['9000009'].p.all === U('like1'), 'el registro apunta solo lo que de verdad salió: ' + JSON.stringify([M['9000002'].p, M['9000009'].p]));
  await x.ctx.close();
  // ---------- No se sabe si llegó (se corta la conexión) y sí llegó ----------
  x = await hastaConfirma({ mundo: { quita: { red: true, llega: true } } }, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && /Spotify no confirmó la petición de quitar/.test(t) && /Al releer ya no están las 1 \(2 antes, 1 ahora\); la petición no se ha repetido\./.test(t) && JSON.stringify(uris(pl(x, 'Sound Try'))) === JSON.stringify([U('s2')]), 'si se corta la conexión al quitar, no se repite: se relee y se dice lo que hay');
  M = await sxMem(x);
  es(M['9000009'].p.try === undefined && M['9000009'].p.all === U('like1'), 'y como al releer ya no estaba, el registro la da por quitada de Sound Try (y solo de ahí)');
  await x.ctx.close();
  // ---------- Spotify corta (429) justo al quitar: no se repite ni se comprueba; el registro no cambia ----------
  x = await hastaConfirma({ mundo: { quita: { estado: 429 } } }, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  await confirma(x);
  t = await resultado(x);
  M = await sxMem(x);
  es(x.mundo.escrituras.length === 1 && /Spotify cortó las peticiones al quitar 1 canción\. No se puede comprobar ahora y la petición no se repite/.test(t) && /Spotify ha cortado las peticiones al quitar de «Sound Try»/.test(await cuerpo(x.page)) && M['9000009'].p.try === U('like1'),
    'un corte de Spotify (429) al quitar: una sola petición, sin repetir, y el registro no da nada por quitado');
  await x.ctx.close();
  // ---------- Spotify responde 500 al quitar ----------
  x = await hastaConfirma({ mundo: { quita: { estado: 500, mensaje: 'Server error' } } }, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  await confirma(x);
  es(x.mundo.escrituras.length === 1 && /se pidió quitar una vez, y no se sabe si llegó: [^\n]*500[^\n]*Al releer, de las 1 que se pidió quitar siguen 1 \(2 antes, 2 ahora\)\. La petición no se ha repetido\./.test(await resultado(x)) && uris(pl(x, 'Sound Try')).indexOf(U('like1')) >= 0,
    'un error 500 al quitar (no se sabe si llegó): una sola petición, se relee y se para: ' + (await resultado(x)).slice(0, 300));
  await x.ctx.close();
  // ---------- Spotify quita, pero tarda en enseñarlo: se lee una vez más, sin repetir la petición ----------
  x = await hastaConfirma({ mundo: { quita: { oculta: 1 } } }, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  await confirma(x);
  es(x.mundo.escrituras.length === 1 && /«Sound Try»: añadidas 0 y quitadas 1 de 1 \(2 antes, 1 ahora\)\. Comprobado releyendo la playlist\./.test(await resultado(x)), 'si Spotify tarda en enseñar la quita, la app lee una vez más y no repite la petición');
  await x.ctx.close();
  x = await hastaConfirma({ mundo: { quita: { oculta: 2 } } }, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  await confirma(x);
  M = await sxMem(x);
  es(x.mundo.escrituras.length === 1 && /Spotify respondió 200 al quitar, pero al releer no cuadra: de las 1 que se pidió quitar siguen 1/.test(await resultado(x)) && M['9000009'].p.try === U('like1'), 'y si tras esa segunda lectura sigue viéndose, se para sin repetir y sin darla por quitada');
  await x.ctx.close();
  // ---------- La playlist cambió entre simular y confirmar: no se toca ----------
  x = await hastaConfirma({}, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  cambiaA(pl(x, 'Sound Try'), [c.s2, c.like1, c.glass]);
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && /«Sound Try»: no se ha tocado\. Al releerla justo antes de escribir no era la misma que vio la simulación/.test(await resultado(x)), 'si la playlist ha cambiado desde la simulación, no se le quita nada');
  await x.ctx.close();
  // ---------- Otro dispositivo apuntó algo en el registro entre preparar y confirmar: se para antes de escribir ----------
  x = await hastaConfirma({}, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  const jm = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto);
  jm.sx['9000009'] = { t: Date.now() + 5000, n: 'x', p: { all: U('like1') } }; // en otro dispositivo ya se quitó de Try
  x.mundo.pon('/memoria/memoria.json', JSON.stringify(jm));
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && /Lo que se haría en «Sound Try» ha cambiado desde que se preparó la sincronización: prepárala otra vez\. No se ha enviado nada a Spotify\./.test(await cuerpo(x.page)), 'si el registro cambia en otro dispositivo, lo confirmado ya no vale y no sale nada');
  await x.ctx.close();
  // ---------- En otro dispositivo se apuntó que un favorito ya estuvo en Sound Down: el destino de la simulación ya no vale ----------
  x = await hastaConfirma({}, async y => { await marcaAnadir(y, 'Sound All'); });
  const jm2 = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto);
  jm2.sx['9000004'] = { t: Date.now() + 5000, n: 'x', p: {}, d: 1 };
  x.mundo.pon('/memoria/memoria.json', JSON.stringify(jm2));
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && /El registro de Soundeo ha cambiado desde la simulación \(quizá en otro dispositivo\): simula otra vez\. No se ha enviado nada a Spotify\./.test(await cuerpo(x.page)), 'si en otro dispositivo consta que un favorito ya estuvo en Sound Down, no se añade a Sound Try con la simulación vieja');
  await x.ctx.close();
  // ---------- Llega a Dropbox una lista de Soundeo más nueva entre preparar y confirmar ----------
  x = await hastaConfirma({}, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); });
  ponLista(x, D.sxFav, D.sxDow); // leída en el iPhone mientras tanto: ahí «Solo Me Gusta» vuelve a ser favorita
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && /En Dropbox hay una lista de Soundeo más nueva que la de la simulación: simula otra vez\. No se ha enviado nada a Spotify\./.test(await cuerpo(x.page)) && uris(pl(x, 'Sound Try')).indexOf(U('like1')) >= 0,
    'si entre preparar y confirmar llega una lista de Soundeo más nueva, no se quita nada con la vieja');
  await x.ctx.close();
  // ---------- La lista cumple 24 horas entre preparar y confirmar ----------
  x = await hastaConfirma({ mas: { t: Date.now() - 24 * 3600000 + 40000 } }, async y => { await marcaQuitar(y, 'Sound Try', 'Solo Me Gusta'); }); // le faltan 40 s para cumplirlas
  await x.page.waitForFunction(() => Date.now() - window.SS.estado.sx.lista.t > 24 * 3600000 + 500, null, { timeout: 60000, polling: 500 });
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && /Lo que se haría en «Sound Try» ha cambiado desde que se preparó la sincronización: prepárala otra vez\. No se ha enviado nada a Spotify\./.test(await cuerpo(x.page)), 'si la lista cumple las 24 horas entre preparar y confirmar, ya no se quita nada');
  await x.ctx.close();

  // ---------- «Sound Try» se borra y se crea otra: lo apuntado en la antigua no dice nada de la nueva ----------
  const VIEJA = 'v'.repeat(22);
  x = await abre({ favs: SIN9, cambios: { 'Sound Try': { pistas: pis([c.like1]) } }, // en la nueva él ha puesto a mano «Solo Me Gusta»
    sx: { 9000002: { t: 1, n: 'x', p: { try: U('s2') }, q: { try: VIEJA }, o: { try: 1 } }, 9000009: { t: 1, n: 'Iris Mar - Solo Me Gusta (Original Mix)', p: { try: U('like1') }, q: { try: VIEJA }, o: { try: 1 } } } });
  await simulaB(x);
  await prepara(x);
  pq = await planQ(x);
  es(pq.try.q === '' && pq.try.add === 2 && await x.page.locator('#sx-mano').count() === 0, 'con una «Sound Try» nueva, lo apuntado en la antigua no cuenta: nada sale como quitado a mano, se vuelve a añadir lo que toca y lo que él puso a mano no se propone quitar: ' + JSON.stringify(pq.try));
  await x.ctx.close();

  // ---------- De cada canción que se quitaría se dice si la añadió la app o ya estaba ----------
  x = await hastaConfirma({ sx: { 9000009: { t: 1, n: 'Iris Mar - Solo Me Gusta (Original Mix)', p: { all: U('like1'), try: U('like1') }, sinO: true } } });
  t = await x.page.locator('#sincb-conf').innerText();
  es((t.match(/Esta no la añadió la app: ya estaba en la playlist y la app la dio por la pareja de ese favorito\./g) || []).length === 2, 'si la canción ya estaba en la playlist y la app solo la emparejó, la pantalla lo dice antes de quitarla');
  await x.ctx.close();

  // ---------- Una pestaña con una versión antigua guarda la memoria sin el registro: este navegador lo recupera ----------
  x = await abre({ favs: SIN9, sx: REG, cambios: CAMBIOS });
  await simulaB(x);
  const jv = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto);
  es(Object.keys(jv.sx).length === 2, 'el registro está en la memoria de Dropbox');
  delete jv.sx; // así la deja la v0.4.0, que no conoce esa sección
  x.mundo.pon('/memoria/memoria.json', JSON.stringify(jv));
  await x.page.reload();
  await x.page.waitForFunction(() => !!(window.SS && window.SS.estado && window.SS.estado.db && window.SS.estado.sp), null, { timeout: 15000 });
  await pestana(x.page, 'Soundeo a Spotify');
  await hayLista(x);
  await simulaB(x);
  M = await sxMem(x);
  es(Object.keys(M).length === 2 && M['9000009'].p.try === U('like1') && /2 apuntes recuperados de este navegador: faltaban en Dropbox/.test(await x.page.evaluate(() => window.SS.diagnostico())), 'si el registro desaparece de Dropbox, se recupera de la copia de este navegador');
  await x.page.waitForTimeout(2500);
  es(Object.keys(JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto).sx || {}).length === 2, 'y vuelve a quedar guardado en Dropbox');
  await prepara(x);
  pq = await planQ(x);
  es(pq.try.q === 'sin-estrella' && pq.all.q === 'sin-estrella', 'con el registro recuperado, la app sigue sabiendo qué puso');
  await x.ctx.close();

  // ---------- Una canción guardada con la clave de antes («´» partía la palabra) conserva su «No es» ----------
  const viejaK = 'nora vex|don t stop extended mix', nuevaK = 'nora vex|dont stop extended mix';
  x = await abre({ favs: D.sxFav.concat([{ id: 9000099, texto: 'Nora Vex - Don´t Stop (Extended Mix)', dur: 300, estado: 0 }]), sx: {}, mem: { decisiones: { [viejaK]: { si: null, m: null, no: [U('glass')], t: 5 } } } });
  await simulaB(x);
  const decs = await x.page.evaluate(() => JSON.parse(JSON.stringify(window.SS.estado.mem.decisiones)));
  es(JSON.stringify(decs[nuevaK]) === JSON.stringify(decs[viejaK]) && decs[nuevaK].no[0] === U('glass'), 'lo respondido para una canción con «´» en el nombre sigue valiendo con la clave nueva: ' + JSON.stringify(decs[nuevaK]));
  await x.ctx.close();
  await ordenB();
}

async function casosSinc() {
  console.log('Sincronización');
  let x, t, P, w, nPet, dg, ev0, ev, sp, antes, regs, ja, jr, cw, raros, t0, antesItems, preguntas, y, fuera, dato, jm;
  // COLA=1 pasa solo el último bloque (lo añadido tras la revisión independiente), para iterar deprisa.
  const COLA = !!process.env.COLA;
  // ================= fase 2, etapa 1: la sincronización «solo añadir» =================
  const conectaTodo = async y => {
    await conecta(y.page, 'Dropbox'); await conecta(y.page, 'Spotify');
    await y.page.waitForFunction(() => /como Prueba/.test(document.body.innerText), null, { timeout: 15000 });
    await eligeXml(y.page);
  };
  const libre = y => y.page.waitForFunction(() => !window.SS.estado.tarea, null, { timeout: 90000 });
  const prepara = async y => { await boton(y.page, 'Seguir a confirmar').click(); await y.page.waitForSelector('#sinc-conf'); };
  const fila = (y, nombre) => y.page.locator('#sinc-conf li.fila').filter({ has: y.page.locator('label.fila-titulo', { hasText: new RegExp('→ ' + nombre.replace(/[/]/g, '\\/') + '$') }) });
  const marca = async (y, nombre) => { await fila(y, nombre).locator('input.marca').click(); };
  const confirma = async y => { await y.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).click(); await libre(y); };
  const aSpot = y => y.mundo.peticiones.filter(p => p.host === 'api.spotify.com' && p.metodo !== 'OPTIONS');
  const pl = (lista, nombre) => lista.find(p => p.name === nombre);
  const uris = p => p.pistas.map(e => e.t.uri);
  const rutaDe = p => '/v1/playlists/' + p.id + '/items';
  const archivos = (y, re) => Array.from(y.mundo.archivos.values()).filter(a => re.test(a.ruta));
  const resultado = y => y.page.locator('#sinc-res').innerText();
  const lsCorteDe = y => y.page.evaluate(() => JSON.parse(localStorage.getItem('ss.corte')));
  const ANTES = /^\/copias\/antes-de-sincronizar-\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d-[A-Za-z0-9_-]+\.json$/, REGISTRO = /^\/registro\/sincronizacion-\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d-[A-Za-z0-9_-]+\.json$/, COMPLETA = /^\/copias\/spotify-completa-/;

  if (!COLA) {
  // ---------- Conexión antigua, de solo lectura: se puede simular; sincronizar, no ----------
  P = D.copiaBiblio([D.playlist('OG - Larga', [])], { 'NS - Techno': { public: true } });
  const ini = {};
  P.forEach(p => { ini[p.name] = uris(p); });
  const techno = pl(P, 'NS - Techno'), casa = pl(P, 'NS - House'), larga = pl(P, 'OG - Larga');
  const llamada = ['POST', '/playlists/' + techno.id + '/items', { cuerpo: { uris: D.aAnadir('ns', 'Techno') } }];
  x = await nuevo({ playlists: P, xml: D.xmlLargo(), scopeSpotify: LECTURA });
  await conectaTodo(x);
  t = await cuerpo(x.page);
  es(x.mundo.autoriza.sp.scope === PEDIDOS && t.indexOf('Permisos concedidos: ' + LECTURA + '.') >= 0 && /Solo lectura/.test(await x.page.locator('.candado').innerText()), 'con una conexión de solo lectura el indicador sigue diciendo «Solo lectura»');
  es(/solo con permisos de lectura: todo funciona como antes/.test(t) && /Para sincronizar hay que volver a conectarlo/.test(t) && await boton(x.page, 'Volver a conectar Spotify').count() === 1, 'y Cuentas explica que para sincronizar hay que volver a conectar');
  await simula(x.page);
  t = await cuerpo(x.page);
  es(/aquí se puede comprobar, pero no sincronizar/.test(t) && await boton(x.page, 'Seguir a confirmar').count() === 0 && (await numeros(x.page)).add > 100, 'sin el permiso de escritura se simula como siempre, pero la sincronización no se puede ni preparar');
  es(/^Bloqueado/.test(await intenta(x.page, llamada)) && x.mundo.escrituras.length === 0, 'y la puerta corta la escritura aunque se le pida por otro camino');
  const directo = await x.page.evaluate(async id => { try { const r = await fetch('https://api.spotify.com/v1/playlists/' + id + '/items', { method: 'POST', headers: { Authorization: 'Bearer ' + window.SS.estado.sp.a, 'Content-Type': 'application/json' }, body: JSON.stringify({ uris: ['spotify:track:x'] }) }); return r.status; } catch (e) { return 'error'; } }, casa.id);
  es(directo === 403 && casa.pistas.length === 2, 'aunque alguien se saltase la puerta, sin ese permiso Spotify responde 403 y no cambia nada');
  x.mundo.escrituras.length = 0; x.mundo.spotifyNoGet.length = 0; // ese POST era de la propia prueba

  // ---------- Se vuelve a conectar y Spotify concede la escritura: sigue sin salir nada hasta confirmar ----------
  x.mundo.opc.scopeSpotify = null;
  await pestana(x.page, 'Cuentas');
  await boton(x.page, 'Volver a conectar Spotify').click();
  await x.page.waitForFunction(() => document.body.innerText.indexOf('Spotify conectado.') >= 0 || !!document.querySelector('.aviso.error'), null, { timeout: 15000 });
  await x.page.waitForFunction(() => /como Prueba/.test(document.body.innerText) && !!window.SS.estado.xml, null, { timeout: 15000 });
  t = await cuerpo(x.page);
  es(t.indexOf('Permisos concedidos: ' + PEDIDOS + '.') >= 0 && /Escritura limitada/.test(await x.page.locator('.candado').innerText()) && !/solo con permisos de lectura/.test(t), 'tras volver a conectar, Spotify concede la escritura y el indicador pasa a «Escritura limitada»');
  await pestana(x.page, 'rekordbox a Spotify');
  es(await x.page.locator('#sinc-conf').count() === 0 && await boton(x.page, 'Seguir a confirmar').count() === 0 && await boton(x.page, 'Comprobar cambios').isEnabled(), 'sin simulación no se puede preparar la sincronización: primero se comprueba');
  await simula(x.page);
  es(/^Bloqueado.*falta la confirmación del usuario/.test(await intenta(x.page, llamada)) && x.mundo.escrituras.length === 0, 'con el permiso concedido y la simulación hecha, la escritura sin confirmar no sale');
  const gPrep = aSpot(x).length, dPrep = x.mundo.eventos.length;
  await prepara(x);
  es(aSpot(x).length === gPrep && x.mundo.eventos.length === dPrep, 'preparar la sincronización no pide nada a Spotify ni guarda nada en Dropbox');
  t = await x.page.locator('#sinc-conf').innerText();
  es(await x.page.locator('#sinc-conf li.fila').count() === 7 && await x.page.locator('#sinc-conf input.marca:checked').count() === 0, 'la pantalla enseña las 7 playlists de rekordbox del mapa y ninguna viene marcada');
  es(/Ninguna playlist marcada: no se envía nada\./.test(t) && await x.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).isDisabled(), 'sin ninguna marcada, «Confirmar» está apagado');
  es(/XML de rekordbox: último cambio el 23\/11\/2026 14:05\. Simulación del \d\d\/\d\d\/\d{4} \d\d:\d\d\. Spotify leído el /.test(t), 'dice de cuándo son el XML, la simulación y la lectura de Spotify');
  t = await fila(x, 'NS - House').innerText();
  es(/En Spotify es privada y tiene 2 canciones\. Se añadirían 8 \(\d+ con aviso\)\./.test(t), 'de cada playlist dice si es privada, cuántas tiene y cuántas se añadirían: ' + t.replace(/\n/g, ' ').slice(0, 130));
  es(/En Spotify es pública y tiene 0 canciones\. Se añadirían 5/.test(await fila(x, 'NS - Techno').innerText()) && /Se añadirían 130\./.test(await fila(x, 'OG - Larga').innerText()), 'y si es pública; en «OG - Larga» son 130');
  t = await fila(x, 'sin pareja').innerText();
  es(/New School \/ Chill → sin pareja/.test(t) && /No se puede marcar: no tiene pareja en Spotify\./.test(t) && await fila(x, 'sin pareja').locator('input.marca').isDisabled(), 'una playlist sin pareja no se puede marcar');
  await fila(x, 'NS - House').getByRole('button', { name: 'Ver las 8', exact: true }).click();
  t = await fila(x, 'NS - House').innerText();
  es(/Nora Vex — Paper Lanterns \(Extended Mix\) → Nora Vex — Paper Lanterns/.test(t) && !/Glass Harbor/.test(t) && !/Midnigth Train/.test(t), 'la lista de una playlist enseña solo las que la simulación da como «se añadirían» (ni las que ya están ni las dudosas)');
  await marca(x, 'NS - Techno');
  t = await x.page.locator('#sinc-total').innerText();
  es(/Marcadas: 1 playlist, 5 canciones\. Gasta 1 escritura y unas 2 lecturas de Spotify\./.test(t) && await boton(x.page, 'Confirmar: añadir 5 canciones a 1 playlist').count() === 1, 'al marcar una, dice cuánto es y cuánto gasta: ' + t);
  // con la confirmación en pantalla y la playlist marcada, la misma llamada pedida por otro camino sigue cortada, y cualquier variante también
  const uriOk = D.aAnadir('ns', 'Techno')[0], idOtra = pl(P, 'VARIOS - Otra').id;
  const variantes = [
    llamada,
    ['POST', '/playlists/' + techno.id + '/items', { cuerpo: { uris: [uriOk] } }],
    ['POST', '/playlists/' + casa.id + '/items', { cuerpo: { uris: D.aAnadir('ns', 'House') } }],
    ['POST', '/playlists/' + idOtra + '/items', { cuerpo: { uris: [uriOk] } }],
    ['POST', '/playlists/' + techno.id + '/items?position=0', { cuerpo: { uris: [uriOk] } }],
    ['POST', '/playlists/' + techno.id + '/items', { cuerpo: { uris: [uriOk], position: 0 } }],
    ['PUT', '/playlists/' + techno.id + '/items', { cuerpo: { uris: [uriOk] } }],
    ['DELETE', '/playlists/' + techno.id + '/items', { cuerpo: { items: [{ uri: uriOk }] } }],
    ['POST', '/me/playlists', { cuerpo: { name: 'NS - Nueva' } }],
    ['PUT', '/me/tracks', { cuerpo: { ids: [D.cat.like1.id] } }],
    ['PUT', '/me/library', { cuerpo: { uris: [uriOk] } }],
  ];
  const coladas = [];
  for (const it of variantes) if (!/^Bloqueado/.test(await intenta(x.page, it))) coladas.push(it[0] + ' ' + it[1]);
  es(coladas.length === 0 && x.mundo.escrituras.length === 0, 'ni la llamada exacta ni sus variantes salen sin pasar por «Confirmar» (' + (coladas.join(', ') || 'ninguna colada') + ')');
  await boton(x.page, 'Cancelar').click();
  es(await x.page.locator('#sinc-conf').count() === 0 && x.mundo.escrituras.length === 0, '«Cancelar» cierra la confirmación sin enviar nada');

  // ---------- Una sola playlist, confirmada: copia, relectura, una escritura y comprobación ----------
  await prepara(x);
  es(await x.page.locator('#sinc-conf input.marca:checked').count() === 0, 'al preparar otra vez, vuelve a no haber ninguna marcada');
  await marca(x, 'NS - Techno');
  nPet = aSpot(x).length;
  ev0 = x.mundo.eventos.length;
  await confirma(x);
  ev = x.mundo.eventos.slice(ev0), sp = ev.filter(e => /^sp /.test(e));
  es(sp.join(' | ') === 'sp GET ' + rutaDe(techno) + ' | sp POST ' + rutaDe(techno) + ' | sp GET ' + rutaDe(techno), 'al confirmar: relee la playlist de Spotify, envía una escritura y vuelve a leerla (' + sp.join(' | ').split(techno.id).join('<techno>') + ')');
  const iCopia = ev.findIndex(e => /^db sube \/copias\/antes-de-sincronizar-/.test(e)), iPost = ev.findIndex(e => /^sp POST/.test(e)), iPrimera = ev.findIndex(e => /^sp /.test(e));
  es(iCopia >= 0 && iCopia < iPrimera && iCopia < iPost, 'la copia se guarda en Dropbox antes de la primera petición a Spotify y antes de escribir');
  es(archivos(x, COMPLETA).length === 1 && ev.findIndex(e => /^db sube \/copias\/spotify-completa-/.test(e)) > iCopia && ev.findIndex(e => /^db sube \/copias\/spotify-completa-/.test(e)) < iPrimera, 'como no había ninguna copia completa, también se guarda una, antes de pedir nada a Spotify');
  w = x.mundo.escrituras;
  es(w.length === 1 && w[0].metodo === 'POST' && w[0].ruta === rutaDe(techno) && w[0].q === '' && w[0].cuerpo === JSON.stringify({ uris: D.aAnadir('ns', 'Techno') }) && /^application\/json/.test(w[0].tipo),
    'lo único que sale que no es GET: un POST a «NS - Techno» con sus 5 canciones, en el orden de rekordbox, y nada más');
  es(JSON.stringify(uris(techno)) === JSON.stringify(D.aAnadir('ns', 'Techno')) && P.every(p => p === techno || JSON.stringify(uris(p)) === JSON.stringify(ini[p.name])), 'en Spotify «NS - Techno» pasa a tener esas 5 y ninguna otra playlist cambia');
  t = await resultado(x);
  es(/Última sincronización \([^)]+\): completa: añadidas 5 canciones en 1 playlist, comprobadas releyendo cada playlist\./.test(t) && /«NS - Techno»: añadidas 5 \(0 antes, 5 ahora\)\. Comprobado releyendo la playlist\./.test(t), 'el resultado dice lo añadido y que se ha comprobado releyendo: ' + t.replace(/\n/g, ' ').slice(0, 170));
  antes = archivos(x, ANTES), regs = archivos(x, REGISTRO);
  ja = antes.length === 1 ? JSON.parse(antes[0].texto) : null, jr = regs.length === 1 ? JSON.parse(regs[0].texto) : null;
  es(!!ja && ja.playlists.length === 1 && ja.playlists[0].nombre === 'NS - Techno' && ja.playlists[0].canciones.length === 0 && ja.playlists[0].se_van_a_anadir.map(c => c.uri).join() === D.aAnadir('ns', 'Techno').join(), 'la copia previa lleva la playlist tal como estaba y lo que se iba a añadir');
  es(!!jr && jr.final === 'completa' && jr.copia_previa === antes[0].ruta.split('/').pop() && jr.playlists[0].anadidas.map(c => c.uri).join() === D.aAnadir('ns', 'Techno').join() && jr.playlists[0].enviadas_sin_comprobar.length === 0 && /Kilo X Lima — Night Bus/.test(jr.playlists[0].anadidas[0].rekordbox),
    'y queda un registro en Dropbox con lo añadido, canción a canción');
  es(t.indexOf(antes[0].ruta.split('/').pop()) >= 0 && t.indexOf(regs[0].ruta.split('/').pop()) >= 0, 'el resultado nombra la copia y el registro');
  await pestana(x.page, 'Diagnóstico');
  dg = await x.page.locator('#diag').inputValue();
  es(/escrituras enviadas: 1;/.test(dg) && /Sincronización: [^\n]* \(v0\.8\.0\): completa: añadidas 5 canciones en 1 playlist[^\n]*\n  copia previa: antes-de-sincronizar-[^\n]*; registro: sincronizacion-[^\n]*\n  NS - Techno \(pública\): ok; pedidas 5; antes 0; después 5; añadidas 5\n    lote 1: 5; enviado: sí, una vez; respuesta: 201; sello nuevo: sí; relecturas: 1; cuadra: sí; se ven: 5 de 5\n/.test(dg), 'y el diagnóstico lleva la sincronización entera');
  es((await x.page.evaluate(() => JSON.parse(localStorage.getItem('ss.uso')).n)) === x.mundo.spGets + 1, 'la escritura cuenta en las peticiones del día');
  await x.page.locator('.candado').click();
  t = await x.page.locator('.candado-panel').innerText();
  es(/y 1 escritura\./.test(t) && /solo deja salir tres cosas/.test(t) && /añadir canciones al final de tus playlists «NS - …» y «OG - …» del mapa/.test(t) && /user-library-modify/.test(t), 'el panel del indicador cuenta la escritura y dice qué es lo único que puede escribir');
  await x.page.locator('.candado').click();
  await pestana(x.page, 'rekordbox a Spotify');
  es(await x.page.locator('#sinc-conf').count() === 0 && await boton(x.page, 'Seguir a confirmar').count() === 0 && await boton(x.page, 'Comprobar cambios').isEnabled(), 'tras sincronizar hay que simular otra vez para preparar otra');
  es(/^Bloqueado/.test(await intenta(x.page, llamada)) && x.mundo.escrituras.length === 1, 'y la misma escritura ya no sale por ningún camino');

  // ---------- El resto, de una vez: seis lotes, y «OG - Larga» en dos (100 + 30) ----------
  const gSim = aSpot(x).length;
  await simula(x.page, 'Comprobar cambios');
  es(aSpot(x).length - gSim <= 2 && !/fecha desconocida/.test(await cuerpo(x.page)), 'la simulación siguiente vuelve a comprobar Spotify con 2 peticiones (lo escrito ya está guardado) y no dice «fecha desconocida»');
  await prepara(x);
  t = await fila(x, 'NS - Techno').innerText();
  es(/Nada que añadir: no se puede marcar\./.test(t) && await fila(x, 'NS - Techno').locator('input.marca').isDisabled(), 'lo que se acaba de añadir ya consta como que está: en «NS - Techno» no queda nada que añadir');
  await boton(x.page, 'Marcar todas').click();
  t = await x.page.locator('#sinc-total').innerText();
  es(/Marcadas: 5 playlists, 142 canciones\. Gasta 6 escrituras y unas \d+ lecturas de Spotify\./.test(t), '«Marcar todas» marca las cinco en las que hay algo que añadir: ' + t);
  ev0 = x.mundo.eventos.length;
  await confirma(x);
  ev = x.mundo.eventos.slice(ev0);
  w = x.mundo.escrituras.slice(1);
  const esperadas = [['NS - House', D.aAnadir('ns', 'House')], ['NS - Raw / UK Garage', D.aAnadir('ns', 'Raw/UK Garage')], ['OG - All', D.aAnadir('og', 'ALL')], ['OG - Classics', D.aAnadir('og', 'Classics')],
    ['OG - Larga', D.largas.slice(0, 100).map(c => c.uri)], ['OG - Larga', D.largas.slice(100).map(c => c.uri)]];
  es(w.length === 6 && w.every((e, i) => e.metodo === 'POST' && e.ruta === rutaDe(pl(P, esperadas[i][0])) && e.cuerpo === JSON.stringify({ uris: esperadas[i][1] })),
    'salen seis escrituras, una por lote y en orden, cada una con exactamente sus canciones; «OG - Larga» va en dos lotes de 100 y 30 (' + w.map(e => JSON.parse(e.cuerpo).uris.length).join(', ') + ')');
  // tras cada POST, lo siguiente que se pide a Spotify es la lectura de esa misma playlist; y antes de cada playlist, su lectura
  const sp2 = ev.filter(e => /^sp /.test(e));
  es(sp2.every((e, i) => !/^sp POST/.test(e) || (sp2[i - 1] === e.replace('POST', 'GET') && sp2[i + 1] === e.replace('POST', 'GET'))), 'cada escritura va entre dos lecturas de su playlist: la de justo antes y la de comprobación');
  es(ev.filter(e => /^db sube \/copias\/spotify-completa-/.test(e)).length === 0 && archivos(x, ANTES).length === 2 && archivos(x, REGISTRO).length === 2 && ev.findIndex(e => /^db sube \/copias\/antes-/.test(e)) < ev.findIndex(e => /^sp /.test(e)),
    'esta vez no se repite la copia completa: se guarda la de las playlists que se van a tocar, antes de pedir nada a Spotify');
  es(esperadas.slice(0, 4).every(([n, u]) => JSON.stringify(uris(pl(P, n))) === JSON.stringify(ini[n].concat(u))) && JSON.stringify(uris(larga)) === JSON.stringify(D.largas.map(c => c.uri)),
    'cada playlist queda como estaba más lo suyo, al final y en orden');
  es(P.every(p => new Set(uris(p)).size === uris(p).length) && ['Sound All', 'Sound Down', 'Sound Try', 'VARIOS - Larga', 'VARIOS - Otra', 'Lista ajena'].every(n => JSON.stringify(uris(pl(P, n))) === JSON.stringify(ini[n])),
    'ninguna canción queda repetida en una playlist, y las playlists de fuera del mapa no cambian');
  const enDos = u => P.filter(p => /^(NS|OG) - /.test(p.name) && uris(p).indexOf(u) >= 0).map(p => p.name).join(' + ');
  es(enDos(D.cat.velvetRmx.uri) === 'NS - Techno + NS - Raw / UK Garage' && enDos(D.cat.signal.uri) === 'OG - All + OG - Classics' && enDos(D.cat.cobaltExt.uri) === 'NS - House + OG - All', 'una canción que en rekordbox está en dos playlists va a las dos, una vez a cada una');
  t = await resultado(x);
  es(/completa: añadidas 142 canciones en 5 playlists/.test(t) && /«OG - Larga»: añadidas 130 \(0 antes, 130 ahora\)/.test(t), 'el resultado: ' + t.replace(/\n/g, ' ').slice(0, 120));
  jr = JSON.parse(archivos(x, REGISTRO).sort((a, b) => (a.ruta > b.ruta ? 1 : -1))[1].texto);
  es(jr.playlists.length === 5 && jr.playlists[4].lotes.length === 2 && jr.playlists[4].anadidas.length === 130 && jr.playlists.every(p => p.estado === 'ok'), 'y el registro lleva las cinco playlists, con los dos lotes de la larga');
  await simula(x.page, 'Comprobar cambios');
  const fin = await numeros(x.page);
  es(fin.add === 0, 'una simulación después ya no encuentra nada que añadir (se añadirían: ' + fin.add + ')');
  es(/no hay nada|Nada que añadir/.test(await (async () => { await prepara(x); return x.page.locator('#sinc-conf').innerText(); })()) && await x.page.locator('#sinc-conf input.marca:enabled').count() === 0, 'y la pantalla de sincronización no deja marcar ninguna');
  es(x.mundo.spotifyNoGet.every(e => /^POST \/v1\/playlists\/[^/]+\/items$/.test(e)) && x.mundo.escrituras.length === 7, 'en todo el caso, a Spotify solo han salido esas siete escrituras');
  raros = x.consola.filter(m => !/^Bloqueado|Error: Bloqueado/.test(m));
  es(raros.length === 0, 'la sincronización, sin errores en la consola: ' + raros.slice(0, 3).join(' | '));
  await x.ctx.close();

  // ---------- El mapa apunta a una playlist con otro nombre: la pantalla lo dice y no deja marcarla ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P });
  await conectaTodo(x);
  await simula(x.page);
  await pestana(x.page, 'Mapa de playlists');
  await x.page.locator('select[aria-label="Playlist de Spotify para Raw/UK Garage"]').selectOption({ label: 'VARIOS - Otra' });
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  t = await fila(x, 'VARIOS - Otra').innerText();
  es(/New School \/ Raw\/UK Garage → VARIOS - Otra/.test(t) && /No se puede marcar: el nombre de «VARIOS - Otra» no empieza por «NS - » ni por «OG - »\./.test(t) && await fila(x, 'VARIOS - Otra').locator('input.marca').isDisabled(),
    'si el mapa apunta a una playlist que no se llama «NS - …» ni «OG - …», la pantalla lo dice y no deja marcarla');
  await boton(x.page, 'Marcar todas').click();
  es(!(await x.page.evaluate(() => window.SS.estado.plan.marcadas['NS/Raw/UK Garage'])) && /Marcadas: 4 playlists/.test(await x.page.locator('#sinc-total').innerText()), '«Marcar todas» tampoco la marca');
  // aunque la pantalla la diese por marcada (un fallo del código), no sale nada: se vuelve a comprobar al confirmar
  await x.page.evaluate(() => { const p = window.SS.estado.plan, f = p.filas.find(q => q.clave === 'NS/Raw/UK Garage'); p.marcadas = {}; p.marcadas[f.clave] = true; f.bloqueo = ''; f.uris = [window.SS.estado.plan.filas[1].uris[0]]; f.antes = []; window.SS.pinta(); });
  nPet = aSpot(x).length;
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && aSpot(x).length === nPet && archivos(x, ANTES).length === 0 && JSON.stringify(uris(pl(P, 'VARIOS - Otra'))) === JSON.stringify([D.cat.lady.uri, D.cat.openWater.uri]) &&
    await x.page.locator('.aviso.error', { hasText: 'No se ha enviado nada a Spotify' }).count() >= 1, 'y si aun así llegase marcada a «Confirmar», no se envía nada: ni copia, ni lecturas, ni escritura');
  es(/^Bloqueado/.test(await intenta(x.page, ['POST', '/playlists/' + pl(P, 'VARIOS - Otra').id + '/items', { cuerpo: { uris: [D.cat.glass.uri] } }])) && x.mundo.escrituras.length === 0, 'y la puerta corta cualquier escritura en ella');
  await x.ctx.close();

  // ---------- Entre simular y confirmar una playlist cambia: se relee justo antes y esa no se toca ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P });
  await conectaTodo(x);
  await simula(x.page);
  await prepara(x);
  await marca(x, 'NS - House');
  await marca(x, 'NS - Techno');
  const casa2 = pl(P, 'NS - House'), techno2 = pl(P, 'NS - Techno');
  casa2.pistas.push({ added_at: '2026-11-24T10:00:00Z', t: D.cat.paper }); casa2.snapshot_id += 'm'; // alguien añade a mano una de las que se iban a añadir
  ev0 = x.mundo.eventos.length;
  await confirma(x);
  sp = x.mundo.eventos.slice(ev0).filter(e => /^sp /.test(e));
  es(sp.join(' | ') === ['sp GET ' + rutaDe(casa2), 'sp GET ' + rutaDe(techno2), 'sp POST ' + rutaDe(techno2), 'sp GET ' + rutaDe(techno2)].join(' | '), 'la playlist que ha cambiado se relee y no se escribe en ella; la otra sigue adelante');
  t = await resultado(x);
  es(casa2.pistas.length === 3 && x.mundo.escrituras.length === 1 && /terminada con 1 playlist sin tocar/.test(t) && /«NS - House»: no se ha tocado\. Al releerla justo antes de escribir no era la misma que vio la simulación \(ahora tiene 3 canciones\)\. Simula otra vez\./.test(t) && /«NS - Techno»: añadidas 5/.test(t),
    'y el resultado lo dice: ' + t.replace(/\n/g, ' ').slice(0, 150));
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  es(/tiene 3 canciones\. Se añadirían 7/.test(await fila(x, 'NS - House').innerText()), 'al simular otra vez, la que se añadió a mano ya cuenta como que está (quedan 7 por añadir)');
  await x.ctx.close();

  // ---------- Spotify rechaza o falla: una sola escritura, nunca se reintenta, se relee y se para ----------
  const fallos = [
    { n: 'un 403', esc: { estado: 403, mensaje: 'Forbidden' }, sec: 'GET POST GET', queda: 0, estado: 'rechazada', re: /«NS - Techno»: Spotify ha rechazado la escritura: Spotify respondió 403: Forbidden [^.]*\. Al releer, de las 5 enviadas se ven 0 \(0 antes, 0 ahora\)\. La escritura no se ha repetido\./ },
    { n: 'un 500 que no llegó a aplicarse', esc: { estado: 500, mensaje: 'Server error' }, sec: 'GET POST GET GET', queda: 0, estado: 'incierta', re: /«NS - Techno»: enviada una vez, y no se sabe si llegó: Spotify respondió 500: Server error [^.]*\. Al releer, de las 5 enviadas se ven 0 \(0 antes, 0 ahora\)\. La escritura no se ha repetido\./ },
    { n: 'un 500 que sí se aplicó', esc: { estado: 500, mensaje: 'Server error', llega: true }, sec: 'GET POST GET', queda: 5, estado: 'llego', re: /«NS - Techno»: Spotify no confirmó la escritura: Spotify respondió 500[^.]*\. Al releer están las 5 enviadas \(0 antes, 5 ahora\); la escritura no se ha repetido\./ },
    { n: 'un 401 (la sesión ha caducado en Spotify)', esc: { estado: 401, mensaje: 'The access token expired' }, sec: 'GET POST GET', queda: 0, estado: 'rechazada', re: /«NS - Techno»: Spotify ha rechazado la escritura: Spotify respondió 401: The access token expired [^.]*\. Al releer, de las 5 enviadas se ven 0 \(0 antes, 0 ahora\)\. La escritura no se ha repetido\./ },
    { n: 'la conexión se corta pero sí llegó', esc: { red: true, llega: true }, sec: 'GET POST GET', queda: 5, estado: 'llego', re: /«NS - Techno»: Spotify no confirmó la escritura: Se cortó la conexión con Spotify al enviar la escritura\. Al releer están las 5 enviadas \(0 antes, 5 ahora\); la escritura no se ha repetido\./ },
  ];
  for (const f of fallos) {
    P = D.copiaBiblio();
    x = await nuevo({ playlists: P, escritura: f.esc });
    await conectaTodo(x);
    await simula(x.page);
    await prepara(x);
    await marca(x, 'NS - Techno');
    await marca(x, 'OG - All');
    ev0 = x.mundo.eventos.length;
    await confirma(x);
    sp = x.mundo.eventos.slice(ev0).filter(e => /^sp /.test(e)).map(e => e.split(' ')[1]);
    es(x.mundo.escrituras.length === 1 && sp.join(' ') === f.sec && x.mundo.refrescos.sp === 0, 'si Spotify responde con ' + f.n + ': una sola escritura, sin reintentos, y después relee (' + sp.join(' ') + ')');
    t = await resultado(x);
    es(f.re.test(t) && /parada\. /.test(t) && /Ninguna escritura se ha repetido\./.test(t) && pl(P, 'NS - Techno').pistas.length === f.queda, 'y dice lo que ha pasado de verdad (' + f.n + '): ' + t.replace(/\n/g, ' ').replace(/^[^:]*:[^:]*: /, '').slice(0, 150));
    es(/«OG - All»: no se ha tocado: la sincronización se paró antes de llegar a ella\./.test(t) && pl(P, 'OG - All').pistas.length === 2 && x.mundo.itemsDe[pl(P, 'OG - All').id] === 1, 'la sincronización se para ahí: la siguiente playlist ni se relee ni se toca (' + f.n + ')');
    jr = archivos(x, REGISTRO).map(a => JSON.parse(a.texto))[0];
    es(!!jr && jr.playlists[0].estado === f.estado && jr.playlists[0].anadidas.length === f.queda && jr.playlists[0].enviadas_que_no_se_ven_al_releer.length === 5 - f.queda && jr.playlists[1].estado === 'pendiente' && /^parada|llegó|rechazado|No se sabe/.test(jr.final), 'y el registro apunta lo que se envió y lo que se ve al releer (' + f.n + ')');
    await x.ctx.close();
  }

  // ---------- Spotify corta (429) justo en una escritura: no se envía nada más, ni la comprobación ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P, escritura: { estado: 429, cuota: true } });
  await conectaTodo(x);
  await simula(x.page);
  await prepara(x);
  await marca(x, 'NS - Techno');
  await marca(x, 'OG - All');
  ev0 = x.mundo.eventos.length;
  await confirma(x);
  sp = x.mundo.eventos.slice(ev0).filter(e => /^sp /.test(e)).map(e => e.split(' ')[1]);
  es(x.mundo.escrituras.length === 1 && sp.join(' ') === 'GET POST' && pl(P, 'NS - Techno').pistas.length === 0, 'un 429 a la escritura: se para ahí y no se envía ni la lectura de comprobación (' + sp.join(' ') + ')');
  t = await resultado(x);
  es(/«NS - Techno»: Spotify cortó las peticiones al enviar 5 canciones\. No se puede comprobar ahora y la escritura no se repite: míralo en Spotify\./.test(t) && /«OG - All»: no se ha tocado/.test(t), 'y el resultado lo dice');
  cw = await lsCorteDe(x);
  es(cw && cw.escr === true && cw.cuota === true && cw.ruta === '/playlists/' + pl(P, 'NS - Techno').id + '/items' && !cw.fin, 'el corte queda apuntado como corte de una escritura');
  t = await x.page.locator('.corte-sp').first().innerText();
  es(/El rechazo fue a una escritura\./.test(t) && /La app no repite una escritura para probar/.test(t) && await boton(x.page, 'Probar ahora (gasta 1 petición)').count() === 0, 'y el aviso no ofrece «Probar ahora»: la app no escribe para probar');
  es(await x.page.locator('#sinc-conf').count() === 0 && await boton(x.page, 'Seguir a confirmar').count() === 0 && await x.page.locator('.corte-sp').count() > 0, 'mientras dura el corte no se puede preparar otra sincronización');
  jr = archivos(x, REGISTRO).map(a => JSON.parse(a.texto))[0];
  es(!!jr && jr.playlists[0].estado === 'corte' && jr.playlists[0].enviadas_sin_comprobar.length === 5 && jr.playlists[0].anadidas.length === 0, 'y el registro apunta esas 5 como enviadas y sin comprobar');
  await x.ctx.close();

  // ---------- Si la copia no se puede guardar, no se escribe ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P, subidaFalla: /antes-de-sincronizar/ });
  await conectaTodo(x);
  await simula(x.page);
  await prepara(x);
  await marca(x, 'NS - Techno');
  nPet = aSpot(x).length;
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && aSpot(x).length === nPet && pl(P, 'NS - Techno').pistas.length === 0 &&
    await x.page.locator('.aviso.error', { hasText: /No se ha podido guardar la copia en Dropbox.*Sin copia no se escribe\. No se ha enviado nada a Spotify\./ }).count() === 1, 'si la copia no se guarda en Dropbox, no se pide ni se escribe nada en Spotify, y lo dice');
  await x.ctx.close();

  // ---------- Spotify concede solo uno de los dos permisos de escritura ----------
  x = await nuevo({ playlists: D.copiaBiblio(), scopeSpotify: LECTURA + ' playlist-modify-public' });
  await conectaTodo(x);
  await simula(x.page);
  es(/Escritura limitada/.test(await x.page.locator('.candado').innerText()) && await boton(x.page, 'Seguir a confirmar').count() === 0, 'con solo uno de los dos permisos de escritura no se ofrece sincronizar y el indicador no dice «Solo lectura»');
  await x.ctx.close();
  }

  // ================= etapa 2: lo que puede torcerse alrededor de una escritura =================
  const monta = async (opc, marcas) => {
    P = D.copiaBiblio();
    x = await nuevo(Object.assign({ playlists: P }, opc || {}));
    await conectaTodo(x);
    await simula(x.page);
    await prepara(x);
    for (const n of marcas) await marca(x, n);
    ev0 = x.mundo.eventos.length;
  };
  const spDesde = y => y.mundo.eventos.slice(ev0).filter(e => /^sp /.test(e)).map(e => e.split(' ')[1]).join(' ');
  const registro = y => archivos(y, REGISTRO).map(a => JSON.parse(a.texto))[0];
  const techDe = lista => pl(lista, 'NS - Techno');

  if (!COLA) {
  // ---------- Spotify dice 201 pero al releer no está todo: se para, no se repite, y luego solo propone lo que falta ----------
  await monta({ escritura: { parcial: 3 } }, ['NS - Techno', 'OG - All']);
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && spDesde(x) === 'GET POST GET' && /«NS - Techno»: Spotify respondió 201, pero al releer no cuadra: de las 5 enviadas se ven 3 \(0 antes, 3 ahora\)\. La escritura no se ha repetido\. Spotify puede tardar en enseñar un cambio: espera un par de minutos y simula otra vez antes de añadir nada a mano\./.test(t) && /«OG - All»: no se ha tocado/.test(t),
    'un 201 que solo añade 3 de 5: lo detecta al releer, no repite la escritura y se para: ' + t.replace(/\n/g, ' ').slice(0, 110));
  jr = registro(x);
  es(!!jr && jr.playlists[0].estado === 'nocuadra' && jr.playlists[0].anadidas.length === 3 && jr.playlists[0].enviadas_que_no_se_ven_al_releer.length === 2, 'el registro separa las 3 que están de las 2 que no');
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  t = await fila(x, 'NS - Techno').innerText();
  es(/No se puede marcar: la app escribió en ella hace menos de dos minutos y no pudo comprobar del todo cómo quedó: espera a las \d\d:\d\d y simula otra vez\./.test(t) && await fila(x, 'NS - Techno').locator('input.marca').isDisabled(),
    'durante dos minutos no deja volver a escribir en esa playlist (lo que «falta» puede estar y no verse todavía): ' + t.replace(/\n/g, ' ').slice(-120));
  await x.page.evaluate(() => { const d = JSON.parse(localStorage.getItem('ss.dudosas') || '{}'); Object.keys(d).forEach(k => { d[k] -= 3 * 60000; }); localStorage.setItem('ss.dudosas', JSON.stringify(d)); });
  await boton(x.page, 'Cancelar').click();
  await prepara(x);
  es(/tiene 3 canciones\. Se añadirían 2/.test(await fila(x, 'NS - Techno').innerText()) && !(await fila(x, 'NS - Techno').locator('input.marca').isDisabled()), 'pasado ese tiempo propone solo las 2 que faltan, no las 5');
  await x.ctx.close();

  // ---------- Spotify dice 201 y las añade dos veces: se ve al releer y no se toca nada más ----------
  await monta({ escritura: { doble: true } }, ['NS - Techno', 'OG - All']);
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && /no cuadra: de las 5 enviadas se ven 5, 5 de ellas repetidas \(0 antes, 10 ahora\)/.test(t) && /«OG - All»: no se ha tocado/.test(t), 'si aparecen repetidas (Spotify las añade dos veces), lo dice y se para');
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  es(/Nada que añadir/.test(await fila(x, 'NS - Techno').innerText()) && x.mundo.escrituras.length === 1, 'y después no propone añadirlas otra vez');
  await x.ctx.close();

  // ---------- Spotify acepta y tarda en enseñarlo: se relee una vez más (leer, no escribir) ----------
  await monta({ escritura: { oculta: 1 } }, ['NS - Techno', 'OG - All']);
  t0 = Date.now();
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 2 && spDesde(x) === 'GET POST GET GET GET POST GET GET' && /completa: añadidas 7 canciones en 2 playlists/.test(t) && Date.now() - t0 >= 6000,
    'si Spotify acepta el lote y al releer aún no se ve, espera y lee una vez más; escribir, una sola vez por lote (' + spDesde(x) + ')');
  await pestana(x.page, 'Diagnóstico');
  es(/lote 1: 5; enviado: sí, una vez; respuesta: 201; sello nuevo: sí; relecturas: 2; cuadra: sí; se ven: 5 de 5/.test(await x.page.locator('#diag').inputValue()), 'y el diagnóstico dice que hizo falta una segunda lectura');
  await x.ctx.close();

  await monta({ escritura: { oculta: 2 } }, ['NS - Techno', 'OG - All']);
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && spDesde(x) === 'GET POST GET GET' && /Spotify respondió 201, pero al releer no cuadra: de las 5 enviadas se ven 0 \(0 antes, 0 ahora\)\. La escritura no se ha repetido\. Spotify puede tardar en enseñar un cambio/.test(t) && techDe(P).pistas.length === 5,
    'si tras la segunda lectura sigue sin verse, se para sin repetir la escritura (en Spotify sí están)');
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  es(/Nada que añadir/.test(await fila(x, 'NS - Techno').innerText()) && x.mundo.escrituras.length === 1, 'y la simulación siguiente ya las ve: no propone añadirlas otra vez');
  await x.ctx.close();

  // ---------- No se puede comprobar (falla la lectura de después) y, además, la lista de playlists va con retraso ----------
  await monta({ itemsFallaTrasEscribir: 403, listaAtrasada: true }, ['NS - Techno', 'OG - All']);
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && spDesde(x) === 'GET POST GET' && /«NS - Techno»: enviadas 5 canciones \(respuesta: 201\) y no se ha podido comprobar releyendo: Spotify respondió 403[^.]*\. La escritura no se repite: míralo en Spotify\./.test(t) && /«OG - All»: no se ha tocado/.test(t),
    'si la lectura de comprobación falla, lo dice, no repite la escritura y se para: ' + t.replace(/\n/g, ' ').slice(0, 100));
  jr = registro(x);
  es(!!jr && jr.playlists[0].estado === 'sincomprobar' && jr.playlists[0].enviadas_sin_comprobar.length === 5 && jr.playlists[0].anadidas.length === 0, 'el registro las apunta como enviadas y sin comprobar');
  x.mundo.opc.itemsFallaTrasEscribir = null;
  antesItems = x.mundo.itemsDe[techDe(P).id];
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  es(x.mundo.itemsDe[techDe(P).id] === antesItems + 1 && /Nada que añadir/.test(await fila(x, 'NS - Techno').innerText()) && x.mundo.escrituras.length === 1,
    'aunque la lista de playlists diga que nada ha cambiado, esa playlist se vuelve a pedir a Spotify: no se propone añadir lo que ya está');
  await x.ctx.close();

  // ---------- La página se cierra o se recarga con una escritura en vuelo ----------
  await monta({ escritura: { cuelga: true }, listaAtrasada: true }, ['NS - Techno', 'OG - All']);
  preguntas = 0;
  x.page.on('dialog', d => { preguntas++; d.accept().catch(() => {}); });
  await x.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).click();
  await x.page.waitForFunction(() => window.SS.estado.cont.spEscr === 1, null, { timeout: 30000 });
  for (let i = 0; i < 50 && x.mundo.escrituras.length < 1; i++) await x.page.waitForTimeout(100);
  await x.page.reload();
  await x.page.waitForSelector('.cab');
  await x.page.waitForFunction(() => !!window.SS.estado.xml, null, { timeout: 15000 });
  await pestana(x.page, 'rekordbox a Spotify');
  t = await resultado(x);
  es(preguntas === 1, 'al recargar con una sincronización en marcha, el navegador pregunta antes (' + preguntas + ')');
  es(x.mundo.escrituras.length === 1 && /sin terminar: o sigue en marcha en otra pestaña, o la página se cerró o se recargó antes de acabar/.test(t) && /«NS - Techno»: quedó a mitad de enviar 5 canciones \(si la página se cerró o se recargó ahí, no se sabe si llegaron\)\. La escritura no se repite/.test(t) && /«OG - All»: no se ha tocado/.test(t),
    'si la página se recarga con una escritura en vuelo, al volver dice hasta dónde llegó y que no se sabe si llegó: ' + t.replace(/\n/g, ' ').slice(0, 110));
  es(/El registro no se llegó a guardar/.test(t) && archivos(x, ANTES).length === 1 && archivos(x, REGISTRO).length === 0, 'dice que no hay registro y que la copia previa sí está');
  x.mundo.opc.escritura = null;
  antesItems = x.mundo.itemsDe[techDe(P).id];
  await simula(x.page);
  await prepara(x);
  es(x.mundo.itemsDe[techDe(P).id] === antesItems + 1 && /Nada que añadir/.test(await fila(x, 'NS - Techno').innerText()) && x.mundo.escrituras.length === 1 && techDe(P).pistas.length === 5,
    'y al simular otra vez esa playlist se pide de nuevo a Spotify (aunque la lista diga que no ha cambiado): no se añade dos veces');
  await x.ctx.close();

  // ---------- El registro no se puede guardar: la sincronización vale y lo dice ----------
  await monta({ subidaFalla: /^\/registro\// }, ['NS - Techno']);
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && /completa: añadidas 5 canciones en 1 playlist/.test(t) && /El registro no se ha podido guardar en Dropbox \(.*400.*\)\. Lo que se iba a añadir a cada playlist está en la copia previa, y cuántas se añadieron, aquí y en el diagnóstico\./.test(t), 'si el registro no se puede guardar, lo dice (lo añadido está comprobado y sale en el diagnóstico)');
  await pestana(x.page, 'Diagnóstico');
  es(/registro: NO GUARDADO/.test(await x.page.locator('#diag').inputValue()), 'y el diagnóstico también');
  await x.ctx.close();

  // ---------- Doble clic en «Confirmar»: una sola sincronización ----------
  await monta({ escritura: { espera: 400 } }, ['NS - Techno']);
  await x.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#sinc-conf .acciones .btn')).find(q => /^Confirmar/.test(q.textContent)); b.click(); b.click(); });
  await libre(x);
  es(x.mundo.escrituras.length === 1 && techDe(P).pistas.length === 5 && archivos(x, ANTES).length === 1 && /completa: añadidas 5 canciones/.test(await resultado(x)), 'dos clics seguidos en «Confirmar» hacen una sola sincronización');
  await x.ctx.close();

  // ---------- Lo marcado no coincide con la simulación (un fallo del código): no sale nada ----------
  await monta(null, ['NS - Techno']);
  await x.page.evaluate(u => { window.SS.estado.plan.filas.find(q => q.clave === 'NS/Techno').uris.push(u); }, D.cat.glass.uri);
  nPet = aSpot(x).length;
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && aSpot(x).length === nPet && archivos(x, ANTES).length === 0 && await x.page.locator('.aviso.error', { hasText: /Lo que se añadiría a «NS - Techno» ha cambiado.*No se ha enviado nada a Spotify\./ }).count() === 1,
    'si lo marcado lleva una canción que la simulación no da (un fallo del código), no se envía nada');
  await x.ctx.close();

  // ---------- Simulación de más de una hora ----------
  await monta(null, ['NS - Techno']);
  await x.page.evaluate(() => { const S = window.SS.estado; S.sim.fecha -= 61 * 60000; S.plan.sim = S.sim.fecha; window.SS.pinta(); });
  t = await x.page.locator('#sinc-conf').innerText();
  es(/La simulación tiene más de una hora: simula otra vez\./.test(t) && await x.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).isDisabled(), 'con una simulación de más de una hora, «Confirmar» se apaga y pide simular otra vez');
  await boton(x.page, 'Cancelar').click();
  es(await boton(x.page, 'Seguir a confirmar').isDisabled() && x.mundo.escrituras.length === 0, 'y tampoco deja preparar otra');
  await x.ctx.close();

  // ---------- Spotify se ha vuelto a leer después de simular: la simulación ya no vale para sincronizar ----------
  await monta(null, ['NS - Techno']);
  await x.page.evaluate(() => { window.SS.estado.lib.leida += 1; window.SS.pinta(); }); // como si se hubiera leído otra vez
  t = await x.page.locator('#sinc-conf').innerText();
  es(/Spotify se ha vuelto a leer, o ha cambiado, después de la simulación: simula otra vez\./.test(t) && await x.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).isDisabled() && x.mundo.escrituras.length === 0,
    'si Spotify se ha vuelto a leer después de simular, «Confirmar» se apaga y pide simular otra vez');
  await x.ctx.close();

  // ---------- Dos playlists de rekordbox apuntan a la misma de Spotify ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P });
  await conectaTodo(x);
  await simula(x.page);
  await pestana(x.page, 'Mapa de playlists');
  await x.page.locator('select[aria-label="Playlist de Spotify para Raw/UK Garage"]').selectOption({ label: 'NS - Techno' });
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  const dos = fila(x, 'NS - Techno');
  es(await dos.count() === 2 && /No se puede marcar: hay 2 playlists de rekordbox que apuntan a «NS - Techno»\./.test(await dos.nth(0).innerText()) && /hay 2 playlists de rekordbox/.test(await dos.nth(1).innerText()) &&
    await dos.nth(0).locator('input.marca').isDisabled() && await dos.nth(1).locator('input.marca').isDisabled(), 'si dos playlists de rekordbox apuntan a la misma de Spotify, ninguna de las dos se puede marcar');
  await x.ctx.close();

  // ---------- «Parar»: solo entre lotes o entre playlists, nunca entre una escritura y su comprobación ----------
  P = D.copiaBiblio([D.playlist('OG - Larga', [])]);
  x = await nuevo({ playlists: P, xml: D.xmlLargo(), escritura: { espera: 1200 } });
  await conectaTodo(x);
  await simula(x.page);
  await prepara(x);
  await marca(x, 'OG - Larga');
  ev0 = x.mundo.eventos.length;
  await x.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).click();
  for (let i = 0; i < 100 && x.mundo.escrituras.length < 1; i++) await x.page.waitForTimeout(100);
  await boton(x.page, 'Parar').click();
  await libre(x);
  t = await resultado(x);
  const larga2 = pl(P, 'OG - Larga');
  es(x.mundo.escrituras.length === 1 && /^GET POST( GET)+$/.test(spDesde(x)) && larga2.pistas.length === 100 && /parada\. La paraste a mitad de «OG - Larga»\./.test(t) && /«OG - Larga»: parada a medias\. Añadidas 100 de 130 \(0 antes, 100 ahora\); lo añadido está comprobado\./.test(t),
    '«Parar» durante el primer lote: ese lote se termina y se comprueba, y el segundo no sale: ' + t.replace(/\n/g, ' ').slice(0, 110));
  jr = registro(x);
  es(!!jr && jr.playlists[0].estado === 'parada' && jr.playlists[0].anadidas.length === 100, 'el registro lleva las 100 añadidas');
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  es(/tiene 100 canciones\. Se añadirían 30\./.test(await fila(x, 'OG - Larga').innerText()), 'la simulación siguiente propone las 30 que faltan');
  await marca(x, 'NS - House');
  await marca(x, 'OG - Larga');
  ev0 = x.mundo.eventos.length;
  await x.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).click();
  for (let i = 0; i < 100 && x.mundo.escrituras.length < 2; i++) await x.page.waitForTimeout(100);
  await boton(x.page, 'Parar').click();
  await libre(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 2 && spDesde(x) === 'GET POST GET' && larga2.pistas.length === 100 && /parada\. La paraste antes de empezar con «OG - Larga»\./.test(t) && /«NS - House»: añadidas 8/.test(t) && /«OG - Larga»: no se ha tocado/.test(t),
    '«Parar» durante una playlist: esa se termina y la siguiente ni se relee');
  x.mundo.opc.escritura = null;
  await simula(x.page, 'Comprobar cambios');
  await prepara(x);
  await marca(x, 'OG - Larga');
  await confirma(x);
  es(JSON.stringify(uris(larga2)) === JSON.stringify(D.largas.map(c => c.uri)) && x.mundo.escrituras.length === 3 && x.mundo.escrituras[2].cuerpo === JSON.stringify({ uris: D.largas.slice(100).map(c => c.uri) }),
    'y al terminar en otra sincronización, la playlist queda con las 130, una vez cada una y en orden');
  raros = x.consola.filter(m => !/^Bloqueado|Error: Bloqueado/.test(m));
  es(raros.length === 0, 'sin errores en la consola: ' + raros.slice(0, 3).join(' | '));
  await x.ctx.close();

  // ---------- Emulando un iPhone: preparar, marcar tocando y sincronizar ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P }, Object.assign({}, devices['iPhone 14'], { defaultBrowserType: undefined }));
  await conectaTodo(x);
  await simula(x.page);
  await prepara(x);
  await fila(x, 'NS - Techno').locator('input.marca').tap();
  await fila(x, 'OG - All').locator('label.fila-titulo').tap(); // tocar el nombre también marca
  es(/Marcadas: 2 playlists, 7 canciones\./.test(await x.page.locator('#sinc-total').innerText()), 'en el iPhone emulado se marca tocando la casilla o el nombre');
  const ancho = await x.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  es(ancho <= 1, 'la pantalla de confirmación no se sale de ancho en el iPhone emulado (' + ancho + ' px)');
  await foto(x.page, 'sinc-confirma-iphone');
  await x.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).tap();
  await libre(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 2 && /completa: añadidas 7 canciones en 2 playlists/.test(t) && techDe(P).pistas.length === 5 && pl(P, 'OG - All').pistas.length === 4, 'y la sincronización funciona igual');
  raros = x.consola.filter(m => !/^Bloqueado|Error: Bloqueado/.test(m));
  es(raros.length === 0, 'sin errores en la consola en el iPhone emulado: ' + raros.slice(0, 3).join(' | '));
  await x.ctx.close();
  }

  // ================= etapa 2, tras la revisión independiente =================
  const otroEn = async mundo => { // otro navegador (otro «dispositivo») sobre el mismo Spotify y el mismo Dropbox
    const ctx = await navegador.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    await mundo.instala(ctx);
    const page = await ctx.newPage();
    const consola = [];
    page.on('pageerror', e => consola.push('pageerror: ' + e.message));
    await page.goto(SITIO);
    await page.waitForSelector('.cab');
    return { mundo, ctx, page, consola };
  };
  const pulsaConfirmar = y => y.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ }).click();
  const avisoDe = (y, re) => y.page.locator('.aviso.error', { hasText: re }).count();

  // ---------- Dos pestañas del mismo navegador confirman a la vez: solo una sincroniza ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P, escritura: { espera: 900 } });
  await conectaTodo(x);
  await simula(x.page);
  y = { mundo: x.mundo, ctx: x.ctx, page: await x.ctx.newPage(), consola: [] };
  await y.page.goto(SITIO);
  await y.page.waitForSelector('.cab');
  await y.page.waitForFunction(() => !!window.SS.estado.xml && !!window.SS.estado.sp, null, { timeout: 15000 });
  await simula(y.page);
  await prepara(x); await marca(x, 'NS - Techno');
  await prepara(y); await marca(y, 'NS - Techno');
  await Promise.all([pulsaConfirmar(x), pulsaConfirmar(y)]);
  await libre(x); await libre(y);
  fuera = await avisoDe(x, /Hay otra sincronización en marcha en otra pestaña de este navegador/) + await avisoDe(y, /Hay otra sincronización en marcha en otra pestaña de este navegador/);
  es(x.mundo.escrituras.length === 1 && techDe(P).pistas.length === 5 && new Set(uris(techDe(P))).size === 5 && fuera === 1, 'dos pestañas que confirman a la vez: solo una sincroniza, la otra lo dice, y no hay duplicados (' + x.mundo.escrituras.length + ' escritura; avisos: ' + fuera + ')');
  await x.ctx.close();

  // ---------- Dos dispositivos confirman a la vez: como mucho uno escribe ----------
  for (const desfase of [0, 250]) {
    P = D.copiaBiblio();
    x = await nuevo({ playlists: P, escritura: { espera: 900 } });
    await conectaTodo(x);
    await simula(x.page);
    y = await otroEn(x.mundo);
    await conecta(y.page, 'Dropbox'); await conecta(y.page, 'Spotify');
    await y.page.waitForFunction(() => /como Prueba/.test(document.body.innerText) && !!window.SS.estado.xml, null, { timeout: 15000 });
    await simula(y.page);
    await prepara(x); await marca(x, 'NS - Techno');
    await prepara(y); await marca(y, 'NS - Techno');
    await Promise.all([pulsaConfirmar(x), (async () => { if (desfase) await y.page.waitForTimeout(desfase); await pulsaConfirmar(y); })()]);
    await libre(x); await libre(y);
    fuera = await avisoDe(x, /Hay otra sincronización empezada hace menos de un cuarto de hora/) + await avisoDe(y, /Hay otra sincronización empezada hace menos de un cuarto de hora/);
    es(x.mundo.escrituras.length <= 1 && techDe(P).pistas.length <= 5 && new Set(uris(techDe(P))).size === techDe(P).pistas.length && fuera >= 1 && archivos(x, /^\/copias\/antes-de-sincronizar-/).length === 2 && archivos(x, /^\/registro\/sincronizacion-/).length === 2,
      'dos dispositivos que confirman a la vez (desfase ' + desfase + ' ms): como mucho uno escribe y no hay duplicados (' + x.mundo.escrituras.length + ' escrituras, ' + techDe(P).pistas.length + ' canciones; se retiran: ' + fuera + ')');
    await y.ctx.close();
    await x.ctx.close();
  }

  // ---------- Un «No es» hecho en otro dispositivo cuenta al confirmar ----------
  await monta(null, ['NS - Techno']);
  dato = await x.page.evaluate(() => { const u = window.SS.estado.sim.unicas.find(q => /Night Bus/.test(q.rb.nombre)); return { clave: u.rb.clave, uri: u.elegida.sp.uri }; });
  jm = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto);
  jm.decisiones[dato.clave] = { si: null, m: null, no: [dato.uri], t: Date.now() + 5000 };
  x.mundo.pon('/memoria/memoria.json', JSON.stringify(jm));
  nPet = aSpot(x).length;
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && aSpot(x).length === nPet && archivos(x, ANTES).length === 0 && await avisoDe(x, /Lo que se añadiría a «NS - Techno» ha cambiado desde que se preparó la sincronización.*No se ha enviado nada a Spotify\./) === 1,
    'un «No es» guardado desde otro dispositivo después de simular: al confirmar se entera y no envía nada');
  await prepara(x);
  es(await x.page.evaluate(u => window.SS.estado.plan.filas.find(q => q.clave === 'NS/Techno').uris.indexOf(u) < 0, dato.uri), 'y al preparar otra vez, esa canción ya no está entre las que se añadirían');
  await x.ctx.close();

  // ---------- Un cambio de mapa hecho en otro dispositivo también ----------
  await monta(null, ['NS - Techno']);
  jm = JSON.parse(x.mundo.archivos.get('/memoria/memoria.json').texto);
  jm.mapa['NS/Techno'] = { id: pl(P, 'NS - House').id, t: Date.now() + 5000 };
  x.mundo.pon('/memoria/memoria.json', JSON.stringify(jm));
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && archivos(x, ANTES).length === 0 && await avisoDe(x, /El mapa de playlists ha cambiado desde la simulación.*No se ha enviado nada a Spotify\./) === 1, 'un cambio de mapa guardado desde otro dispositivo: al confirmar se entera y no envía nada');
  await x.ctx.close();

  // ---------- No se sabe si llegó y Spotify tarda en enseñarlo: segunda lectura, y no dice «no están» ----------
  await monta({ escritura: { red: true, llega: true, oculta: 1 } }, ['NS - Techno', 'OG - All']);
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && spDesde(x) === 'GET POST GET GET' && /Spotify no confirmó la escritura: Se cortó la conexión con Spotify al enviar la escritura\. Al releer están las 5 enviadas \(0 antes, 5 ahora\)/.test(t) && /llegó, pero Spotify no la confirmó: por prudencia se para aquí/.test(t),
    'corte de red con la escritura hecha y Spotify que tarda en enseñarla: lee una segunda vez y las ve (' + spDesde(x) + ')');
  await x.ctx.close();
  await monta({ escritura: { red: true, llega: true, oculta: 2 } }, ['NS - Techno', 'OG - All']);
  await confirma(x);
  t = await resultado(x);
  es(x.mundo.escrituras.length === 1 && /Al releer, de las 5 enviadas se ven 0 \(0 antes, 0 ahora\)\. La escritura no se ha repetido\. Spotify puede tardar en enseñar un cambio: espera un par de minutos y simula otra vez antes de añadir nada a mano\./.test(t),
    'si tampoco se ven a la segunda, no afirma que no estén: avisa de que Spotify puede tardar');
  jr = registro(x);
  es(!!jr && jr.playlists[0].enviadas_que_no_se_ven_al_releer.length === 5 && jr.final !== 'completa', 'y el registro las apunta como «enviadas que no se ven al releer»');
  await x.ctx.close();

  // ---------- Una escritura que no responde: a los 30 s se corta sola, no se repite y se relee ----------
  await monta({ escritura: { cuelga: true } }, ['NS - Techno', 'OG - All']);
  t0 = Date.now();
  await confirma(x);
  t = await resultado(x);
  es(Date.now() - t0 >= 29000 && x.mundo.escrituras.length === 1 && spDesde(x) === 'GET POST GET' && /«NS - Techno»: Spotify no confirmó la escritura: Se cortó la conexión con Spotify al enviar la escritura\. Al releer están las 5 enviadas/.test(t) && /«OG - All»: no se ha tocado/.test(t),
    'una escritura que no responde no deja la app colgada: a los 30 s se da por cortada, no se repite y se relee (' + Math.round((Date.now() - t0) / 1000) + ' s)');
  await x.ctx.close();

  // ---------- Spotify acepta sin devolver cuerpo ----------
  await monta({ escritura: { sinCuerpo: true } }, ['NS - Techno']);
  await confirma(x);
  es(x.mundo.escrituras.length === 1 && /completa: añadidas 5 canciones en 1 playlist/.test(await resultado(x)), 'un 201 sin cuerpo no se toma por fallo: se comprueba releyendo, como siempre');
  await x.ctx.close();

  // ---------- Si no se puede guardar la copia completa (la primera vez), tampoco se escribe ----------
  await monta({ subidaFalla: /spotify-completa/ }, ['NS - Techno']);
  nPet = aSpot(x).length;
  await confirma(x);
  es(x.mundo.escrituras.length === 0 && aSpot(x).length === nPet && await avisoDe(x, /No se ha podido guardar la copia en Dropbox.*Sin copia no se escribe\. No se ha enviado nada a Spotify\./) === 1, 'si falla la copia completa de la primera vez, tampoco se escribe');
  await x.ctx.close();

  // ---------- El registro dice la verdad cuando una playlist se queda sin tocar ----------
  await monta(null, ['NS - House', 'NS - Techno']);
  pl(P, 'NS - House').pistas.push({ added_at: '2026-11-24T10:00:00Z', t: D.cat.paper }); pl(P, 'NS - House').snapshot_id += 'm';
  await confirma(x);
  jr = registro(x);
  es(!!jr && jr.final === 'terminada con playlists sin tocar' && jr.playlists[0].estado === 'cambiada' && jr.playlists[1].estado === 'ok', 'el registro no dice «completa» si una playlist se quedó sin tocar');
  await x.ctx.close();

  // ---------- Una sincronización que no llega a enviar nada también deja su registro (es el cierre de su testigo) ----------
  await monta(null, ['NS - House']);
  pl(P, 'NS - House').pistas.push({ added_at: '2026-11-24T10:00:00Z', t: D.cat.paper }); pl(P, 'NS - House').snapshot_id += 'm';
  await confirma(x);
  jr = registro(x);
  es(x.mundo.escrituras.length === 0 && archivos(x, REGISTRO).length === 1 && !!jr && jr.playlists[0].estado === 'cambiada' && jr.playlists[0].anadidas.length === 0 && /terminada con 1 playlist sin tocar/.test(await resultado(x)),
    'aunque no se envíe nada (la única playlist marcada había cambiado), queda el registro: sin él, las demás sesiones esperarían un cuarto de hora');
  await x.ctx.close();
  // ---------- Una sincronización larga en un dispositivo: el otro no puede empezar hasta que la primera cierre ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P, escritura: { espera: 6000 } });
  await conectaTodo(x);
  await simula(x.page);
  y = await otroEn(x.mundo);
  await conecta(y.page, 'Dropbox'); await conecta(y.page, 'Spotify');
  await y.page.waitForFunction(() => /como Prueba/.test(document.body.innerText) && !!window.SS.estado.xml, null, { timeout: 15000 });
  await simula(y.page);
  await prepara(x); await marca(x, 'NS - Techno');
  await prepara(y); await marca(y, 'NS - Techno');
  await pulsaConfirmar(x);
  for (let i = 0; i < 100 && x.mundo.escrituras.length < 1; i++) await x.page.waitForTimeout(100);
  // como si la primera llevase ya dos minutos y medio sincronizando: su testigo es «viejo», pero no está cerrado
  for (const a of x.mundo.archivos.values()) if (/^\/copias\/antes-de-sincronizar-/.test(a.ruta)) a.fecha = new Date(Date.now() - 150000).toISOString().replace(/\.\d+Z$/, 'Z');
  await pulsaConfirmar(y);
  await libre(y);
  es(x.mundo.escrituras.length === 1 && await avisoDe(y, /Hay otra sincronización empezada hace menos de un cuarto de hora, en otra pestaña o en otro dispositivo, y no consta que haya terminado.*No se ha enviado nada a Spotify\./) === 1,
    'con una sincronización que lleva más de dos minutos en marcha en otro dispositivo, este se retira sin escribir');
  await libre(x);
  es(techDe(P).pistas.length === 5 && new Set(uris(techDe(P))).size === 5 && /completa: añadidas 5 canciones/.test(await resultado(x)) && archivos(x, /^\/registro\/sincronizacion-/).length === 2, 'la primera termina bien, sin duplicados, y los dos testigos quedan cerrados');
  x.mundo.opc.escritura = null;
  await simula(y.page, 'Comprobar otra vez');
  await prepara(y); await marca(y, 'OG - All');
  await confirma(y);
  es(x.mundo.escrituras.length === 2 && pl(P, 'OG - All').pistas.length === 4 && /completa: añadidas 2 canciones en 1 playlist/.test(await resultado(y)), 'y cuando la primera ha cerrado, el otro dispositivo ya puede sincronizar');
  await y.ctx.close();
  await x.ctx.close();

  // ---------- Una pestaña con la sincronización preparada de antes no escribe tras una escritura dudosa hecha en otra ----------
  P = D.copiaBiblio();
  x = await nuevo({ playlists: P, escritura: { oculta: 3 } });
  await conectaTodo(x);
  await simula(x.page);
  y = { mundo: x.mundo, ctx: x.ctx, page: await x.ctx.newPage(), consola: [] };
  await y.page.goto(SITIO);
  await y.page.waitForSelector('.cab');
  await y.page.waitForFunction(() => !!window.SS.estado.xml && !!window.SS.estado.sp, null, { timeout: 15000 });
  await simula(y.page);
  await prepara(y); await marca(y, 'NS - Techno');
  await prepara(x); await marca(x, 'NS - Techno');
  await confirma(x);
  es(x.mundo.escrituras.length === 1 && /no cuadra: de las 5 enviadas se ven 0/.test(await resultado(x)) && techDe(P).pistas.length === 5, 'en una pestaña, Spotify acepta la escritura y aún no la enseña: «se ven 0» (en Spotify están las 5)');
  await confirma(y);
  es(x.mundo.escrituras.length === 1 && techDe(P).pistas.length === 5 && await avisoDe(y, /Lo que se añadiría a «NS - Techno» ha cambiado desde que se preparó la sincronización.*No se ha enviado nada a Spotify\./) === 1,
    'la otra pestaña, que la tenía preparada de antes, ve la marca y no escribe: no hay duplicados');
  await pestana(y.page, 'Diagnóstico');
  es(/Sincronización: [^\n]*parada\. Lo releído de «NS - Techno» no cuadra/.test(await y.page.locator('#diag').inputValue()), 'y su diagnóstico enseña la última sincronización hecha en este navegador, aunque fuese en la otra pestaña');
  await x.ctx.close();
}

// v0.7.0: la pantalla nueva. Inicio con sus tarjetas, los pasos de A y B (Comprobar › Revisar › Confirmar › Hecho),
// «Más», el indicador corto y que los avisos y las barras fijas no estorben. Lo que se escribe lo prueban los bloques de antes.
// ================= v0.8.0: el botón A quita de una «NS -»/«OG -» lo que en rekordbox se ha movido a otra =================
async function casosQuitaA() {
  console.log('Quitar de NS/OG lo movido en rekordbox (botón A, v0.8.0)');
  let x, t, w, dg, P, ev0, ev, m, j;
  const libre = y => y.page.waitForFunction(() => !window.SS.estado.tarea, null, { timeout: 90000 });
  const conectaTodo = async y => {
    await conecta(y.page, 'Dropbox'); await conecta(y.page, 'Spotify');
    await y.page.waitForFunction(() => /como Prueba/.test(document.body.innerText), null, { timeout: 15000 });
    await eligeXml(y.page);
  };
  const prepara = async y => { await boton(y.page, 'Seguir a confirmar').click(); await y.page.waitForSelector('#sinc-conf'); };
  const filaA = (y, nombre) => y.page.locator('#sinc-conf li.fila').filter({ has: y.page.locator('.fila-titulo', { hasText: new RegExp('→ ' + nombre + '$') }) });
  const totalA = y => y.page.locator('#sinc-total').innerText();
  const botonConf = y => y.page.locator('#sinc-conf .acciones .btn', { hasText: /^Confirmar/ });
  const confirma = async y => { await botonConf(y).click(); await libre(y); };
  const pl = (lista, nombre) => lista.find(p => p.name === nombre);
  const uris = p => p.pistas.map(e => e.t.uri);
  const rutaDe = p => '/v1/playlists/' + p.id + '/items';
  const archivos = (y, re) => Array.from(y.mundo.archivos.values()).filter(a => re.test(a.ruta)).sort((a, b) => a.ruta.localeCompare(b.ruta));
  const ANTES = /^\/copias\/antes-de-sincronizar-/, REGISTRO = /^\/registro\/sincronizacion-/;
  const memoria = y => JSON.parse(y.mundo.archivos.get('/memoria/memoria.json').texto);
  const resultado = y => y.page.locator('#sinc-res').innerText();
  const diag = async y => { await pestana(y.page, 'Diagnóstico'); return y.page.locator('#diag').inputValue(); };
  const ponXml = (y, extra, fecha) => y.mundo.pon('/rekordbox.xml', D.xml(extra), fecha);
  const sinPaper = D.arbol.ns.House.filter(k => k !== 'paper'), conPaper = D.arbol.ns.Techno.concat(['paper']);
  const PAPER = D.cat.paper.uri;

  // ---------- Primera sincronización: todo lo que se añadiría; queda apuntado en el registro de A ----------
  P = D.copiaBiblio();
  const house = pl(P, 'NS - House'), techno = pl(P, 'NS - Techno'), ogAll = pl(P, 'OG - All');
  x = await nuevo({ playlists: P });
  await conectaTodo(x);
  await simula(x.page);
  dg = await diag(x);
  es(/Registro de A: \d+ apuntes activos \(\d+ en total\); arranque [^\n]*?: 0 sincronizaciones de A leídas de 0 archivos, 0 apuntes/.test(dg) && /Quitar lo movido en rekordbox: nada/.test(dg),
    'sin sincronizaciones anteriores, el arranque del registro de A no encuentra nada, y no se propone quitar nada: ' + (dg.match(/Registro de A[^\n]*\n(Quitar[^\n]*)?/) || [''])[0]);
  await pestana(x.page, 'rekordbox a Spotify');
  await prepara(x);
  es(await x.page.locator('#sinc-conf .plan-quita').count() === 0 && /^Marca las playlists en las que quieres que se añadan canciones/.test(await x.page.locator('#sinc-conf .confirma-tit').innerText()), 'sin nada que quitar, la pantalla de confirmar es la de siempre');
  await boton(x.page, 'Marcar todas').click();
  await confirma(x);
  es(/completa: añadidas \d+ canciones en \d+ playlists/.test(await resultado(x)) && uris(house).indexOf(PAPER) >= 0, 'la primera sincronización añade lo de siempre (y «Paper Lanterns» entra en «NS - House»)');
  m = memoria(x);
  es(!!m.ra && !!m.ra[house.id + '|' + PAPER] && !m.ra[house.id + '|' + PAPER].q && m.ra[house.id + '|' + PAPER].o === 'sinc', 'lo añadido y comprobado queda apuntado en el registro de A (memoria común)');
  es(!!m.ra[house.id + '|' + D.cat.glass.uri] && m.ra[house.id + '|' + D.cat.glass.uri].o === 'sim', 'y lo que ya estaba en su playlist (lo vio la simulación) también');
  es(!Object.keys(m.ra).some(k => k.indexOf(pl(P, 'Sound All').id) === 0) && !Object.keys(m.ra).some(k => /\|spotify:track:/.test(k) && m.ra[k].p === pl(P, 'VARIOS - Otra').id), 'el registro de A no apunta nada de las playlists de Soundeo ni de las de fuera del mapa');

  // ---------- Tiger mueve en rekordbox «Paper Lanterns» de «House» a «Techno» ----------
  ponXml(x, { ns: { House: sinPaper, Techno: conPaper } }, '2026-12-18T10:00:00Z');
  await simula(x.page);
  await pestana(x.page, 'Inicio');
  t = await x.page.locator('section.tarjeta', { hasText: 'rekordbox → Spotify' }).innerText();
  es(/−1 por quitar/.test(t) && /\+1 por añadir/.test(t), 'la tarjeta de A dice que hay 1 por añadir (a «Techno») y 1 por quitar (de «House»): ' + t.replace(/\n/g, ' ').slice(0, 120));
  dg = await diag(x);
  es(/Quitar lo movido en rekordbox: \n  NS\/House: quitar 1 \(1 aún no están en su playlist nueva\)/.test(dg), 'el diagnóstico dice cuántas se propone quitar de cada playlist y cuántas aún no están en la nueva');
  await pestana(x.page, 'rekordbox a Spotify');
  await prepara(x);
  t = await filaA(x, 'NS - House').innerText();
  es(/Nada que añadir\. Se propone quitar 1 \(las has movido en rekordbox\): tiene su casilla, aquí abajo\./.test(t) && await filaA(x, 'NS - House').locator('> input.marca').count() === 0, 'en «NS - House» no hay nada que añadir (sin casilla de añadir) y se propone quitar 1: ' + t.replace(/\n/g, ' ').slice(0, 160));
  es(/Quitar de NS - House: Nora Vex — Paper Lanterns/.test(t) && /Por qué: en rekordbox la has movido de «House» a «Techno» \(tu archivo: Nora Vex — Paper Lanterns \(Extended Mix\)\)\./.test(t) &&
    /Todavía no está en «NS - Techno»: solo saldrá de aquí si en esta misma sincronización se añade allí \(marca también esa playlist\)\./.test(t), 'cada canción que se propone quitar dice qué es, de dónde sale, por qué y qué tiene que pasar antes');
  es(await x.page.locator('#sinc-conf input.marca:checked').count() === 0 && /Marca lo que quieres que se haga en tus playlists «NS -» y «OG -»/.test(await x.page.locator('#sinc-conf .confirma-tit').innerText()), 'nada viene marcado');
  t = await filaA(x, 'NS - Techno').innerText();
  es(/Se añadirían 1( \(1 con aviso\))?\./.test(t), 'y en «NS - Techno» se añadiría 1: ' + t.replace(/\n/g, ' ').slice(0, 160));
  // Sin la confirmación, ningún DELETE sale, ni siquiera a la playlist y canción exactas que se ven en pantalla.
  const nW = x.mundo.escrituras.length;
  for (const it of [['DELETE', '/playlists/' + house.id + '/items', { cuerpo: { items: [{ uri: PAPER }] } }], ['DELETE', '/playlists/' + ogAll.id + '/items', { cuerpo: { items: [{ uri: D.cat.tondo.uri }] } }]]) {
    es(/^Bloqueado/.test(await intenta(x.page, it)), 'sin confirmar, un DELETE a una «NS -»/«OG -» no sale (' + it[1].split('/')[2].slice(0, 6) + '…)');
  }
  es(x.mundo.escrituras.length === nW, 'y no ha salido nada');

  // ---------- Solo se marca quitar (no añadir a «Techno»): no sale de «House» ----------
  await filaA(x, 'NS - House').locator('.plan-quita input.marca').click();
  es(/Marcado: añadir 0 canciones y quitar 1, en 1 playlist\./.test(await totalA(x)) && /^Confirmar: añadir 0 y quitar 1$/.test(await botonConf(x).innerText()), 'al marcar la quita, el total y el botón dicen exactamente qué va a pasar');
  ev0 = x.mundo.eventos.length;
  await confirma(x);
  ev = x.mundo.eventos.slice(ev0).filter(e => /^sp /.test(e));
  es(x.mundo.escrituras.length === nW && uris(house).indexOf(PAPER) >= 0 && ev.every(e => /^sp GET/.test(e)), 'si la canción todavía no está en su playlist nueva, no sale de la vieja: no se envía nada (' + ev.length + ' lecturas)');
  t = await resultado(x);
  es(/«NS - House»: añadidas 0 y quitadas 0 de 1 \(1 no se ha quitado porque todavía no está en su playlist nueva\)/.test(t) && /añadidas 0 y quitadas 0 \(1 sin quitar: todavía no está en su playlist nueva\) en 1 playlist/.test(t), 'y el resultado lo dice: ' + t.replace(/\n/g, ' ').slice(0, 200));
  j = JSON.parse(archivos(x, REGISTRO).pop().texto);
  es(/añadir, y quitar lo movido/.test(j.tipo) && j.playlists[0].quitadas.length === 0 && j.playlists[0].sin_quitar_porque_aun_no_esta_en_su_playlist_nueva.map(c => c.uri).join() === PAPER, 'el registro en Dropbox también');

  // ---------- «Marcar todas»: añadir a «Techno» y quitar de «House», en ese orden ----------
  await simula(x.page);
  await prepara(x);
  await boton(x.page, 'Marcar todas').click();
  es(await x.page.locator('#sinc-conf .plan-quita input.marca:checked').count() === 1 && /Marcado: añadir 1 canción y quitar 1, en 2 playlists\./.test(await totalA(x)) && /^Confirmar: añadir 1 y quitar 1$/.test(await botonConf(x).innerText()) &&
    await boton(x.page, 'Marcar todas').isDisabled(), '«Marcar todas» marca añadir y quitar');
  await boton(x.page, 'Desmarcar todas').click();
  es(await x.page.locator('#sinc-conf input.marca:checked').count() === 0 && /Ninguna playlist marcada/.test(await totalA(x)), '«Desmarcar todas» lo quita todo');
  await boton(x.page, 'Marcar todas').click();
  ev0 = x.mundo.eventos.length;
  const nW2 = x.mundo.escrituras.length;
  await confirma(x);
  ev = x.mundo.eventos.slice(ev0).filter(e => /^sp /.test(e));
  es(ev.join(' | ') === ['sp GET ' + rutaDe(house), 'sp GET ' + rutaDe(techno), 'sp POST ' + rutaDe(techno), 'sp GET ' + rutaDe(techno), 'sp GET ' + rutaDe(house), 'sp DELETE ' + rutaDe(house), 'sp GET ' + rutaDe(house)].join(' | '),
    'al confirmar: relee las dos, añade a «Techno» y lo comprueba, y solo después relee «House», quita y lo comprueba (' + ev.join(' | ').split(house.id).join('<house>').split(techno.id).join('<techno>') + ')');
  w = x.mundo.escrituras.slice(nW2);
  es(w.length === 2 && w[0].metodo === 'POST' && w[0].cuerpo === JSON.stringify({ uris: [PAPER] }) && w[1].metodo === 'DELETE' && w[1].ruta === rutaDe(house) && w[1].q === '' && w[1].cuerpo === JSON.stringify({ items: [{ uri: PAPER }] }),
    'sale exactamente un POST a «Techno» y un DELETE de esa canción a «House», y nada más');
  es(uris(house).indexOf(PAPER) < 0 && uris(techno).indexOf(PAPER) >= 0 && uris(ogAll).join() === [D.cat.tondo.uri, D.cat.silenceRadio.uri].concat(uris(ogAll).slice(2)).join(), 'en Spotify «Paper Lanterns» pasa de «NS - House» a «NS - Techno» y lo demás no cambia');
  t = await resultado(x);
  es(/completa: añadidas 1 y quitadas 1 en 2 playlists, comprobado releyendo cada playlist\./.test(t) && /«NS - House»: añadidas 0 y quitadas 1 de 1 \(\d+ antes, \d+ ahora\)\. Comprobado releyendo la playlist\./.test(t), 'el resultado lo dice: ' + t.replace(/\n/g, ' ').slice(0, 160));
  j = JSON.parse(archivos(x, ANTES).pop().texto);
  const jh = j.playlists.find(p => p.id === house.id);
  es(!!jh && jh.canciones.some(c => c.uri === PAPER) && jh.se_van_a_quitar.length === 1 && jh.se_van_a_quitar[0].uri === PAPER && /movido de «House» a «Techno»/.test(jh.se_van_a_quitar[0].motivo) && jh.se_van_a_quitar[0].tiene_que_estar_antes_en.join() === 'NS - Techno',
    'la copia previa lleva «House» tal como estaba y lo que se iba a quitar, con su motivo (para deshacerlo)');
  j = JSON.parse(archivos(x, REGISTRO).pop().texto);
  const jr = j.playlists.find(p => p.id === house.id);
  es(!!jr && jr.quitadas.length === 1 && jr.quitadas[0].uri === PAPER && /Paper Lanterns/.test(jr.quitadas[0].rekordbox) && jr.pedidas_quitar_que_siguen_al_releer.length === 0, 'el registro en Dropbox dice lo quitado, canción a canción');
  m = memoria(x);
  es(m.ra[house.id + '|' + PAPER].q === true && !!m.ra[techno.id + '|' + PAPER] && !m.ra[techno.id + '|' + PAPER].q, 'en el registro de A, la de «House» deja de valer y la de «Techno» queda apuntada');
  dg = await diag(x);
  es(/NS - House \([^)]*\): ok; pedidas 0; antes \d+; después \d+; añadidas 0; quitar 1; quitadas 1/.test(dg) && /lote 1 \(quitar\): 1; enviado: sí, una vez; respuesta: 200;/.test(dg), 'el diagnóstico lleva la quita, con su lote');
  await simula(x.page);
  dg = await diag(x);
  es(/Quitar lo movido en rekordbox: nada/.test(dg), 'al comprobar otra vez, ya no hay nada que quitar');

  // ---------- Lo que no se propone nunca ----------
  // (1) una canción puesta a mano en «NS - House» cuya canción de rekordbox está en «Techno»
  house.pistas.push({ added_at: '2026-12-01T10:00:00Z', t: D.cat.busExt }); house.snapshot_id += 'm';
  // (2) una borrada de rekordbox («Cobalt Avenue»: estaba en «House» y en «ALL» de Old Gems)
  // (3) una movida a una playlist sin pareja en Spotify («Mill Life Extra», de «House» a «Chill»)
  ponXml(x, { ns: { House: sinPaper.filter(k => k !== 'cobalt' && k !== 'extra'), Techno: conPaper, Chill: ['glass', 'extra'] }, og: { ALL: ['signal', 'tondo', 'silence'] } }, '2026-12-18T11:00:00Z');
  await simula(x.page, 'Comprobar releyendo Spotify');
  dg = await diag(x);
  es(/Quitar lo movido en rekordbox: \n  NS\/House: quitar 0; movidas a una playlist sin pareja en Spotify \(no se proponen\) 1( \[[^\]]*\])?\n/.test(dg) && !/OG\/ALL: quitar [1-9]/.test(dg),
    'no se propone: lo puesto a mano en Spotify, lo borrado de rekordbox ni lo movido a una playlist sin pareja (que se cuenta aparte): ' + (dg.match(/Quitar lo movido[^]*?\n(?=[A-Z])/) || [''])[0].replace(/\n/g, ' / '));
  es(uris(house).indexOf(D.cat.busExt.uri) >= 0 && uris(house).indexOf(D.cat.cobaltExt.uri) >= 0, 'y todo eso sigue en «NS - House»');
  await x.ctx.close();

  // ---------- Si «House» cambia en Spotify entre añadir y quitar, no se quita nada de ella ----------
  P = D.copiaBiblio();
  const h2 = pl(P, 'NS - House'), t2 = pl(P, 'NS - Techno');
  x = await nuevo({ playlists: P });
  await conectaTodo(x);
  await simula(x.page);
  await prepara(x);
  await boton(x.page, 'Marcar todas').click();
  await confirma(x);
  ponXml(x, { ns: { House: sinPaper, Techno: conPaper } }, '2026-12-18T10:00:00Z');
  await simula(x.page);
  await prepara(x);
  await boton(x.page, 'Marcar todas').click();
  x.mundo.opc.trasAnadir = (mundo, pw) => { if (pw.id === t2.id) { h2.pistas.push({ added_at: '2026-12-18T10:30:00Z', t: D.cat.lady }); h2.snapshot_id += 'x'; } };
  const nW3 = x.mundo.escrituras.length;
  await confirma(x);
  x.mundo.opc.trasAnadir = null;
  w = x.mundo.escrituras.slice(nW3);
  es(w.length === 1 && w[0].metodo === 'POST' && uris(h2).indexOf(PAPER) >= 0, 'si «House» ha cambiado después de añadir (alguien puso otra canción), no se quita nada de ella');
  t = await resultado(x);
  es(/no se ha quitado nada: al releerla justo antes de quitar ya no estaba como quedó tras añadir/.test(t), 'y se dice: ' + t.replace(/\n/g, ' ').slice(0, 220));
  await x.ctx.close();

  // ---------- El arranque: sin registro de A (p. ej. lo borró una pestaña con una versión anterior), se rehace con los registros de Dropbox ----------
  P = D.copiaBiblio();
  const h3 = pl(P, 'NS - House');
  x = await nuevo({ playlists: P });
  await conectaTodo(x);
  await simula(x.page);
  await prepara(x);
  await boton(x.page, 'Marcar todas').click();
  await confirma(x);
  // (en la pestaña abierta también, para que al guardar la memoria no lo vuelva a poner)
  await x.page.evaluate(() => { window.SS.estado.mem.ra = {}; });
  m = memoria(x);
  delete m.ra;
  x.mundo.pon('/memoria/memoria.json', JSON.stringify(m));
  // y la canción se mueve en rekordbox antes de volver a abrir la app: la simulación ya no la ve en «House»
  ponXml(x, { ns: { House: sinPaper, Techno: conPaper } }, '2026-12-18T10:00:00Z');
  await x.page.reload();
  await x.page.waitForFunction(() => !!window.SS.estado.xml && !!window.SS.estado.memLista && !window.SS.estado.tarea, null, { timeout: 20000 });
  await simula(x.page);
  dg = await diag(x);
  es(/arranque [^\n]*?: 1 sincronizaciones de A leídas de 1 archivos, \d+ apuntes/.test(dg) && /NS\/House: quitar 1/.test(dg), 'sin registro de A, el arranque lee las sincronizaciones anteriores en Dropbox y la canción movida se propone quitar igual: ' + (dg.match(/Registro de A[^]*?\n(?=Dudosas)/) || [''])[0].replace(/\n/g, ' / '));
  for (let i = 0; i < 25 && !(memoria(x).ra && memoria(x).ra[h3.id + '|' + PAPER]); i++) await x.page.waitForTimeout(200); // la memoria se guarda poco después
  es(!!memoria(x).ra && !!memoria(x).ra[h3.id + '|' + PAPER] && memoria(x).ra[h3.id + '|' + PAPER].o === 'registro', 'y queda apuntada en la memoria común como sacada del registro');
  es(x.consola.length === 0, 'sin errores en la consola' + (x.consola.length ? ': ' + x.consola.slice(0, 3).join(' | ') : ''));
  await x.ctx.close();
}

async function casosPantalla() {
  console.log('Pantalla (v0.7.0)');
  const IPHONE = Object.assign({}, devices['iPhone 14'], { defaultBrowserType: undefined });
  const libre = x => x.page.waitForFunction(() => !window.SS.estado.tarea, null, { timeout: 90000 });
  const lista = favs => ({ v: 1, t: Date.now() - 60000, lector: '1.1.0', fav: favs.map(f => [f.id, f.texto, f.dur, f.estado]), dow: D.sxDow, pag: [1, 1], mal: [] });
  const paso = x => x.page.locator('.pasos .paso.actual').innerText();
  const abre = async favs => {
    const P = D.copiaBiblio(null);
    const x = await nuevo({ playlists: P }, IPHONE);
    x.mundo.pon('/soundeo/soundeo-20261127-100000.json', JSON.stringify(lista(favs)));
    await conecta(x.page, 'Dropbox'); await conecta(x.page, 'Spotify');
    await x.page.waitForFunction(() => /como Prueba/.test(document.body.innerText), null, { timeout: 15000 });
    await eligeXml(x.page);
    x.P = P;
    return x;
  };

  // ---------- Recién conectado: Cuentas está en Más, y el indicador corto sigue diciendo lo suyo ----------
  let x = await abre(D.sxFav);
  es(await x.page.evaluate(() => window.SS.estado.vista) === 'cuentas' && await x.page.locator('nav.pestanas .pestana.activa').innerText() === 'Más' && await x.page.locator('.cab-titulo').innerText() === 'Cuentas y ajustes',
    'tras conectar se queda en Más › Cuentas y ajustes, con la pestaña Más marcada');
  const cand = x.page.locator('.candado');
  es(/Escritura limitada/.test(await cand.innerText()) && (await cand.boundingBox()).width <= 44 && await cand.getAttribute('title') === 'Escritura limitada', 'con «‹» el indicador es solo el candado, pero sigue diciendo «Escritura limitada» (texto oculto y al pasar por encima)');
  await cand.click();
  es(/solo deja salir tres cosas/.test(await x.page.locator('.candado-panel').innerText()), 'y tocándolo abre el mismo panel');
  await cand.click();

  // ---------- Inicio: una tarjeta por botón, con su estado y un solo botón ----------
  await pestana(x.page, 'Inicio');
  await x.page.waitForFunction(() => !!window.SS.estado.sx, null, { timeout: 15000 });
  let t = await cuerpo(x.page);
  es(/Soundeo → Spotify/.test(t) && /rekordbox → Spotify/.test(t) && /Lista de Soundeo del .*: 10 favoritos, 4 descargados\./.test(t) && /XML de rekordbox del 23\/11\/2026 14:05 · 6 playlists\./.test(t),
    'Inicio enseña las dos tarjetas, de cuándo es la lista de Soundeo y el XML');
  es(/Solo lectura|Escritura limitada/.test(await x.page.locator('.candado').innerText()) && (await x.page.locator('.candado').boundingBox()).width > 100 && /SynchroSound/.test(await x.page.locator('.nombre-app').innerText()),
    'en Inicio el indicador va entero, junto al nombre');
  es(await x.page.locator('nav.pestanas .pestana').count() === 3 && await x.page.locator('nav.pestanas .pestana.activa').innerText() === 'Inicio', 'abajo, tres pestañas: Inicio, Sin repartir y Más');
  es(x.mundo.escrituras.length === 0 && x.mundo.spGets <= 1, 'abrir Inicio no pide nada a Spotify (solo el nombre de la cuenta al conectar)');
  // B desde su tarjeta: comprobar lleva al paso «Revisar», con «Por revisar» a la vista
  await x.page.getByRole('button', { name: 'Comprobar cambios de Soundeo', exact: true }).click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.simB, null, { timeout: 120000 });
  es(await x.page.evaluate(() => window.SS.estado.vista) === 'b' && await paso(x) === 'Revisar' && await x.page.locator('.filtro.cat-rev.activo').count() === 1,
    '«Comprobar cambios» desde Inicio lleva a Soundeo, paso «Revisar», con la lista «Por revisar»');
  t = await x.page.locator('.lista:not(.mapa)').innerText();
  es(/Dudosas: 1/.test(t) && /Midnigth Train/.test(t) && /Con aviso: \d/.test(t) && /Paper Lanterns/.test(t) && !/Cobalt Avenue/.test(t), '«Por revisar» junta las dudosas y las seguras con aviso, y nada más');
  es(x.mundo.escrituras.length === 0 && await x.page.locator('#sincb-conf').count() === 0, 'comprobar no escribe nada ni prepara nada mientras haya algo que revisar');
  const barra = await x.page.locator('.accion-fija').boundingBox(), vh = x.page.viewportSize().height;
  es(await boton(x.page, 'Seguir a confirmar').isEnabled() && barra && barra.y + barra.height <= vh + 1 && barra.y > vh / 2, '«Seguir a confirmar» va en una barra fija abajo, a la vista');
  const revIds = await x.page.evaluate(() => window.SS.estado.simB.unicas.filter(u => u.estado === 'duda' || (u.estado === 'add' && !u.porTi && u.elegida && (u.elegida.r.riesgo || 0) > 0)).map(u => u.sx.id));
  // los pasos: a confirmar y vuelta
  await boton(x.page, 'Seguir a confirmar').click();
  await x.page.waitForSelector('#sincb-conf');
  es(await paso(x) === 'Confirmar' && await x.page.locator('#sincb-conf input.marca:checked').count() === 0 && /Nada viene marcado/.test(await x.page.locator('#sincb-conf').innerText()), 'en «Confirmar» no viene nada marcado, y lo dice');
  const conf = x.page.locator('#sincb-conf .acciones .btn', { hasText: /^Confirmar/ });
  const cb = await conf.boundingBox();
  es(await conf.isDisabled() && cb && cb.y + cb.height <= vh + 1, 'el botón de confirmar va fijo abajo y apagado mientras no haya nada marcado');
  es(!/Antes de escribir se guarda una copia/.test(await x.page.locator('#sincb-conf').innerText()), 'las reglas de confirmar van plegadas');
  await x.page.locator('#sincb-conf').getByRole('button', { name: 'Qué pasa al confirmar', exact: true }).click();
  es(/Antes de escribir se guarda una copia en Dropbox/.test(await x.page.locator('#sincb-conf').innerText()), 'y se despliegan con «Qué pasa al confirmar»');
  await x.page.getByRole('button', { name: 'Volver a revisar', exact: true }).click();
  es(await paso(x) === 'Revisar' && await x.page.locator('#sincb-conf').count() === 0 && await x.page.evaluate(() => window.SS.estado.planB === null), 'desde «Confirmar» se vuelve a «Revisar» (y lo preparado se descarta)');
  await x.page.getByRole('button', { name: 'Ir a confirmar', exact: true }).click();
  await x.page.waitForSelector('#sincb-conf');
  await boton(x.page, 'Marcar todas').click();
  await conf.click();
  await libre(x);
  es(await paso(x) === 'Hecho' && /Última sincronización \(.*\): de Soundeo completa: añadidas \d+ y quitadas 0/.test(await x.page.locator('#sinc-res').innerText()) && await boton(x.page, 'Comprobar cambios').isEnabled(),
    'tras sincronizar, paso «Hecho»: lo que pasó arriba y «Comprobar cambios» abajo');
  // Inicio lo resume
  await pestana(x.page, 'Inicio');
  es(/Última sincronización \(.*\): de Soundeo completa/.test(await x.page.locator('.ultima').innerText()), 'Inicio dice cuál fue la última sincronización');
  // Más: lo de casi nunca
  await pestana(x.page, 'Más');
  t = await cuerpo(x.page);
  es(['Cuentas y ajustes', 'XML de rekordbox', 'Mapa de playlists', 'Playlists de Soundeo', 'Búsquedas al día', 'Lector de Soundeo', 'Copia completa de Spotify', 'Diagnóstico', 'Qué puede tocar la app'].every(n => t.indexOf(n) >= 0), 'Más tiene cuentas, mapas, tope, lector, copia, diagnóstico y qué puede tocar la app');
  await x.page.getByRole('button', { name: 'Búsquedas al día', exact: true }).click();
  es(await x.page.evaluate(() => window.SS.estado.vista) === 'cuentas' && (await x.page.locator('#tope-busq').boundingBox()).y < vh, '«Búsquedas al día» abre Cuentas y ajustes en su sitio');
  await pestana(x.page, 'Más');
  await x.page.getByRole('button', { name: 'Qué puede tocar la app', exact: true }).click();
  es(/solo deja salir tres cosas/.test(await cuerpo(x.page)) && /user-library-modify/.test(await cuerpo(x.page)), '«Qué puede tocar la app» explica lo mismo que el panel del indicador');
  // los avisos flotan y no tapan los toques
  es(await x.page.evaluate(() => getComputedStyle(document.querySelector('.avisos')).pointerEvents) === 'none' && await x.page.evaluate(() => getComputedStyle(document.querySelector('.avisos')).position) === 'fixed', 'los avisos flotan sin empujar la página y dejan pasar los toques');
  es(x.consola.length === 0, 'sin errores en la consola: ' + x.consola.join(' | '));
  await x.ctx.close();

  // ---------- Sin nada que revisar, «Comprobar» va directo a confirmar (sin marcar nada) ----------
  x = await abre(D.sxFav.filter(f => revIds.indexOf(f.id) < 0));
  await pestana(x.page, 'Soundeo a Spotify');
  await x.page.waitForFunction(() => !!window.SS.estado.sx && !window.SS.sxMirando(), null, { timeout: 15000 });
  await boton(x.page, 'Comprobar cambios').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.simB, null, { timeout: 120000 });
  es(await x.page.locator('#sincb-conf').count() === 1 && await paso(x) === 'Confirmar' && await x.page.locator('#sincb-conf input.marca:checked').count() === 0 && x.mundo.escrituras.length === 0,
    'sin dudosas, avisos ni quitadas a mano, «Comprobar» enseña ya la pantalla de confirmar, sin nada marcado y sin enviar nada');
  await boton(x.page, 'Marcar todas').click();
  await x.page.locator('#sincb-conf .acciones .btn', { hasText: /^Confirmar/ }).click();
  await libre(x);
  await boton(x.page, 'Comprobar cambios').click();
  await x.page.waitForFunction(() => !window.SS.estado.tarea && !!window.SS.estado.simB, null, { timeout: 120000 });
  es(await paso(x) === 'Revisar' && await x.page.locator('#sincb-conf').count() === 0 && await x.page.locator('.filtro.cat-add.activo').count() === 1 && (await numeros(x.page)).add === 0,
    'y con todo al día se queda en «Revisar»: no hay nada que confirmar');
  es(x.consola.length === 0, 'sin errores en la consola: ' + x.consola.join(' | '));
  await x.ctx.close();
}

(async () => {
  const exe = process.env.CHROME;
  navegador = await chromium.launch(exe ? { executablePath: exe } : {});
  if (SALIDA) fs.mkdirSync(SALIDA, { recursive: true });
  try {
    // SOLO=escritura pasa solo las pruebas de la sincronización (unos minutos menos); SOLO=tope, las del tope de
    // búsquedas; SOLO=soundeo, las del lector y la simulación de B; SOLO=sincb, las de sincronizar B (con las de ordenar);
    // SOLO=orden, solo las de ordenar las tres de Soundeo (v0.7.1); SOLO=estrella, las de «Quitar ★»; SOLO=quitaa, las de quitar de NS/OG lo movido en rekordbox (v0.8.0); sin SOLO se pasa todo.
    const SOLO = process.env.SOLO || '';
    // SOLO=flujo pasa solo los tres flujos completos; SOLO=casos, los casos sueltos; SOLO=pantalla, los de la pantalla (v0.7.0).
    if (!SOLO || SOLO === 'flujo') {
      await flujoCompleto('Flujo completo en escritorio', { viewport: { width: 1100, height: 800 } }, '-pc');
      await flujoCompleto('Flujo completo emulando iPhone', Object.assign({}, devices['iPhone 14'], { defaultBrowserType: undefined }), '-iphone');
      await flujoCompleto('Flujo completo en modo oscuro', { viewport: { width: 900, height: 800 }, colorScheme: 'dark' }, '-oscuro');
    }
    if (!SOLO || SOLO === 'casos') await casos();
    if (!SOLO || SOLO === 'tope') await casosTope();
    if (!SOLO || SOLO === 'soundeo') await casosSoundeo();
    if (!SOLO || SOLO === 'sincb') await casosSincB();
    if (SOLO === 'orden') await casosSincB(true);
    if (!SOLO || SOLO === 'estrella') await casosEstrella();
    if (!SOLO || SOLO === 'escritura') await casosSinc();
    if (!SOLO || SOLO === 'quitaa') await casosQuitaA();
    if (!SOLO || SOLO === 'pantalla') await casosPantalla();
  } catch (e) { mal++; console.log('  ERROR en las pruebas: ' + (e.stack || e)); }
  await navegador.close();
  console.log('Extremo a extremo: ' + ok + ' comprobaciones bien, ' + mal + ' mal.');
  process.exit(mal ? 1 : 0);
})();
