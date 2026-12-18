/* Spotify, Dropbox y Soundeo de mentira para las pruebas. Se enchufan al navegador de Playwright:
   la app cree que habla con los servicios reales y aquí se apunta todo lo que pide. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('../core.js');
const D = require('./datos.js');

const SITIO = 'https://santi7guti.github.io/synchrosound/';
const RAIZ = path.join(__dirname, '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Dropbox-API-Result, Retry-After' };
// Spotify, como el de verdad en las pruebas con cuentas reales, no deja leer Retry-After desde el navegador (salvo que la prueba lo pida).
const CORS_SP = { 'access-control-allow-origin': '*' };
const s256 = v => crypto.createHash('sha256').update(v).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class Mundo {
  constructor(opc) {
    this.opc = Object.assign({
      scopeSpotify: null,        // null = lo que se pidió
      // corte: {desde, cuota, retry, expone, rutas}: a partir de la petición nº «desde» a la API, Spotify responde 429.
      //   cuota: el cuerpo lleva reason QUOTA_EXCEEDED; retry: segundos de Retry-After; expone: el navegador puede leerla;
      //   rutas: si se da, solo se cortan esas rutas (p. ej. ['/me/playlists']; con '*' al final, las que empiezan así),
      //   porque Spotify corta por grupos de llamadas: el perfil puede responder y las playlists no.
      corte: null,
      maxPagina: 30,             // Spotify da como mucho estas por página aunque se pidan más
      prohibido: false,          // todas las lecturas de Spotify dan 403 (cuenta no dada de alta)
      // escritura: null = Spotify acepta las escrituras bien hechas. {estado, mensaje, cuota, red, llega}: responde con
      //   ese estado (429 con cuota = QUOTA_EXCEEDED), o con red:true corta la conexión; con llega:true la canción
      //   se añade igualmente (la escritura llegó aunque la respuesta diga otra cosa o no llegue).
      //   Sin «estado» ni «red», la escritura se acepta (201) con estas variantes, para probar lo que la app comprueba
      //   después: {parcial: n} solo añade las n primeras; {doble: true} las añade dos veces; {oculta: n} las n lecturas
      //   siguientes de esa playlist aún enseñan lo de antes; {espera: ms} tarda en responder; {cuelga: true} la añade
      //   y no responde nunca (como si la página se cerrase a mitad); {sinCuerpo: true} responde 201 sin cuerpo.
      //   Con «llega», {oculta: n} vale también cuando la respuesta falla.
      escritura: null,
      // quita: lo mismo para las peticiones de quitar (DELETE /playlists/{id}/items con {items: [{uri}]}): null = se
      //   aceptan (200) y salen todas las copias de cada canción. {estado, mensaje, red, llega}: como en «escritura»;
      //   {parcial: n} solo quita las n primeras; {oculta: n} las n lecturas siguientes aún enseñan lo de antes.
      quita: null,
      // orden: lo mismo para las peticiones de ordenar (PUT /playlists/{id}/items con {uris}, que sustituye la lista
      //   entera): null = se aceptan (200). {estado, mensaje, red, llega}: como en «escritura»; {oculta: n} las n
      //   lecturas siguientes aún enseñan lo de antes; {pierde: n} Spotify «se come» las n primeras (para ver que la
      //   app lo nota y lo dice).
      orden: null,
      itemsFallaTrasEscribir: null, // un código (403…): tras la primera escritura, leer cualquier playlist falla con él
      listaAtrasada: false,      // la lista de playlists sigue dando el sello y el total de antes de escribir
      playlists: null,           // null = las comunes de datos.js; si no, una copia propia (D.copiaBiblio())
      subidaFalla: null,         // expresión regular: las subidas a Dropbox cuya ruta la cumpla responden 400
      xml: D.xml(),
      // soundeo: el Soundeo de mentira (ver sxPagina). {sesion, fav, dow, porPagina, filtros, falla}:
      //   fav = [{id, texto, dur, estado}] (estado 0 sin descargar, 1 descargada, 2 sin publicar); dow = [ids];
      //   filtros: 'fav' | 'dow' = esa lista llega con un filtro puesto; falla: {lista, pagina, estado} = esa página responde así.
      //   favor: cómo responde la llamada de la estrella (POST /tracks/favor/<id>, un interruptor: quita si la tiene, da si no).
      //     null = bien. {rechaza: 'mensaje'} = success false; {estado: n} = ese error HTTP; {red: true} = se corta;
      //     {llega: true} (con estado o red) = aun así el cambio se hace; {noJson: true} = hace el cambio y responde HTML;
      //     {sinEfecto: true} = dice que sí y no cambia nada; {carrera: true} = justo antes alguien le quitó la estrella.
      soundeo: null,
    }, opc || {});
    this.sx = Object.assign({ sesion: true, fav: D.sxFav, dow: D.sxDow, porPagina: 100, filtros: null, falla: null, favor: null }, this.opc.soundeo || {});
    this.sx.fav = this.sx.fav.slice(); // copia propia: la llamada de la estrella la cambia
    this.sxPet = [];             // todo lo que llega a soundeo.com: 'GET /account/favorites?page=2'
    this.sxFavor = [];           // cada llamada de la estrella: {id, antes (tenía estrella), cab: {xrw, tipo}, cuerpo}
    this.playlists = this.opc.playlists || D.playlists;
    this.escrituras = [];        // todo lo que llega a la API de Spotify y no es GET: {metodo, ruta, q, cuerpo, tipo}
    this.eventos = [];           // en orden: 'sp GET /v1/…', 'sp POST /v1/…' y 'db sube /ruta' (para saber qué fue antes)
    this.scopeDe = new Map();    // token de Spotify -> permisos con los que se emitió
    this.scopeSp = '';           // permisos concedidos en la última autorización de Spotify
    this.peticiones = [];        // {host, metodo, ruta, q}
    this.fuera = [];             // peticiones a sitios no previstos
    this.spotifyNoGet = [];
    this.busquedas = 0;
    this.spGets = 0;             // peticiones GET a la API de Spotify que llegan con token válido
    this.sp429 = 0;              // cuántas se han respondido con 429
    this.itemsDe = {};           // id de playlist -> veces que se ha pedido su contenido
    this.autoriza = {};          // parámetros del último /authorize por proveedor
    this.retos = {};             // code -> {reto, prov}
    this.tokens = { sp: new Set(), db: new Set() };
    this.refrescos = { sp: 0, db: 0 };
    this.nTok = 0;
    this.dbEndpoints = new Set();
    this.archivos = new Map();   // ruta en minúsculas -> {ruta, texto, rev, fecha}
    this.nRev = 0;
    if (this.opc.xml != null) this.pon('/rekordbox.xml', this.opc.xml, '2026-11-23T13:05:00Z');
    this.pon('/Notas.txt', 'esto no es un xml', '2026-11-01T10:00:00Z');
  }
  pon(ruta, texto, fecha) {
    this.nRev++;
    const a = { ruta, texto, rev: 'rev' + String(this.nRev).padStart(9, '0'), fecha: fecha || new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
    this.archivos.set(ruta.toLowerCase(), a);
    return a;
  }
  meta(a) {
    return { '.tag': 'file', name: a.ruta.split('/').pop(), path_display: a.ruta, path_lower: a.ruta.toLowerCase(), id: 'id:' + a.rev,
      client_modified: a.fecha, server_modified: a.fecha, rev: a.rev, size: Buffer.byteLength(a.texto, 'utf8') };
  }
  // Una página de favoritos o descargas con el mismo marcado que la web de verdad (visto el 27 nov 2026). [html, estado]
  sxPagina(cual, pagina) {
    const X = this.sx, esFav = cual === 'favorites';
    const e = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const porId = new Map(X.fav.map(f => [f.id, f]));
    const lista = esFav ? X.fav : X.dow.map(id => porId.get(id) || { id, texto: 'Alguien - Descargada Sin Estrella ' + id + ' (Original Mix)', dur: 200, estado: 1, sinEstrella: true });
    const total = Math.max(1, Math.ceil(lista.length / X.porPagina));
    const falla = X.falla && X.falla.lista === cual && X.falla.pagina === pagina ? X.falla.estado : 0;
    if (falla) return ['<!DOCTYPE html><html><body><h1>Error</h1></body></html>', falla];
    if (pagina > total) return ['<!DOCTYPE html><html><head><title>Page not found » Soundeo</title></head><body><a href="/account/logout">Logout</a><h1>404</h1></body></html>', 404];
    const mmss = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    const item = f => {
      const baj = esFav ? f.estado === 1 : true;
      return '<div class="trackitem" data-track-id="' + f.id + '"> <div class="vis listened">&nbsp;</div> <a href="/release/disco-' + f.id + '.html"><span class="cover cover-30"></span></a>' +
        ' <button class="action stop" data-track-url="https://preview.example/' + f.id + '.mp3" data-track-id="' + f.id + '">&nbsp;</button>' +
        ' <div class="info"> <strong> <a href="/track/cancion-' + f.id + '.html">' + e(f.texto) + '</a> </strong> <time>' + mmss(f.dur) + '</time>' +
        ' <span> <a href="/release/disco-' + f.id + '.html">Disco</a> <i>by</i> <a href="/list/releases?labelFilter=1">Sello</a> <i>at</i> 2026-11-01 <i>in</i> <a href="/list/tracks?genreFilter=5">House</a> </span> </div>' +
        ' <button class="favorites' + (f.sinEstrella ? '' : ' favored') + '" data-track-id="' + f.id + '"></button>' +
        (f.estado === 2 && esFav
          ? ' <div class="vote" data-track-id="' + f.id + '"> <button class="ico">&nbsp;</button> <span class="number">1 | </span> <span class="link">Unvote</span> </div>'
          : ' <div class="download ' + (baj ? 'downloaded' : '') + '"> <a href="javascript:void(0);" class="track-download-lnk" data-track-id="' + f.id + '" data-track-format="1"> <span>MP3</span> <span>11.07 MB</span> </a>' +
            ' <a href="javascript:void(0);" class="track-download-lnk" data-track-id="' + f.id + '" data-track-format="3"> <span>AIFF</span> <span>48.09 MB</span> </a> </div>') + ' </div>';
    };
    const conFiltro = X.filtros === (esFav ? 'fav' : 'dow');
    const pags = total > 1 ? Array.from({ length: total }, (_, i) => i + 1).map(n => n === pagina ? '<li class="active"><a>' + n + '</a></li>' : '<li class=""><a href="/account/' + cual + '?page=' + n + '">' + n + '</a></li>').join('') : '';
    return ['<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + (esFav ? 'My Favorites' : 'My Downloads') + ' » Soundeo</title></head><body>' +
      '<div class="header"><a href="/account/logout">Logout</a></div>' +
      '<div class="filter-block" id="searchFilter"> <input type="text" placeholder="Input 3+ symbols..." name="searchFilter" value="" class="text"> </div>' +
      '<div class="filter-block" id="genreFilter"> <select name="genreFilter" multiple="multiple"> <option value="5"> House </option> <option value="12"' + (conFiltro ? ' selected="selected"' : '') + '> Deep House </option> </select>' +
      (conFiltro ? '<a href="#" class="filter-reset pull-right dashed" data-filters="genreFilter">reset</a>' : '') + ' </div>' +
      '<div id="bpmFilter" class="filter-block" data-min="0" data-max="260"> From<input type="text" class="min text" value="0"> to<input type="text" class="max text" value="260"> </div>' +
      '<div class="folder"> <div class="rand-faq"> <a href="/faq">FAQ</a> </div> <h2> ' + (esFav ? 'My Favorites' : 'My Downloads') + ' </h2> ' +
      lista.slice((pagina - 1) * X.porPagina, pagina * X.porPagina).map(item).join(' ') + ' </div>' +
      '<div class="pagination"> <ul> ' + pags + ' </ul> </div></body></html>', 200];
  }
  emiteToken(prov, scope) { const t = prov + '-acceso-' + (++this.nTok) + '-' + crypto.randomBytes(6).toString('hex'); this.tokens[prov].add(t); if (prov === 'sp') this.scopeDe.set(t, scope || ''); return t; }

  async instala(contexto) {
    await contexto.route('**/*', ruta => this.atiende(ruta).catch(e => { console.log('  (error en el servicio falso: ' + e.message + ')'); return ruta.abort(); }));
  }
  async atiende(ruta) {
    const req = ruta.request(), u = new URL(req.url()), metodo = req.method();
    this.peticiones.push({ host: u.host, metodo, ruta: u.pathname, q: u.search });
    const json = (o, estado, cab) => ruta.fulfill({ status: estado || 200, headers: Object.assign({ 'content-type': 'application/json' }, CORS, cab || {}), body: JSON.stringify(o) });

    if (req.url().startsWith(SITIO)) {
      let rel = u.pathname.slice('/synchrosound/'.length) || 'index.html';
      if (['index.html', 'app.js', 'core.js', 'styles.css', 'version.json', 'userscript/synchrosound-lector.user.js', 'userscript/synchrosound-lector.app.js'].indexOf(rel) < 0) return ruta.fulfill({ status: 404, body: 'no' });
      return ruta.fulfill({ status: 200, headers: Object.assign({ 'content-type': TIPOS[path.extname(rel)] }, CORS), body: fs.readFileSync(path.join(RAIZ, rel)) });
    }
    // ---- Soundeo ----
    if (u.host === 'soundeo.com') {
      this.sxPet.push(metodo + ' ' + u.pathname + u.search);
      const html = (cuerpo, estado) => ruta.fulfill({ status: estado || 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: cuerpo });
      const m = /^\/account\/(favorites|downloads)$/.exec(u.pathname);
      const mf = /^\/tracks\/favor\/(\d+)$/.exec(u.pathname);
      if (metodo === 'POST' && mf && !u.search) {
        const id = Number(mf[1]), F = this.sx.favor || {}, X = this.sx;
        const tiene = () => X.fav.some(f => f.id === id);
        const cab = req.headers();
        this.sxFavor.push({ id, antes: tiene(), cab: { xrw: cab['x-requested-with'] || '', tipo: cab['content-type'] || '' }, cuerpo: req.postData() || '' });
        // el interruptor de Soundeo: si tiene estrella se la quita; si no, se la da
        const cambia = () => {
          if (tiene()) { X.fav = X.fav.filter(f => f.id !== id); return 'unfavored'; }
          X.fav = X.fav.concat([{ id, texto: 'Alguien - Estrella Dada Sin Querer ' + id + ' (Original Mix)', dur: 200, estado: 0 }]);
          return 'favored';
        };
        if (!X.sesion) return json({ success: false, message: 'Please <a href="/account/logoreg">log in</a> first' });
        if (F.rechaza) return json({ success: false, message: F.rechaza });
        if (F.sinEfecto) return json({ success: true, result: 'unfavored' });
        if (F.carrera) X.fav = X.fav.filter(f => f.id !== id);
        if (F.red) { if (F.llega) cambia(); return ruta.abort('connectionreset'); }
        if (F.estado) { if (F.llega) cambia(); return ruta.fulfill({ status: F.estado, headers: { 'content-type': 'text/html; charset=utf-8' }, body: '<!DOCTYPE html><html><body><h1>Error</h1></body></html>' }); }
        const res = cambia();
        if (F.noJson) return html('<!DOCTYPE html><html><body>ok</body></html>');
        return json({ success: true, result: res, header: '<span id="span-favorites">' + X.fav.length + '</span>' });
      }
      if (metodo !== 'GET') return json({ success: true, result: 'favored' }); // cualquier otra cosa que no sea leer queda apuntada en sxPet
      if (m) {
        if (!this.sx.sesion) return ruta.fulfill({ status: 302, headers: { location: 'https://soundeo.com/account/logoreg' } });
        return html.apply(null, this.sxPagina(m[1], parseInt(u.searchParams.get('page') || '1', 10) || 1));
      }
      return html('<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Soundeo</title></head><body><h1>Soundeo</h1><a href="/account/logoreg">Login</a></body></html>', u.pathname === '/account/logoreg' || u.pathname === '/' ? 200 : 404);
    }
    // ---- inicio de sesión ----
    if ((u.host === 'accounts.spotify.com' && u.pathname === '/authorize') || (u.host === 'www.dropbox.com' && u.pathname === '/oauth2/authorize')) {
      const prov = u.host === 'www.dropbox.com' ? 'db' : 'sp';
      const p = Object.fromEntries(u.searchParams);
      this.autoriza[prov] = p;
      const code = prov + '-code-' + crypto.randomBytes(5).toString('hex');
      this.retos[code] = { reto: p.code_challenge, prov, redirect: p.redirect_uri, scope: p.scope || '' };
      const vuelta = new URL(p.redirect_uri);
      if (this.opc.denegar === prov) vuelta.searchParams.set('error', 'access_denied');
      else vuelta.searchParams.set('code', code);
      vuelta.searchParams.set('state', p.state);
      return ruta.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: '<script>location.replace(' + JSON.stringify(vuelta.toString()) + ')</script>' });
    }
    if ((u.host === 'accounts.spotify.com' && u.pathname === '/api/token') || (u.host === 'api.dropboxapi.com' && u.pathname === '/oauth2/token')) {
      const prov = u.host === 'api.dropboxapi.com' ? 'db' : 'sp';
      const p = Object.fromEntries(new URLSearchParams(req.postData() || ''));
      if (p.client_secret) return json({ error: 'la_app_no_debe_mandar_secretos' }, 400);
      if (p.grant_type === 'authorization_code') {
        const r = this.retos[p.code];
        if (!r || r.prov !== prov || s256(p.code_verifier || '') !== r.reto || p.redirect_uri !== r.redirect) return json({ error: 'invalid_grant' }, 400);
        delete this.retos[p.code];
        const scope = prov === 'sp' ? (this.opc.scopeSpotify || r.scope) : 'account_info.read files.content.read files.content.write files.metadata.read';
        if (prov === 'sp') this.scopeSp = scope;
        return json({ access_token: this.emiteToken(prov, scope), token_type: 'Bearer', scope, expires_in: prov === 'sp' ? 3600 : 14400, refresh_token: prov + '-refresco-secreto' });
      }
      if (p.grant_type === 'refresh_token' && p.refresh_token === prov + '-refresco-secreto') {
        this.refrescos[prov]++;
        // Al renovar, Spotify mantiene los permisos que se concedieron al autorizar.
        const sc = prov === 'sp' ? (this.opc.scopeSpotify || this.scopeSp || 'playlist-read-private playlist-read-collaborative user-library-read') : '';
        const o = { access_token: this.emiteToken(prov, sc), token_type: 'Bearer', expires_in: prov === 'sp' ? 3600 : 14400 };
        if (prov === 'sp') o.scope = sc;
        return json(o);
      }
      return json({ error: 'invalid_grant' }, 400);
    }
    // ---- API de Spotify ----
    if (u.host === 'api.spotify.com') {
      const tok = (req.headers().authorization || '').replace(/^Bearer /, '');
      if (metodo !== 'OPTIONS') this.eventos.push('sp ' + metodo + ' ' + u.pathname);
      if (metodo !== 'GET') {
        // Escrituras. Se apunta todo lo que llega; solo se atiende «añadir canciones a una playlist propia» y «quitarlas», con el permiso que toca.
        this.spotifyNoGet.push(metodo + ' ' + u.pathname);
        const cuerpo = req.postData() || '';
        this.escrituras.push({ metodo, ruta: u.pathname, q: u.search, cuerpo, tipo: req.headers()['content-type'] || '' });
        if (!this.tokens.sp.has(tok)) return json({ error: { status: 401, message: 'The access token expired' } }, 401);
        const prohibe = msg => json({ error: { status: 403, message: msg || 'Forbidden' } }, 403);
        const mw = u.pathname.match(/^\/v1\/playlists\/([^/]+)\/items$/);
        if ((metodo !== 'POST' && metodo !== 'DELETE' && metodo !== 'PUT') || !mw) return prohibe();
        const pw = this.playlists.find(x => x.id === mw[1]);
        if (!pw) return json({ error: { status: 404, message: 'Not found' } }, 404);
        const permisos = (this.scopeDe.get(tok) || '').split(' ');
        if (permisos.indexOf(pw.public ? 'playlist-modify-public' : 'playlist-modify-private') < 0) return prohibe('Insufficient client scope');
        if (pw.owner.id !== D.YO.id) return prohibe();
        if (metodo === 'DELETE') {
          let its = null;
          try { its = JSON.parse(cuerpo).items; } catch (e) { its = null; }
          if (!Array.isArray(its) || !its.length || its.length > 100 || !its.every(x => x && typeof x.uri === 'string')) return json({ error: { status: 400, message: 'Bad request' } }, 400);
          const quitaDe = lista => { const fuera = new Set(lista.map(x => x.uri)); pw.pistas = pw.pistas.filter(e => !fuera.has(e.t.uri)); pw.snapshot_id += 'd'; };
          const q = this.opc.quita;
          if (!q || (q.estado == null && !q.red)) {
            const viejas = pw.pistas.slice();
            quitaDe(q && q.parcial != null ? its.slice(0, q.parcial) : its);
            if (q && q.oculta) pw.oculta = { n: q.oculta, pistas: viejas, sirve: false };
            return json({ snapshot_id: pw.snapshot_id }, 200);
          }
          if (q.llega) quitaDe(its);
          if (q.red) return ruta.abort('connectionreset');
          if (q.estado === 429) { this.sp429++; return ruta.fulfill({ status: 429, headers: Object.assign({ 'content-type': 'application/json' }, CORS_SP), body: JSON.stringify({ error: { status: 429, message: 'Too many requests' } }) }); }
          return json({ error: { status: q.estado, message: q.mensaje || 'Forbidden' } }, q.estado);
        }
        const pista = uri => ({ added_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), t: D.catalogo.find(c => c.uri === uri) || { id: uri.split(':').pop(), uri, type: 'track', name: 'Desconocida', artists: [], duration_ms: 0 } });
        if (metodo === 'PUT') {
          // Sustituir la lista entera por la que llega (así reordena la app): las que ya estaban conservan su fecha.
          let b = null;
          try { b = JSON.parse(cuerpo); } catch (e) { b = null; }
          const us = b && b.uris;
          if (!b || !Array.isArray(us) || us.length > 100 || Object.keys(b).some(k => k !== 'uris')) return json({ error: { status: 400, message: 'Bad request' } }, 400);
          const pone = () => {
            const quedan = pw.pistas.slice();
            pw.pistas = us.map(uri => { const i = quedan.findIndex(e => e.t.uri === uri); return i >= 0 ? quedan.splice(i, 1)[0] : pista(uri); });
            pw.snapshot_id += 'o';
          };
          const o = this.opc.orden;
          if (!o || (o.estado == null && !o.red)) {
            const viejas = pw.pistas.slice();
            pone();
            if (o && o.pierde) pw.pistas = pw.pistas.slice(o.pierde);
            if (o && o.oculta) pw.oculta = { n: o.oculta, pistas: viejas, sirve: false };
            return json({ snapshot_id: pw.snapshot_id }, 200);
          }
          if (o.llega) pone();
          if (o.red) return ruta.abort('connectionreset');
          return json({ error: { status: o.estado, message: o.mensaje || 'Forbidden' } }, o.estado);
        }
        let uris = null, pos = null;
        try { const b = JSON.parse(cuerpo); uris = b.uris; pos = b.position == null ? null : b.position; } catch (e) { uris = null; }
        if (!Array.isArray(uris) || !uris.length || uris.length > 100) return json({ error: { status: 400, message: 'Bad request' } }, 400);
        if (pos != null && !(Number.isInteger(pos) && pos >= 0 && pos <= pw.pistas.length)) return json({ error: { status: 400, message: 'Index out of bounds' } }, 400);
        const aplica = () => {
          const nuevas = uris.map(pista);
          if (pos == null) pw.pistas.push(...nuevas); else pw.pistas.splice(pos, 0, ...nuevas);
          pw.snapshot_id += 'w';
        };
        const esc = this.opc.escritura;
        if (!esc || (esc.estado == null && !esc.red)) {
          const viejas = pw.pistas.slice(), selloViejo = pw.snapshot_id;
          if (esc && esc.parcial != null) uris = uris.slice(0, esc.parcial);
          aplica();
          if (esc && esc.doble) aplica();
          if (esc && esc.oculta) pw.oculta = { n: esc.oculta, pistas: viejas, sirve: false };
          if (this.opc.listaAtrasada && !pw.enLista) pw.enLista = { snapshot_id: selloViejo, total: viejas.length };
          if (esc && esc.cuelga) return new Promise(() => {});
          if (esc && esc.espera) await new Promise(r => setTimeout(r, esc.espera));
          if (esc && esc.sinCuerpo) return ruta.fulfill({ status: 201, headers: CORS_SP, body: '' });
          // trasAnadir (v0.8.0): algo que pasa en Spotify justo después de un POST aceptado (p. ej. otra playlist cambia a mano).
          if (typeof this.opc.trasAnadir === 'function') this.opc.trasAnadir(this, pw);
          return json({ snapshot_id: pw.snapshot_id }, 201);
        }
        if (esc.llega) {
          const viejas = pw.pistas.slice();
          aplica();
          if (esc.oculta) pw.oculta = { n: esc.oculta, pistas: viejas, sirve: false };
        }
        if (esc.red) return ruta.abort('connectionreset');
        if (esc.estado === 429) {
          this.sp429++;
          const c429 = { error: { status: 429, message: 'Too many requests' } };
          if (esc.cuota) c429.error.reason = 'QUOTA_EXCEEDED';
          return ruta.fulfill({ status: 429, headers: Object.assign({ 'content-type': 'application/json' }, CORS_SP), body: JSON.stringify(c429) });
        }
        return json({ error: { status: esc.estado, message: esc.mensaje || 'Forbidden' } }, esc.estado);
      }
      if (!this.tokens.sp.has(tok)) return json({ error: { status: 401, message: 'The access token expired' } }, 401);
      this.spGets++;
      const ct = this.opc.corte, ruta_ = u.pathname.replace(/^\/v1/, '');
      const cortada = ct && (!ct.rutas || ct.rutas.some(r => (r.slice(-1) === '*' ? ruta_.indexOf(r.slice(0, -1)) === 0 : ruta_ === r)));
      if (cortada && this.spGets >= ct.desde) {
        this.sp429++;
        const cuerpo = { error: { status: 429, message: ct.cuota ? 'Too many requests' : 'API rate limit exceeded' } };
        if (ct.cuota) cuerpo.error.reason = 'QUOTA_EXCEEDED';
        const cab = Object.assign({ 'content-type': 'application/json' }, ct.expone ? CORS : CORS_SP);
        if (ct.retry != null) cab['retry-after'] = String(ct.retry);
        return ruta.fulfill({ status: 429, headers: cab, body: JSON.stringify(cuerpo) });
      }
      if (this.opc.prohibido) return json({ error: { status: 403, message: 'User not registered in the Developer Dashboard' } }, 403);
      const lim = Math.min(parseInt(u.searchParams.get('limit') || '20', 10), this.opc.maxPagina), off = parseInt(u.searchParams.get('offset') || '0', 10);
      const pagina = (todos, f) => ({ href: req.url(), items: todos.slice(off, off + lim).map(f), limit: lim, offset: off, total: todos.length, next: off + lim < todos.length ? 'https://api.spotify.com/v1/siguiente' : null, previous: null });
      if (ruta_ === '/me') return json(D.YO);
      if (ruta_ === '/me/playlists') {
        return json(pagina(this.playlists, p => {
          const o = { id: p.id, name: p.name, owner: p.owner, collaborative: p.collaborative, public: p.public, description: p.description, snapshot_id: p.enLista ? p.enLista.snapshot_id : p.snapshot_id, type: 'playlist', uri: 'spotify:playlist:' + p.id };
          if (p.owner.id === D.YO.id) o.items = { href: 'https://api.spotify.com/v1/playlists/' + p.id + '/items', total: p.enLista ? p.enLista.total : p.pistas.length };
          return o;
        }));
      }
      let m = ruta_.match(/^\/playlists\/([^/]+)\/items$/);
      if (m) {
        const p = this.playlists.find(x => x.id === m[1]);
        if (!p) return json({ error: { status: 404, message: 'Not found' } }, 404);
        if (p.owner.id !== D.YO.id) return json({ error: { status: 403, message: 'Forbidden' } }, 403);
        this.itemsDe[p.id] = (this.itemsDe[p.id] || 0) + 1;
        if (this.opc.itemsFallaTrasEscribir && this.escrituras.length) return json({ error: { status: this.opc.itemsFallaTrasEscribir, message: 'Forbidden' } }, this.opc.itemsFallaTrasEscribir);
        // «oculta»: cada lectura completa (empieza en offset 0) gasta una de las que aún enseñan lo de antes
        if (p.oculta && off === 0) { p.oculta.sirve = p.oculta.n > 0; if (p.oculta.sirve) p.oculta.n--; }
        if (p.oculta && p.oculta.sirve) return json(pagina(p.oculta.pistas, e => ({ added_at: e.added_at, added_by: { id: D.YO.id }, is_local: false, item: e.t })));
        return json(pagina(p.pistas, e => ({ added_at: e.added_at, added_by: { id: D.YO.id }, is_local: false, item: e.t })));
      }
      if (/^\/playlists\/[^/]+\/tracks$/.test(ruta_)) return json({ error: { status: 403, message: 'Forbidden' } }, 403); // retirado en 2026
      if (ruta_ === '/me/tracks') return json(pagina(D.likes, e => ({ added_at: e.added_at, track: e.t })));
      if (ruta_ === '/search') {
        this.busquedas++;
        if (parseInt(u.searchParams.get('limit') || '5', 10) > 10) return json({ error: { status: 400, message: 'Invalid limit' } }, 400);
        if (!(u.searchParams.get('q') || '').trim()) return json({ error: { status: 400, message: 'No search query' } }, 400);
        const qt = C.norm(u.searchParams.get('q') || '').split(' ').filter(Boolean);
        const res = D.catalogo.filter(t => !t.soloConExtended || qt.indexOf('extended') >= 0).map(t => {
          const texto = ' ' + C.norm(t.name + ' ' + t.artists.map(a => a.name).join(' ')) + ' ';
          return { t, f: qt.filter(x => texto.indexOf(x.length >= 4 ? x : ' ' + x + ' ') >= 0).length / (qt.length || 1) };
        }).filter(x => x.f >= 0.6).sort((a, b) => b.f - a.f).slice(0, 10).map(x => x.t);
        return json({ tracks: { href: req.url(), items: res, limit: 10, offset: 0, total: res.length, next: null, previous: null } });
      }
      return json({ error: { status: 404, message: 'Service not found' } }, 404);
    }
    // ---- API de Dropbox ----
    if (u.host === 'api.dropboxapi.com' || u.host === 'content.dropboxapi.com') {
      const ep = u.pathname.replace(/^\/2\//, '');
      this.dbEndpoints.add(ep);
      const tok = (req.headers().authorization || '').replace(/^Bearer /, '');
      if (!this.tokens.db.has(tok)) return json({ error_summary: 'expired_access_token/', error: { '.tag': 'expired_access_token' } }, 401);
      const noEsta = () => json({ error_summary: 'path/not_found/..', error: { '.tag': 'path', path: { '.tag': 'not_found' } } }, 409);
      if (u.host === 'api.dropboxapi.com') {
        const arg = JSON.parse(req.postData() || 'null');
        if (ep === 'users/get_current_account') return json({ account_id: 'dbid:x', name: { display_name: 'Cuenta de Prueba' }, email: 'no-debe-salir@ejemplo.test' });
        if (ep === 'files/list_folder') {
          if (this.opc.sinPermisoLista) return json({ error_summary: 'missing_scope/.', error: { '.tag': 'missing_scope', required_scope: 'files.metadata.read' } }, 401);
          const base = (arg.path || '').toLowerCase();
          const todos = Array.from(this.archivos.values()).filter(a => a.ruta.toLowerCase().startsWith(base + '/') && (arg.recursive || a.ruta.slice(base.length + 1).indexOf('/') < 0));
          if (base && !todos.length) return noEsta();
          return json({ entries: todos.map(a => this.meta(a)), cursor: 'c', has_more: false });
        }
        if (ep === 'files/get_metadata') { const a = this.archivos.get((arg.path || '').toLowerCase()); return a ? json(this.meta(a)) : noEsta(); }
        return json({ error_summary: 'endpoint_no_previsto/' + ep }, 400);
      }
      const arg = JSON.parse(req.headers()['dropbox-api-arg'] || 'null');
      if (ep === 'files/download') {
        const a = this.archivos.get((arg.path || '').toLowerCase());
        if (!a) return noEsta();
        return ruta.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'application/octet-stream', 'dropbox-api-result': JSON.stringify(this.meta(a)).replace(/[\u007f-￿]/g, c => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4)) }, CORS), body: Buffer.from(a.texto, 'utf8') });
      }
      if (ep === 'files/upload') {
        const texto = (req.postDataBuffer() || Buffer.alloc(0)).toString('utf8');
        const modo = typeof arg.mode === 'string' ? arg.mode : arg.mode['.tag'];
        let rutaF = arg.path;
        if (this.opc.subidaFalla && this.opc.subidaFalla.test(rutaF)) return json({ error_summary: 'prueba/subida_rechazada/' }, 400);
        const ya = this.archivos.get(rutaF.toLowerCase());
        const conflicto = () => json({ error_summary: 'path/conflict/file/..', error: { '.tag': 'path', reason: { '.tag': 'conflict' } } }, 409);
        if (modo === 'add' && ya) {
          if (!arg.autorename) return conflicto();
          let n = 1;
          const pt = rutaF.lastIndexOf('.');
          while (this.archivos.has((rutaF.slice(0, pt) + ' (' + n + ')' + rutaF.slice(pt)).toLowerCase())) n++;
          rutaF = rutaF.slice(0, pt) + ' (' + n + ')' + rutaF.slice(pt);
        }
        if (modo === 'update' && (!ya || ya.rev !== arg.mode.update)) return conflicto();
        this.eventos.push('db sube ' + rutaF);
        return json(this.meta(this.pon(rutaF, texto)));
      }
      return json({ error_summary: 'endpoint_no_previsto/' + ep }, 400);
    }
    this.fuera.push(metodo + ' ' + req.url());
    return ruta.abort();
  }
}
module.exports = { Mundo, SITIO };
