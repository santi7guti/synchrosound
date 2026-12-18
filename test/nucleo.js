/* Pruebas del núcleo (buscador de coincidencias). Uso: node test/nucleo.js */
'use strict';
const C = require('../core.js');
const D = require('./datos.js');

let ok = 0, mal = 0;
function es(cond, texto) { if (cond) ok++; else { mal++; console.log('  FALLA: ' + texto); } }
const sp = t => C.descSp(C.minSp(t));
const rb = t => C.descRb(t);
const todo = D.catalogo.map(sp);
const clavePorId = {};
Object.keys(D.cat).forEach(k => { clavePorId[D.cat[k].id] = k; });

// --- normalización ---
es(C.norm('Canción Élégante') === 'cancion elegante', 'acentos');
es(C.norm('Søren') === 'soren', 'ø');
es(C.norm('A.B.C.D.') === 'abcd', 'puntos');
es(C.norm("I'm Here’s") === 'im heres', 'apóstrofos');
es(C.norm('It´s Raining') === 'its raining' && C.norm('It`s Raining') === 'its raining' && C.norm('Itʼs Raining') === 'its raining' && C.norm('It′s') === 'its' && C.norm("It's Raining") === 'its raining',
  'un acento suelto o una prima en lugar del apóstrofo («It´s») no parte la palabra: ' + JSON.stringify(C.norm('It´s Raining')));
es(C.norm('Café´s') === 'cafes' && C.norm('aˊb') === 'ab' && C.norm('Olé') === 'ole', 'y los acentos de verdad siguen igual');
{
  const conTilde = C.descRb(C.sxPista([1, 'A.B.C.D., Lumen - It´s Raining (Marco Tulli Mix )', 300, 0])), conApos = C.descRb(C.sxPista([2, "A.B.C.D., Lumen - It's Raining (Marco Tulli Mix)", 300, 0]));
  es(conTilde.clave === conApos.clave && conTilde.tit.base === 'its raining', 'un favorito escrito con «´» tiene la misma clave que con apóstrofo: ' + conTilde.clave);
  const sp = C.descSp(C.minSp({ id: 'a'.repeat(22), uri: 'spotify:track:' + 'a'.repeat(22), name: "It's Raining - Marco Tulli Mix", artists: [{ name: 'A.B.C.D.' }, { name: 'Lumen' }, { name: 'Marco Tulli' }], duration_ms: 300000, album: { name: 'x' } }));
  es(C.puntua(conTilde, sp).clase === 'seguro', 'y empareja con la canción de Spotify escrita con apóstrofo: ' + JSON.stringify(C.puntua(conTilde, sp).clase));
  es(conTilde.claveVieja === 'abcd lumen|it s raining marco tulli mix' && conApos.claveVieja === undefined && C.descRb({ id: 1, artist: 'Ana', name: 'Don’t Stop', dur: 1 }).claveVieja === undefined,
    'y recuerda la clave con que la guardaban las versiones anteriores, para no perder sus respuestas: ' + conTilde.claveVieja);
  es(C.consultas(conTilde).every(q => q.indexOf('´') < 0) && /It's Raining/.test(C.consultas(conTilde)[0]), 'la búsqueda que sale hacia Spotify lleva apóstrofo normal: ' + JSON.stringify(C.consultas(conTilde)));
  es(JSON.stringify(C.consultas(conApos)) === JSON.stringify(C.consultas(C.descRb(C.sxPista([2, "A.B.C.D., Lumen - It's Raining (Marco Tulli Mix)", 300, 0])))) && C.consultas(C.descRb(C.sxPista([3, 'Ana - Don’t Stop (Original Mix)', 300, 0])))[0].indexOf('’') >= 0,
    'las búsquedas con apóstrofo normal o tipográfico no cambian (así lo ya buscado sigue valiendo)');
}
es(C.norm('K雨L  -  Ladrillo!') === 'k雨l ladrillo', 'caracteres no latinos y espacios');
es(C.norm('Sal & Pimienta') === 'sal pimienta', '&');

// --- títulos ---
let t = C.parseTitulo('Baila (Zeta Extended Remix) (feat. Teo Lang)');
es(t.base === 'baila' && t.ver.who === 'zeta' && t.ver.largo === 'ext' && t.ver.esRemix && t.feats === 'teo lang', 'paréntesis encadenados');
t = C.parseTitulo('Need Your Signal (OJO BPM)');
es(t.base === 'need your signal' && t.extras[0] === 'ojo bpm' && !t.ver.who, 'anotación en paréntesis');
t = C.parseTitulo('Perdón | Marisol');
es(t.base === 'perdon' && t.pista === 'marisol', 'anotación con barra');
t = C.parseTitulo('Cobalt Avenue - Extended Mix');
es(t.base === 'cobalt avenue' && t.ver.largo === 'ext' && !t.ver.who && !t.ver.esRemix, 'guion de Spotify');
t = C.parseTitulo('Lluvia Fina (Club Marfil Remix)');
es(t.ver.who === 'club marfil', 'remixer con palabra genérica en el nombre');
t = C.parseTitulo('Foco (Club Mix)');
es(t.ver.who === '' && !t.ver.esRemix, 'Club Mix no es de nadie');
t = C.parseTitulo('Toda La Noche Remix');
es(t.base === 'toda la noche' && t.ver.esRemix && !t.ver.who, 'Remix sin paréntesis');
t = C.parseTitulo('Dama (Óyeme Esta Noche)');
es(t.base === 'dama' && t.extras[0] === 'oyeme esta noche', 'paréntesis que es parte del título');
t = C.parseTitulo('Crucero Lunar (Remastered 2022)');
es(t.base === 'crucero lunar' && t.ver.remaster && !t.extras.length, 'remaster');
t = C.parseTitulo('Pánico (1993)');
es(t.base === 'panico' && !t.extras.length, 'año entre paréntesis');
t = C.parseTitulo('Deep Current - Instrumental');
es(t.ver.sabores === 'instrumental', 'instrumental');
t = C.parseTitulo('Ladrillo! (Edit)');
es(t.ver.largo === 'radio' && !t.ver.esRemix, 'Edit a secas');

// --- comparación uno a uno ---
const P = (a, b) => C.puntua(rb(a), sp(b));
let rv;
es(P(D.R.glass, D.cat.glass).clase === 'seguro', 'idéntica');
es(P(D.R.paper, D.cat.paper).clase === 'seguro' && /Sin Extended/.test(P(D.R.paper, D.cat.paper).nota), 'sin Extended vale la Original y se anota');
es(P(D.R.cobalt, D.cat.cobaltRadio).clase === 'seguro' && /Radio Edit/.test(P(D.R.cobalt, D.cat.cobaltRadio).nota), 'sin Extended vale la Radio Edit y se anota');
es(P(D.R.velvet, D.cat.velvetOtro).clase === 'no', 'remix de otra persona no vale');
es(P(D.R.openWater, D.cat.openWater).clase === 'no', 'el remix es de otra persona y en Spotify solo está la original: ni se pregunta');
es(P({ name: 'Robot Lento (DJ Nadie TOOL)', artist: 'DJ Nadie', dur: 245 }, { id: 'x', name: 'Robot Lento', artists: [{ name: 'DJ Nadie' }], duration_ms: 240000 }).clase === 'dudosa', 'si el remix es del propio artista y solo está la original, se pregunta');
rv = C.puntua(rb(D.R.openWater), sp({ id: 'x', name: 'Open Water', artists: [{ name: 'Mira Sol' }, { name: 'Juno Park' }], duration_ms: 340000 }));
es(rv.clase === 'dudosa' && /Juno Park figura como artista/.test(rv.motivos.join()) && rv.version === 'remix-en-artistas', 'si el remixer figura como artista en Spotify, se pregunta');
es(P(D.R.glass, D.cat.velvetRmx).clase === 'no', 'otra canción');
es(P(D.R.errata, D.cat.conErrata).clase === 'dudosa', 'título con errata es dudosa');
es(P(D.R.cumbia, D.cat.cumbia).clase === 'dudosa', 'sin artista es dudosa');
es(P(D.R.sunrise, D.cat.sunriseOtro).clase === 'no', 'mismo título de otro artista no vale');
es(P(D.R.current, D.cat.currentInst).clase === 'dudosa', 'instrumental en vez de original es dudosa');
es(P(D.R.extra, D.cat.xtra).clase === 'dudosa' && P(D.R.extra, D.cat.extra).clase === 'seguro', 'títulos casi iguales no se confunden');
es(P(D.R.wait, D.cat.wait).clase === 'seguro' && /Artista con una letra distinta \(martan \/ marten\)/.test(P(D.R.wait, D.cat.wait).nota), 'una letra cambiada en el artista: segura y con nota');
es(!/letra distinta/.test(P(D.R.glass, D.cat.glass).nota), 'sin letra cambiada no hay nota');
es(P(D.R.besos, D.cat.besosOtro).clase === 'no', 'sin artista y sin el remix buscado: ni se pregunta');
es(P(D.R.alto, D.cat.altoOtro).clase === 'no', 'un artista que solo se parece en una palabra no vale ni como dudosa');
es(P(D.R.calma, D.cat.calmaLarga).clase === 'dudosa' && /contiene/.test(P(D.R.calma, D.cat.calmaLarga).motivos.join()), 'un título que contiene al otro es dudosa');
es(P({ name: 'Calma', artist: 'Otra Persona', dur: 360 }, D.cat.calmaLarga).clase === 'no', 'título contenido de otro artista no vale');
es(P({ name: 'U', artist: 'Mila Ros', dur: 200 }, { id: 'x', name: 'U Got It', artists: [{ name: 'Mila Ros' }], duration_ms: 200000 }).clase === 'no', 'un título de una letra no cuenta como contenido');
es(P({ name: 'Calma, Tómatelo Con Calma', artist: 'Mila Ros', dur: 220 }, { id: 'x', name: 'Calma', artists: [{ name: 'Mila Ros' }], duration_ms: 200000 }).clase === 'dudosa', 'título contenido, en el otro sentido');
es(P(D.R.moveOn, D.cat.moveOn).clase === 'seguro', 'país entre paréntesis en el artista');
es(P(D.R.tondo, D.cat.tondo).clase === 'seguro', 'espacios dobles y &');
es(P(D.R.ladrillo, D.cat.ladrillo).clase === 'seguro', 'caracteres no latinos');
es(P({ name: 'Dama', artist: 'Modelo Uno', dur: 221 }, D.cat.lady).clase === 'seguro', 'paréntesis solo en Spotify');
es(P({ name: 'Dama Óyeme Esta Noche', artist: 'Modelo Uno', dur: 221 }, D.cat.lady).clase === 'seguro', 'paréntesis frente a sin paréntesis');
es(P({ name: 'Glass Harbor', artist: 'Nora Vex & Otro Más', dur: 372 }, D.cat.glass).clase === 'seguro', 'un artista de más en rekordbox');
es(P({ name: 'Glass Harbor', artist: 'Uno, Dos, Tres & Nora Vex', dur: 372 }, D.cat.glass).clase === 'dudosa', 'solo coincide un artista de cuatro');
es(P({ name: 'Glass Harbor', artist: 'DosMitades', dur: 300 }, { id: 'x', name: 'Glass Harbor', artists: [{ name: 'Dos Mitades' }], duration_ms: 300000 }).clase === 'seguro', 'nombre pegado frente a separado');
es(P({ name: 'Baja Ya', artist: 'K-lumen', dur: 300 }, { id: 'x', name: 'Baja Ya', artists: [{ name: 'Klumen' }], duration_ms: 300000 }).clase === 'seguro', 'guion en el artista');
es(P({ name: 'Glass Harbor', artist: 'Nora Vex', dur: 372 }, { id: 'x', name: 'Glass Harbor - Mixed', artists: [{ name: 'Nora Vex' }], duration_ms: 200000 }).clase === 'dudosa', 'versión de sesión mezclada es dudosa');
es(P({ name: 'Veneno Remix', artist: 'DJ Fulano', dur: 280 }, { id: 'x', name: 'Veneno - DJ Fulano Remix', artists: [{ name: 'Grupo Original' }], duration_ms: 281000 }).clase === 'seguro', 'remix sin nombre cuyo autor es el artista');
es(P({ name: 'Veneno Remix', artist: 'DJ Fulano', dur: 280 }, { id: 'x', name: 'Veneno', artists: [{ name: 'DJ Fulano' }], duration_ms: 281000 }).clase === 'dudosa', 'remix sin nombre frente a original');
es(P({ name: 'Veneno Remix', artist: 'Grupo Original, DJ Fulano', dur: 280 }, { id: 'x', name: 'Veneno - DJ Fulano Remix', artists: [{ name: 'Grupo Original' }, { name: 'DJ Fulano' }], duration_ms: 281000 }).clase === 'seguro', 'remix sin nombre cuyo remixer es uno de los artistas');
rv = P(D.R.veneno, D.cat.venenoRB);
es(rv.clase === 'dudosa' && /sin decir de quién/.test(rv.motivos.join()) && /R & B/.test(rv.motivos.join()), 'remix sin nombre frente a una mezcla con nombre del mismo artista: dudosa (' + rv.clase + ')');
rv = P(D.R.cambiada, D.cat.cambiadaSp);
es(rv.clase === 'seguro' && /Artista y título cambiados de sitio; la duración coincide/.test(rv.nota) && rv.riesgo === 2, 'artista y título cambiados de sitio con la misma duración: segura, con nota (' + rv.clase + ')');
rv = P({ name: 'Novia Techno Rara', artist: 'PACO ALTO', dur: 250 }, D.cat.cambiadaSp);
es(rv.clase === 'dudosa' && /cambiados de sitio/.test(rv.motivos.join()) && /dura 5:05 en Spotify y 4:10 en rekordbox/.test(rv.motivos.join()), 'cambiados de sitio con otra duración: dudosa');
es(C.yaEsta(rb(D.R.cambiada), [sp(D.cat.cambiadaSp)]), 'y si esa pareja ya está en la playlist, cuenta como que ya está');
es(P({ name: 'Novia Techno Rara', artist: 'OTRO NOMBRE', dur: 305 }, D.cat.cambiadaSp).clase === 'no', 'si solo coincide una mitad, no es un cambio de sitio');
es(P(D.R.glass, D.cat.cambiadaSp).clase === 'no', 'canciones sin relación siguen sin valer');

// --- texto ambiguo: solo es segura si la duración coincide ---
rv = P(D.R.veneno, D.cat.venenoOtro);
es(rv.clase === 'dudosa' && /«Remix» sin decir de quién/.test(rv.motivos.join()) && /letra distinta \(lunna \/ luna\)/.test(rv.motivos.join()) && /dura 6:02 en Spotify y 4:38 en rekordbox/.test(rv.motivos.join()),
  'dos «Remix» sin nombre con duración distinta: dudosa y dice por qué (' + rv.clase + ': ' + rv.motivos.join('; ') + ')');
es(rv.version === 'sin-nombre' && rv.artista === 'letra', 'y el diagnóstico lo distingue');
rv = P({ name: 'Veneno Remix', artist: 'Grupo Luna', dur: 361 }, D.cat.venenoOtro);
es(rv.clase === 'seguro' && /sin decir de quién; la duración coincide/.test(rv.nota) && rv.riesgo === 2, 'dos «Remix» sin nombre con la misma duración: segura, con nota');
rv = P({ name: 'Veneno Remix', artist: 'Grupo Luna', dur: 365 }, D.cat.venenoOtro);
es(rv.clase === 'seguro', 'tres segundos de diferencia cuentan como la misma duración');
rv = P({ name: 'Veneno Remix', artist: 'Grupo Luna', dur: 366 }, D.cat.venenoOtro);
es(rv.clase === 'dudosa', 'cuatro segundos ya no');
rv = P({ name: 'Veneno Remix', artist: 'Grupo Luna', dur: 0 }, D.cat.venenoOtro);
es(rv.clase === 'dudosa' && /no se puede comparar la duración/.test(rv.motivos.join()), 'sin duración en el archivo no se puede confirmar: dudosa');
rv = P(D.R.marea, D.cat.mareaCorta);
es(rv.clase === 'dudosa' && /letra distinta \(brandt \/ brendt\)/.test(rv.motivos.join()) && /dura 2:56 en Spotify y 6:21/.test(rv.motivos.join()) && rv.artista === 'letra' && rv.version === 'ok',
  'artista con una letra distinta y duración distinta: dudosa (' + rv.clase + ')');
rv = P({ name: 'Veneno Remix', artist: 'DJ Fulano', dur: 280 }, { id: 'x', name: 'Veneno - DJ Fulano Remix', artists: [{ name: 'Grupo Original' }], duration_ms: 200000 });
es(rv.clase === 'seguro' && !/sin decir de quién/.test(rv.nota), 'si el remixer de Spotify es el artista del archivo no hay ambigüedad, aunque la duración no cuadre');
rv = P({ name: 'Ladrillo! (Edit)', artist: 'K雨L', dur: 200 }, D.cat.ladrillo);
es(rv.clase === 'dudosa' && /«Edit» sin decir de quién/.test(rv.motivos.join()), 'un «Edit» a secas con duración distinta: dudosa');
rv = P({ name: 'Cobalt Avenue (Radio Edit)', artist: 'Tom Río & Søren Falk', dur: 300 }, D.cat.cobaltRadio);
es(rv.clase === 'seguro', 'un «Radio Edit» no es ambiguo');
rv = P({ name: 'Glass Harbor (Extended Mix)', artist: 'Nora Vex', dur: 500 }, D.cat.glass);
es(rv.clase === 'seguro' && rv.riesgo === 1, 'sin ambigüedad, la duración sigue sin convertir en dudosa');
// orden para repasar las seguras
es(P({ name: 'Glass Harbor', artist: 'Nora Vex', dur: 300 }, D.cat.glass).riesgo === 3, 'riesgo 3: en Spotify dura más que el archivo');
es(P(D.R.wait, D.cat.wait).riesgo === 2, 'riesgo 2: texto ambiguo confirmado por la duración');
es(P(D.R.paper, D.cat.paper).riesgo === 1, 'riesgo 1: cualquier otro aviso');
es(P(D.R.glass, D.cat.glass).riesgo === 0 && P(D.R.errata, D.cat.conErrata).riesgo === 0, 'riesgo 0: sin aviso, y las dudosas no cuentan');

// --- elección entre todo el catálogo ---
const elegida = k => C.elige(rb(D.R[k]), todo, {});
for (const k of Object.keys(D.esperado.add)) {
  const e = elegida(k);
  es(e.seguro && clavePorId[e.seguro.sp.id] === D.esperado.add[k], 'elige ' + D.esperado.add[k] + ' para ' + k + ' (salió ' + (e.seguro ? clavePorId[e.seguro.sp.id] : 'ninguna') + ')');
}
for (const k of Object.keys(D.esperado.duda)) {
  const e = elegida(k);
  es(!e.seguro && e.dudosas.length && clavePorId[e.dudosas[0].sp.id] === D.esperado.duda[k], 'dudosa ' + D.esperado.duda[k] + ' para ' + k);
  es(e.dudosas.every(d => d.r.motivos.length > 0), 'la dudosa de ' + k + ' explica por qué');
}
for (const k of D.esperado.no) {
  const e = elegida(k);
  es(!e.seguro && !e.dudosas.length, 'no encuentra nada para ' + k);
}
// lo más parecido a una que no está (para el diagnóstico)
let cer = C.cercanas(rb(D.R.besos), todo, 2);
es(cer.length === 2 && cer[0].sp.id === D.cat.besosOtro.id && cer[0].e.titulo === 'exact' && cer[0].e.artista === 'sin', 'cercanas dice qué es lo más parecido y por qué no valió');
// con la Extended a la vista, se elige la Extended aunque rekordbox no lo diga
es(C.elige(rb(D.R.larga), [sp(D.cat.largaCorta)], {}).seguro.sp.id === D.cat.largaCorta.id, 'sin la Extended se queda con la corta');
// la misma canción en dos discos se enseña una vez
cer = C.elige(rb(D.R.calma), todo, {});
es(cer.dudosas.length === 1 && C.aspecto(sp(D.cat.calmaLarga)) === C.aspecto(sp(D.cat.calmaLarga2)), 'la misma candidata no se repite');
// «No es» descarta esa candidata
let e = C.elige(rb(D.R.errata), todo, { rechazadas: new Set([D.cat.conErrata.uri]) });
es(!e.seguro && !e.dudosas.length, 'una candidata rechazada no vuelve a salir');
// otra versión en la playlist cuenta como «ya está»
let y = C.yaEsta(rb(D.R.silence), [sp(D.cat.tondo), sp(D.cat.silenceRadio)]);
es(y && y.sp.id === D.cat.silenceRadio.id && y.r.otraVersion, 'otra versión en la playlist cuenta como ya está');
es(!C.yaEsta(rb(D.R.velvet), [sp(D.cat.velvetOtro)]), 'un remix de otra persona no cuenta como ya está');
es(!C.yaEsta(rb(D.R.openWater), [sp(D.cat.openWater)]), 'la original no cuenta como ya está el remix');
es(!C.yaEsta(rb(D.R.silence), [sp(D.cat.silenceRadio)], new Set([D.cat.silenceRadio.uri])), 'una rechazada con «No es» no cuenta como ya está');
es(!C.yaEsta(rb(D.R.marea), [sp(D.cat.mareaCorta)]), 'una pareja ambigua no cuenta como ya está sin preguntar');
// las dos candidatas de un «Remix» sin nombre se enseñan, la que también se llama «Remix» primero
e = C.elige(rb(D.R.veneno), todo, {});
es(!e.seguro && e.dudosas.length === 2 && e.dudosas[0].sp.id === D.cat.venenoOtro.id && e.dudosas[1].sp.id === D.cat.venenoRB.id, 'un «Remix» sin nombre enseña las dos mezclas para elegir');
// rechazada la segura, se pasa a la siguiente mejor
e = C.elige(rb(D.R.extra), todo, { rechazadas: new Set([D.cat.extra.uri]) });
es(!e.seguro && e.dudosas.length === 1 && e.dudosas[0].sp.id === D.cat.xtra.id, 'con la segura rechazada queda la siguiente como dudosa');
// se enseñan todas las candidatas, no solo tres
e = C.elige(rb(D.R.humo), todo, {});
es(!e.seguro && e.dudosas.length === 4 && e.dudosas[0].sp.id === D.cat.humoExt.id, 'una dudosa enseña todas sus candidatas (' + e.dudosas.length + ')');

// --- búsquedas ---
let q = C.consultas(rb(D.R.signal));
es(q.length <= 3 && q.every(x => !/OJO/.test(x)), 'las anotaciones en mayúsculas no se buscan');
q = C.consultas(rb(D.R.cumbia));
es(q.length >= 1 && q[0] === 'Cumbia del Túnel', 'sin artista busca por título');
q = C.consultas(rb(D.R.velvet));
es(q[0] === 'Velvet Engine Mira Sol Dario Kent', 'búsqueda con remixer');
es(C.consultas(rb({ name: 'Algo (Remix)', artist: 'A, B & C x D', dur: 1 })).length <= 3, 'como mucho tres búsquedas');

// --- mapa ---
const plsRb = [{ grupo: 'NS', nombre: 'Raw/UK Garage', clave: 'NS/Raw/UK Garage' }, { grupo: 'OG', nombre: 'ALL', clave: 'OG/ALL' }, { grupo: 'NS', nombre: 'Chill', clave: 'NS/Chill' }, { grupo: 'NS', nombre: 'Doble', clave: 'NS/Doble' }];
const plsSp = [{ id: '1', nombre: 'NS - Raw / UK Garage', propia: true }, { id: '2', nombre: 'OG - All', propia: true }, { id: '3', nombre: 'Chill', propia: true },
  { id: '4', nombre: 'NS - Doble', propia: true }, { id: '5', nombre: 'NS - Doble', propia: true }, { id: '6', nombre: 'OG - ALL', propia: false }];
const m = C.propMapa(plsRb, plsSp);
es(m.mapa['NS/Raw/UK Garage'] && m.mapa['NS/Raw/UK Garage'].id === '1', 'empareja aunque cambien espacios y mayúsculas');
es(m.mapa['OG/ALL'] && m.mapa['OG/ALL'].id === '2', 'ALL con OG - All, y prefiere la propia');
es(m.mapa['NS/Chill'] === null, 'sin prefijo no hay pareja');
es(m.mapa['NS/Doble'] === null && m.ambiguas.indexOf('NS/Doble') >= 0, 'dos con el mismo nombre: no elige sola');

// --- sin repartir ---
const it = (t, add) => ({ add: add || '2026-10-01T00:00:00Z', t: C.minSp(t) });
const filas = C.sinRepartir({
  likes: [it(D.cat.like1, '2026-10-20T09:00:00Z'), it(D.cat.glass), it(D.cat.likeViejo, '2026-08-01T09:00:00Z'), it(D.cat.tondoOtra), it(D.cat.s2, '2026-10-17T09:00:00Z')],
  soundAll: [it(D.cat.s1), it(D.cat.s2), it(D.cat.s3)], soundDown: [it(D.cat.s1)], soundTry: [it(D.cat.s2)],
  repartidas: [it(D.cat.glass), it(D.cat.s3), it(D.cat.tondo)], desde: '2026-09-01',
});
const nombres = filas.map(f => clavePorId[f.id]);
es(nombres.length === 3 && nombres.indexOf('like1') >= 0 && nombres.indexOf('s1') >= 0 && nombres.indexOf('s2') >= 0, 'sin repartir: solo las que tocan (' + nombres.join(',') + ')');
es(filas.find(f => clavePorId[f.id] === 's2').origenes.join('+') === 'Like+Try', 'una canción puede venir de like y de Try');
es(filas.find(f => clavePorId[f.id] === 's1').origenes.join('+') === 'Down', 'origen Down');
es(nombres[0] === 'like1', 'las más nuevas primero');

// --- la puerta de escritura: qué playlists valen ---
const plOk = n => ({ nombre: n, propia: true });
['NS - House', 'OG - All', 'OG - Hard Techno / Techno ', 'NS - 2', 'OG - Others / Classics'].forEach(n => es(C.destinoMal(plOk(n), 1) === '', 'destino: «' + n + '» vale'));
['ns - House', ' NS - House', 'NS -House', 'NS- House', 'NS – House', 'NS — House', 'NS - ', 'NS -  House', 'NS', 'XNS - House', 'ONS - x', 'NSFW - x', 'Sound All', 'VARIOS - Otra', 'PRUEBA', 'Mis NS - House', ''].forEach(n =>
  es(/no empieza por «NS - » ni por «OG - »/.test(C.destinoMal(plOk(n), 1)), 'destino: «' + n + '» no vale por el nombre'));
es(/no está en lo leído/.test(C.destinoMal(null, 1)), 'destino: una playlist que no se ha leído no vale');
es(/no es tuya/.test(C.destinoMal({ nombre: 'NS - House', propia: false }, 1)) && /no es tuya/.test(C.destinoMal({ nombre: 'NS - House' }, 1)), 'destino: una playlist ajena (o sin saber de quién es) no vale');
es(/no está en el mapa/.test(C.destinoMal(plOk('NS - House'), 0)) && /hay 2 playlists de rekordbox/.test(C.destinoMal(plOk('NS - House'), 2)) && C.destinoMal(plOk('NS - House'), undefined) !== '', 'destino: tiene que ser la pareja de una sola playlist de rekordbox');
es(C.destinoMal({ nombre: 12, propia: true }, 1) !== '', 'destino: un nombre que no es texto no vale');

// --- la puerta de escritura: qué llamadas salen ---
const U = n => 'spotify:track:' + String(n).padStart(22, '0');
const PL = 'p'.repeat(22), OTRA = 'q'.repeat(22);
const permisoDe = c => Object.assign({ hasta: 2000, copia: '/copias/antes.json', pls: new Map([[PL, new Set([U(1), U(2), U(3)])]]), lotes: 2 }, c || {});
const llamada = c => Object.assign({ metodo: 'POST', ruta: '/playlists/' + PL + '/items', cuerpo: { uris: [U(1), U(2)] }, pase: { id: PL, uris: [U(1), U(2)] },
  permiso: permisoDe(), ahora: 1000, leida: 990, concedido: true, destino: () => '' }, c || {});
let g = C.puerta(llamada());
es(!g.no && g.ruta === '/playlists/' + PL + '/items' && g.uris.join() === [U(1), U(2)].join(), 'puerta: una llamada confirmada sale, con su ruta y sus canciones');
let x = llamada();
const desdeFuera = x.pase.uris;
g = C.puerta(x);
desdeFuera.push(U(3));
es(g.uris.length === 2, 'puerta: lo que devuelve para enviar no cambia aunque quien llamó cambie su lista después');
es(x.permiso.pls.get(PL).size === 1 && x.permiso.pls.get(PL).has(U(3)) && x.permiso.lotes === 1, 'puerta: al aprobar tacha las canciones enviadas y descuenta el lote');
x.pase = { id: PL, uris: [U(1), U(2)] };
es(/ya se envió/.test(C.puerta(x).no) && x.permiso.lotes === 1, 'puerta: la misma llamada, repetida, ya no sale');
x.pase = { id: PL, uris: [U(2)] }; x.cuerpo = { uris: [U(2)] };
es(/ya se envió/.test(C.puerta(x).no), 'puerta: tampoco una sola de las ya enviadas');
x.pase = { id: PL, uris: [U(3)] }; x.cuerpo = { uris: [U(3)] };
es(!C.puerta(x).no && x.permiso.pls.get(PL).size === 0 && x.permiso.lotes === 0, 'puerta: lo que quedaba por enviar sí sale, una vez');
x.pase = { id: PL, uris: [U(3)] };
es(!!C.puerta(x).no, 'puerta: y después ya no sale nada más');
g = C.puerta(llamada({ ruta: { toString: () => '/playlists/' + PL + '/items' } }));
es(!g.no && g.ruta === '/playlists/' + PL + '/items', 'puerta: la ruta que devuelve para enviar la escribe ella, no es la que trae quien llama');
// la misma canción puede ir a dos playlists, una vez a cada una
x = llamada({ permiso: permisoDe({ pls: new Map([[PL, new Set([U(1)])], [OTRA, new Set([U(1)])]]), lotes: 2 }), pase: { id: PL, uris: [U(1)] }, cuerpo: { uris: [U(1)] } });
es(!C.puerta(x).no, 'puerta: una canción confirmada para dos playlists sale hacia la primera');
x.pase = { id: OTRA, uris: [U(1)] }; x.ruta = '/playlists/' + OTRA + '/items';
es(!C.puerta(x).no, 'puerta: y hacia la segunda');
x.pase = { id: OTRA, uris: [U(1)] };
es(!!C.puerta(x).no, 'puerta: pero no dos veces a la misma');
// cien justas salen; ciento una no
const cien = Array.from({ length: 100 }, (_, i) => U(i + 1)), ciento1 = cien.concat([U(101)]);
es(!C.puerta(llamada({ permiso: permisoDe({ pls: new Map([[PL, new Set(ciento1)]]) }), pase: { id: PL, uris: cien }, cuerpo: { uris: cien } })).no, 'puerta: un lote de 100 canciones sale');
const noSale = [
  ['PUT', { metodo: 'PUT' }, /solo se permite añadir/],
  ['DELETE', { metodo: 'DELETE' }, /solo se permite añadir/],
  ['PATCH', { metodo: 'PATCH' }, /solo se permite añadir/],
  ['post en minúsculas', { metodo: 'post' }, /solo se permite añadir/],
  ['sin pase', { pase: null }, /falta la confirmación/],
  ['pase sin playlist', { pase: { uris: [U(1), U(2)] } }, /falta la confirmación/],
  ['sin el permiso de Spotify', { concedido: false }, /no ha concedido/],
  ['permiso de Spotify dudoso', { concedido: 'sí' }, /no ha concedido/],
  ['ruta con parámetros', { ruta: '/playlists/' + PL + '/items?position=0' }, /no es la llamada confirmada/],
  ['ruta antigua /tracks', { ruta: '/playlists/' + PL + '/tracks' }, /no es la llamada confirmada/],
  ['ruta de otra playlist', { ruta: '/playlists/' + OTRA + '/items' }, /no es la llamada confirmada/],
  ['ruta de likes', { ruta: '/me/tracks' }, /no es la llamada confirmada/],
  ['ruta de crear playlist', { ruta: '/me/playlists' }, /no es la llamada confirmada/],
  ['ruta con algo detrás', { ruta: '/playlists/' + PL + '/items/' }, /no es la llamada confirmada/],
  ['destino que no vale', { destino: () => 'el nombre de «X» no empieza por «NS - » ni por «OG - »' }, /no empieza por/],
  ['destino sin respuesta', { destino: () => undefined }, /no se ha podido comprobar/],
  ['sin forma de comprobar el destino', { destino: null }, /no se ha podido comprobar/],
  ['sin sincronización confirmada', { permiso: null }, /ninguna sincronización confirmada/],
  ['permiso caducado', { ahora: 2000 }, /ninguna sincronización confirmada/],
  ['hora que no es un número', { ahora: NaN }, /ninguna sincronización confirmada/],
  ['sin copia', { permiso: permisoDe({ copia: '' }) }, /no hay copia/],
  ['sin lectura previa', { leida: undefined }, /no se ha releído/],
  ['lectura previa de hace 15 s', { ahora: 1000, leida: 1000 - 15000 }, /no se ha releído/],
  ['lectura previa de hace una hora', { ahora: 1000, leida: 1000 - 3600000 }, /no se ha releído/],
  ['lectura previa con fecha futura', { leida: 1500 }, /no se ha releído/],
  ['lectura previa que no es un número', { leida: 'ahora' }, /no se ha releído/],
  ['playlist no confirmada', { permiso: permisoDe({ pls: new Map([[OTRA, new Set([U(1), U(2)])]]) }) }, /no está entre las confirmadas/],
  ['lista de confirmadas rota', { permiso: permisoDe({ pls: {} }) }, /no está entre las confirmadas/],
  ['sin lotes disponibles', { permiso: permisoDe({ lotes: 0 }) }, /todos los lotes/],
  ['lote vacío', { pase: { id: PL, uris: [] }, cuerpo: { uris: [] } }, /entre 1 y 100/],
  ['lote que no es una lista', { pase: { id: PL, uris: U(1) }, cuerpo: { uris: U(1) } }, /entre 1 y 100/],
  ['101 canciones', { permiso: permisoDe({ pls: new Map([[PL, new Set(ciento1)]]) }), pase: { id: PL, uris: ciento1 }, cuerpo: { uris: ciento1 } }, /entre 1 y 100/],
  ['canción repetida en el lote', { pase: { id: PL, uris: [U(1), U(1)] }, cuerpo: { uris: [U(1), U(1)] } }, /repite/],
  ['una canción sin confirmar', { pase: { id: PL, uris: [U(1), U(9)] }, cuerpo: { uris: [U(1), U(9)] } }, /no está confirmado/],
  ['un episodio', { permiso: permisoDe({ pls: new Map([[PL, new Set(['spotify:episode:' + '0'.repeat(22)])]]) }), pase: { id: PL, uris: ['spotify:episode:' + '0'.repeat(22)] }, cuerpo: { uris: ['spotify:episode:' + '0'.repeat(22)] } }, /no está confirmado/],
  ['un archivo local', { permiso: permisoDe({ pls: new Map([[PL, new Set(['spotify:local:a:b:c:100'])]]) }), pase: { id: PL, uris: ['spotify:local:a:b:c:100'] }, cuerpo: { uris: ['spotify:local:a:b:c:100'] } }, /no está confirmado/],
  ['algo que no es texto', { pase: { id: PL, uris: [U(1), 7] }, cuerpo: { uris: [U(1), 7] } }, /no está confirmado/],
  ['cuerpo con otras canciones', { cuerpo: { uris: [U(1), U(3)] } }, /el cuerpo no es/],
  ['cuerpo en otro orden', { cuerpo: { uris: [U(2), U(1)] } }, /el cuerpo no es/],
  ['cuerpo con una de más', { cuerpo: { uris: [U(1), U(2), U(3)] } }, /el cuerpo no es/],
  ['cuerpo con position', { cuerpo: { uris: [U(1), U(2)], position: 0 } }, /el cuerpo no es/],
  ['cuerpo sin canciones', { cuerpo: {} }, /el cuerpo no es/],
  ['sin cuerpo', { cuerpo: null }, /el cuerpo no es/],
];
noSale.forEach(([nombre, cambios, motivo]) => {
  const y = llamada(cambios), antes = y.permiso && y.permiso.pls instanceof Map ? JSON.stringify(Array.from(y.permiso.pls).map(([k, v]) => [k, Array.from(v)])) + y.permiso.lotes : '';
  const r = C.puerta(y);
  const despues = y.permiso && y.permiso.pls instanceof Map ? JSON.stringify(Array.from(y.permiso.pls).map(([k, v]) => [k, Array.from(v)])) + y.permiso.lotes : '';
  es(!!r.no && motivo.test(r.no) && !r.ruta && !r.uris && antes === despues, 'puerta: no sale (' + nombre + ')' + (r.no ? '' : ' — HA SALIDO') + (r.no && !motivo.test(r.no) ? ' — motivo: ' + r.no : ''));
});
es(!C.puerta(llamada({ ahora: 100000, leida: 100000 - 14999, permiso: permisoDe({ hasta: 200000 }) })).no && !C.puerta(llamada({ leida: 1000 })).no, 'puerta: con la playlist releída hace menos de 15 s, sale');
es(C.FRESCA_ESCR === 15000 && C.MAX_LOTE === 100 && C.URI_CANCION.test(U(1)) && !C.URI_CANCION.test(U(1) + 'x') && !C.URI_CANCION.test(' ' + U(1)), 'puerta: el tope es 100 y una canción es exactamente spotify:track: más 22 caracteres');

// --- Soundeo (botón B): la lista que trae el lector ---
{
  es(C.sxSuma('') === '811c9dc5' && C.sxSuma('a') === 'e40c292c' && C.sxSuma('hola') !== C.sxSuma('holá'), 'suma de control (FNV-1a) con sus valores conocidos');
  const buena = () => ({ v: 1, n: 'x', t: 1795000000000, lector: '1.0.0', fav: D.sxFav.map(f => [f.id, f.texto, f.dur, f.estado]), dow: D.sxDow.slice(), pag: [1, 1], mal: [] });
  let v = C.sxValida(buena());
  es(!v.error && v.lista.fav.length === 10 && v.lista.dow.length === 5 && v.lista.mal.length === 0 && v.lista.n === undefined, 'una lista bien formada se acepta, y la copia limpia no arrastra la marca');
  es(JSON.stringify(Array.from(C.sxDescargadas(v.lista)).filter(id => D.sxFav.find(f => f.id === id)).sort()) === JSON.stringify(D.sxEsperado.descargadas), 'descargada = marcada así en favoritos o presente en «Mis descargas»');
  const rota = (cambio, texto) => { const o = buena(); cambio(o); const r = C.sxValida(o); es(!!r.error && !r.lista, texto + ' (' + r.error + ')'); };
  rota(o => { o.v = 2; }, 'otra versión del lector no se acepta');
  rota(o => { o.t = 'ayer'; }, 'sin hora de lectura no se acepta');
  rota(o => { o.fav = 'muchos'; }, 'favoritos que no son una lista');
  rota(o => { o.fav[3] = [9000004, '', 395, 0]; }, 'un favorito sin texto');
  rota(o => { o.fav[3] = [9000004, 'A - B', 395, 7]; }, 'un estado que no existe');
  rota(o => { o.fav[3] = ['9000004', 'A - B', 395, 0]; }, 'un id que no es un número');
  rota(o => { o.fav[3] = [9000004, 'A - B', 395, 0, 'de más']; }, 'un favorito con campos de más');
  rota(o => { o.fav[3] = [9000003, 'A - B', 395, 0]; }, 'un favorito repetido');
  rota(o => { o.fav[3] = [9000004, 'x'.repeat(301), 395, 0]; }, 'un texto desmesurado');
  rota(o => { o.dow.push(-4); }, 'una descarga con id imposible');
  rota(o => { o.mal = ['<script>']; }, 'un aviso del lector con caracteres raros');
  rota(o => { o.fav = Array.from({ length: 5001 }, (_, i) => [i + 1, 'A - B', 100, 0]); }, 'demasiados favoritos');
  es(!!C.sxValida(null).error && !!C.sxValida([]).error && !!C.sxValida('hola').error, 'lo que no es un objeto no se acepta');
  v = C.sxValida(Object.assign(buena(), { fav: [], extra: { cualquier: 'cosa' } }));
  es(!v.error && v.lista.mal.indexOf('fav-vacia') >= 0 && v.lista.extra === undefined && /ningún favorito/.test(C.sxMotivos(v.lista).join()), 'una lista vacía se acepta, pero marcada como no completa; lo no previsto se tira');
  v = C.sxValida(Object.assign(buena(), { mal: ['fav-paginas', 'dow-error', 'algo-nuevo'] }));
  es(C.sxMotivos(v.lista).length === 3 && /páginas de favoritos/.test(C.sxMotivos(v.lista)[0]) && /algo-nuevo/.test(C.sxMotivos(v.lista)[2]), 'los avisos del lector se explican, también uno que esta versión no conoce');
  // el favorito de Soundeo se busca igual que el archivo de rekordbox de la misma canción, y comparten respuestas
  const fs1 = C.descRb(C.sxPista([1, 'Nora Vex - Paper Lanterns (Extended Mix)', 395, 0]));
  es(fs1.clave === rb(D.R.paper).clave && fs1.artista === 'Nora Vex' && fs1.tit.base === 'paper lanterns' && fs1.tit.ver.largo === 'ext' && fs1.dur === 395, 'un favorito «Artista - Título (Mezcla)» da la misma clave que su archivo de rekordbox');
  es(JSON.stringify(C.consultas(fs1)) === JSON.stringify(C.consultas(rb(D.R.paper))), 'y las mismas búsquedas, así que no gasta peticiones nuevas');
  const fs2 = C.descRb(C.sxPista([2, 'Tom Río, Søren Falk - Cobalt Avenue (Extended Mix)', 402, 1]));
  es(fs2.art.length >= 4 && C.elige(fs2, todo, {}).seguro && clavePorId[C.elige(fs2, todo, {}).seguro.sp.id] === 'cobaltExt', 'varios artistas separados por comas: encuentra la Extended');
  const fs3 = C.descRb(C.sxPista([3, 'Un Título Sin Guion', 100, 0]));
  es(fs3.artista === '' && fs3.nombre === 'Un Título Sin Guion', 'un texto sin « - » queda como título sin artista');
}
// --- «Quitar ★»: la marca del viaje lleva dentro los ids ---
{
  const B = 'Ab3Cd4Ef5Gh6Ij7K', CARGADOR = /^[A-Za-z0-9_-]{16,64}$/;
  const m1 = C.sxMarcaQuita(B, [9000001]);
  es(m1 === B + '-q-' + (9000001).toString(36) && CARGADOR.test(m1) && JSON.stringify(C.sxIdsDeMarca(m1)) === '[9000001]', 'una marca de quitar lleva el id y el cargador instalado la deja pasar: ' + m1);
  const ocho = [1000001, 2000002, 30000003, 40000004, 50000005, 59999999, 7000007, 8000008];
  const m8 = C.sxMarcaQuita(B, ocho);
  es(CARGADOR.test(m8) && m8.length <= 64 && JSON.stringify(C.sxIdsDeMarca(m8)) === JSON.stringify(ocho.slice(0, C.SX_MAX_QUITA)) && C.SX_MAX_QUITA === 6, 'caben ' + C.SX_MAX_QUITA + ' por viaje: van las primeras y la marca no pasa de 64 letras (' + m8.length + ')');
  const grandes = [99999999, 99999998, 99999997, 99999996, 99999995, 99999994].map(n => n * 1000);
  const mg = C.sxMarcaQuita(B, grandes);
  es(mg && mg.length <= 64 && CARGADOR.test(mg) && C.sxIdsDeMarca(mg).length >= 5 && C.sxIdsDeMarca(mg).every((id, i) => id === grandes[i]), 'con identificadores más largos caben menos, pero nunca se pasa de 64: ' + (mg && mg.length));
  es(C.sxMarcaQuita(B, []) === null && C.sxMarcaQuita(B, [0]) === null && C.sxMarcaQuita(B, [-5]) === null && C.sxMarcaQuita(B, [1.5]) === null && C.sxMarcaQuita(B, ['9000001']) === null && C.sxMarcaQuita(B, [5, 5]) === null &&
    C.sxMarcaQuita(B, [Number.MAX_SAFE_INTEGER]) === null && C.sxMarcaQuita('corta', [5]) === null && C.sxMarcaQuita(B + 'x', [5]) === null && C.sxMarcaQuita('Ab3Cd4Ef5Gh6Ij7-', [5]) === null && C.sxMarcaQuita(B, null) === null,
    'no se hace marca con ids raros, repetidos o con una base que no sean 16 letras o cifras');
  // una marca de «solo leer» (22 letras o cifras) nunca se lee como de quitar
  es(['Ab3Cd4Ef5Gh6Ij7Kq12345', 'AAAAAAAAAAAAAAAAAAAAAA', 'Ab3Cd4Ef5Gh6Ij7Kxq5cw8h'].every(m => C.sxIdsDeMarca(m).length === 0), 'una marca de solo leer no pide quitar nada');
  es(C.sxIdsDeMarca(B + '-q-5cw8h-5cw8h').length === 0 && C.sxIdsDeMarca(B + '-q-05').length === 0 && C.sxIdsDeMarca(B + '-q-0').length === 0 && C.sxIdsDeMarca(B + '-q-5CW8H').length === 0,
    'una marca con un id repetido, con ceros delante, cero o mayúsculas no pide quitar nada (ante la duda, solo leer)');
}

// --- el lector de Soundeo: lee, y lo único que puede cambiar es quitar una estrella (comprobación sobre su código, sin comentarios) ---
{
  const fs = require('fs'), path = require('path');
  // primero los de línea (la cabecera del cargador lleva «/*» dentro de una dirección), luego los de bloque
  const sinComentarios = t => t.split('\n').map(l => l.replace(/(^|[^:'"])\/\/.*$/, '$1')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const lector = sinComentarios(fs.readFileSync(path.join(__dirname, '..', 'userscript', 'synchrosound-lector.app.js'), 'utf8'));
  const cargador = sinComentarios(fs.readFileSync(path.join(__dirname, '..', 'userscript', 'synchrosound-lector.user.js'), 'utf8'));
  es((lector.match(/\bfetch\s*\(/g) || []).length === 2 && /fetch\(ruta, \{ method: 'GET', credentials: 'same-origin'/.test(lector) && /fetch\(ruta, \{ method: 'POST', credentials: 'same-origin'/.test(lector),
    'el lector tiene dos llamadas de red y solo dos: un GET (leer) y un POST (la estrella)');
  es(/const RUTA_OK = \/\^\\\/account\\\/\(favorites\|downloads\)\(\\\?page=\[1-9\]\\d\{0,2\}\)\?\$\/;/.test(lector) && /if \(!RUTA_OK\.test\(ruta\)\) throw/.test(lector), 'el GET solo admite favoritos y descargas, con o sin página');
  // la función que escribe: entera, para mirar sus condiciones
  const iC = lector.indexOf('async function conmuta(id, pase) {'), fC = lector.indexOf('\n  }\n', iC), conmuta = lector.slice(iC, fC);
  es(iC > 0 && (conmuta.match(/\bfetch\s*\(/g) || []).length === 1 && conmuta.indexOf("const ruta = '/tracks/favor/' + id;") > 0 && /const RUTA_ESTRELLA = \/\^\\\/tracks\\\/favor\\\/\[1-9\]\\d\{0,15\}\$\/;/.test(lector),
    'el POST solo puede ir a /tracks/favor/<número>');
  const antesDeEnviar = conmuta.slice(0, conmuta.indexOf('fetch('));
  es(/pase\.id !== id/.test(antesDeEnviar) && /pase\.toque !== true/.test(antesDeEnviar) && /pase\.conEstrella !== true/.test(antesDeEnviar) && /pase\.usado/.test(antesDeEnviar) && /PEDIDAS\.indexOf\(id\) < 0/.test(antesDeEnviar) &&
    /intentadas\.has\(id\)/.test(antesDeEnviar) && /!RUTA_ESTRELLA\.test\(ruta\)/.test(antesDeEnviar) && /intentadas\.add\(id\);/.test(antesDeEnviar) && /pase\.usado = true;/.test(antesDeEnviar),
    'y antes de enviarlo exige: canción pedida en la marca, tocada por él, vista con la estrella puesta, y un solo intento por canción');
  es((lector.match(/conmuta\(/g) || []).length === 2 && /conmuta\(q\.id, \{ id: q\.id, toque: ev\.isTrusted === true, conEstrella: fila\.estrella === true \}\)/.test(lector) && /ev\.isTrusted !== true\) return;/.test(lector),
    'solo se llama desde el toque de «Quitar ★» de una canción, con un toque de verdad y la estrella recién vista');
  es(!/sendBeacon|WebSocket|EventSource|\.submit\s*\(|\.click\s*\(|dispatchEvent|localStorage|sessionStorage|indexedDB|document\.cookie|\bPUT\b|\bDELETE\b|\bPATCH\b|track-download|\/vote|\/download|clearHistory|history\.|sxfeed|\beval\b|new Function|importScripts|<script/.test(lector) &&
    (lector.match(/XMLHttpRequest/g) || []).length === 1 && /'X-Requested-With': 'XMLHttpRequest'/.test(lector) && // solo como valor de esa cabecera, que es la que manda la web de Soundeo
    (lector.match(/\bPOST\b/g) || []).length === 1 && (lector.match(/tracks\\?\/favor/g) || []).length === 2 && (lector.match(/(artists|labels)\\?\/favor/g) || []).length === 0,
    'el lector no tiene otra forma de pedir, enviar, pulsar ni guardar nada; no descarga, no vota, no vacía listas y no menciona nada de Soundeo Feed');
  // la copia que tiene el lector de «qué ids lleva la marca» dice lo mismo que la de la app
  {
    const iF = lector.indexOf('function idsPedidos(marca) {'), fF = lector.indexOf('\n  }\n', iF);
    const idsPedidos = new Function('return (' + lector.slice(iF, fF + 4) + ')')();
    const B = 'Ab3Cd4Ef5Gh6Ij7K';
    const casos = [B, B + '-q', B + '-q-5cwg1', B + '-q-5cwg1-5cwg2', B + '-q-5cw8h-5cw8i', B + '-q-5cw8h-5cw8h', B + '-q-0', B + '-q-05cw8h', B + '-q-5CW8H', B + '-q--5cw8h', B + '-q-5cw8h-', B + 'x-q-5cw8h', B.slice(1) + '-q-5cw8h',
      B + '-Q-5cw8h', B + '_q-5cw8h', B + '-q-zzzzzzzz', B + '-q-zzzzzzzzz', B + '-q-1-2-3-4-5-6-7', B + '-q-1-2-3-4-5-6-7-8', 'Ab3Cd4Ef5Gh6Ij7-q-5cw8h', B + '-q-5cw8h\n', '', null, undefined, 12345, B + '-q-5cw8h.x', C.sxMarcaQuita(B, [9000001, 123456, 59999999])];
    const distintos = casos.filter(c => JSON.stringify(idsPedidos(c)) !== JSON.stringify(C.sxIdsDeMarca(c)));
    es(distintos.length === 0 && JSON.stringify(idsPedidos(B + '-q-5cwg1-5cwg2')) === JSON.stringify([9000001, 9000002]) && idsPedidos(B).length === 0, 'el lector y la app leen igual qué canciones lleva una marca (distintos: ' + JSON.stringify(distintos) + ')');
  }
  es((lector.match(/https?:\/\/[^'"\s)]+/g) || []).every(u => u === 'https://santi7guti.github.io/synchrosound/'), 'la única dirección de fuera que conoce es la de vuelta a SynchroSound');
  es((cargador.match(/\bfetch\s*\(/g) || []).length === 1 && /credentials: 'omit'/.test(cargador) && /var SRC = 'https:\/\/santi7guti\.github\.io\/synchrosound\/userscript\/synchrosound-lector\.app\.js';/.test(cargador),
    'el cargador solo descarga el lector, de la web de SynchroSound y sin credenciales');
  es(!/XMLHttpRequest|localStorage|sessionStorage|document\.cookie|sxfeed|\bPOST\b/.test(cargador) && cargador.indexOf("if (!m) return;") < cargador.indexOf('fetch('), 'y sin la marca de SynchroSound termina antes de hacer nada; no guarda nada');
  es(/@match\s+https:\/\/soundeo\.com\/\*/.test(fs.readFileSync(path.join(__dirname, '..', 'userscript', 'synchrosound-lector.user.js'), 'utf8')), 'el cargador solo se instala para soundeo.com');
}

// --- Soundeo (botón B): en qué playlists se puede escribir, la puerta de quitar y el plan ---
{
  const ID = n => ('pl' + String(n)).padEnd(22, '0'), U = n => 'spotify:track:' + ('t' + n).padEnd(22, '0');
  const all = { nombre: 'Sound All', propia: true };
  es(C.destinoSxMal(all, 'all', 1) === '' && C.destinoSxMal({ nombre: ' sound  down ', propia: true }, 'down', 1) === '' && C.destinoSxMal({ nombre: 'Sound Try', propia: true }, 'try', 1) === '', 'las tres playlists de Soundeo, con su nombre y en su papel, valen');
  es(/no se llama «Sound Try»/.test(C.destinoSxMal(all, 'try', 1)) && /no se llama «Sound All»/.test(C.destinoSxMal({ nombre: 'NS - House', propia: true }, 'all', 1)) && /no se llama/.test(C.destinoSxMal({ nombre: 'Sound All 2', propia: true }, 'all', 1)),
    'una playlist con otro nombre no vale aunque el mapa apunte a ella (tampoco una «NS -»)');
  {
    const casi = ['SoundAll', 'Sound-All', 'Sound_All', 'Sound All 🔥', 'Sound All ★', 'Sóund Äll', 'Søund All', 'Ｓｏｕｎｄ Ａｌｌ', '«Sound All»', 'Sound All.', 'Sound Al', 'Sound Alll', 'My Sound All'];
    const malos = casi.filter(n => !/no se llama «Sound All»/.test(C.destinoSxMal({ nombre: n, propia: true }, 'all', 1)));
    es(malos.length === 0, 'un nombre parecido a «Sound All» no vale: tiene que ser ese (pasan y no deberían: ' + malos.join(' | ') + ')');
    es(['Sound All', 'sound all', 'SOUND ALL', '  Sound   All '].every(n => C.destinoSxMal({ nombre: n, propia: true }, 'all', 1) === ''), 'solo se perdonan las mayúsculas y los espacios de más');
  }
  es(/no es tuya/.test(C.destinoSxMal({ nombre: 'Sound All', propia: false }, 'all', 1)) && /no está en lo leído/.test(C.destinoSxMal(null, 'all', 1)) && /más de una/.test(C.destinoSxMal(all, 'all', 2)) &&
    /no es ninguna de las tres/.test(C.destinoSxMal(all, 'all', 0)) && /no es ninguna de las tres/.test(C.destinoSxMal(all, 'otra', 1)) && /no es ninguna de las tres/.test(C.destinoSxMal(all, '__proto__', 1)),
    'ni la de otra persona, ni la que no se ha leído, ni la que hace de dos, ni un papel que no existe');
  // la puerta de quitar
  const ahora = 1795000000000;
  const pide = cambio => {
    const x = { metodo: 'DELETE', ruta: '/playlists/' + ID(1) + '/items', cuerpo: { items: [{ uri: U(1) }, { uri: U(2) }] }, pase: { id: ID(1), uris: [U(1), U(2)], quita: true },
      permiso: { hasta: ahora + 60000, copia: '/copias/x.json', quita: new Map([[ID(1), new Set([U(1), U(2), U(3)])]]), lotesQ: 2, pls: new Map(), lotes: 0 },
      ahora, leida: ahora - 1000, concedido: true, playlist: { nombre: 'Sound Try', propia: true }, papel: 'try', papeles: 1, enfria: '' };
    if (cambio) cambio(x);
    return x;
  };
  let x = pide(), g = C.puertaQuita(x);
  es(!g.no && g.quita === true && g.ruta === '/playlists/' + ID(1) + '/items' && g.uris.join() === [U(1), U(2)].join() && x.permiso.lotesQ === 1 && x.permiso.quita.get(ID(1)).size === 1, 'quitar lo confirmado de una playlist de Soundeo sale, y gasta el permiso');
  es(/ya se envió/.test(C.puertaQuita(Object.assign(pide(), { permiso: x.permiso })).no), 'la misma petición, repetida, ya no sale');
  const no = (cambio, re, texto) => { const r = C.puertaQuita(pide(cambio)); es(!!r.no && re.test(r.no) && !r.ruta, texto + ' (' + r.no + ')'); };
  no(x => { x.playlist = { nombre: 'NS - House', propia: true }; }, /no se llama/, 'de una «NS -» no se quita nada');
  no(x => { x.playlist = { nombre: 'OG - All', propia: true }; x.papel = 'all'; }, /no se llama/, 'ni de una «OG -»');
  no(x => { x.playlist = { nombre: 'Mis favoritas', propia: true }; }, /no se llama/, 'ni de cualquier otra playlist');
  no(x => { x.playlist = { nombre: 'Sound Try', propia: false }; }, /no es tuya/, 'ni de una que no es suya');
  no(x => { x.playlist = null; }, /no está en lo leído/, 'ni de una que no se ha leído');
  no(x => { x.papeles = 2; }, /más de una/, 'ni si hace de dos playlists de Soundeo');
  no(x => { x.papel = 'down'; }, /no se llama «Sound Down»/, 'ni si en el mapa hace de otra');
  no(x => { x.metodo = 'PUT'; }, /no es una petición de quitar/, 'PUT no sale');
  no(x => { x.metodo = 'POST'; }, /no es una petición de quitar/, 'un POST no pasa por la puerta de quitar');
  no(x => { x.pase.quita = undefined; }, /falta la confirmación/, 'un pase de añadir no sirve para quitar');
  no(x => { x.pase = null; }, /falta la confirmación/, 'sin pase no sale');
  no(x => { x.concedido = false; }, /permiso de escritura/, 'sin el permiso de Spotify no sale');
  no(x => { x.ruta = '/playlists/' + ID(2) + '/items'; }, /no es la llamada confirmada/, 'otra playlist que la del pase no sale');
  no(x => { x.ruta += '?x=1'; }, /no es la llamada confirmada/, 'con parámetros en la dirección no sale');
  no(x => { x.ruta = '/playlists/' + ID(1) + '/tracks'; }, /no es la llamada confirmada/, 'otra ruta no sale');
  no(x => { x.ruta = '/me/tracks'; }, /no es la llamada confirmada/, 'los likes no se tocan');
  no(x => { x.enfria = 'espera'; }, /espera/, 'si la playlist está en cuarentena no sale');
  no(x => { x.permiso = null; }, /confirmada en curso/, 'sin sincronización confirmada no sale');
  no(x => { x.permiso.hasta = ahora - 1; }, /confirmada en curso/, 'con el permiso caducado no sale');
  no(x => { x.permiso.copia = ''; }, /copia/, 'sin copia no sale');
  no(x => { x.leida = ahora - 60000; }, /releído/, 'sin relectura reciente no sale');
  no(x => { x.leida = ahora + 5; }, /releído/, 'una relectura «del futuro» no vale');
  no(x => { x.permiso.quita = new Map(); }, /nada confirmado para quitar/, 'una playlist sin nada confirmado para quitar no pierde nada');
  no(x => { x.permiso.quita = undefined; }, /nada confirmado para quitar/, 'un permiso de solo añadir no deja quitar');
  no(x => { x.permiso.lotesQ = 0; }, /lotes de quitar/, 'sin lotes de quitar pendientes no sale');
  no(x => { x.pase.uris = [U(1), U(9)]; x.cuerpo = { items: [{ uri: U(1) }, { uri: U(9) }] }; }, /no está confirmado para quitar/, 'una canción no confirmada no se quita');
  no(x => { x.pase.uris = [U(1), U(1)]; x.cuerpo = { items: [{ uri: U(1) }, { uri: U(1) }] }; }, /repite/, 'un lote que repite canciones no sale');
  no(x => { x.pase.uris = []; x.cuerpo = { items: [] }; }, /entre 1 y 100/, 'un lote vacío no sale');
  no(x => { const m = Array.from({ length: 101 }, (_, i) => U(100 + i)); x.permiso.quita.set(ID(1), new Set(m)); x.pase.uris = m; x.cuerpo = { items: m.map(u => ({ uri: u })) }; }, /entre 1 y 100/, 'más de 100 no salen');
  no(x => { x.pase.uris = ['spotify:playlist:' + 'a'.repeat(22), U(2)]; }, /no está confirmado/, 'lo que no es una canción no sale');
  no(x => { x.cuerpo = { items: [{ uri: U(1) }] }; }, /cuerpo/, 'el cuerpo tiene que ser el lote entero');
  no(x => { x.cuerpo = { items: [{ uri: U(2) }, { uri: U(1) }] }; }, /cuerpo/, 'y en su orden');
  no(x => { x.cuerpo = { items: [{ uri: U(1), positions: [0] }, { uri: U(2) }] }; }, /cuerpo/, 'sin posiciones');
  no(x => { x.cuerpo = { items: [{ uri: U(1) }, { uri: U(2) }], snapshot_id: 'x' }; }, /cuerpo/, 'sin nada más en el cuerpo');

  // ---- v0.8.0: la puerta de quitar en una sincronización del botón A (permiso.b === false): solo de una «NS -»/«OG -» del mapa ----
  const pideA = cambio => pide(x => {
    x.permiso.b = false; x.playlist = { nombre: 'NS - Groove', propia: true }; x.enMapa = 1; x.papel = undefined; x.papeles = 0;
    if (cambio) cambio(x);
  });
  x = pideA(); g = C.puertaQuita(x);
  es(!g.no && g.quita === true && g.uris.join() === [U(1), U(2)].join() && x.permiso.lotesQ === 1, 'A (v0.8.0): quitar lo confirmado de una «NS -» del mapa sale, y gasta el permiso');
  es(/ya se envió/.test(C.puertaQuita(Object.assign(pideA(), { permiso: x.permiso })).no), 'A: la misma petición, repetida, ya no sale');
  es(!C.puertaQuita(pideA(x => { x.playlist = { nombre: 'OG - All', propia: true }; })).no, 'A: y de una «OG -» del mapa también');
  const noA = (cambio, re, texto) => { const r = C.puertaQuita(pideA(cambio)); es(!!r.no && re.test(r.no) && !r.ruta, 'A: ' + texto + ' (' + r.no + ')'); };
  noA(x => { x.playlist = { nombre: 'Sound All', propia: true }; x.papel = 'all'; x.papeles = 1; }, /no empieza por/, 'en una sincronización de A no se quita de una playlist de Soundeo');
  noA(x => { x.playlist = { nombre: 'Mis favoritas', propia: true }; }, /no empieza por/, 'ni de cualquier otra playlist');
  noA(x => { x.playlist = { nombre: 'NS - Groove', propia: false }; }, /no es tuya/, 'ni de una «NS -» que no es suya');
  noA(x => { x.playlist = null; }, /no está en lo leído/, 'ni de una que no se ha leído');
  noA(x => { x.enMapa = 0; }, /no está en el mapa/, 'ni de una «NS -» que no está en el mapa');
  noA(x => { x.enMapa = 2; }, /hay 2 playlists/, 'ni de una que es pareja de dos playlists de rekordbox');
  noA(x => { x.enMapa = undefined; }, /no está en el mapa/, 'ni si no se sabe cuántas la tienen de pareja');
  noA(x => { x.enfria = 'espera'; }, /espera/, 'ni si está en cuarentena');
  noA(x => { x.leida = ahora - 60000; }, /releído/, 'ni sin relectura reciente');
  noA(x => { x.permiso.quita = new Map(); }, /nada confirmado para quitar/, 'ni de una playlist sin nada confirmado para quitar');
  noA(x => { x.pase.uris = [U(1), U(9)]; x.cuerpo = { items: [{ uri: U(1) }, { uri: U(9) }] }; }, /no está confirmado para quitar/, 'ni una canción no confirmada');
  noA(x => { x.metodo = 'POST'; }, /no es una petición de quitar/, 'un POST no pasa por la puerta de quitar');
  // con un permiso de B, de una «NS -» no sale nada (lo de siempre); y sin permiso tampoco
  noA(x => { x.permiso.b = true; }, /no es ninguna de las tres|no se llama/, 'con un permiso de B, de una «NS -» no se quita (se mira como una de Soundeo)');
  noA(x => { x.permiso = null; }, /no es ninguna de las tres|confirmada en curso/, 'sin permiso no sale');
  es(C.puerta({ metodo: 'DELETE', ruta: '/playlists/' + ID(1) + '/items', cuerpo: { items: [{ uri: U(1) }] }, pase: { id: ID(1), uris: [U(1)] }, permiso: pideA().permiso, ahora, leida: ahora - 1000, concedido: true, destino: () => '' }).no === 'solo se permite añadir (POST)',
    'A: la puerta de añadir sigue sin dejar pasar ningún DELETE');

  // ---- v0.8.0: qué se propone quitar en A (C.aQuita) ----
  {
    const P1 = ID(11), P2 = ID(12), P3 = ID(13), G = 'NS/Groove', GM = 'NS/Groove - -', CH = 'NS/Chill House', OA = 'OG/ALL';
    const base = cambio => {
      const o = { filas: [{ clave: G, id: P1, antes: [U(1), U(2), U(3)], quiere: [U(2)] }, { clave: GM, id: P2, antes: [U(4)], quiere: [U(4), U(1)] }, { clave: CH, id: P3, antes: [], quiere: [] }],
        reg: { [P1 + '|' + U(1)]: { t: 1, p: P1, u: U(1) }, [P1 + '|' + U(2)]: { t: 1 }, [P1 + '|' + U(3)]: { t: 1 } },
        donde: { k1: [GM], k2: [G], k3: [] }, duenos: { [U(1)]: ['k1'], [U(2)]: ['k2'], [U(3)]: ['k3'] }, spDe: { [G]: P1, [GM]: P2, [CH]: P3 } };
      if (cambio) cambio(o);
      return C.aQuita(o);
    };
    let r = base();
    es(r[G].quitar.length === 1 && r[G].quitar[0].uri === U(1) && r[G].quitar[0].a.join() === GM && r[G].quitar[0].dest.join() === P2 && r[G].quitar[0].claves.join() === 'k1' && !r[GM].quitar.length && !r[CH].quitar.length,
      'aQuita: una canción movida en rekordbox de «Groove» a «Groove - -» se propone quitar de la pareja de «Groove», y dice adónde ha ido');
    es(!r[G].quitar.some(q => q.uri === U(2)), 'aQuita: lo que quiere una canción que sigue en esa playlist no se propone');
    es(!r[G].quitar.some(q => q.uri === U(3)), 'aQuita: una borrada de rekordbox (o sacada de New School y Old Gems) no se propone');
    es(!base(o => { delete o.reg[P1 + '|' + U(1)]; })[G].quitar.length, 'aQuita: si el registro no dice que estaba ahí por rekordbox (la pusiste tú a mano), no se propone');
    es(!base(o => { o.reg[P1 + '|' + U(1)] = { t: 2, q: true }; })[G].quitar.length, 'aQuita: un apunte que ya no vale no cuenta');
    es(!base(o => { o.reg[P1 + '|' + U(1)] = 'x'; })[G].quitar.length, 'aQuita: un apunte con mala forma no cuenta');
    es(!base(o => { o.filas[0].quiere.push(U(1)); })[G].quitar.length, 'aQuita: si otra canción de las que siguen en «Groove» tiene esa misma pareja, no se propone');
    es(!base(o => { o.donde.k1 = [GM, G]; })[G].quitar.length, 'aQuita: si sigue en «Groove» (además de en otra), no se propone');
    es(!base(o => { o.filas[0].antes = [U(2), U(3)]; })[G].quitar.length, 'aQuita: si ya no está en la playlist de Spotify, no hay nada que quitar');
    r = base(o => { delete o.spDe[GM]; });
    es(!r[G].quitar.length && r[G].sinPareja.join() === U(1), 'aQuita: si la playlist nueva no tiene pareja en Spotify, no se propone (y se cuenta aparte)');
    r = base(o => { o.spDe[GM] = P1; });
    es(!r[G].quitar.length && r[G].sinPareja.length === 1, 'aQuita: si la nueva tiene de pareja la misma playlist de Spotify, no se propone');
    r = base(o => { o.donde.k1 = [GM, OA]; o.spDe[OA] = ID(14); });
    es(r[G].quitar.length === 1 && r[G].quitar[0].a.join() === [GM, OA].join() && r[G].quitar[0].dest.join() === [P2, ID(14)].join(), 'aQuita: movida a dos playlists: tiene que estar en las dos');
    r = base(o => { o.duenos[U(1)] = ['k3', 'k1']; });
    es(r[G].quitar.length === 1 && r[G].quitar[0].claves.join() === 'k1', 'aQuita: de dos canciones de rekordbox con la misma pareja, cuenta la que se ha movido (la borrada no)');
    r = base(o => { o.duenos[U(1)] = ['k1', 'k2']; });
    es(!r[G].quitar.length, 'aQuita: si una de sus canciones de rekordbox sigue en «Groove», no se propone');
    r = base(o => { o.filas[0].antes = [U(1), U(1), U(2)]; });
    es(r[G].quitar.length === 1, 'aQuita: una canción repetida en la playlist se propone una vez (salen todas sus copias)');
    r = base(o => { o.filas[0].antes = ['spotify:local:a:b:c:1', U(1)]; o.reg[P1 + '|spotify:local:a:b:c:1'] = { t: 1 }; o.duenos['spotify:local:a:b:c:1'] = ['k1']; });
    es(r[G].quitar.length === 1 && r[G].quitar[0].uri === U(1), 'aQuita: lo que no es una canción de Spotify no se propone');
    es(!base(o => { o.filas[0].id = null; })[G].quitar.length, 'aQuita: una playlist sin pareja (o que no se puede usar) no propone nada');
    r = C.aQuita({ filas: [{ clave: '__proto__', id: P1, antes: [U(1)], quiere: [] }], reg: JSON.parse('{"__proto__": {"t": 1}}'), donde: JSON.parse('{"__proto__": ["x"]}'), duenos: {}, spDe: {} });
    es(r && Object.prototype.hasOwnProperty.call(r, '__proto__') ? !r['__proto__'].quitar.length : true, 'aQuita: claves raras no rompen nada');
    es(JSON.stringify(C.aQuita({})) === '{}' && JSON.stringify(C.aQuita(null)) === '{}', 'aQuita: sin datos, nada');
  }
  no(x => { x.cuerpo = { tracks: [{ uri: U(1) }, { uri: U(2) }] }; }, /cuerpo/, 'con el formato antiguo (tracks) no sale');
  no(x => { x.cuerpo = { uris: [U(1), U(2)] }; }, /cuerpo/, 'con el cuerpo de añadir no sale');
  // la puerta de añadir sigue sin dejar pasar un DELETE, con cualquier pase
  es(C.puerta(pide()).no === 'solo se permite añadir (POST)' && C.puerta(pide(x => { x.pase.quita = undefined; })).no === 'solo se permite añadir (POST)', 'la puerta de añadir sigue rechazando cualquier DELETE');
  {
    const x = pide(y => { y.metodo = 'POST'; y.cuerpo = { uris: [U(1)] }; y.destino = () => ''; y.permiso.pls = new Map([[y.pase.id, new Set([U(1)])]]); y.permiso.lotes = 1; });
    es(C.puerta(x).no === 'esa confirmación es para quitar, no para añadir', 'con una confirmación de quitar no se puede añadir: ' + C.puerta(x).no);
  }
  es(C.sxDestino(true, null) === 'down' && C.sxDestino(false, undefined) === 'try' && C.sxDestino(false, { d: 1 }) === 'down' && C.sxDestino(false, { p: {} }) === 'try', 'a Down si está descargada o lo estuvo; si no, a Try');

  // el plan: qué añadir, qué quitar y qué quitó él a mano
  const fav = (id, dest, u, rech) => ({ id, dest, uris: u == null ? {} : { all: U(u), [dest]: U(u) }, rech: (rech || []).map(U) });
  const plan = (favs, reg, cont, quitar) => C.sxPlan({ favs, reg, cont, quitar: quitar === undefined ? true : quitar });
  const us = l => l.map(a => a.uri.slice(14, 17).replace(/0+$/, '')).join(',');
  let P = plan([fav(3, 'try', 3), fav(2, 'down', 2), fav(1, 'try', 1), fav(4, 'try', null)], {}, { all: [], down: [], try: [] });
  es(us(P.all.anadir) === 't3,t2,t1' && us(P.down.anadir) === 't2' && us(P.try.anadir) === 't3,t1' && !P.all.quitar.length && !P.all.mano.length && P.all.ya === 0,
    'primera carga: todo a Sound All y cada una a Down o Try, del favorito más nuevo al más antiguo (v0.7.1: lo nuevo arriba); la que no tiene pareja no entra: ' + us(P.all.anadir));
  P = plan([fav(2, 'down', 2), fav(1, 'try', 1)], {}, { all: [U(1), U(2)], down: [U(2)], try: [U(1)] });
  es(!P.all.anadir.length && !P.down.anadir.length && !P.try.anadir.length && P.all.ya === 2 && P.down.ya === 1 && P.try.ya === 1 && !P.all.quitar.length && !P.try.quitar.length, 'si ya está todo, nada que hacer');
  const reg12 = { 1: { p: { all: U(1), try: U(1) } }, 2: { p: { all: U(2), down: U(2) }, d: 1 } };
  // descarga el favorito 1: va a Down y, cuando esté allí, sale de Try
  P = plan([fav(2, 'down', 2), fav(1, 'down', 1)], reg12, { all: [U(1), U(2)], down: [U(2)], try: [U(1)] });
  es(us(P.down.anadir) === 't1' && P.try.quitar.length === 1 && P.try.quitar[0].motivo === 'descargada' && P.try.quitar[0].trasDown === true && P.try.quitar[0].uri === U(1) && !P.all.quitar.length,
    'al descargar un favorito: se añade a Down y se propone quitar de Try, pendiente de que esté en Down');
  P = plan([fav(2, 'down', 2), fav(1, 'down', 1)], reg12, { all: [U(1), U(2)], down: [U(2), U(1)], try: [U(1)] });
  es(!P.down.anadir.length && P.try.quitar.length === 1 && P.try.quitar[0].trasDown === undefined, 'si ya está en Down, se propone quitar de Try sin más');
  P = plan([fav(2, 'down', 2), fav(1, 'down', 1)], reg12, { all: [U(1), U(2)], down: null, try: [U(1)] });
  es(!P.try.quitar.length && !P.down.usable, 'sin Sound Down a mano, de Try no sale nada por descarga');
  P = plan([fav(2, 'down', 2), fav(1, 'down', 1)], { 2: reg12[2] }, { all: [U(1), U(2)], down: [U(2), U(1)], try: [U(1)] });
  es(!P.try.quitar.length, 'lo que la app no puso en Try (no está en su registro) no se quita, aunque esté descargado');
  // quita la estrella al favorito 2
  P = plan([fav(1, 'try', 1)], reg12, { all: [U(1), U(2)], down: [U(2)], try: [U(1)] });
  es(us(P.all.quitar) === 't2' && us(P.down.quitar) === 't2' && P.all.quitar[0].motivo === 'sin-estrella' && !P.try.quitar.length && !P.all.anadir.length, 'al quitar una estrella, sale de Sound All y de Sound Down (también de Down)');
  P = plan([fav(1, 'try', 1)], reg12, { all: [U(1), U(2)], down: [U(2)], try: [U(1)] }, false);
  es(!P.all.quitar.length && !P.down.quitar.length && !P.try.quitar.length, 'con la lista de Soundeo incompleta o vieja no se propone quitar nada');
  {
    const sin = v => { const Q = C.sxPlan(Object.assign({ favs: [fav(1, 'try', 1)], reg: reg12, cont: { all: [U(1), U(2)], down: [U(2)], try: [U(1)] } }, v)); return !Q.all.quitar.length && !Q.down.quitar.length && !Q.try.quitar.length; };
    es(sin({}) && sin({ quitar: undefined }) && sin({ quitar: null }) && sin({ quitar: 1 }) && sin({ quitar: 'sí' }) && !sin({ quitar: true }), 'solo se propone quitar si quien llama dice expresamente que la lista vale (quitar: true)');
  }
  P = plan([fav(1, 'try', 1)], { 1: reg12[1] }, { all: [U(1), U(2), U(7)], down: [U(2)], try: [U(1)] });
  es(!P.all.quitar.length && !P.down.quitar.length, 'lo que él metió a mano (no está en el registro) no se quita nunca');
  // dos favoritos que son la misma canción de Spotify
  P = plan([fav(5, 'try', 1), fav(1, 'try', 1)], {}, { all: [], down: [], try: [] });
  es(us(P.all.anadir) === 't1' && us(P.try.anadir) === 't1' && P.all.anadir[0].sx.length === 2, 'dos favoritos con la misma canción de Spotify: se añade una vez');
  P = plan([fav(5, 'try', 1)], { 1: reg12[1], 5: { p: { all: U(1), try: U(1) } } }, { all: [U(1)], down: [], try: [U(1)] });
  es(!P.all.quitar.length && !P.try.quitar.length, 'y si a uno le quita la estrella, no sale mientras el otro la quiera');
  // la quitó él a mano
  P = plan([fav(2, 'down', 2), fav(1, 'try', 1)], reg12, { all: [U(1), U(2)], down: [U(2)], try: [] });
  es(!P.try.anadir.length && P.try.mano.length === 1 && P.try.mano[0].uri === U(1) && P.try.mano[0].asi === false && P.try.mano[0].sx.join() === '1' && !P.all.quitar.length, 'lo que él quita a mano de Try no se vuelve a añadir y queda en su lista; en Sound All sigue');
  P = plan([fav(2, 'down', 2), fav(1, 'try', 1)], { 1: { p: reg12[1].p, asi: ['try'] }, 2: reg12[2] }, { all: [U(1), U(2)], down: [U(2)], try: [] });
  es(P.try.mano.length === 1 && P.try.mano[0].asi === true && !P.try.anadir.length, 'con «Dejarla así» sigue sin añadirse, y marcada para no preguntar más');
  // la quitó a mano y ahora el buscador le da otra pareja a ese favorito (otra versión, por ejemplo): tampoco se añade
  P = plan([fav(1, 'try', 8)], { 1: reg12[1] }, { all: [U(1)], down: [], try: [] });
  es(!P.try.anadir.length && P.try.mano.length === 1 && P.try.mano[0].uri === U(8) && us(P.all.anadir) === 't8', 'si quitó a mano la canción de un favorito y ahora el buscador le da otra pareja, tampoco vuelve a esa playlist: ' + us(P.try.anadir));
  P = plan([{ id: 1, dest: 'try', uris: { all: U(8), try: U(8) }, rech: [U(1)] }], { 1: reg12[1] }, { all: [U(1)], down: [], try: [] });
  es(us(P.try.anadir) === 't8' && !P.try.mano.length, 'salvo que la haya rechazado con «No es»: entonces la pareja nueva sí se añade');
  // «No es» pesa más que «descargada»: una pareja rechazada sale de Try aunque el favorito esté descargado y sin pareja nueva
  P = plan([{ id: 1, dest: 'down', uris: {}, rech: [U(1)] }], { 1: reg12[1] }, { all: [U(1)], down: [], try: [U(1)] });
  es(us(P.try.quitar) === 't1' && P.try.quitar[0].motivo === 'no-es' && P.try.quitar[0].trasDown === undefined && us(P.all.quitar) === 't1', 'una pareja rechazada con «No es» sale de Try sin esperar a Sound Down: ' + JSON.stringify(P.try.quitar));
  // «No es» sobre una pareja que la app había puesto: la nueva se añade y la antigua se propone quitar
  P = plan([{ id: 1, dest: 'try', uris: { all: U(8), try: U(8) }, rech: [U(1)] }], { 1: reg12[1] }, { all: [U(1)], down: [], try: [] });
  es(us(P.all.anadir) === 't8' && us(P.try.anadir) === 't8' && us(P.all.quitar) === 't1' && P.all.quitar[0].motivo === 'no-es' && !P.try.mano.length, 'tras un «No es»: la pareja nueva se añade y la antigua, que la app había puesto, se propone quitar');
  // un favorito que ahora no tiene pareja (búsqueda sin hacer, por ejemplo) no pierde lo que ya tenía
  P = plan([fav(1, 'try', null), fav(2, 'down', null)], reg12, { all: [U(1), U(2)], down: [U(2)], try: [U(1)] });
  es(!P.all.quitar.length && !P.down.quitar.length && !P.try.quitar.length, 'un favorito que ahora mismo no tiene pareja (sin buscar, dudosa) no pierde lo que la app ya le puso');
  P = plan([fav(1, C.sxDestino(false, { p: { down: U(1) }, d: 1 }), 1)], { 1: { p: { down: U(1) }, d: 1 } }, { all: [U(1)], down: [U(1)], try: [] });
  es(!P.down.quitar.length && !P.try.anadir.length && P.down.ya === 1, 'nunca vuelve de Down a Try: aunque Soundeo deje de darla por descargada, sigue en Down y no se añade a Try');
  P = plan([fav(1, 'try', 1)], { 1: { p: { all: 'no es una uri' } }, 9: null, 8: { p: null } }, { all: [U(1)], down: [], try: [] });
  es(P.all.ya === 1 && !P.all.quitar.length && us(P.try.anadir) === 't1', 'un registro estropeado no rompe nada ni hace quitar nada');

  // ---------- v0.7.1: el orden de las tres playlists de Soundeo (lo más nuevo arriba) ----------
  {
    const t = n => U(n);
    const fs = [fav(3, 'try', 3), fav(2, 'down', 2), fav(1, 'try', 1)]; // en el orden de Soundeo: el más nuevo primero
    const rA = C.sxRango('all', fs, [], {});
    es(rA.get(t(3)) === 0 && rA.get(t(2)) === 1 && rA.get(t(1)) === 2, 'rango de Sound All: el puesto de cada canción es el de su favorito (el más nuevo, arriba)');
    es(C.sxOrdena([t(1), t(2), t(3)], rA).join() === [t(3), t(2), t(1)].join() && C.sxOrdena([t(1), t(9), t(3)], rA).join() === [t(3), t(1), t(9)].join(),
      'ordenar: por puesto; la que no es de ningún favorito va al final, como estaba');
    const fd = [fav(5, 'down', 5), fav(6, 'down', 6), fav(7, 'down', 7)];
    const rD = C.sxRango('down', fd, [7, 5, 99], {});
    es(C.sxOrdena([t(5), t(6), t(7)], rD).join() === [t(7), t(5), t(6)].join(), 'Sound Down va por «Mis descargas» (lo último bajado, arriba) y detrás las descargadas que no salen ahí, por favoritos');
    const rR = C.sxRango('try', [fav(8, 'try', 8)], [], { 8: { p: { try: t(80) } } });
    es(rR.get(t(80)) === 0 && rR.get(t(8)) === 0, 'también cuenta la canción que la app apuntó para ese favorito en esa playlist');
    const rT = C.sxRango('try', [fav(3, 'try', 3), fav(4, 'try', 3)], [], {});
    es(rT.get(t(3)) === 0, 'dos favoritos con la misma canción: se queda con el puesto del más nuevo');
    const co = (antes, nuevas) => C.sxColoca(antes.map(t), nuevas.map(t), rA);
    const nn = u => u.slice(15).replace(/0+$/, '');
    const txt = r => r.final.map(nn).join('') + '|' + r.grupos.map(g => g.pos + ':' + g.uris.map(nn).join('')).join(' ');
    es(txt(co([2, 1], [3])) === '321|0:3' && txt(co([3, 1], [2])) === '321|1:2' && txt(co([3], [1, 2])) === '321|1:21' && txt(co([], [1, 2, 3])) === '321|0:321',
      'colocar: lo nuevo va a su sitio (arriba si es lo más nuevo), en un solo grupo si va seguido: ' + [txt(co([2, 1], [3])), txt(co([3, 1], [2])), txt(co([3], [1, 2]))].join(' ; '));
    es(txt(co([2], [3, 1])) === '321|0:3 2:1', 'colocar: si va en dos sitios, dos grupos, de arriba abajo y cada uno con su posición: ' + txt(co([2], [3, 1])));
    es(txt(C.sxColoca([t(2), t(9)], [t(1)], rA)) === '219|1:1', 'colocar: lo nuevo va delante de lo que no es de ningún favorito');
    let Q = C.sxPlan({ favs: fs, reg: {}, cont: { all: [t(1), t(2), t(3)], down: [t(2)], try: [t(3), t(1)] }, quitar: true });
    es(Q.all.orden.cambia && Q.all.orden.fuera === 2 && !Q.all.orden.grande && !Q.down.orden.cambia && !Q.try.orden.cambia, 'el plan dice qué playlist no está en su orden y cuántas canciones están fuera de su sitio');
    const larga = Array.from({ length: 101 }, (_, i) => t(100 + i));
    Q = C.sxPlan({ favs: fs, reg: {}, cont: { all: larga, down: [], try: [] }, quitar: true });
    es(Q.all.orden.grande === true && Q.all.orden.puede === false, 'con más de ' + C.MAX_LOTE + ' canciones se avisa de que no se puede ordenar de una vez');
    Q = C.sxPlan({ favs: fs, reg: {}, cont: { all: [t(1), t(2), t(3)], down: [], try: [] }, quitar: true });
    es(Q.all.orden.puede === true && Q.all.orden.raras === 0, 'fuera de su orden, con menos de ' + C.MAX_LOTE + ' y solo canciones: se puede proponer ordenarla');
    Q = C.sxPlan({ favs: fs, reg: {}, cont: { all: [t(1), 'spotify:local:Artista:Album:Tema:300', t(3)], down: [], try: [t(1), '', t(3)] }, quitar: true });
    es(Q.all.orden.cambia && Q.all.orden.raras === 1 && Q.all.orden.puede === false && Q.try.orden.raras === 1 && Q.try.orden.puede === false,
      'con un archivo local o un hueco vacío en la playlist no se propone ordenarla (la petición los perdería): ' + JSON.stringify(Q.all.orden));
    // lo que se propone quitar no cuenta para el orden: va a salir
    Q = C.sxPlan({ favs: [fav(1, 'try', 1)], reg: reg12, cont: { all: [t(2), t(1)], down: [t(2)], try: [t(1)] }, quitar: true });
    es(us(Q.all.quitar) === 't2' && !Q.all.orden.cambia && Q.all.orden.fuera === 0, 'una canción fuera de su sitio que se propone quitar no hace que se proponga ordenar');
    Q = C.sxPlan({ favs: [fav(1, 'try', 1)], reg: reg12, cont: { all: [t(2), t(1)], down: [t(2)], try: [t(1)] }, quitar: false });
    es(!Q.all.quitar.length && Q.all.orden.cambia && Q.all.orden.fuera === 2, 'y si esta vez no se propone quitarla, sí cuenta');
    es(Q.all.orden.vieja === true && Q.all.orden.puede === false, 'con la lista de Soundeo que no vale para quitar (incompleta o vieja), tampoco se propone ordenar');
    Q = C.sxPlan({ favs: fd, reg: {}, cont: { all: [], down: [], try: [] }, quitar: true, dow: [6, 7] });
    es(us(Q.down.anadir) === 't6,t7,t5', 'lo que se añade a Sound Down va en el orden de «Mis descargas»: ' + us(Q.down.anadir));
  }
  // la puerta de añadir con posición (solo el botón B)
  {
    const [a1, a2] = llamada().pase.uris; // las canciones del permiso de prueba de la puerta de añadir (arriba)
    const conPos = c => llamada(Object.assign({ pase: { id: PL, uris: [a1, a2], pos: 0 }, cuerpo: { uris: [a1, a2], position: 0 }, permiso: permisoDe({ b: true }) }, c || {}));
    let gp = C.puerta(conPos());
    es(!gp.no && gp.pos === 0 && gp.uris.join() === [a1, a2].join(), 'añadir con posición: sale en el botón B, y la puerta devuelve la posición (' + gp.no + ')');
    es(/posición no vale/.test(C.puerta(conPos({ permiso: permisoDe() })).no), 'en el botón A no se puede pedir una posición');
    es(/posición no vale/.test(C.puerta(conPos({ pase: { id: PL, uris: [a1, a2], pos: -1 }, cuerpo: { uris: [a1, a2], position: -1 } })).no) &&
      /posición no vale/.test(C.puerta(conPos({ pase: { id: PL, uris: [a1, a2], pos: 1.5 }, cuerpo: { uris: [a1, a2], position: 1.5 } })).no), 'ni una posición negativa o con decimales');
    es(/cuerpo/.test(C.puerta(conPos({ cuerpo: { uris: [a1, a2], position: 3 } })).no) && /cuerpo/.test(C.puerta(conPos({ cuerpo: { uris: [a1, a2] } })).no) &&
      /cuerpo/.test(C.puerta(llamada({ cuerpo: { uris: [a1, a2], position: 0 }, permiso: permisoDe({ b: true }) })).no), 'la posición del cuerpo tiene que ser la confirmada: ni otra, ni que falte, ni una que no se pidió');
  }
  // la puerta de ordenar (PUT con la misma lista en otro orden)
  {
    const lista = [U(1), U(2), U(3)], nueva = [U(3), U(2), U(1)];
    const pideO = cambio => {
      const x = { metodo: 'PUT', ruta: '/playlists/' + ID(1) + '/items', cuerpo: { uris: nueva.slice() }, pase: { id: ID(1), uris: nueva.slice(), ordena: true }, actual: lista.slice(),
        permiso: { hasta: ahora + 60000, copia: '/copias/x.json', ordena: new Set([ID(1)]), lotesO: 1, pls: new Map(), lotes: 0 },
        ahora, leida: ahora - 1000, concedido: true, playlist: { nombre: 'Sound All', propia: true }, papel: 'all', papeles: 1, enfria: '' };
      if (cambio) cambio(x);
      return x;
    };
    let xo = pideO(), go = C.puertaOrden(xo);
    es(!go.no && go.ordena === true && go.ruta === '/playlists/' + ID(1) + '/items' && go.uris.join() === nueva.join() && xo.permiso.lotesO === 0 && !xo.permiso.ordena.has(ID(1)),
      'ordenar: la misma lista en otro orden sale, una vez, y gasta el permiso');
    es(/ya se ha ordenado/.test(C.puertaOrden(Object.assign(pideO(), { permiso: xo.permiso })).no), 'ordenar: la misma petición, repetida, ya no sale');
    const noO = (cambio, re, texto) => { const r = C.puertaOrden(pideO(cambio)); es(!!r.no && re.test(r.no) && !r.ruta, 'ordenar: ' + texto + ' (' + r.no + ')'); };
    noO(x => { x.metodo = 'POST'; }, /PUT/, 'solo con PUT');
    noO(x => { x.pase.ordena = undefined; }, /confirmación/, 'sin la confirmación de ordenar, no');
    noO(x => { x.concedido = false; }, /no ha concedido/, 'sin permiso de escritura en Spotify, no');
    noO(x => { x.ruta = '/playlists/' + ID(2) + '/items'; }, /no es la llamada confirmada/, 'otra playlist, no');
    noO(x => { x.playlist = { nombre: 'NS - House', propia: true }; }, /no se llama/, 'una «NS -», no');
    noO(x => { x.playlist = { nombre: 'Sound All', propia: false }; }, /no es tuya/, 'una que no es suya, no');
    noO(x => { x.papeles = 2; }, /más de una/, 'la que hace de dos, no');
    noO(x => { x.enfria = 'espera'; }, /espera/, 'mientras se enfría, no');
    noO(x => { x.permiso = null; }, /ninguna sincronización/, 'sin sincronización confirmada, no');
    noO(x => { x.permiso.hasta = ahora - 1; }, /ninguna sincronización/, 'con el permiso caducado, no');
    noO(x => { x.permiso.copia = ''; }, /copia/, 'sin copia guardada, no');
    noO(x => { x.leida = ahora - C.FRESCA_ESCR - 1; }, /releído/, 'sin releerla justo antes, no');
    noO(x => { x.permiso.ordena = new Set(); }, /no está confirmada para ordenar/, 'si no se marcó ordenar esa playlist, no');
    noO(x => { x.permiso.lotesO = 0; }, /todas las peticiones/, 'sin peticiones de ordenar por gastar, no');
    noO(x => { x.pase.uris = []; x.cuerpo.uris = []; }, /entre 1 y/, 'una lista vacía, no');
    noO(x => { const l = Array.from({ length: 101 }, (_, i) => U(200 + i)); x.pase.uris = l; x.cuerpo.uris = l.slice(); x.actual = l.slice(); }, /entre 1 y/, 'más de ' + C.MAX_LOTE + ', no');
    noO(x => { x.actual = [U(1), U(2), U(3), U(4)]; }, /mismas canciones/, 'si falta una de las que tiene ahora, no');
    noO(x => { x.actual = [U(1), U(2)]; x.pase.uris = [U(1), U(2), U(3)]; x.cuerpo.uris = [U(1), U(2), U(3)]; }, /mismas canciones/, 'si sobra una, no');
    noO(x => { x.actual = [U(1), U(1), U(2)]; }, /mismas canciones/, 'si cambia una repetida por otra, no');
    noO(x => { x.actual = [U(1), 'spotify:local:a:b:c:1', U(3)]; x.pase.uris = ['spotify:local:a:b:c:1', U(3), U(1)]; x.cuerpo.uris = x.pase.uris.slice(); }, /no es una canción de Spotify/, 'con un archivo local en la playlist, no (no se puede volver a poner)');
    noO(x => { x.cuerpo = { uris: nueva.slice(), position: 0 }; }, /cuerpo/, 'con algo más en el cuerpo, no');
    noO(x => { x.cuerpo = { uris: lista.slice() }; }, /cuerpo/, 'con otro orden en el cuerpo que el confirmado, no');
    const dup = C.puertaOrden(pideO(x => { x.actual = [U(1), U(1), U(2)]; x.pase.uris = [U(2), U(1), U(1)]; x.cuerpo.uris = [U(2), U(1), U(1)]; }));
    es(!dup.no, 'ordenar: una repetida en la playlist se queda repetida (las mismas canciones, con sus repeticiones)');
    es(C.puerta(llamada({ metodo: 'PUT', pase: { id: PL, uris: [U(1), U(2)] } })).no === 'solo se permite añadir (POST)', 'la puerta de añadir sigue sin dejar pasar ningún PUT');
  }
}

console.log('Núcleo: ' + ok + ' comprobaciones bien, ' + mal + ' mal.');
process.exit(mal ? 1 : 0);
