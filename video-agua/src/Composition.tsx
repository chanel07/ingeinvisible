import React from 'react';
import {AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {INVI} from './Invi';
import {PERRITO} from './Perrito';

export type Caption = {start: number; end: number; text: string};
export type Etiqueta = {texto: string; cuando?: string};
export type ItemLista = string | {texto: string; cuando?: string; nota?: string; op?: string};
export type Plantilla = {tipo: string; mito?: string; verdad?: string; titulo?: string; items?: ItemLista[]; si?: ItemLista[]; no?: ItemLista[]; tituloSi?: string; tituloNo?: string; letra?: string; agente?: string; nunca?: string; resultado?: string; cuandoResultado?: string; numero?: string | number; pregunta?: string; opciones?: string[]; correcta?: string; cuandoCuenta?: string; cuandoRevela?: string};
export type Toma = {desde: string; clip: string; buscar: string; seccion?: string; etiquetas?: unknown; plantilla?: Plantilla; banner?: string};
export type VideoProps = {captions: Caption[]; plan: Toma[]; volumen?: number[]};

// Marca del canal. Se cambia con la variable REMOTION_MARCA en el workflow.
// El formato es "PARTE1|PARTE2": la primera va en blanco, la segunda en color.
const MARCA = (process.env.REMOTION_MARCA ?? 'INGENIERÍA|INVISIBLE').split('|');
const MARCA_1 = MARCA[0] ?? '';
const MARCA_2 = MARCA[1] ?? '';

// Boton final para invitar a suscribirse. Se cambia con REMOTION_CIERRE.
// Formato "BOTON|TEXTO DEBAJO" (el texto de debajo es opcional).
// Si el workflow pone otra marca y no define cierre, no se muestra nada.
const CIERRE = process.env.REMOTION_CIERRE ?? (process.env.REMOTION_MARCA ? '' : 'Suscríbete');

// Titulo grande de los primeros segundos (la pregunta del video).
// Lo pasa el workflow con REMOTION_TITULO. Si viene vacio, no se muestra.
const TITULO = (process.env.REMOTION_TITULO ?? '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
const SEGUNDOS_TITULO = Number(process.env.REMOTION_TITULO_SEG ?? 2.6) || 2.6;

// Subtitulos tipo karaoke: la palabra que se esta diciendo se pinta de amarillo.
// Se apaga poniendo REMOTION_KARAOKE=no en el workflow.
const KARAOKE = (process.env.REMOTION_KARAOKE ?? 'si').toLowerCase() !== 'no';

// Modo limpio para Facebook: sin barra de progreso, sin cuadricula, sin marca y
// sin el puntico de las etiquetas. Facebook baja el alcance cuando detecta cosas
// superpuestas que parecen marcas de agua. Se activa con REMOTION_LIMPIO=si.
const LIMPIO = (process.env.REMOTION_LIMPIO ?? 'no').toLowerCase() === 'si';
const PALABRAS_POR_GRUPO = 4;

// Efectos de sonido (archivos en public/sfx/). Suenan bajito para no tapar la voz.
// Se apagan con REMOTION_SFX=no en el workflow.
const SFX = (process.env.REMOTION_SFX ?? 'si').toLowerCase() !== 'no';
const Sfx = ({src, at = 0, vol}: {src: string; at?: number; vol: number}) => {
  const {fps} = useVideoConfig();
  if (!SFX) return null;
  return (
    <Sequence from={Math.max(0, Math.round(at))} durationInFrames={Math.round(1.5 * fps)} layout="none">
      <Audio src={staticFile(`sfx/${src}`)} volume={vol} />
    </Sequence>
  );
};

// Musica de fondo (archivo en public/musica/). La elige el workflow al azar con
// REMOTION_MUSICA. Si viene vacio, el video sale sin musica.
const MUSICA = (process.env.REMOTION_MUSICA ?? '').trim();
const MUSICA_PAUSA = 0.32; // volumen cuando la voz no habla
const MUSICA_VOZ = 0.2; // volumen mientras la voz habla

// Ritmo visual: barrido entre clips y golpe de zoom en las palabras clave.
// Se apagan con REMOTION_BARRIDO=no y REMOTION_GOLPES=no en el workflow.
const BARRIDO = (process.env.REMOTION_BARRIDO ?? 'si').toLowerCase() !== 'no';
const GOLPES = (process.env.REMOTION_GOLPES ?? 'si').toLowerCase() !== 'no';
const BARRIDO_FRAMES = 9;

// Personaje del video, segun REMOTION_PERSONAJE en el workflow:
// si = Invi, el ingeniero invisible (src/Invi.tsx); perro = el perrito de la pagina (src/Perrito.tsx); no = ninguno.
const TIPO_PERSONAJE = (process.env.REMOTION_PERSONAJE ?? 'si').toLowerCase();
const PERSONAJE = TIPO_PERSONAJE !== 'no';
const DIBUJOS = TIPO_PERSONAJE === 'perro' ? PERRITO : INVI;
const CIERRE_INVI = (process.env.REMOTION_CIERRE_INVI ?? (TIPO_PERSONAJE === 'perro' ? '¡Sigue la página para más!' : '¡Sígueme para el de mañana!')).trim();
type PoseInvi = 'saludo' | 'senala' | 'sorpresa' | 'pulgar';

// Perrito que habla: aparece durante todo el video moviendo la boca al ritmo de la voz.
// Lo activa el workflow con REMOTION_HABLA=si. Necesita public/volumen.json (scripts/volumen-voz.mjs)
// y las tres imagenes de la boca en public/ (perro3d-boca-cerrada, -medio y -abierta).
const HABLA = (process.env.REMOTION_HABLA ?? 'no').toLowerCase() === 'si';
const BOCAS = {
  cerrada: staticFile('perro3d-boca-cerrada.png'),
  medio: staticFile('perro3d-boca-medio.png'),
  abierta: staticFile('perro3d-boca-abierta.png'),
};

const AMARILLO = '#f5c400';
const ROJO = '#ff0000';
const OSCURO = '#0a1217';
const FUNDIDO = 12;
const fijo = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

const norm = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

const dosDigitos = (n: number) => (n < 10 ? `0${n}` : `${n}`);

// Gemini a veces manda las etiquetas como texto suelto o en otro formato.
// Esto las convierte siempre en una lista valida, o en lista vacia.
const listaEtiquetas = (et: unknown): Etiqueta[] => {
  if (Array.isArray(et)) {
    return et
      .map((e) => (typeof e === 'string' ? {texto: e} : e))
      .filter((e): e is Etiqueta => !!e && typeof e === 'object' && typeof (e as Etiqueta).texto === 'string' && (e as Etiqueta).texto.trim() !== '');
  }
  if (typeof et === 'string' && et.trim()) return [{texto: et.trim()}];
  if (et && typeof et === 'object' && typeof (et as Etiqueta).texto === 'string') return [et as Etiqueta];
  return [];
};

const buscarInicio = (captions: Caption[], frase: string | undefined, desde: number) => {
  if (!frase) return null;
  const f = norm(frase);
  if (!f) return null;

  const directo = captions.find((x) => x.start >= desde - 0.01 && norm(x.text).includes(f));
  if (directo) return directo.start;

  const posibles = captions.filter((x) => x.start >= desde - 0.01);
  let acumulado = '';
  const marcas: number[] = [];
  for (const c of posibles) {
    acumulado += (acumulado ? ' ' : '') + norm(c.text);
    marcas.push(acumulado.length);
  }

  const ubicar = (pos: number) => {
    const i = marcas.findIndex((fin) => fin > pos);
    return i >= 0 ? posibles[i].start : null;
  };

  const pos = acumulado.indexOf(f);
  if (pos >= 0) return ubicar(pos);

  const palabras = f.split(' ');
  for (let corte = palabras.length - 1; corte >= 3; corte--) {
    const p = acumulado.indexOf(palabras.slice(0, corte).join(' '));
    if (p >= 0) return ubicar(p);
  }
  return null;
};

const EtiquetaBox = ({texto, desdeFrame, posicion}: {texto: string; desdeFrame: number; posicion: number}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const inicio = desdeFrame + posicion * 8;
  if (frame < inicio) return null;
  const s = spring({frame: frame - inicio, fps, config: {damping: 14, stiffness: 120}});
  const pulso = 1 + Math.sin((frame - inicio) / 6) * 0.25;
  return (
    <div style={{position: 'absolute', right: 80, top: 190 + posicion * 140, display: 'flex', alignItems: 'center', gap: 18, opacity: Math.min(1, s), transform: `translateX(${(1 - s) * 140}px)`}}>
      {!LIMPIO && <div style={{width: 20, height: 20, borderRadius: 10, background: AMARILLO, transform: `scale(${pulso})`, boxShadow: `0 0 24px ${AMARILLO}`}} />}
      <div style={{background: 'rgba(10,18,23,0.85)', borderLeft: `8px solid ${AMARILLO}`, color: '#fff', fontSize: 46, fontWeight: 800, padding: '14px 30px', letterSpacing: 1, textTransform: 'uppercase', boxShadow: '0 10px 30px rgba(0,0,0,0.5)'}}>
        {texto}
      </div>
    </div>
  );
};

const TomaVideo = ({toma, indice, inicio, fin, captions}: {toma: Toma; indice: number; inicio: number; fin: number; captions: Caption[]}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const dur = Math.max(1, (fin - inicio) * fps + FUNDIDO);
  // La PRIMERA toma entra sin fundido: si no, el fotograma cero sale negro
  // y ese es el que Facebook y YouTube usan como portada del video.
  const zoom = interpolate(frame, [0, dur], indice % 2 === 0 ? [1.05, 1.18] : [1.18, 1.05], fijo);
  const mover = interpolate(frame, [0, dur], indice % 2 === 0 ? [-25, 25] : [25, -25], fijo);

  // Entrada: la primera toma aparece de una vez; las demas entran con un barrido
  // rapido desde un lado (o con fundido si se apago el barrido en el workflow).
  const entrada = indice === 0 ? 1 : interpolate(frame, [0, BARRIDO_FRAMES], [0, 1], {...fijo, easing: (x) => 1 - Math.pow(1 - x, 3)});
  const lado = indice % 2 === 0 ? 1 : -1;
  const estiloEntrada = BARRIDO && indice > 0
    ? {transform: `translateX(${(1 - entrada) * 100 * lado}%)`, filter: entrada < 1 ? `blur(${(1 - entrada) * 14}px)` : 'none'}
    : {opacity: indice === 0 ? 1 : interpolate(frame, [0, FUNDIDO], [0, 1], fijo)};

  return (
    <AbsoluteFill style={{...estiloEntrada, overflow: 'hidden'}}>
      {BARRIDO && indice > 0 && <Sfx src="whoosh.mp3" at={0} vol={0.09} />}
      <AbsoluteFill style={{transform: `scale(${zoom}) translateX(${mover}px)`}}>
        {/* Imagen de respaldo debajo del primer clip: el video tarda casi un
            segundo en decodificar y mientras tanto se veia negro. */}
        {indice === 0 && (
          <Img
            src={staticFile('portada.jpg')}
            style={{position: 'absolute', width: '100%', height: '100%', objectFit: 'cover'}}
          />
        )}
        <OffthreadVideo src={staticFile(`clips/${toma.clip}`)} muted style={{width: '100%', height: '100%', objectFit: 'cover'}} />
      </AbsoluteFill>
      {listaEtiquetas(toma.etiquetas).map((e, k) => {
        const s = buscarInicio(captions, e.cuando, inicio);
        const seg = Math.max(0, (s ?? inicio + 1) - inicio);
        const desdeFrame = Math.round(seg * fps);
        return (
          <React.Fragment key={k}>
            <EtiquetaBox texto={e.texto} desdeFrame={desdeFrame} posicion={k} />
            <Sfx src="pop.mp3" at={desdeFrame + k * 8} vol={0.16} />
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
  );
};

// Invi aparece con un rebote, flota suavecito y, si se pide, se va hacia un lado
const Invi = ({pose, size, desde = 0, hasta, lado = 'izquierda', style}: {pose: PoseInvi; size: number; desde?: number; hasta?: number; lado?: 'izquierda' | 'derecha'; style: React.CSSProperties}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  if (!PERSONAJE || frame < desde || (hasta !== undefined && frame > hasta + 8)) return null;
  const entra = spring({frame: frame - desde, fps, config: {damping: 10, stiffness: 170}});
  const sale = hasta !== undefined ? interpolate(frame, [hasta, hasta + 8], [0, 1], fijo) : 0;
  const flota = Math.sin((frame - desde) / 9) * 7;
  const saluda = pose === 'saludo' ? Math.sin((frame - desde) / 3.5) * 6 : 0;
  // El Invi 3D es de cuerpo entero (mas alto que ancho): se agranda un poco para que se vea igual de grande
  const esDibujo = DIBUJOS[pose].startsWith('<svg');
  const tam = esDibujo ? size : Math.round(size * 1.3);
  const fuera = (lado === 'izquierda' ? -1 : 1) * sale * tam * 1.3;
  return (
    <Img
      src={esDibujo ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(DIBUJOS[pose])}` : DIBUJOS[pose]}
      style={{position: 'absolute', width: tam, height: tam, objectFit: 'contain', objectPosition: 'bottom', ...style, transform: `translate(${fuera}px, ${flota}px) scale(${Math.max(0, entra)}) rotate(${saluda}deg)`, filter: 'drop-shadow(0 10px 22px rgba(0,0,0,0.45))'}}
    />
  );
};

// Zona segura de los videos verticales (Reels y Shorts): Facebook, Instagram y YouTube tapan
// el 35% de abajo con el nombre, la descripcion y los botones. Los subtitulos y el personaje
// van por encima de esa zona. En los videos horizontales no hace falta.
const SUB_VERTICAL = '36%';
const PERSONAJE_VERTICAL = '47%';

// El perrito que habla. La boca se elige segun el volumen de la voz en cada cuadro:
// silencio = cerrada, voz suave = medio abierta, voz fuerte = abierta.
const PersonajeHabla = ({volumen, desde}: {volumen: number[]; desde: number}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const f = frame + desde;
  // Se mira un poquito el cuadro anterior para que la boca no tiemble
  const v = Math.max(volumen[f] ?? 0, (volumen[f - 1] ?? 0) * 0.7);
  const boca: keyof typeof BOCAS = v < 0.25 ? 'cerrada' : v < 0.65 ? 'medio' : 'abierta';
  const entra = spring({frame, fps, config: {damping: 11, stiffness: 160}});
  const flota = Math.sin(frame / 12) * 5;
  const alto = vertical ? 560 : 430;
  const ancho = Math.round(alto * (460 / 705));
  return (
    <div
      style={{
        position: 'absolute',
        left: vertical ? 6 : 30,
        bottom: vertical ? '46%' : '5%',
        width: ancho,
        height: alto,
        transform: `translateY(${flota + (1 - Math.min(1, entra)) * 260}px) scale(${Math.max(0, Math.min(1, entra)) * (1 + v * 0.02)})`,
        transformOrigin: 'bottom center',
        filter: 'drop-shadow(0 12px 24px rgba(0,0,0,0.5))',
      }}
    >
      {(Object.keys(BOCAS) as (keyof typeof BOCAS)[]).map((k) => (
        <Img key={k} src={BOCAS[k]} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', opacity: k === boca ? 1 : 0}} />
      ))}
    </div>
  );
};

// Inicio del video: Invi saluda desde la izquierda y se va
const InviIntro = () => {
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  return (
    <>
      <Invi pose="saludo" size={400} desde={2} hasta={Math.round(1.9 * fps)} style={{left: 20, bottom: vertical ? PERSONAJE_VERTICAL : '30%'}} />
      <Sfx src="pop.mp3" at={2} vol={0.2} />
    </>
  );
};

// Final del video: Invi aprueba con un globo de texto que invita a seguir el canal.
// En vertical va por encima de los subtitulos, para no tapar las ultimas palabras.
const CierreInvi = () => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  // En horizontal Invi va mas pequeno y el globo mas arriba, para que no tape el texto
  const tam = vertical ? 440 : 360;
  // El Invi 3D sale 30% mas grande (ver componente Invi): el globo va mas arriba para no tapar el casco
  const es3d = !DIBUJOS.pulgar.startsWith('<svg');
  const tamReal = es3d ? Math.round(tam * 1.3) : tam;
  const globo = spring({frame: frame - 6, fps, config: {damping: 11, stiffness: 160}});
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: 0, right: 0, bottom: vertical ? (es3d ? '77%' : '73%') : (es3d ? '66%' : '61%'), display: 'flex', justifyContent: 'center', opacity: Math.min(1, Math.max(0, globo)), transform: `scale(${0.6 + 0.4 * Math.max(0, globo)})`}}>
        <div style={{position: 'relative', background: '#ffffff', color: '#10233a', fontWeight: 900, fontSize: 54, padding: '22px 40px', borderRadius: 40, border: '6px solid #10233a', boxShadow: '0 12px 30px rgba(0,0,0,0.45)', textAlign: 'center', maxWidth: '80%'}}>
          {CIERRE_INVI}
          <div style={{position: 'absolute', left: '50%', bottom: -34, width: 0, height: 0, borderLeft: '22px solid transparent', borderRight: '22px solid transparent', borderTop: '34px solid #10233a', transform: 'translateX(-50%)'}} />
        </div>
      </div>
      <Invi pose="pulgar" size={tam} style={{left: `calc(50% - ${tamReal / 2}px)`, bottom: vertical ? '46%' : '20%'}} />
    </AbsoluteFill>
  );
};

// Plantilla animada "Mito o verdad": un dibujo propio en vez de un clip de stock.
// Aparece el mito, se tacha con un sello rojo y despues sube la verdad.
const VERDE = '#2ecc71';
const ROJO_MITO = '#ff4d4d';
const tamTexto = (t: string, base: number) => (t.length > 60 ? base * 0.72 : t.length > 40 ? base * 0.85 : base);

const PlantillaMito = ({mito, verdad, dur}: {mito: string; verdad: string; dur: number}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const base = vertical ? width * 0.072 : height * 0.075;

  const tTachar = Math.max(Math.round(1.4 * fps), Math.round(dur * 0.36));
  const tVerdad = tTachar + Math.round(0.6 * fps);

  const fundido = interpolate(frame, [0, FUNDIDO], [0, 1], fijo);
  const entraMito = spring({frame, fps, config: {damping: 14, stiffness: 120}});
  const tacha = interpolate(frame, [tTachar, tTachar + Math.round(0.35 * fps)], [0, 1], fijo);
  const sello = spring({frame: frame - tTachar, fps, config: {damping: 9, stiffness: 180}});
  const entraVerdad = spring({frame: frame - tVerdad, fps, config: {damping: 14, stiffness: 110}});
  const apagaMito = interpolate(frame, [tVerdad, tVerdad + 12], [1, 0.55], fijo);
  const brillo = 0.5 + 0.5 * Math.sin(frame / 18);

  const tarjeta = {
    background: 'rgba(255,255,255,0.07)',
    borderRadius: 32,
    padding: vertical ? '44px 46px' : '30px 40px',
    width: vertical ? '84%' : '38%',
    position: 'relative' as const,
    boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
  };
  const pastilla = (color: string) => ({
    display: 'inline-block',
    background: color,
    color: '#fff',
    fontWeight: 900,
    fontSize: base * 0.55,
    letterSpacing: 4,
    padding: '8px 26px',
    borderRadius: 999,
    marginBottom: 18,
  });
  const icono = (color: string, escala: number) => ({
    position: 'absolute' as const,
    right: -28,
    top: -38,
    width: base * 1.7,
    height: base * 1.7,
    borderRadius: '50%',
    background: color,
    color: '#fff',
    fontSize: base * 1.05,
    fontWeight: 900,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transform: `scale(${escala}) rotate(${(1 - escala) * -40}deg)`,
    boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
    border: '6px solid #fff',
  });

  return (
    <AbsoluteFill style={{opacity: fundido, background: 'linear-gradient(160deg, #0d1b2a 0%, #1b3a4b 55%, #234e52 100%)'}}>
      <Sfx src="whoosh.mp3" at={0} vol={0.22} />
      <Sfx src="tachar.mp3" at={tTachar} vol={0.28} />
      <Sfx src="ding.mp3" at={tVerdad} vol={0.22} />
      <Invi pose="sorpresa" size={300} desde={6} hasta={tVerdad - 8} style={{left: 10, bottom: vertical ? PERSONAJE_VERTICAL : '6%'}} />
      <Invi pose="pulgar" size={300} desde={tVerdad} style={{left: 10, bottom: vertical ? PERSONAJE_VERTICAL : '6%'}} />
      <AbsoluteFill style={{background: `radial-gradient(circle at 50% 30%, rgba(245,196,0,${0.10 + 0.06 * brillo}) 0%, transparent 55%)`}} />
      <AbsoluteFill style={{alignItems: 'center', justifyContent: vertical ? 'flex-start' : 'center', paddingTop: vertical ? '16%' : 0, paddingLeft: vertical ? 0 : 280, gap: vertical ? 70 : 60, flexDirection: vertical ? 'column' : 'row'}}>
        <div style={{...tarjeta, opacity: Math.min(1, entraMito) * apagaMito, transform: `translateY(${(1 - entraMito) * -80}px) scale(${0.9 + 0.1 * entraMito})`}}>
          <div style={pastilla(ROJO_MITO)}>MITO</div>
          <div style={{position: 'relative', color: '#fff', fontWeight: 900, fontSize: tamTexto(mito, base), lineHeight: 1.18}}>
            {mito}
            <div style={{position: 'absolute', left: -10, top: '48%', height: base * 0.16, width: `calc(${tacha * 100}% + 20px)`, background: ROJO_MITO, borderRadius: 8, transform: 'rotate(-4deg)', boxShadow: '0 4px 14px rgba(0,0,0,0.4)'}} />
          </div>
          <div style={icono(ROJO_MITO, Math.max(0, sello))}>✗</div>
        </div>
        <div style={{...tarjeta, opacity: Math.min(1, Math.max(0, entraVerdad)), transform: `translateY(${(1 - entraVerdad) * 140}px)`, background: 'rgba(46,204,113,0.12)'}}>
          <div style={pastilla(VERDE)}>VERDAD</div>
          <div style={{color: '#fff', fontWeight: 900, fontSize: tamTexto(verdad, base), lineHeight: 1.18}}>{verdad}</div>
          <div style={icono(VERDE, Math.max(0, entraVerdad))}>✓</div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// Plantilla animada "Lista": los puntos aparecen uno por uno, con su numero.
// Si cada punto trae "cuando", aparece justo cuando la voz lo dice; si no, se reparten en el tiempo.
const PlantillaLista = ({titulo, items, dur, inicio, captions}: {titulo?: string; items: ItemLista[]; dur: number; inicio: number; captions: Caption[]}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const lista = items.map((it) => (typeof it === 'string' ? {texto: it} : it)).filter((it) => it && it.texto);
  const n = Math.max(1, lista.length);
  const base = (vertical ? width * 0.062 : height * 0.06) * (n > 6 ? 0.8 : 1);

  // Momento en que aparece cada punto
  const margen = Math.round(0.3 * fps);
  const paso = Math.max(1, Math.floor((dur - margen * 2) / n));
  const momentos = lista.map((it, k) => {
    const s = buscarInicio(captions, it.cuando, inicio);
    const f = s !== null ? Math.round((s - inicio) * fps) : margen + k * paso;
    return Math.max(0, Math.min(dur - 6, f));
  });
  let actual = -1;
  momentos.forEach((m, k) => {
    if (frame >= m) actual = k;
  });

  const fundido = interpolate(frame, [0, FUNDIDO], [0, 1], fijo);
  const entraTitulo = spring({frame, fps, config: {damping: 14, stiffness: 120}});
  const brillo = 0.5 + 0.5 * Math.sin(frame / 18);

  return (
    <AbsoluteFill style={{opacity: fundido, background: 'linear-gradient(160deg, #0d1b2a 0%, #1b2f4b 55%, #2a2350 100%)'}}>
      <Sfx src="whoosh.mp3" at={0} vol={0.2} />
      {momentos.map((m, k) => (
        <Sfx key={`pop${k}`} src="pop.mp3" at={m} vol={0.26} />
      ))}
      <Invi pose="senala" size={260} desde={8} style={{left: 6, bottom: vertical ? PERSONAJE_VERTICAL : '4%'}} />
      <AbsoluteFill style={{background: `radial-gradient(circle at 50% 25%, rgba(245,196,0,${0.09 + 0.05 * brillo}) 0%, transparent 55%)`}} />
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'flex-start', paddingTop: vertical ? '12%' : '5%', flexDirection: 'column', gap: vertical ? 26 : 16}}>
        {titulo && (
          <div style={{color: AMARILLO, fontWeight: 900, fontSize: base * 1.05, textTransform: 'uppercase', letterSpacing: 2, textAlign: 'center', width: '86%', marginBottom: vertical ? 18 : 8, opacity: entraTitulo, transform: `translateY(${(1 - entraTitulo) * -40}px)`, textShadow: '0 6px 24px rgba(0,0,0,0.6)'}}>
            {titulo}
          </div>
        )}
        {lista.map((it, k) => {
          const sp = spring({frame: frame - momentos[k], fps, config: {damping: 13, stiffness: 140}});
          if (frame < momentos[k]) return null;
          const esActual = k === actual;
          return (
            <div
              key={k}
              style={{
                width: vertical ? '86%' : '62%',
                display: 'flex',
                alignItems: 'center',
                gap: 26,
                padding: vertical ? '20px 28px' : '12px 22px',
                borderRadius: 26,
                background: esActual ? 'rgba(245,196,0,0.16)' : 'rgba(255,255,255,0.07)',
                boxShadow: esActual ? '0 0 0 4px rgba(245,196,0,0.55), 0 16px 40px rgba(0,0,0,0.35)' : '0 10px 26px rgba(0,0,0,0.25)',
                opacity: Math.min(1, sp) * (esActual ? 1 : 0.78),
                transform: `translateX(${(1 - sp) * 160}px)`,
              }}
            >
              <div style={{flex: '0 0 auto', width: base * 1.35, height: base * 1.35, borderRadius: '50%', background: AMARILLO, color: '#111', fontWeight: 900, fontSize: base * 0.8, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `scale(${0.6 + 0.4 * Math.min(1, sp)})`}}>
                {k + 1}
              </div>
              <div style={{color: '#fff', fontWeight: 900, fontSize: it.texto.length > 28 ? base * 0.82 : base, lineHeight: 1.15}}>{it.texto}</div>
            </div>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// Plantilla animada "SÍ o NO": pantalla partida, lo que SÍ en verde y lo que NO en rojo.
// Cada punto entra cuando la voz lo dice (si trae "cuando"); si no, primero los del SÍ y luego los del NO.
const PlantillaSiNo = ({titulo, si, no, tituloSi, tituloNo, dur, inicio, captions}: {titulo?: string; si: ItemLista[]; no: ItemLista[]; tituloSi?: string; tituloNo?: string; dur: number; inicio: number; captions: Caption[]}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const aItems = (l: ItemLista[]) => l.map((it) => (typeof it === 'string' ? {texto: it} : it)).filter((it) => it && it.texto);
  const listaSi = aItems(si);
  const listaNo = aItems(no);
  const n = Math.max(1, listaSi.length + listaNo.length);
  // Con uno o dos puntos por lado (la regla final de "Mientras ves esto") todo va mas grande y centrado
  const pocos = Math.max(listaSi.length, listaNo.length) <= 2;
  const base = (vertical ? width * 0.05 : height * 0.055) * (Math.max(listaSi.length, listaNo.length) > 4 ? 0.85 : pocos ? 1.25 : 1);

  const margen = Math.round(0.4 * fps);
  const paso = Math.max(1, Math.floor((dur - margen * 2) / n));
  const momento = (it: {texto: string; cuando?: string}, k: number) => {
    const s = buscarInicio(captions, it.cuando, inicio);
    const f = s !== null ? Math.round((s - inicio) * fps) : margen + k * paso;
    return Math.max(0, Math.min(dur - 6, f));
  };
  const momentosSi = listaSi.map((it, k) => momento(it, k));
  const momentosNo = listaNo.map((it, k) => momento(it, listaSi.length + k));

  const fundido = interpolate(frame, [0, FUNDIDO], [0, 1], fijo);
  const entra = spring({frame, fps, config: {damping: 14, stiffness: 120}});
  const brillo = 0.5 + 0.5 * Math.sin(frame / 18);

  const columna = (lista: {texto: string}[], momentos: number[], esSi: boolean, cabecera: string) => {
    const color = esSi ? VERDE : ROJO_MITO;
    return (
      <div style={{flex: 1, display: 'flex', flexDirection: 'column', gap: vertical ? 18 : 12, padding: vertical ? '22px 16px' : '18px 22px', borderRadius: 30, background: esSi ? 'rgba(46,204,113,0.14)' : 'rgba(255,77,77,0.14)', boxShadow: `0 0 0 4px ${color}55`, opacity: entra, transform: `translateY(${(1 - entra) * 60}px)`}}>
        <div style={{alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 12, background: color, color: '#fff', fontWeight: 900, fontSize: base * 1.05, letterSpacing: 3, padding: '8px 26px', borderRadius: 999, marginBottom: 6, whiteSpace: 'nowrap', boxShadow: '0 8px 20px rgba(0,0,0,0.35)'}}>
          <IconoClave tipo={esSi ? 'check' : 'x'} size={base * 1.2} />
          {cabecera}
        </div>
        {lista.map((it, k) => {
          if (frame < momentos[k]) return null;
          const sp = spring({frame: frame - momentos[k], fps, config: {damping: 12, stiffness: 160}});
          return (
            <div key={k} style={{display: 'flex', alignItems: 'center', gap: 12, background: 'rgba(0,0,0,0.35)', borderRadius: 20, padding: vertical ? '14px 14px' : '12px 18px', transform: `scale(${0.7 + 0.3 * Math.min(1, sp)})`, opacity: Math.min(1, sp)}}>
              <div style={{flex: '0 0 auto', width: base * 0.45, height: base * 0.45, borderRadius: '50%', background: color}} />
              <div style={{color: '#fff', fontWeight: 900, fontSize: it.texto.length > 18 ? base * 0.78 : base * 0.9, lineHeight: 1.1}}>{it.texto}</div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <AbsoluteFill style={{opacity: fundido, background: 'linear-gradient(160deg, #0d1b2a 0%, #1b2f4b 50%, #3a1f4b 100%)'}}>
      <Sfx src="whoosh.mp3" at={0} vol={0.2} />
      {momentosSi.map((m, k) => (
        <Sfx key={`si${k}`} src="ding.mp3" at={m} vol={0.16} />
      ))}
      {momentosNo.map((m, k) => (
        <Sfx key={`no${k}`} src="pop.mp3" at={m} vol={0.26} />
      ))}
      <Invi pose="senala" size={240} desde={8} style={{left: 6, bottom: vertical ? PERSONAJE_VERTICAL : '4%'}} />
      <AbsoluteFill style={{background: `radial-gradient(circle at 50% 20%, rgba(245,196,0,${0.08 + 0.05 * brillo}) 0%, transparent 55%)`}} />
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'flex-start', paddingTop: vertical ? (pocos ? '20%' : '11%') : '5%', flexDirection: 'column', gap: vertical ? 26 : 16}}>
        {titulo && (
          <div style={{color: AMARILLO, fontWeight: 900, fontSize: base * 1.25, textTransform: 'uppercase', letterSpacing: 2, textAlign: 'center', width: '88%', opacity: entra, textShadow: '0 6px 24px rgba(0,0,0,0.6)'}}>
            {titulo}
          </div>
        )}
        <div style={{display: 'flex', gap: vertical ? 18 : 30, width: vertical ? '92%' : '80%'}}>
          {columna(listaSi, momentosSi, true, tituloSi || 'SÍ')}
          {columna(listaNo, momentosNo, false, tituloNo || 'NO')}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// Plantilla animada "Clase": una ficha dibujada con codigo (ideal para clases de fuego,
// tipos de algo, categorias). Simbolo grande con su letra, ejemplos que entran con la voz,
// con que se apaga (con un extintor dibujado) y una advertencia opcional.
const CLASES_FUEGO: Record<string, {color: string; forma: string}> = {
  A: {color: '#22b14c', forma: 'triangulo'},
  B: {color: '#e8262f', forma: 'cuadrado'},
  C: {color: '#1e6fe0', forma: 'circulo'},
  D: {color: '#f5c400', forma: 'estrella'},
  K: {color: '#2b2b2b', forma: 'hexagono'},
};

const SimboloClase = ({letra, size}: {letra: string; size: number}) => {
  const c = CLASES_FUEGO[letra.toUpperCase()] ?? {color: '#ff7a1a', forma: 'circulo'};
  const borde = {stroke: '#ffffff', strokeWidth: 6, strokeLinejoin: 'round' as const};
  const texto = c.forma === 'estrella' || letra.toUpperCase() === 'D' ? '#111' : '#fff';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{filter: 'drop-shadow(0 14px 30px rgba(0,0,0,0.5))'}}>
      {c.forma === 'triangulo' && <polygon points="50,6 96,90 4,90" fill={c.color} {...borde} />}
      {c.forma === 'cuadrado' && <rect x="8" y="8" width="84" height="84" rx="6" fill={c.color} {...borde} />}
      {c.forma === 'circulo' && <circle cx="50" cy="50" r="44" fill={c.color} {...borde} />}
      {c.forma === 'estrella' && <polygon points="50,4 61,36 96,37 68,57 79,92 50,71 21,92 32,57 4,37 39,36" fill={c.color} {...borde} />}
      {c.forma === 'hexagono' && <polygon points="27,6 73,6 96,50 73,94 27,94 4,50" fill={c.color} {...borde} />}
      <text x="50" y={c.forma === 'triangulo' ? 78 : 66} textAnchor="middle" fontSize={c.forma === 'triangulo' ? 40 : 48} fontWeight="900" fontFamily="Arial, sans-serif" fill={texto}>
        {letra.toUpperCase()}
      </text>
    </svg>
  );
};

// Extintor dibujado con codigo
const Extintor = ({size}: {size: number}) => (
  <svg width={size} height={size * 1.4} viewBox="0 0 100 140" style={{filter: 'drop-shadow(0 8px 16px rgba(0,0,0,0.45))'}}>
    <path d="M58 22 Q86 24 86 52 L86 70" stroke="#111" strokeWidth="6" fill="none" strokeLinecap="round" />
    <path d="M80 70 L92 70 L90 84 L82 84 Z" fill="#111" />
    <rect x="40" y="10" width="20" height="16" rx="3" fill="#333" />
    <path d="M30 14 L62 8" stroke="#555" strokeWidth="5" strokeLinecap="round" />
    <rect x="22" y="26" width="56" height="108" rx="22" fill="#e8262f" stroke="#7a0f14" strokeWidth="4" />
    <rect x="30" y="58" width="40" height="40" rx="6" fill="#fff" />
    <rect x="36" y="66" width="28" height="5" rx="2" fill="#e8262f" />
    <rect x="36" y="76" width="22" height="5" rx="2" fill="#999" />
    <rect x="36" y="86" width="26" height="5" rx="2" fill="#999" />
    <rect x="30" y="34" width="8" height="90" rx="4" fill="#ff8a8f" opacity="0.6" />
  </svg>
);

const PlantillaClase = ({letra, titulo, items, agente, nunca, dur, inicio, captions}: {letra: string; titulo?: string; items: ItemLista[]; agente?: string; nunca?: string; dur: number; inicio: number; captions: Caption[]}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const c = CLASES_FUEGO[letra.toUpperCase()] ?? {color: '#ff7a1a', forma: 'circulo'};
  const lista = items.map((it) => (typeof it === 'string' ? {texto: it} : it)).filter((it) => it && it.texto);
  const base = vertical ? width * 0.058 : height * 0.058;

  // Los ejemplos entran cuando la voz los dice; si no, se reparten en la primera mitad
  const paso = Math.max(6, Math.floor((dur * 0.5) / Math.max(1, lista.length)));
  const momentos = lista.map((it, k) => {
    const s = buscarInicio(captions, it.cuando, inicio);
    const f = s !== null ? Math.round((s - inicio) * fps) : Math.round(0.8 * fps) + k * paso;
    return Math.max(0, Math.min(dur - 6, f));
  });
  const tAgente = Math.min(dur - 10, Math.max(...momentos, Math.round(1.2 * fps)) + Math.round(0.9 * fps));
  const tNunca = tAgente + Math.round(0.8 * fps);

  const fundido = interpolate(frame, [0, FUNDIDO], [0, 1], fijo);
  const simbolo = spring({frame: frame - 2, fps, config: {damping: 9, stiffness: 140}});
  const entraAgente = spring({frame: frame - tAgente, fps, config: {damping: 12, stiffness: 150}});
  const entraNunca = spring({frame: frame - tNunca, fps, config: {damping: 10, stiffness: 170}});
  const latido = 1 + Math.sin(frame / 7) * 0.025;

  return (
    <AbsoluteFill style={{opacity: fundido, background: `linear-gradient(160deg, #0d1b2a 0%, ${c.color}55 60%, #0d1b2a 100%)`}}>
      <Sfx src="whoosh.mp3" at={0} vol={0.2} />
      <Sfx src="impacto.mp3" at={2} vol={0.22} />
      {momentos.map((m, k) => (
        <Sfx key={`c${k}`} src="pop.mp3" at={m} vol={0.24} />
      ))}
      {agente && <Sfx src="ding.mp3" at={tAgente} vol={0.2} />}
      {nunca && <Sfx src="tachar.mp3" at={tNunca} vol={0.24} />}
      <AbsoluteFill style={{background: `radial-gradient(circle at ${vertical ? '50% 22%' : '24% 50%'}, ${c.color}66 0%, transparent 50%)`}} />
      <AbsoluteFill style={{flexDirection: vertical ? 'column' : 'row', alignItems: 'center', justifyContent: vertical ? 'flex-start' : 'center', paddingTop: vertical ? '9%' : 0, gap: vertical ? 30 : 70}}>
        <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, transform: `scale(${Math.max(0, simbolo) * latido}) rotate(${(1 - Math.min(1, simbolo)) * -30}deg)`}}>
          <SimboloClase letra={letra} size={vertical ? width * 0.42 : height * 0.5} />
          <div style={{color: '#fff', fontWeight: 900, fontSize: base * 0.8, letterSpacing: 6, textShadow: '0 4px 16px rgba(0,0,0,0.7)'}}>CLASE {letra.toUpperCase()}</div>
        </div>
        <div style={{width: vertical ? '86%' : '48%', display: 'flex', flexDirection: 'column', gap: vertical ? 18 : 14}}>
          {titulo && (
            <div style={{alignSelf: vertical ? 'center' : 'flex-start', background: c.color, color: c.forma === 'estrella' ? '#111' : '#fff', fontWeight: 900, fontSize: base * 1.05, textTransform: 'uppercase', letterSpacing: 2, padding: '10px 30px', borderRadius: 999, border: '5px solid #fff', boxShadow: '0 10px 24px rgba(0,0,0,0.4)', opacity: Math.min(1, Math.max(0, simbolo))}}>
              {titulo}
            </div>
          )}
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 14, justifyContent: vertical ? 'center' : 'flex-start'}}>
            {lista.map((it, k) => {
              if (frame < momentos[k]) return null;
              const sp = spring({frame: frame - momentos[k], fps, config: {damping: 12, stiffness: 170}});
              return (
                <div key={k} style={{background: 'rgba(0,0,0,0.45)', color: '#fff', fontWeight: 900, fontSize: base * 0.78, padding: '12px 24px', borderRadius: 18, borderLeft: `8px solid ${c.color}`, transform: `scale(${0.6 + 0.4 * Math.min(1, sp)})`, opacity: Math.min(1, sp)}}>
                  {it.texto}
                </div>
              );
            })}
          </div>
          {agente && frame >= tAgente && (
            <div style={{display: 'flex', alignItems: 'center', gap: 20, marginTop: 8, background: 'rgba(46,204,113,0.18)', border: '4px solid #2ecc71', borderRadius: 26, padding: '14px 22px', transform: `translateY(${(1 - Math.min(1, entraAgente)) * 60}px)`, opacity: Math.min(1, Math.max(0, entraAgente))}}>
              <Extintor size={base * 1.6} />
              <div>
                <div style={{color: '#2ecc71', fontWeight: 900, fontSize: base * 0.6, letterSpacing: 3}}>SE APAGA CON</div>
                <div style={{color: '#fff', fontWeight: 900, fontSize: base * 0.9, lineHeight: 1.1}}>{agente}</div>
              </div>
            </div>
          )}
          {nunca && frame >= tNunca && (
            <div style={{display: 'flex', alignItems: 'center', gap: 16, background: 'rgba(255,77,77,0.2)', border: '4px solid #ff4d4d', borderRadius: 26, padding: '12px 22px', transform: `scale(${0.7 + 0.3 * Math.min(1, Math.max(0, entraNunca))})`, opacity: Math.min(1, Math.max(0, entraNunca))}}>
              <IconoClave tipo="x" size={base * 1.3} />
              <div style={{color: '#fff', fontWeight: 900, fontSize: base * 0.85, lineHeight: 1.1}}>{nunca}</div>
            </div>
          )}
        </div>
      </AbsoluteFill>
      <Invi pose="senala" size={vertical ? 240 : 230} desde={10} style={{left: 6, bottom: vertical ? PERSONAJE_VERTICAL : '4%'}} />
    </AbsoluteFill>
  );
};

// Plantilla animada "Pasos": una guia paso a paso. Arriba una barra de progreso con
// todos los pasos; en el centro, grande, el paso que la voz esta explicando.
// Cada paso trae "texto" y opcional "nota" (detalle corto) y "cuando" (frase del guion).
const PlantillaPasos = ({titulo, items, dur, inicio, captions}: {titulo?: string; items: ItemLista[]; dur: number; inicio: number; captions: Caption[]}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const lista = items.map((it) => (typeof it === 'string' ? {texto: it} : it)).filter((it) => it && it.texto) as {texto: string; nota?: string; cuando?: string}[];
  const n = Math.max(1, lista.length);
  const base = vertical ? width * 0.062 : height * 0.062;

  const margen = Math.round(0.4 * fps);
  const paso = Math.max(1, Math.floor((dur * 0.88 - margen) / n));
  const momentos = lista.map((it, k) => {
    const s = buscarInicio(captions, it.cuando, inicio);
    const f = s !== null ? Math.round((s - inicio) * fps) : margen + k * paso;
    return Math.max(0, Math.min(dur - 6, f));
  });
  for (let k = 1; k < momentos.length; k++) if (momentos[k] <= momentos[k - 1]) momentos[k] = momentos[k - 1] + Math.round(0.8 * fps);
  let actual = 0;
  momentos.forEach((m, k) => {
    if (frame >= m) actual = k;
  });
  const it = lista[actual];
  const entra = spring({frame: frame - momentos[actual], fps, config: {damping: 14, stiffness: 150}});
  const fundido = interpolate(frame, [0, FUNDIDO], [0, 1], fijo);
  const brillo = 0.5 + 0.5 * Math.sin(frame / 9);
  const circulo = vertical ? Math.min(width * 0.1, (width * 0.84) / n - 14) : Math.min(height * 0.085, (width * 0.6) / n - 20);

  return (
    <AbsoluteFill style={{opacity: fundido, background: 'linear-gradient(160deg, #0b1a2c 0%, #12395a 55%, #0f5a5a 100%)'}}>
      <Sfx src="whoosh.mp3" at={0} vol={0.2} />
      {momentos.map((m, k) => (
        <Sfx key={`p${k}`} src={k === n - 1 ? 'ding.mp3' : 'pop.mp3'} at={m} vol={0.25} />
      ))}
      <AbsoluteFill style={{background: `radial-gradient(circle at 50% ${vertical ? '42%' : '50%'}, rgba(245,196,0,${0.1 + 0.05 * brillo}) 0%, transparent 55%)`}} />
      <AbsoluteFill style={{flexDirection: 'column', alignItems: 'center', justifyContent: vertical ? 'flex-start' : 'center', paddingTop: vertical ? '12%' : 0, paddingBottom: vertical ? 0 : '12%', gap: vertical ? 40 : 30}}>
        {titulo && (
          <div style={{color: AMARILLO, fontWeight: 900, fontSize: base * 0.95, textTransform: 'uppercase', letterSpacing: 2, textAlign: 'center', width: '88%', textShadow: '0 6px 24px rgba(0,0,0,0.6)'}}>
            {titulo}
          </div>
        )}
        {/* Barra de progreso */}
        <div style={{display: 'flex', alignItems: 'center'}}>
          {lista.map((_, k) => {
            const hecho = k < actual;
            const esActual = k === actual;
            return (
              <React.Fragment key={k}>
                {k > 0 && <div style={{width: circulo * 0.55, height: 8, borderRadius: 4, background: k <= actual ? VERDE : 'rgba(255,255,255,0.18)'}} />}
                <div
                  style={{
                    width: circulo,
                    height: circulo,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 900,
                    fontSize: circulo * 0.5,
                    background: hecho ? VERDE : esActual ? AMARILLO : 'rgba(255,255,255,0.1)',
                    color: hecho || esActual ? '#111' : 'rgba(255,255,255,0.55)',
                    border: esActual ? '5px solid #fff' : '4px solid rgba(255,255,255,0.25)',
                    boxShadow: esActual ? `0 0 ${20 + 16 * brillo}px rgba(245,196,0,0.8)` : 'none',
                    transform: `scale(${esActual ? 1.12 : 1})`,
                  }}
                >
                  {hecho ? '✓' : k + 1}
                </div>
              </React.Fragment>
            );
          })}
        </div>
        {/* Paso actual en grande */}
        {it && (
          <div
            style={{
              width: vertical ? '86%' : '64%',
              background: 'rgba(255,255,255,0.08)',
              border: '4px solid rgba(245,196,0,0.7)',
              borderRadius: 34,
              padding: vertical ? '36px 34px' : '28px 40px',
              boxShadow: '0 20px 50px rgba(0,0,0,0.4)',
              opacity: Math.min(1, Math.max(0, entra)),
              transform: `translateX(${(1 - Math.min(1, entra)) * 220}px)`,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{alignSelf: 'flex-start', background: AMARILLO, color: '#111', fontWeight: 900, fontSize: base * 0.55, letterSpacing: 4, padding: '8px 22px', borderRadius: 999}}>
              PASO {actual + 1} DE {n}
            </div>
            <div style={{color: '#fff', fontWeight: 900, fontSize: it.texto.length > 34 ? base * 0.9 : base * 1.1, lineHeight: 1.12}}>{it.texto}</div>
            {it.nota && <div style={{color: 'rgba(255,255,255,0.82)', fontWeight: 700, fontSize: base * 0.62, lineHeight: 1.25}}>{it.nota}</div>}
          </div>
        )}
      </AbsoluteFill>
      <Invi pose="senala" size={vertical ? 240 : 230} desde={8} style={{left: 6, bottom: vertical ? PERSONAJE_VERTICAL : '4%'}} />
    </AbsoluteFill>
  );
};

// Plantilla animada "Calculo": la cuenta se arma en pantalla, numero por numero,
// y el resultado sale grande contando desde cero. Cada item trae "texto" (el valor,
// por ejemplo "1.500 W"), "nota" (que es, por ejemplo "Potencia") y "op" (el signo
// que va antes: ×, ÷, +, −). "resultado" es el total y "cuandoResultado" la frase del guion.
const leerNumero = (s: string) => {
  const m = s.match(/\d[\d.,]*/);
  if (!m) return null;
  const crudo = m[0].replace(/[.,]$/, '');
  const dec = crudo.match(/,(\d{1,2})$/);
  const decimales = dec ? dec[1].length : 0;
  const valor = Number(crudo.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(valor) ? {crudo, valor, decimales} : null;
};
const formatear = (v: number, decimales: number) => {
  const [ent, dec] = v.toFixed(decimales).split('.');
  const conPuntos = ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return dec ? `${conPuntos},${dec}` : conPuntos;
};

const PlantillaCalculo = ({titulo, items, resultado, cuandoResultado, dur, inicio, captions}: {titulo?: string; items: ItemLista[]; resultado?: string; cuandoResultado?: string; dur: number; inicio: number; captions: Caption[]}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const lista = items.map((it) => (typeof it === 'string' ? {texto: it} : it)).filter((it) => it && it.texto) as {texto: string; nota?: string; op?: string; cuando?: string}[];
  const n = Math.max(1, lista.length);
  const base = vertical ? width * 0.07 : height * 0.075;

  const paso = Math.max(6, Math.floor((dur * 0.55) / n));
  const momentos = lista.map((it, k) => {
    const s = buscarInicio(captions, it.cuando, inicio);
    const f = s !== null ? Math.round((s - inicio) * fps) : Math.round(0.6 * fps) + k * paso;
    return Math.max(0, Math.min(dur - 6, f));
  });
  for (let k = 1; k < momentos.length; k++) if (momentos[k] <= momentos[k - 1]) momentos[k] = momentos[k - 1] + Math.round(0.6 * fps);
  const sr = buscarInicio(captions, cuandoResultado, inicio);
  const tRes = Math.min(dur - 10, Math.max(sr !== null ? Math.round((sr - inicio) * fps) : 0, Math.max(...momentos) + Math.round(1.1 * fps)));

  const num = resultado ? leerNumero(resultado) : null;
  const avance = interpolate(frame, [tRes, tRes + Math.round(1.1 * fps)], [0, 1], {...fijo, easing: (x) => 1 - Math.pow(1 - x, 3)});
  const textoRes = resultado && num ? resultado.replace(num.crudo, formatear(num.valor * avance, num.decimales)) : resultado ?? '';
  const entraRes = spring({frame: frame - tRes, fps, config: {damping: 10, stiffness: 160}});
  const termino = frame >= tRes + Math.round(1.1 * fps);
  const latido = termino ? 1 + Math.sin((frame - tRes) / 6) * 0.025 : 1;
  const fundido = interpolate(frame, [0, FUNDIDO], [0, 1], fijo);

  const Signo = ({s, vis}: {s: string; vis: number}) => (
    <div style={{color: AMARILLO, fontWeight: 900, fontSize: base * 1.1, opacity: vis, transform: `scale(${0.5 + 0.5 * vis})`, textShadow: '0 4px 14px rgba(0,0,0,0.6)'}}>{s}</div>
  );

  return (
    <AbsoluteFill style={{opacity: fundido, background: 'linear-gradient(160deg, #101a33 0%, #23255e 55%, #3a1f5c 100%)'}}>
      <Sfx src="whoosh.mp3" at={0} vol={0.2} />
      {momentos.map((m, k) => (
        <Sfx key={`c${k}`} src="pop.mp3" at={m} vol={0.25} />
      ))}
      {resultado && <Sfx src="impacto.mp3" at={tRes} vol={0.24} />}
      {resultado && <Sfx src="ding.mp3" at={tRes + Math.round(1.1 * fps)} vol={0.22} />}
      <AbsoluteFill style={{backgroundImage: 'linear-gradient(rgba(255,255,255,0.05) 2px, transparent 2px), linear-gradient(90deg, rgba(255,255,255,0.05) 2px, transparent 2px)', backgroundSize: '60px 60px'}} />
      <AbsoluteFill style={{flexDirection: 'column', alignItems: 'center', justifyContent: vertical ? 'flex-start' : 'center', paddingTop: vertical ? '11%' : 0, paddingBottom: vertical ? 0 : '12%', gap: vertical ? 22 : 34}}>
        {titulo && (
          <div style={{color: '#fff', fontWeight: 900, fontSize: base * 0.72, textTransform: 'uppercase', letterSpacing: 3, textAlign: 'center', width: '88%', background: 'rgba(0,0,0,0.3)', padding: '10px 24px', borderRadius: 18, borderBottom: `6px solid ${AMARILLO}`}}>
            {titulo}
          </div>
        )}
        <div style={{display: 'flex', flexDirection: vertical ? 'column' : 'row', flexWrap: vertical ? 'nowrap' : 'wrap', alignItems: 'center', justifyContent: 'center', gap: vertical ? 6 : 22, width: '94%'}}>
          {lista.map((it, k) => {
            const sp = spring({frame: frame - momentos[k], fps, config: {damping: 12, stiffness: 170}});
            const vis = frame >= momentos[k] ? Math.min(1, Math.max(0, sp)) : 0;
            return (
              <React.Fragment key={k}>
                {k > 0 && <Signo s={it.op || '×'} vis={vis} />}
                <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: vis, transform: `translateY(${(1 - vis) * 50}px) scale(${0.7 + 0.3 * vis})`}}>
                  <div style={{background: 'rgba(255,255,255,0.1)', border: '4px solid rgba(255,255,255,0.35)', borderRadius: 22, padding: vertical ? '10px 30px' : '12px 28px', color: '#fff', fontWeight: 900, fontSize: base * (it.texto.length > 9 ? 0.85 : 1), whiteSpace: 'nowrap'}}>{it.texto}</div>
                  {it.nota && <div style={{color: '#9fd3ff', fontWeight: 800, fontSize: base * 0.42, marginTop: 6, textTransform: 'uppercase', letterSpacing: 2}}>{it.nota}</div>}
                </div>
              </React.Fragment>
            );
          })}
        </div>
        {resultado && frame >= tRes && (
          <div style={{display: 'flex', flexDirection: vertical ? 'column' : 'row', alignItems: 'center', gap: vertical ? 4 : 24, marginTop: vertical ? 6 : 10}}>
            <Signo s="=" vis={Math.min(1, Math.max(0, entraRes))} />
            <div
              style={{
                background: AMARILLO,
                color: '#111',
                fontWeight: 900,
                fontSize: base * (textoRes.length > 14 ? 0.95 : 1.25),
                padding: vertical ? '16px 38px' : '14px 44px',
                borderRadius: 26,
                border: '6px solid #fff',
                whiteSpace: 'nowrap',
                boxShadow: `0 0 ${termino ? 50 : 20}px rgba(245,196,0,0.75), 0 14px 34px rgba(0,0,0,0.45)`,
                transform: `scale(${(0.5 + 0.5 * Math.min(1, Math.max(0, entraRes))) * latido})`,
              }}
            >
              {textoRes}
            </div>
          </div>
        )}
      </AbsoluteFill>
      <Invi pose={termino ? 'pulgar' : 'senala'} size={vertical ? 230 : 220} desde={8} style={{left: 6, bottom: vertical ? PERSONAJE_VERTICAL : '4%'}} />
    </AbsoluteFill>
  );
};

// Plantilla animada "Reto": pregunta con tres opciones, cuenta regresiva y revelacion.
// La voz lee la pregunta y las opciones, dice "Tres. Dos. Uno." y luego la respuesta.
// Campos: numero, pregunta, opciones (3 textos), correcta ("A", "B" o "C"),
// cuandoCuenta (por defecto "tres") y cuandoRevela (frase del guion con la respuesta).
const COLORES_OPCION = ['#2f80ff', '#ff8a00', '#ff3d9a'];
const LETRAS = ['A', 'B', 'C', 'D'];
const azar = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

const PlantillaReto = ({p, dur, inicio, captions}: {p: Plantilla; dur: number; inicio: number; captions: Caption[]}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const base = vertical ? width * 0.076 : height * 0.06;
  const opciones = (p.opciones ?? []).slice(0, 4);
  const correcta = Math.max(0, LETRAS.indexOf(String(p.correcta ?? 'A').trim().toUpperCase().charAt(0)));
  const aFrame = (s: number | null) => (s !== null ? Math.round((s - inicio) * fps) : null);

  // Cuando entra cada opcion (cuando la voz la nombra; si no, repartidas al inicio)
  const momentos = opciones.map((o, k) => {
    const f = aFrame(buscarInicio(captions, o, inicio));
    return Math.max(Math.round(0.3 * fps), Math.min(dur - 20, f ?? Math.round((1.2 + k * 1.3) * fps)));
  });
  for (let k = 1; k < momentos.length; k++) if (momentos[k] <= momentos[k - 1]) momentos[k] = momentos[k - 1] + Math.round(0.5 * fps);
  const ultimaOpcion = Math.max(0, ...momentos);

  // Cuenta regresiva y revelacion, pegadas a la voz
  const sCuenta = buscarInicio(captions, p.cuandoCuenta || 'tres', inicio + ultimaOpcion / fps);
  const tCuenta = Math.max(ultimaOpcion + Math.round(0.6 * fps), aFrame(sCuenta) ?? ultimaOpcion + Math.round(2.2 * fps));
  const sRevela = buscarInicio(captions, p.cuandoRevela, inicio + tCuenta / fps);
  const tRevela = Math.min(dur - 10, Math.max(tCuenta + Math.round(1.5 * fps), aFrame(sRevela) ?? tCuenta + Math.round(2.4 * fps)));
  const numeros = [0, 1, 2].map((k) => tCuenta + Math.round(((tRevela - tCuenta) * k) / 3));
  const revelado = frame >= tRevela;
  const dr = frame - tRevela;

  const fundido = interpolate(frame, [0, FUNDIDO], [0, 1], fijo);
  const entra = spring({frame, fps, config: {damping: 12, stiffness: 140}});
  const pulso = 1 + Math.sin(frame / 6) * 0.04;

  // Anillo de la cuenta regresiva
  const enCuenta = frame >= tCuenta && !revelado;
  const numActual = numeros.filter((n) => frame >= n).length; // 1, 2 o 3
  const progreso = interpolate(frame, [tCuenta, tRevela], [1, 0], fijo);
  const anillo = vertical ? width * 0.24 : height * 0.2;
  const r = 42;
  const golpeNumero = spring({frame: frame - (numeros[numActual - 1] ?? 0), fps, config: {damping: 8, stiffness: 220}});

  return (
    <AbsoluteFill style={{opacity: fundido, background: 'linear-gradient(165deg, #2a0f5c 0%, #5a1a8c 45%, #b0186e 100%)', overflow: 'hidden'}}>
      <Sfx src="whoosh.mp3" at={0} vol={0.2} />
      <Sfx src="impacto.mp3" at={2} vol={0.24} />
      {momentos.map((m, k) => (
        <Sfx key={`o${k}`} src="pop.mp3" at={m} vol={0.26} />
      ))}
      {numeros.map((n, k) => (
        <Sfx key={`t${k}`} src="tic.mp3" at={n} vol={0.5} />
      ))}
      <Sfx src="ding.mp3" at={tRevela} vol={0.3} />
      <Sfx src="error.mp3" at={tRevela + 4} vol={0.18} />

      {/* Rayos de luz girando detras */}
      <AbsoluteFill
        style={{
          background: 'repeating-conic-gradient(from 0deg, rgba(255,255,255,0.10) 0deg 10deg, transparent 10deg 24deg)',
          transform: `rotate(${frame * 0.4}deg) scale(2.2)`,
          opacity: revelado ? 0.9 : 0.55,
        }}
      />
      <AbsoluteFill style={{background: 'radial-gradient(circle at 50% 40%, rgba(255,215,0,0.18) 0%, transparent 60%)'}} />

      <AbsoluteFill style={{flexDirection: 'column', alignItems: 'center', justifyContent: vertical ? 'flex-start' : 'center', paddingTop: vertical ? '9%' : 0, paddingBottom: vertical ? 0 : '10%', gap: vertical ? 40 : 22}}>
        {/* Cabecera: RETO #N y el anillo de la cuenta */}
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 36, minHeight: anillo}}>
          <div style={{background: AMARILLO, color: '#111', fontWeight: 900, fontSize: base * 0.95, letterSpacing: 3, padding: '12px 34px', borderRadius: 999, border: '6px solid #fff', boxShadow: '0 12px 30px rgba(0,0,0,0.4)', transform: `scale(${Math.max(0, entra) * pulso}) rotate(-3deg)`}}>
            RETO{p.numero ? ` #${p.numero}` : ''}
          </div>
          {(enCuenta || revelado) && (
            <div style={{position: 'relative', width: anillo, height: anillo, transform: `scale(${revelado ? 1 : 0.85 + 0.15 * Math.min(1, golpeNumero)})`}}>
              <svg width={anillo} height={anillo} viewBox="0 0 100 100" style={{position: 'absolute', inset: 0}}>
                <circle cx="50" cy="50" r={r} fill="rgba(0,0,0,0.45)" stroke="rgba(255,255,255,0.2)" strokeWidth="8" />
                <circle cx="50" cy="50" r={r} fill="none" stroke={revelado ? VERDE : numActual === 3 ? ROJO_MITO : AMARILLO} strokeWidth="8" strokeLinecap="round" strokeDasharray={2 * Math.PI * r} strokeDashoffset={2 * Math.PI * r * (1 - (revelado ? 1 : progreso))} transform="rotate(-90 50 50)" />
              </svg>
              <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 900, fontSize: anillo * (revelado ? 0.42 : 0.5)}}>
                {revelado ? '✓' : 4 - Math.max(1, numActual)}
              </div>
            </div>
          )}
        </div>

        {/* Pregunta */}
        <div style={{width: vertical ? '88%' : '70%', textAlign: 'center', color: '#fff', fontWeight: 900, fontSize: (p.pregunta ?? '').length > 45 ? base * 0.95 : base * 1.1, lineHeight: 1.15, textShadow: '0 6px 0 rgba(0,0,0,0.35), 0 0 24px rgba(0,0,0,0.4)', opacity: Math.min(1, Math.max(0, entra)), transform: `translateY(${(1 - Math.min(1, entra)) * -40}px)`}}>
          {p.pregunta}
        </div>

        {/* Opciones */}
        <div style={{width: vertical ? '88%' : '62%', display: 'flex', flexDirection: 'column', gap: vertical ? 28 : 14}}>
          {opciones.map((o, k) => {
            if (frame < momentos[k]) return <div key={k} style={{height: base * 1.6}} />;
            const sp = spring({frame: frame - momentos[k], fps, config: {damping: 11, stiffness: 180}});
            const esCorrecta = k === correcta;
            const color = revelado ? (esCorrecta ? VERDE : '#7a2a3a') : COLORES_OPCION[k % 3];
            const temblor = revelado && !esCorrecta && dr < 14 ? Math.sin(dr * 1.9) * 14 * (1 - dr / 14) : 0;
            const crece = revelado && esCorrecta ? 1 + 0.08 * Math.min(1, spring({frame: dr, fps, config: {damping: 7, stiffness: 200}})) : 1;
            return (
              <div
                key={k}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 22,
                  minHeight: base * 1.6,
                  padding: '10px 22px 10px 12px',
                  borderRadius: 999,
                  background: color,
                  border: `6px solid ${revelado && esCorrecta ? '#fff' : 'rgba(255,255,255,0.85)'}`,
                  boxShadow: revelado && esCorrecta ? `0 0 ${40 + 20 * Math.sin(frame / 5)}px rgba(46,204,113,0.9)` : '0 10px 24px rgba(0,0,0,0.35)',
                  opacity: Math.min(1, sp) * (revelado && !esCorrecta ? 0.6 : 1),
                  transform: `translateX(${(1 - Math.min(1, sp)) * (k % 2 ? 300 : -300) + temblor}px) scale(${crece})`,
                }}
              >
                <div style={{flex: '0 0 auto', width: base * 1.3, height: base * 1.3, borderRadius: '50%', background: '#fff', color: revelado ? (esCorrecta ? VERDE : '#7a2a3a') : COLORES_OPCION[k % 3], fontWeight: 900, fontSize: base * 0.85, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
                  {revelado ? (esCorrecta ? '✓' : '✗') : LETRAS[k]}
                </div>
                <div style={{color: '#fff', fontWeight: 900, fontSize: o.length > 22 ? base * 0.78 : base * 0.92, lineHeight: 1.1, textShadow: '0 3px 0 rgba(0,0,0,0.25)'}}>{o}</div>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>

      {/* Confeti al revelar */}
      {revelado &&
        Array.from({length: 46}).map((_, i) => {
          const x = azar(i + 1) * 100;
          const vel = 0.6 + azar(i + 50) * 0.8;
          const y = -8 + (dr / fps) * 55 * vel;
          if (y > 110) return null;
          const colores = [AMARILLO, VERDE, '#2f80ff', '#ff3d9a', '#ffffff', '#ff8a00'];
          const giro = dr * (6 + azar(i + 9) * 10);
          const ancho = 14 + azar(i + 30) * 16;
          return <div key={i} style={{position: 'absolute', left: `${x + Math.sin(dr / 8 + i) * 2}%`, top: `${y}%`, width: ancho, height: ancho * 0.55, background: colores[i % colores.length], borderRadius: 3, transform: `rotate(${giro}deg)`}} />;
        })}

      <Invi pose={revelado ? 'pulgar' : 'sorpresa'} size={vertical ? 250 : 220} desde={Math.round(2.3 * fps)} style={{right: 10, bottom: vertical ? PERSONAJE_VERTICAL : '4%'}} />
    </AbsoluteFill>
  );
};

// Cartel fijo de arriba para la serie "Mientras ves esto": un ojo dibujado y el texto
// con puntos suspensivos animados. Sale mientras pasan los clips, antes de la regla final.
const BannerMientras = ({texto}: {texto: string}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const entra = spring({frame: frame - 3, fps, config: {damping: 11, stiffness: 170}});
  const pulso = 1 + Math.sin(frame / 8) * 0.025;
  const puntos = '.'.repeat(1 + (Math.floor(frame / 9) % 3));
  const parpadeo = frame % 75 > 70 ? 0.15 : 1;
  const tam = vertical ? width * 0.062 : height * 0.06;
  return (
    <div style={{position: 'absolute', top: vertical ? '7%' : '9%', left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: Math.min(1, Math.max(0, entra)), transform: `translateY(${(1 - Math.min(1, entra)) * -80}px) scale(${pulso})`}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 18, background: 'rgba(8,12,20,0.88)', border: `6px solid ${AMARILLO}`, borderRadius: 26, padding: '14px 30px', boxShadow: '0 14px 34px rgba(0,0,0,0.5)'}}>
        <svg width={tam * 1.5} height={tam * 1.5} viewBox="0 0 100 100">
          <path d="M6 50 Q50 6 94 50 Q50 94 6 50 Z" fill="#fff" stroke="#111" strokeWidth="6" />
          <g transform={`translate(50 50) scale(1 ${parpadeo})`}>
            <circle r="20" fill="#1e6fe0" />
            <circle r="10" fill="#111" />
            <circle cx="-6" cy="-7" r="5" fill="#fff" />
          </g>
        </svg>
        <div style={{color: '#fff', fontWeight: 900, fontSize: tam, letterSpacing: 2, textTransform: 'uppercase', whiteSpace: 'nowrap'}}>
          {texto}
          <span style={{color: AMARILLO, display: 'inline-block', width: tam * 1.2, textAlign: 'left'}}>{puntos}</span>
        </div>
      </div>
    </div>
  );
};

const TarjetaSeccion = ({numero, titulo}: {numero: number; titulo: string}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const entra = spring({frame, fps, config: {damping: 200}});
  const sale = interpolate(frame, [2.4 * fps, 3 * fps], [1, 0], fijo);
  const barra = interpolate(frame, [5, 25], [0, 1], fijo);

  // En videos verticales la tarjeta va mas pequena y en la parte de arriba, para no chocar con los subtitulos
  if (height > width) {
    return (
      <AbsoluteFill style={{background: `rgba(10,18,23,${0.6 * sale})`, justifyContent: 'flex-start', alignItems: 'center', padding: '24% 8% 0', opacity: sale}}>
        <div style={{textAlign: 'center', transform: `translateY(${(1 - entra) * 60}px)`, opacity: entra}}>
          <div style={{color: AMARILLO, fontSize: 110, fontWeight: 900, lineHeight: 1}}>{dosDigitos(numero)}</div>
          <div style={{width: 360 * barra, height: 10, background: AMARILLO, margin: '24px auto'}} />
          <div style={{color: '#fff', fontSize: titulo.length > 16 ? 70 : 84, fontWeight: 900, lineHeight: 1.1, textTransform: 'uppercase', textShadow: '0 6px 30px rgba(0,0,0,0.8)'}}>{titulo}</div>
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{background: `rgba(10,18,23,${0.6 * sale})`, justifyContent: 'center', paddingLeft: 140, opacity: sale}}>
      <div style={{transform: `translateX(${(1 - entra) * -220}px)`}}>
        <div style={{color: AMARILLO, fontSize: 120, fontWeight: 900, lineHeight: 1}}>{dosDigitos(numero)}</div>
        <div style={{width: 520 * barra, height: 10, background: AMARILLO, margin: '20px 0'}} />
        <div style={{color: '#fff', fontSize: 100, fontWeight: 900, textTransform: 'uppercase', textShadow: '0 6px 30px rgba(0,0,0,0.7)'}}>{titulo}</div>
      </div>
    </AbsoluteFill>
  );
};

// Titulo grande del inicio: visible desde el fotograma 0 (sirve tambien de portada)
const TituloInicio = () => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  // En vertical el titulo va mas arriba, para que no choque con los subtitulos (zona segura)
  const vertical = height > width;
  const sale = interpolate(frame, [(SEGUNDOS_TITULO - 0.4) * fps, SEGUNDOS_TITULO * fps], [1, 0], fijo);
  const crece = interpolate(frame, [0, SEGUNDOS_TITULO * fps], [1, 1.05], fijo);
  const palabras = TITULO.toUpperCase().split(' ');
  const ultima = palabras.length - 1;
  return (
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', padding: '0 7%', opacity: sale}}>
      <AbsoluteFill style={{background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.15) 65%, transparent 100%)'}} />
      <div
        style={{
          marginTop: vertical ? '-60%' : '-18%',
          transform: `scale(${crece})`,
          textAlign: 'center',
          fontSize: palabras.join(' ').length > 34 ? 78 : 92,
          fontWeight: 900,
          lineHeight: 1.12,
          letterSpacing: 1,
          color: '#fff',
          textShadow: '0 0 18px rgba(0,0,0,0.95), 0 6px 0 #000, 0 -2px 0 #000, 3px 0 0 #000, -3px 0 0 #000',
        }}
      >
        {palabras.map((p, i) => (
          <span key={i} style={{color: i === ultima ? AMARILLO : '#fff'}}>
            {p}
            {i < ultima ? ' ' : ''}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// Palabras clave de colores e iconos en los subtitulos.
// Se apagan con REMOTION_ICONOS=no en el workflow.
const ICONOS_ON = (process.env.REMOTION_ICONOS ?? 'si').toLowerCase() !== 'no';
const normPal = (w: string) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const setDe = (t: string) => new Set(t.split(' ').map(normPal));
const PAL_PELIGRO = setDe('nunca jamás peligro peligros peligroso peligrosa peligrosos peligrosas explota explotar explotan explosión fuego incendio incendios tóxico tóxica tóxicos tóxicas cuidado error errores mito falso riesgo daña dañar dañarlo quema quemar quemadura descarga cortocircuito veneno');
const PAL_SOLUCION = setDe('correcto correcta verdad seguro segura solución apaga apágala apagar espera recomendado recomendable protege protegerte tápalo tápala tapa desconecta desconectar ventila lávalo lávala congélalo');
const PAL_NUMERO = setDe('dos tres cuatro cinco seis siete ocho nueve diez once doce quince veinte treinta cincuenta sesenta cien cientos mil miles millón millones');
type TipoIcono = 'rayo' | 'fuego' | 'x' | 'check' | 'alerta' | 'huella' | 'corazon' | 'hueso' | 'cruz' | 'gota';
const ICONO_DE: Record<string, TipoIcono> = {};
const asignar = (t: string, tipo: TipoIcono) => t.split(' ').forEach((w) => (ICONO_DE[normPal(w)] = tipo));
asignar('electricidad eléctrico eléctrica eléctricos corriente voltaje rayo rayos chispa chispas relámpago', 'rayo');
asignar('fuego incendio incendios llama llamas explota explotar explotan explosión quema quemar', 'fuego');
asignar('nunca jamás mito falso error prohibido', 'x');
asignar('correcto correcta verdad solución recomendado', 'check');
asignar('peligro peligroso peligrosa tóxico tóxica cuidado riesgo veneno', 'alerta');
asignar('perro perros perrito perrita perritos cachorro cachorros cachorrita mascota mascotas huella', 'huella');
asignar('quiere quieren querer amor ama aman feliz felices cariño cariñoso abrazo', 'corazon');
asignar('comida comer come comen alimento alimentos croquetas hueso', 'hueso');
asignar('veterinario veterinaria veterinarios enfermo enferma enfermedad salud', 'cruz');
asignar('agua tomar bebe beber hidratado sed', 'gota');

const colorClave = (w: string): string | null => {
  const n = normPal(w);
  if (!n) return null;
  if (/\d/.test(n) || PAL_NUMERO.has(n)) return AMARILLO;
  if (PAL_PELIGRO.has(n)) return '#ff4d4d';
  if (PAL_SOLUCION.has(n)) return '#2ecc71';
  return null;
};

// Iconos dibujados con codigo (se ven igual en cualquier equipo, sin depender de emojis)
const IconoClave = ({tipo, size}: {tipo: TipoIcono; size: number}) => {
  const borde = {stroke: '#000', strokeWidth: 5, strokeLinejoin: 'round' as const};
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{filter: 'drop-shadow(0 6px 14px rgba(0,0,0,0.6))'}}>
      {tipo === 'rayo' && <polygon points="58,4 18,56 46,56 36,96 82,38 54,38 66,4" fill="#ffd400" {...borde} />}
      {tipo === 'fuego' && (
        <>
          <path d="M50 4 C62 26 84 36 84 62 C84 84 68 96 50 96 C32 96 16 84 16 62 C16 46 26 38 32 28 C34 42 40 46 44 46 C42 30 44 18 50 4 Z" fill="#ff5a1f" {...borde} />
          <path d="M50 46 C58 58 68 64 68 76 C68 88 60 94 50 94 C40 94 32 88 32 76 C32 66 40 62 44 54 C46 62 48 64 50 64 Z" fill="#ffd400" />
        </>
      )}
      {tipo === 'x' && (
        <>
          <circle cx="50" cy="50" r="44" fill="#ff3b3b" {...borde} />
          <path d="M32 32 L68 68 M68 32 L32 68" stroke="#fff" strokeWidth="12" strokeLinecap="round" />
        </>
      )}
      {tipo === 'check' && (
        <>
          <circle cx="50" cy="50" r="44" fill="#2ecc71" {...borde} />
          <path d="M28 52 L44 68 L74 34" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      )}
      {tipo === 'alerta' && (
        <>
          <polygon points="50,6 96,90 4,90" fill="#ffd400" {...borde} />
          <rect x="45" y="34" width="10" height="32" rx="4" fill="#000" />
          <circle cx="50" cy="77" r="6" fill="#000" />
        </>
      )}
      {tipo === 'huella' && (
        <>
          <ellipse cx="50" cy="66" rx="24" ry="20" fill="#8b5a2b" {...borde} />
          <ellipse cx="24" cy="40" rx="10" ry="13" fill="#8b5a2b" {...borde} />
          <ellipse cx="42" cy="26" rx="10" ry="13" fill="#8b5a2b" {...borde} />
          <ellipse cx="60" cy="26" rx="10" ry="13" fill="#8b5a2b" {...borde} />
          <ellipse cx="77" cy="40" rx="10" ry="13" fill="#8b5a2b" {...borde} />
        </>
      )}
      {tipo === 'corazon' && (
        <path d="M50 90 C20 68 6 50 6 32 C6 18 17 8 30 8 C39 8 46 13 50 20 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 50 80 68 50 90 Z" fill="#ff3b6b" {...borde} />
      )}
      {tipo === 'hueso' && (
        <g transform="rotate(-30 50 50)">
          <rect x="24" y="40" width="52" height="20" rx="6" fill="#fff3dc" {...borde} />
          <circle cx="22" cy="38" r="11" fill="#fff3dc" {...borde} />
          <circle cx="22" cy="62" r="11" fill="#fff3dc" {...borde} />
          <circle cx="78" cy="38" r="11" fill="#fff3dc" {...borde} />
          <circle cx="78" cy="62" r="11" fill="#fff3dc" {...borde} />
          <rect x="26" y="43" width="48" height="14" fill="#fff3dc" />
        </g>
      )}
      {tipo === 'cruz' && (
        <>
          <circle cx="50" cy="50" r="44" fill="#fff" {...borde} />
          <path d="M40 22 H60 V40 H78 V60 H60 V78 H40 V60 H22 V40 H40 Z" fill="#ff3b3b" stroke="#000" strokeWidth="3" />
        </>
      )}
      {tipo === 'gota' && (
        <>
          <path d="M50 6 C66 30 82 48 82 66 C82 84 68 96 50 96 C32 96 18 84 18 66 C18 48 34 30 50 6 Z" fill="#33b8ff" {...borde} />
          <ellipse cx="38" cy="62" rx="7" ry="12" fill="#ffffff" opacity="0.6" />
        </>
      )}
    </svg>
  );
};

// Momento en que suena cada palabra dentro de un subtitulo (reparto segun su largo)
const tiemposPalabras = (cap: Caption) => {
  const palabras = cap.text.split(/\s+/).filter(Boolean);
  const pesos = palabras.map((p) => p.replace(/[^\p{L}\p{N}]/gu, '').length + 2);
  const totalPeso = pesos.reduce((a, b) => a + b, 0) || 1;
  const dur = Math.max(0.01, cap.end - cap.start);
  let acumulado = 0;
  return palabras.map((w, i) => {
    const start = cap.start + (dur * acumulado) / totalPeso;
    acumulado += pesos[i];
    return {w, start};
  });
};

// Instantes de los golpes de zoom: palabras rojas o verdes, con al menos 1,2 s entre golpes
const momentosGolpe = (captions: Caption[]) => {
  const salida: number[] = [];
  for (const cap of captions) {
    for (const {w, start} of tiemposPalabras(cap)) {
      const n = normPal(w);
      if (!PAL_PELIGRO.has(n) && !PAL_SOLUCION.has(n)) continue;
      if (salida.length && start - salida[salida.length - 1] < 1.2) continue;
      salida.push(start);
    }
  }
  return salida;
};

// Que iconos se muestran: el mismo tipo de icono no se repite en menos de 4 segundos,
// para que en un video de perros la huella no salga en cada frase.
const iconosPermitidos = (captions: Caption[]) => {
  const ultimo: Record<string, number> = {};
  const permitidos = new Set<string>();
  for (const cap of captions) {
    tiemposPalabras(cap).forEach(({w, start}, i) => {
      const tipo = ICONO_DE[normPal(w)];
      if (!tipo) return;
      if (ultimo[tipo] !== undefined && start - ultimo[tipo] < 4) return;
      ultimo[tipo] = start;
      permitidos.add(`${cap.start}-${i}`);
    });
  }
  return permitidos;
};

// Subtitulo karaoke: muestra grupos de pocas palabras y resalta la que suena.
// El tiempo de cada palabra se reparte dentro del subtitulo segun su largo,
// porque la voz habla a ritmo parejo.
const SubtituloKaraoke = ({cap, t, permitidos}: {cap: Caption; t: number; permitidos: Set<string>}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const vertical = height > width;
  const palabras = cap.text.split(/\s+/).filter(Boolean);
  if (!palabras.length) return null;

  const pesos = palabras.map((p) => p.replace(/[^\p{L}\p{N}]/gu, '').length + 2);
  const totalPeso = pesos.reduce((a, b) => a + b, 0);
  const dur = Math.max(0.01, cap.end - cap.start);
  const inicios: number[] = [];
  let acumulado = 0;
  for (const p of pesos) {
    inicios.push(cap.start + (dur * acumulado) / totalPeso);
    acumulado += p;
  }

  let actual = 0;
  for (let i = 0; i < inicios.length; i++) if (t >= inicios[i]) actual = i;

  const desde = Math.floor(actual / PALABRAS_POR_GRUPO) * PALABRAS_POR_GRUPO;
  const visibles = palabras.slice(desde, desde + PALABRAS_POR_GRUPO);
  const pop = spring({frame: frame - Math.round(inicios[actual] * fps), fps, config: {damping: 12, stiffness: 220}});

  // Icono de la palabra que suena (si tiene uno)
  const tipoIcono = ICONOS_ON && permitidos.has(`${cap.start}-${actual}`) ? ICONO_DE[normPal(palabras[actual])] : undefined;
  const popIcono = spring({frame: frame - Math.round(inicios[actual] * fps), fps, config: {damping: 9, stiffness: 200}});

  return (
    <div style={{position: 'absolute', bottom: vertical ? SUB_VERTICAL : '22%', left: 0, right: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '0 8%'}}>
      {tipoIcono && (
        <div style={{marginBottom: 14, transform: `scale(${Math.max(0, popIcono)}) rotate(${(1 - Math.min(1, popIcono)) * -25}deg)`}}>
          <IconoClave tipo={tipoIcono} size={120} />
        </div>
      )}
      <div style={{textAlign: 'center', lineHeight: 1.25, fontSize: 68, fontWeight: 900, textTransform: 'uppercase', letterSpacing: 1}}>
        {visibles.map((p, k) => {
          const i = desde + k;
          const activa = i === actual;
          const clave = ICONOS_ON ? colorClave(p) : null;
          return (
            <span
              key={i}
              style={{
                display: 'inline-block',
                margin: '0 12px',
                color: clave ?? (activa ? AMARILLO : '#fff'),
                // Las palabras largas crecen menos, para que no se monten sobre las de al lado
                transform: activa ? `scale(${1 + Math.min(clave ? 0.24 : 0.14, 0.6 / Math.max(1, p.length)) * pop})` : 'none',
                textShadow: '0 0 14px rgba(0,0,0,0.95), 0 5px 0 #000, 0 -2px 0 #000, 3px 0 0 #000, -3px 0 0 #000',
              }}
            >
              {p}
            </span>
          );
        })}
      </div>
    </div>
  );
};

// Boton rojo final estilo "suscribirse"
const CierreCanal = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const entra = spring({frame, fps, config: {damping: 12, stiffness: 160}});
  const pulso = 1 + Math.max(0, Math.sin((frame - 10) / 5)) * 0.05;
  const [linea1, linea2] = CIERRE.split('|');
  return (
    <div style={{position: 'absolute', bottom: '40%', left: 0, right: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.min(1, entra), transform: `scale(${(0.6 + 0.4 * entra) * pulso})`}}>
      <div style={{background: ROJO, color: '#fff', fontSize: 52, fontWeight: 900, letterSpacing: 2, textTransform: 'uppercase', padding: '18px 48px', borderRadius: 14, boxShadow: '0 10px 30px rgba(0,0,0,0.55)'}}>
        {linea1}
      </div>
      {linea2 && (
        <div style={{marginTop: 14, color: '#fff', fontSize: 36, fontWeight: 800, textShadow: '0 2px 12px rgba(0,0,0,0.9)'}}>{linea2}</div>
      )}
    </div>
  );
};

export const MyComposition = ({captions, plan, volumen = []}: VideoProps) => {
  const frame = useCurrentFrame();
  const {fps, durationInFrames, width, height} = useVideoConfig();
  const t = frame / fps;
  const total = durationInFrames / fps;

  // 1) Buscar el instante de cada toma. null = no se encontro la frase.
  const anclas: (number | null)[] = [];
  let ultimoHallado = 0;
  plan.forEach((toma, i) => {
    if (i === 0) {
      anclas.push(0);
      return;
    }
    const s = buscarInicio(captions, toma.desde, ultimoHallado + 0.5);
    if (s !== null) ultimoHallado = s;
    anclas.push(s);
  });

  // 2) Rellenar los huecos repartiendo el tiempo en partes iguales.
  const inicios: number[] = anclas.map((v) => v ?? 0);
  for (let i = 1; i < anclas.length; i++) {
    if (anclas[i] !== null) continue;
    const antes = inicios[i - 1];
    let j = i;
    while (j < anclas.length && anclas[j] === null) j++;
    const despues = j < anclas.length ? (anclas[j] as number) : total;
    const partes = j - i + 1;
    for (let k = i; k < j; k++) {
      inicios[k] = antes + ((despues - antes) * (k - i + 1)) / partes;
    }
    i = j - 1;
  }

  // 3) Seguridad: nunca retroceder, solaparse ni pasarse del final.
  for (let i = 1; i < inicios.length; i++) {
    if (inicios[i] <= inicios[i - 1]) inicios[i] = inicios[i - 1] + 0.5;
    if (inicios[i] > total - 0.5) inicios[i] = Math.max(inicios[i - 1] + 0.2, total - 0.5);
  }

  // 4) Freno: si alguna toma queda muchisimo mas larga de lo normal (porque no se
  // encontraron las frases del guion), el clip se congela y las demas tomas se
  // amontonan al final. En ese caso se reparten todas las tomas de forma pareja.
  // Solo en videos cortos: en los largos, repartir todo de nuevo desfasa las imagenes de la voz.
  if (plan.length > 1 && total <= 90) {
    const promedio = total / plan.length;
    const limite = Math.max(8, promedio * 2.5);
    const duraciones = inicios.map((v, i) => (i + 1 < inicios.length ? inicios[i + 1] : total) - v);
    if (Math.max(...duraciones) > limite) {
      for (let i = 0; i < inicios.length; i++) inicios[i] = (total * i) / plan.length;
    }
  }

  // 5) Las plantillas no se cortan: si la toma siguiente empieza antes de que aparezca
  // el ultimo punto de la lista (o del si/no), se corre para despues de ese punto.
  plan.forEach((toma, i) => {
    if (i + 1 >= plan.length) return;
    const p = toma.plantilla;
    let fin = -1;
    if (p?.tipo === 'lista' || p?.tipo === 'sino' || p?.tipo === 'pasos') {
      const items = [...(p.items ?? []), ...(p.si ?? []), ...(p.no ?? [])].map((it) => (typeof it === 'string' ? {texto: it} : it));
      for (const it of items) {
        const s = buscarInicio(captions, it.cuando, inicios[i]);
        if (s !== null) fin = Math.max(fin, s);
      }
      if (fin < 0) fin = inicios[i] + Math.max(4, items.length * (p.tipo === 'pasos' ? 2.5 : 1.2));
      fin += p.tipo === 'pasos' ? 3 : 1.8;
    } else if (p?.tipo === 'calculo') {
      const items = (p.items ?? []).map((it) => (typeof it === 'string' ? {texto: it} : it));
      for (const it of items) {
        const s = buscarInicio(captions, it.cuando, inicios[i]);
        if (s !== null) fin = Math.max(fin, s);
      }
      const sr = buscarInicio(captions, p.cuandoResultado, inicios[i]);
      if (sr !== null) fin = Math.max(fin, sr);
      fin = Math.max(fin, inicios[i] + items.length * 1.2 + 1.5) + 3.5;
    } else if (p?.tipo === 'reto') {
      const sr = buscarInicio(captions, p.cuandoRevela, inicios[i]);
      fin = (sr ?? inicios[i] + 9) + 2.8;
    } else if (p?.tipo === 'mito') {
      fin = inicios[i] + 4;
    } else if (p?.tipo === 'clase') {
      const items = (p.items ?? []).map((it) => (typeof it === 'string' ? {texto: it} : it));
      for (const it of items) {
        const s = buscarInicio(captions, it.cuando, inicios[i]);
        if (s !== null) fin = Math.max(fin, s);
      }
      fin = Math.max(fin, inicios[i] + 3) + 3.2;
    }
    if (fin > inicios[i + 1]) {
      const limite = i + 2 < plan.length ? inicios[i + 2] - 1 : total - 1;
      inicios[i + 1] = Math.max(inicios[i + 1], Math.min(fin, limite));
    }
  });

  // Serie "Mientras ves esto": cartel arriba hasta que empieza la regla final
  const BANNER = plan[0]?.banner ?? '';
  const idxRegla = plan.findIndex((tm, i) => i > 0 && tm.plantilla);
  const finBanner = idxRegla > 0 ? Math.round(inicios[idxRegla] * fps) : durationInFrames - Math.round(2.5 * fps);

  let contador = 0;
  const secciones = plan
    // La primera tarjeta nunca sale en el primer segundo: asi el inicio del video
    // (que Facebook y YouTube usan como portada) muestra el clip limpio
    .map((toma, i) => (toma.seccion ? {titulo: toma.seccion, frame: Math.max(Math.round(inicios[i] * fps), Math.round((TITULO ? SEGUNDOS_TITULO + 0.2 : 1.2) * fps)), numero: ++contador} : null))
    .filter((s): s is {titulo: string; frame: number; numero: number} => s !== null);

  const actual = captions.find((c) => t >= c.start && t < c.end);
  const pop = actual ? spring({frame: frame - Math.round(actual.start * fps), fps, config: {damping: 15, stiffness: 200}}) : 1;

  const inicioCierre = durationInFrames - Math.round(2.5 * fps);

  // Perrito que habla: desde que se va el titulo (o desde el inicio) hasta el cierre
  const habla = HABLA && PERSONAJE && volumen.length > 0;
  const inicioHabla = TITULO && !BANNER ? Math.round(SEGUNDOS_TITULO * fps) : 0;

  // Golpe de zoom con un pequeño temblor cuando suena una palabra clave
  let golpe = 0;
  let temblor = 0;
  if (GOLPES) {
    for (const g of momentosGolpe(captions)) {
      const d = frame - Math.round(g * fps);
      if (d < 0 || d > 12) continue;
      const k = Math.pow(1 - d / 12, 2);
      golpe = Math.max(golpe, 0.07 * k);
      temblor = Math.sin(d * 2.4) * 7 * k;
    }
  }

  return (
    <AbsoluteFill style={{backgroundColor: OSCURO, fontFamily: 'Arial, sans-serif'}}>
      <Audio src={staticFile('voz.mp3')} />
      {MUSICA && (
        <Audio
          src={staticFile(`musica/${MUSICA}`)}
          loop
          volume={(f) => {
            // Cuanto de la ventana cercana tiene voz: asi la musica baja y sube suave
            const tt = f / fps;
            let habla = 0;
            for (let k = -3; k <= 3; k++) {
              const x = tt + k * 0.1;
              if (captions.some((c) => x >= c.start && x < c.end)) habla++;
            }
            const base = MUSICA_PAUSA - (MUSICA_PAUSA - MUSICA_VOZ) * (habla / 7);
            const entra = interpolate(f, [0, fps], [0, 1], fijo);
            const sale = interpolate(f, [durationInFrames - 2 * fps, durationInFrames], [1, 0], fijo);
            return base * entra * sale;
          }}
        />
      )}

      <AbsoluteFill style={{transform: `scale(${1 + golpe}) translate(${temblor}px, ${-temblor * 0.6}px)`}}>
      {plan.map((toma, i) => {
        const desde = Math.round(inicios[i] * fps);
        const hasta = i + 1 < plan.length ? Math.round(inicios[i + 1] * fps) : durationInFrames;
        if (hasta <= desde) return null;
        return (
          <Sequence key={i} from={desde} durationInFrames={hasta - desde + FUNDIDO}>
            {toma.plantilla?.tipo === 'mito' && toma.plantilla.mito && toma.plantilla.verdad ? (
              <PlantillaMito mito={toma.plantilla.mito} verdad={toma.plantilla.verdad} dur={hasta - desde} />
            ) : toma.plantilla?.tipo === 'lista' && toma.plantilla.items?.length ? (
              <PlantillaLista titulo={toma.plantilla.titulo} items={toma.plantilla.items} dur={hasta - desde} inicio={inicios[i]} captions={captions} />
            ) : toma.plantilla?.tipo === 'clase' && toma.plantilla.letra ? (
              <PlantillaClase letra={toma.plantilla.letra} titulo={toma.plantilla.titulo} items={toma.plantilla.items ?? []} agente={toma.plantilla.agente} nunca={toma.plantilla.nunca} dur={hasta - desde} inicio={inicios[i]} captions={captions} />
            ) : toma.plantilla?.tipo === 'pasos' && toma.plantilla.items?.length ? (
              <PlantillaPasos titulo={toma.plantilla.titulo} items={toma.plantilla.items} dur={hasta - desde} inicio={inicios[i]} captions={captions} />
            ) : toma.plantilla?.tipo === 'calculo' && toma.plantilla.items?.length ? (
              <PlantillaCalculo titulo={toma.plantilla.titulo} items={toma.plantilla.items} resultado={toma.plantilla.resultado} cuandoResultado={toma.plantilla.cuandoResultado} dur={hasta - desde} inicio={inicios[i]} captions={captions} />
            ) : toma.plantilla?.tipo === 'reto' && toma.plantilla.pregunta && toma.plantilla.opciones?.length ? (
              <PlantillaReto p={toma.plantilla} dur={hasta - desde} inicio={inicios[i]} captions={captions} />
            ) : toma.plantilla?.tipo === 'sino' && ((toma.plantilla.si?.length ?? 0) + (toma.plantilla.no?.length ?? 0)) > 0 ? (
              <PlantillaSiNo titulo={toma.plantilla.titulo} si={toma.plantilla.si ?? []} no={toma.plantilla.no ?? []} tituloSi={toma.plantilla.tituloSi} tituloNo={toma.plantilla.tituloNo} dur={hasta - desde} inicio={inicios[i]} captions={captions} />
            ) : (
              <TomaVideo toma={toma} indice={i} inicio={inicios[i]} fin={hasta / fps} captions={captions} />
            )}
          </Sequence>
        );
      })}
      </AbsoluteFill>

      {/* En modo limpio no hay vineta: Facebook la detecta como un borde visible */}
      {!LIMPIO && <AbsoluteFill style={{background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)'}} />}
      <AbsoluteFill style={{background: LIMPIO ? 'linear-gradient(to top, rgba(0,0,0,0.35) 0%, transparent 28%)' : 'linear-gradient(to top, rgba(0,0,0,0.8) 0%, transparent 35%)'}} />
      {!LIMPIO && <AbsoluteFill style={{backgroundImage: 'linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)', backgroundSize: '80px 80px'}} />}

      {secciones.map((s) => (
        <Sequence key={s.numero} from={s.frame} durationInFrames={Math.round(3 * fps)}>
          <TarjetaSeccion numero={s.numero} titulo={s.titulo} />
          <Sfx src="whoosh.mp3" at={0} vol={0.2} />
        </Sequence>
      ))}

      {BANNER && finBanner > 0 && (
        <Sequence from={0} durationInFrames={finBanner}>
          <BannerMientras texto={BANNER} />
          <Sfx src="pop.mp3" at={3} vol={0.2} />
        </Sequence>
      )}

      {/* Con titulo grande al inicio el personaje no sale, para que no tape el titulo.
          Si el perrito habla, tampoco: ya esta en pantalla todo el video */}
      {PERSONAJE && !TITULO && !habla && (
        <Sequence from={0} durationInFrames={Math.round(2.3 * fps)}>
          <InviIntro />
        </Sequence>
      )}

      {TITULO && !BANNER && (
        <Sequence from={0} durationInFrames={Math.round(SEGUNDOS_TITULO * fps)}>
          <TituloInicio />
          <Sfx src="impacto.mp3" at={0} vol={0.3} />
        </Sequence>
      )}

      {!LIMPIO && (
      <div style={{position: 'absolute', top: 0, left: 0, right: 0, height: 8, background: 'rgba(255,255,255,0.15)'}}>
        <div style={{width: `${(frame / durationInFrames) * 100}%`, height: '100%', background: AMARILLO}} />
        {secciones.map((s) => (
          <div key={s.numero} style={{position: 'absolute', top: 0, left: `${(s.frame / durationInFrames) * 100}%`, width: 4, height: 8, background: '#fff'}} />
        ))}
      </div>
      )}

      {!LIMPIO && (
        <div style={{position: 'absolute', top: 44, left: 60, color: '#fff', fontSize: 30, fontWeight: 900, letterSpacing: 3, textShadow: '0 2px 12px rgba(0,0,0,0.8)'}}>
          {MARCA_1} <span style={{color: AMARILLO}}>{MARCA_2}</span>
        </div>
      )}

      {habla && inicioCierre > inicioHabla && (
        <Sequence from={inicioHabla} durationInFrames={inicioCierre - inicioHabla}>
          <PersonajeHabla volumen={volumen} desde={inicioHabla} />
        </Sequence>
      )}

      {actual && KARAOKE && <SubtituloKaraoke cap={actual} t={t} permitidos={iconosPermitidos(captions)} />}

      {actual && !KARAOKE && (
        <div style={{position: 'absolute', bottom: height > width ? SUB_VERTICAL : '22%', left: 0, right: 0, display: 'flex', justifyContent: 'center', padding: '0 12%'}}>
          <div style={{color: '#fff', fontSize: 58, fontWeight: 900, textAlign: 'center', lineHeight: 1.3, transform: `scale(${0.92 + 0.08 * pop})`, textShadow: '0 0 14px rgba(0,0,0,0.95), 0 4px 0 #000'}}>
            {actual.text}
          </div>
        </div>
      )}

      {PERSONAJE && inicioCierre > 4 * fps ? (
        <Sequence from={inicioCierre}>
          <CierreInvi />
          <Sfx src="pop.mp3" at={0} vol={0.25} />
        </Sequence>
      ) : CIERRE && inicioCierre > 4 * fps ? (
        <Sequence from={inicioCierre}>
          <CierreCanal />
          <Sfx src="pop.mp3" at={0} vol={0.25} />
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};
