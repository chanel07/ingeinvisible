import fs from 'node:fs/promises';

const KEY = process.env.GEMINI_KEY;
const GROQ = (process.env.GROQ_KEY ?? '').trim();
const TEMA = (process.env.TEMA ?? '').trim();

if (!KEY || !TEMA) {
  console.error('Faltan GEMINI_KEY o TEMA');
  process.exit(1);
}

const MODELOS = ['gemini-3.6-flash', 'gemini-2.5-flash'];
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const quitarBackticks = (t) => t.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
const textoDe = (data) => (data?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();

// Frase de gancho obligatoria que viene dentro del tema (si la hay)
const GANCHO = (() => {
  const m = TEMA.match(/primera frase del guion debe ser exactamente:\s*(.+?)(?=\s+OBLIGATORIO|\s+Búsquedas de clips|$)/i);
  return m ? m[1].trim() : '';
})();

// El tema sin instrucciones, para la investigacion
const TEMA_CORTO = TEMA.split('OBLIGATORIO')[0].trim();

// Modo RETO (serie "¿Adivinas?"): el tema trae una linea como
// RETO: {"numero":7,"pregunta":"¿Qué gasta más luz al mes?","opciones":["El televisor","La nevera","El cargador del celular"],"correcta":"B"}
// La pregunta, las opciones, la cuenta regresiva y la respuesta las arma el codigo
// (asi la animacion queda exacta con la voz); la IA solo escribe la explicacion.
const LETRAS = ['A', 'B', 'C', 'D'];
const RETO = (() => {
  const m = TEMA.match(/RETO:\s*(\{[\s\S]*?\})(?=\s+OBLIGATORIO|\s+B[uú]squedas|\s*$)/i);
  if (!m) return null;
  try {
    const r = JSON.parse(m[1]);
    if (r.pregunta && Array.isArray(r.opciones) && r.opciones.length >= 2 && r.correcta) return r;
    console.log('AVISO: al RETO le falta pregunta, opciones o correcta; sale como Short normal');
  } catch (e) {
    console.log(`AVISO: el RETO no es un JSON válido (${e.message}); sale como Short normal`);
  }
  return null;
})();
const RETO_IDX = RETO ? Math.max(0, LETRAS.indexOf(String(RETO.correcta).trim().toUpperCase().charAt(0))) : 0;
const minuscula = (t) => t.charAt(0).toLowerCase() + t.slice(1);
const RETO_INTRO = RETO
  ? [
      `Reto número ${RETO.numero ?? 'uno'}.`,
      /^¿/.test(RETO.pregunta) ? RETO.pregunta : `¿${RETO.pregunta.replace(/\?$/, '')}?`,
      ...RETO.opciones.map((o, k) => `La ${LETRAS[k]}: ${minuscula(o)}.`),
      'Comenta tu respuesta antes de que salga.',
      'Tres. Dos. Uno.',
      `¡Es la ${LETRAS[RETO_IDX]}: ${minuscula(RETO.opciones[RETO_IDX])}!`,
    ].join(' ')
  : '';
const RETO_CIERRE = '¿Acertaste? Déjame tu letra en los comentarios.';
if (RETO) console.log(`MODO RETO #${RETO.numero ?? '?'}: respuesta correcta ${LETRAS[RETO_IDX]} (${RETO.opciones[RETO_IDX]})`);

// Modo MIENTRAS (serie "Mientras ves esto"): el tema trae una linea como
// MIENTRAS: {"nunca":"le eches agua","haz":"tápalo y apaga la estufa","cartelNunca":"Echarle agua","cartelHaz":"Taparlo y apagar"}
// Una escena del peligro, un consejo corto y al final la regla en la plantilla SÍ/NO.
const MIENTRAS = (() => {
  if (RETO) return null;
  const m = TEMA.match(/MIENTRAS:\s*(\{[\s\S]*?\})(?=\s+OBLIGATORIO|\s+B[uú]squedas|\s*$)/i);
  if (!m) return null;
  try {
    const r = JSON.parse(m[1]);
    if (r.nunca && r.haz) {
      const limpio = (t) => String(t).trim().replace(/[.!]+$/, '');
      // cartelNunca y cartelHaz: el texto corto que sale en la tarjeta final (opcional)
      return {nunca: limpio(r.nunca), haz: limpio(r.haz), cartelNunca: r.cartelNunca ? limpio(r.cartelNunca) : '', cartelHaz: r.cartelHaz ? limpio(r.cartelHaz) : ''};
    }
    console.log('AVISO: a MIENTRAS le falta "nunca" o "haz"; sale como Short normal');
  } catch (e) {
    console.log(`AVISO: MIENTRAS no es un JSON válido (${e.message}); sale como Short normal`);
  }
  return null;
})();
const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const MIENTRAS_INICIO = 'Mientras ves esto, pon atención: esto te puede salvar.';
const MIENTRAS_REGLA = MIENTRAS ? `Así que nunca ${MIENTRAS.nunca}. ${mayuscula(MIENTRAS.haz)}. Ahora ya lo sabes.` : '';
if (MIENTRAS) console.log(`MODO MIENTRAS: nunca "${MIENTRAS.nunca}" / haz "${MIENTRAS.haz}"`);

// Imagenes del video (IMAGENES): alternado = clips reales en las escenas generales y
// dibujos en las explicaciones (por defecto); dibujado = todo dibujado; clips = solo clips.
const IMAGENES = ['alternado', 'dibujado', 'clips'].includes((process.env.IMAGENES ?? '').trim().toLowerCase()) ? process.env.IMAGENES.trim().toLowerCase() : 'alternado';
const COMO_DIBUJAR = 'Después de "DIBUJAR: " describe en inglés la escena EXACTA que dice la voz: los objetos concretos, la acción, de quién son las manos y el ángulo de cámara (por ejemplo: close up of a hand pulling an adjustable wrench toward its fixed jaw on a nut, a glowing arrow showing the direction). No pidas letras, números, marcas ni logos: el sistema ya dibuja sin letras.';
const REGLA_IMAGENES = IMAGENES === 'dibujado'
  ? `- TODO DIBUJADO: en TODAS las tomas, "buscar" empieza con "DIBUJAR: ". ${COMO_DIBUJAR} Mantén los mismos objetos, colores y lugar de una toma a otra para que se vea como una sola historia.`
  : IMAGENES === 'alternado'
    ? `- IMÁGENES ALTERNADAS: decide toma por toma. Si la voz describe una escena general que seguro existe en video real (una persona usando un objeto común, una mano abriendo algo, un lugar de la casa, la calle), usa una búsqueda normal en inglés. Si la voz explica un detalle específico, un mecanismo, lo que pasa por dentro de un aparato, una dirección, una medida o una comparación que difícilmente existe en un video real, usa "DIBUJAR: ". ${COMO_DIBUJAR} Más o menos la mitad de las tomas van con DIBUJAR.`
    : '- Usa solo búsquedas normales de video, sin DIBUJAR, salvo las que dio el productor.';
console.log(`IMÁGENES: ${IMAGENES}`);

// La investigacion con Google gasta cupo de Gemini. Solo se hace si el tema
// dice INVESTIGAR, porque los temas normales ya traen toda la explicacion.
const INVESTIGAR = /\bINVESTIGAR\b/.test(TEMA) || (process.env.INVESTIGAR ?? '').toLowerCase() === 'si';

// Frase con la que empieza la escena cotidiana. Se elige al azar para que no todos
// los Shorts suenen igual. Si el productor ya pidio una en el tema, se respeta la suya.
const APERTURAS = ['Imagina que', 'Te ha pasado que', 'Seguro has visto', 'Piensa en la última vez que', 'Seguro te ha pasado que'];
const APERTURA_PEDIDA = /(imagina que|te ha pasado|seguro has visto|piensa en la [uú]ltima vez)/i.test(TEMA.split('OBLIGATORIO').slice(1).join(' '));
const APERTURA = APERTURAS[Math.floor(Math.random() * APERTURAS.length)];

// Groq: respaldo cuando Gemini se queda sin cupo. Usa el formato de OpenAI.
async function llamarGroq(modelo, texto) {
  return fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${GROQ}`},
    body: JSON.stringify({
      model: modelo,
      messages: [{role: 'user', content: texto}],
      temperature: 0.6,
      max_tokens: 8192,
      ...(modelo.includes('gpt-oss') ? {reasoning_effort: 'low'} : {}),
      response_format: {type: 'json_object'},
    }),
  });
}

async function llamar(modelo, cuerpo) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(cuerpo),
  });
  return res;
}

// ---------- PASO 1: investigacion con Google ----------
// 2.5-flash primero: suele tener mas cupo gratis para busquedas
const MODELOS_INVESTIGACION = ['gemini-2.5-flash', 'gemini-3.6-flash'];

async function investigar() {
  const prompt = `Investiga este tema para un video corto de divulgación en español: ${TEMA_CORTO}

Busca información confiable y entrega NOTAS en viñetas, en español, con:
- El mecanismo explicado paso a paso: qué pasa, por qué pasa y qué lo causa.
- De 3 a 5 datos concretos y verificables: números, nombres técnicos, fechas o hechos históricos.
- Los mitos o errores comunes sobre el tema, si existen.
- La consecuencia práctica o el peligro para una persona común, y qué hacer.
- Cómo se llama el objeto principal en distintos países de Latinoamérica, si cambia.
Distingue la explicación científica de las explicaciones populares que circulan en internet: si una explicación muy repetida es falsa o inexacta, escríbela con la etiqueta MITO.
No inventes nada. Si un dato no está claro, no lo incluyas.`;

  for (const modelo of MODELOS_INVESTIGACION) {
    for (let intento = 1; intento <= 3; intento++) {
      try {
        console.log(`Investigando con ${modelo} (intento ${intento}/3)...`);
        const res = await llamar(modelo, {
          contents: [{parts: [{text: prompt}]}],
          tools: [{google_search: {}}],
          generationConfig: {temperature: 0.3, maxOutputTokens: 8192},
        });
        if (res.status === 404 || res.status === 400) {
          const msg = (await res.text()).replace(/\s+/g, ' ').slice(0, 200);
          console.log(`  ${modelo} no acepta búsqueda (${res.status}): ${msg}`);
          break;
        }
        if (res.status === 429) {
          const msg = (await res.text()).replace(/\s+/g, ' ').slice(0, 200);
          console.log(`  429 (cupo o límite de velocidad): ${msg}`);
          console.log('  esperando 60s...');
          await esperar(60000);
          continue;
        }
        if (!res.ok) {
          console.log(`  respuesta ${res.status}, esperando 30s...`);
          await esperar(30000);
          continue;
        }
        const notas = textoDe(await res.json());
        if (notas.length > 150) return notas;
        console.log('  notas muy cortas, reintento...');
      } catch (e) {
        console.log(`  fallo: ${e.message}`);
        await esperar(5000);
      }
    }
  }
  return '';
}

// ---------- PASO 2: guion y plan ----------
function promptGuion(notas) {
  return `Eres el guionista del canal de YouTube "Ingeniería Invisible". Explicas en Shorts verticales cómo funcionan, y cuándo son peligrosas, las cosas que la gente usa o ve todos los días. El público es adulto, de toda Latinoamérica (sobre todo México, Argentina, Colombia, Perú y Chile).

TEMA E INSTRUCCIONES DEL PRODUCTOR:
${TEMA}

NOTAS DE INVESTIGACIÓN (úsalas como fuente; no inventes datos que no estén aquí o que no sean de conocimiento seguro):
${notas || '(sin notas: usa solo conocimiento seguro y evita números dudosos)'}

PRIORIDAD DE LAS FUENTES:
- La explicación y las prohibiciones del productor mandan. Si las notas contradicen al productor, sigue al productor.
- Lo que las notas marquen como MITO nunca se dice como cierto; solo puede mencionarse para desmentirlo.
- No repitas explicaciones populares de internet como si fueran ciertas. Si no estás seguro de un dato, omítelo: es mejor un dato menos que un dato falso.

REGLAS DEL GUION:
- Entre 62 y 75 palabras (unos 28 a 35 segundos). Es solo el texto que el narrador dice en voz alta. Cada palabra debe ganarse su lugar: nada de relleno, todo el espacio es para explicar.
- PROFUNDIDAD: el espectador tiene que aprender algo que no sabía. Explica el PORQUÉ de verdad (qué pasa por dentro, qué lo causa) y usa al menos DOS datos concretos de los "Datos verificados" del productor (cifras, nombres técnicos o hechos), dichos con claridad. Si el productor da varios datos, elige los más sorprendentes. Una explicación vaga como "puede dañar el motor" no sirve: di QUÉ se daña y POR QUÉ.
- TONO: es una conversación con un amigo, no una clase ni una enciclopedia. Háblale de tú, con palabras de todos los días. Se vale una pregunta corta al espectador.
- Estructura obligatoria, en este orden:
  1. Gancho de máximo 12 palabras, hablándole al espectador de tú.${GANCHO ? ` Debe ser exactamente: ${GANCHO}` : ''}
  2. Escena cotidiana: UNA sola frase muy corta, de máximo 8 palabras, que ponga al espectador en una situación que seguramente ha vivido.${APERTURA_PEDIDA ? ' Usa la forma de empezar que pidió el productor.' : ` Debe empezar con: ${APERTURA}`}
  3. El mecanismo paso a paso: causa y efecto, contado con una comparación de la vida diaria.
  4. Al menos DOS datos concretos que vengan en el tema o en las notas: cifras, nombres técnicos o hechos. Si no viene ningún número en el tema o en las notas, NO inventes números.
  5. La consecuencia práctica para el espectador: qué hacer o qué evitar.
  6. Remate: UNA frase completa, de 6 a 14 palabras, que le RESPONDA al gancho con la idea principal del video, como una regla fácil de recordar. Debe sonar a final: firme, sin dudas y sin dar dos opciones con "o" que se contradigan. No agregues datos nuevos ni consejos nuevos en el remate.
     Ejemplo malo (gancho sobre el pan en la nevera): "Mejor guárdalo en el congelador o déjalo afuera."
     Ejemplo bueno: "Nevera no: el pan de hoy, afuera; el de la semana, al congelador."
     Ejemplo malo: "Así que ten cuidado con eso."  Ejemplo bueno: "Tu nevera no gasta gas: si le falta, tiene una fuga."
  7. Si el productor pide un cierre con pregunta al espectador, va DESPUÉS del remate, como última frase: corta (máximo 10 palabras), directa y sobre la costumbre del espectador (por ejemplo: "¿Y tú, dónde guardas el pan?"). Si el productor no pide pregunta, el remate es la última frase.
  Antes de responder, lee el guion de corrido: el final tiene que sonar como el cierre lógico de lo que se dijo al principio. Si no, reescríbelo.
- Frases cortas, máximo 15 palabras cada una. La respuesta a lo que promete el gancho debe llegar en la primera mitad del guion, no al final. La escena y el cierre no pueden quitarle espacio a la explicación: si falta espacio, acorta la escena, nunca el mecanismo ni el dato.
- Español neutro de Latinoamérica. Si el objeto tiene nombres distintos por país, menciona dos (por ejemplo: foco o bombillo, llave o grifo).
- Escribe los números en letras (cincuenta grados, no 50 grados).
- PROHIBIDO: frases de relleno como "es fascinante", "increíble", "la ingeniería es asombrosa", "¿sabías que...?", "en el mundo moderno", "hoy te voy a contar", "en este video", "no lo vas a creer", "suscríbete".
- PROHIBIDO dentro del guion: títulos, números de sección, notas de clips, de tomas, de escenas o de imágenes, emojis, hashtags y corchetes. Solo narración.
- No exageres el peligro. Si algo es raro, dilo como raro.

REGLAS DEL PLAN DE TOMAS:
- Entre 7 y 9 tomas, en el orden del guion, una por cada frase del guion. Cada toma dura de 3 a 4 segundos: cambia de clip justo cuando cambia la frase, y usa una búsqueda distinta en cada toma.
- "desde": frase EXACTA de 3 a 6 palabras copiada del guion donde empieza esa toma. La primera toma lleva "desde": "".
- "clip": nombre único en español con guiones, terminado en .mp4 (por ejemplo cable-caliente.mp4).
- "buscar": búsqueda en INGLÉS para video de stock que muestre EXACTAMENTE la acción que dice la voz en esa toma, con quién la hace y sobre qué objeto: verbo + objeto + detalle. Si la voz dice "abres la puerta del microondas", buscar "person opening microwave door"; si dice "conectas el cargador", buscar "hand plugging charger into outlet". Nunca solo el objeto quieto ni algo abstracto como "danger". Si el productor dio búsquedas, úsalas; si una empieza con DIBUJAR: o PROPIA:, cópiala EXACTA, con ese prefijo, en la toma que le corresponde. NUNCA uses subscribe, thank you, intro, outro, youtube ni texto.
${REGLA_IMAGENES}
- "etiquetas": lista con 0 o 1 etiqueta por toma: {"texto": "máximo 3 palabras", "cuando": "frase exacta del guion"}. El texto de la etiqueta es un dato o una palabra clave de lo que dice la voz (por ejemplo "BOQUILLA MÁS ANCHA" o "NO GIRES LA LLAVE"). PROHIBIDO poner en etiquetas las palabras de la estructura: gancho, escena, mecanismo, dato, consecuencia, remate, cierre, pregunta, introducción, paso, toma.
- "plantilla": SOLO si el productor lo pide en el tema. Copia el campo "plantilla" EXACTAMENTE como lo escribió el productor, en la toma que él indicó, y esa toma va sin etiquetas. Si el productor no pide plantilla, no pongas este campo.

Responde SOLO con este JSON:
{"guion": "...", "plan": [{"desde": "", "clip": "nombre.mp4", "buscar": "english query", "etiquetas": [{"texto": "TEXTO", "cuando": "frase"}]}]}`;
}

// Prompt del modo RETO: la IA solo escribe la explicacion de la respuesta y sus tomas
function promptReto(notas) {
  return `Eres el guionista del canal de YouTube "Ingeniería Invisible". Este Short es un reto de la serie "¿Adivinas?": el narrador ya hizo la pregunta, leyó las opciones, hizo la cuenta regresiva y dijo la respuesta. Tú escribes SOLO lo que viene después: la explicación.

RETO:
Pregunta: ${RETO.pregunta}
Opciones: ${RETO.opciones.map((o, k) => `${LETRAS[k]}) ${o}`).join(', ')}
Respuesta correcta: ${LETRAS[RETO_IDX]}) ${RETO.opciones[RETO_IDX]}

TEMA E INSTRUCCIONES DEL PRODUCTOR:
${TEMA.replace(/RETO:\s*\{[\s\S]*?\}/i, '')}

NOTAS DE INVESTIGACIÓN:
${notas || '(sin notas: usa solo conocimiento seguro y evita números dudosos)'}

REGLAS DE LA EXPLICACIÓN:
- Entre 30 y 42 palabras. Es solo el texto que el narrador dice en voz alta.
- Empieza directo con el porqué de la respuesta correcta. NO repitas la pregunta ni digas otra vez "es la ${LETRAS[RETO_IDX]}".
- En una frase corta, di por qué la opción más tentadora de las otras no es.
- Usa el mecanismo y los datos que vienen en el tema. No inventes números.
- Tono de conversación con un amigo, de tú. Frases cortas. Números escritos en letras.
- No termines con una pregunta ni invites a comentar: ese cierre lo pone el sistema.
- PROHIBIDO: títulos, notas de clips o tomas, emojis, hashtags, corchetes, "sabías que", "increíble", "suscríbete".

REGLAS DEL PLAN DE TOMAS (solo para la explicación):
- Entre 3 y 4 tomas, una por cada frase de la explicación, en orden.
- "desde": frase EXACTA de 3 a 6 palabras copiada de la explicación donde empieza esa toma. La primera toma lleva "desde": "".
- "clip": nombre único en español con guiones, terminado en .mp4.
- "buscar": búsqueda en INGLÉS para video de stock que muestre EXACTAMENTE la acción u objeto que dice la voz: verbo + objeto + detalle (por ejemplo "person opening refrigerator door"). Si el productor dio búsquedas, úsalas; si una empieza con DIBUJAR: o PROPIA:, cópiala EXACTA, con ese prefijo, en la toma que le corresponde. Nunca subscribe, thank you, intro, outro, youtube ni texto.
${REGLA_IMAGENES}
- "etiquetas": lista con 0 o 1 etiqueta por toma: {"texto": "máximo 3 palabras", "cuando": "frase exacta de la explicación"}.

Responde SOLO con este JSON:
{"guion": "la explicación", "plan": [{"desde": "", "clip": "nombre.mp4", "buscar": "english query", "etiquetas": []}]}`;
}

// Prompt del modo MIENTRAS: la IA escribe solo el consejo del medio y sus tomas
function promptMientras(notas) {
  return `Eres el guionista del canal de YouTube "Ingeniería Invisible". Este Short es de la serie "Mientras ves esto": en pantalla se ve una escena de peligro y el narrador da un consejo que puede salvar a alguien.

El narrador YA dijo al inicio: "${MIENTRAS_INICIO}"
Y al final el sistema dirá: "${MIENTRAS_REGLA}"
Tú escribes SOLO lo del medio.

TEMA E INSTRUCCIONES DEL PRODUCTOR:
${TEMA.replace(/MIENTRAS:\s*\{[\s\S]*?\}/i, '')}

NOTAS DE INVESTIGACIÓN:
${notas || '(sin notas: usa solo conocimiento seguro y evita números dudosos)'}

REGLAS DEL TEXTO DEL MEDIO:
- Entre 22 y 32 palabras. Es solo lo que el narrador dice en voz alta.
- Explica en palabras sencillas POR QUÉ pasa el peligro y qué ocurre si haces lo incorrecto. Una sola idea, con causa y efecto.
- Háblale de tú, como un amigo. Frases cortas. Números escritos en letras.
- No repitas la frase del inicio ni la regla final, y no digas "nunca ${MIENTRAS.nunca}": eso lo dice el sistema.
- No exageres: si algo es raro, dilo como raro. No inventes números.
- PROHIBIDO: saludos, títulos, notas de clips o tomas, emojis, hashtags, corchetes, "sabías que", "increíble", "suscríbete".

REGLAS DEL PLAN DE TOMAS:
- Entre 2 y 3 tomas largas, todas mostrando LA MISMA situación de peligro desde distintos ángulos. La primera toma también cubre la frase del inicio.
- "desde": frase EXACTA de 3 a 6 palabras copiada de TU texto donde empieza esa toma. La primera toma lleva "desde": "".
- "clip": nombre único en español con guiones, terminado en .mp4.
- "buscar": búsqueda en INGLÉS que muestre EXACTAMENTE la escena del peligro, con acción: verbo + objeto + detalle (por ejemplo "oil pan catching fire on stove"). Si el productor dio búsquedas, úsalas; si una empieza con DIBUJAR: o PROPIA:, cópiala EXACTA, con ese prefijo, en la toma que le corresponde. Nunca subscribe, thank you, intro, outro, youtube ni texto.
${REGLA_IMAGENES}
- "etiquetas": siempre lista vacía [].

Responde SOLO con este JSON:
{"guion": "el texto del medio", "plan": [{"desde": "", "clip": "nombre.mp4", "buscar": "english query", "etiquetas": []}]}`;
}

// Modelos para escribir el guion; el ultimo es el mas liviano, como respaldo
const MODELOS_GUION = ['gemini-3.6-flash', 'gemini-2.5-flash'];
if (GROQ) MODELOS_GUION.push('groq:openai/gpt-oss-120b', 'groq:qwen/qwen3.6-27b', 'groq:openai/gpt-oss-20b');

// Limite de palabras: si el guion se pasa, se le pide a Gemini que lo acorte
const MAX_PALABRAS = RETO ? 48 : MIENTRAS ? 38 : 80;
const contarPalabras = (g) => g.replace(/[#*_\[\]]/g, ' ').split(/\s+/).filter(Boolean).length;

async function generarGuion(notas) {
  const base = RETO ? promptReto(notas) : MIENTRAS ? promptMientras(notas) : promptGuion(notas);
  let correccion = '';
  let respaldo = null; // ultimo guion valido aunque haya salido largo
  for (const modelo of MODELOS_GUION) {
    for (let intento = 1; intento <= 4; intento++) {
      try {
        console.log(`Escribiendo guion con ${modelo} (intento ${intento}/4)...`);
        const esGroq = modelo.startsWith('groq:');
        let res;
        if (esGroq) {
          res = await llamarGroq(modelo.slice(5), base + correccion);
        } else {
          const config = {temperature: 0.6, maxOutputTokens: 8192, responseMimeType: 'application/json'};
          // Los modelos 2.5 gastan espacio "pensando" y cortan el JSON: se les apaga
          if (modelo.startsWith('gemini-2.5')) config.thinkingConfig = {thinkingBudget: 0};
          res = await llamar(modelo, {
            contents: [{parts: [{text: base + correccion}]}],
            generationConfig: config,
          });
        }
        if (res.status === 404 || (esGroq && res.status === 400)) {
          const det = (await res.text()).replace(/\s+/g, ' ').slice(0, 200);
          console.log(`  ${modelo} no disponible (${res.status}): ${det}`);
          break;
        }
        if (res.status === 429) {
          const msg = (await res.text()).replace(/\s+/g, ' ').slice(0, 220);
          console.log(`  429 (límite de solicitudes): ${msg}`);
          if (/exceeded your current quota/i.test(msg) || esGroq) {
            console.log(`  Se acabó el cupo de ${modelo}, paso al siguiente modelo.`);
            break;
          }
          console.log('  esperando 60s...');
          await esperar(60000);
          continue;
        }
        if (!res.ok) {
          console.log(`  respuesta ${res.status}, esperando 40s...`);
          await esperar(40000);
          continue;
        }
        const data = await res.json();
        const texto = quitarBackticks(esGroq ? (data?.choices?.[0]?.message?.content ?? '') : textoDe(data));
        const json = JSON.parse(texto);
        if (!(typeof json.guion === 'string' && json.guion.trim() && Array.isArray(json.plan) && json.plan.length >= (MIENTRAS ? 1 : 2))) {
          console.log('  respuesta incompleta, reintento...');
          continue;
        }
        const n = contarPalabras(json.guion);
        respaldo = {json, n};
        if (n > MAX_PALABRAS && intento < 4) {
          console.log(`  el guion tiene ${n} palabras, es demasiado largo; pido uno más corto...`);
          correccion = `

CORRECCIÓN OBLIGATORIA: tu guion anterior tenía ${n} palabras y el máximo es ${MAX_PALABRAS - 5}. Reescríbelo más corto: conserva el gancho exacto, el mecanismo principal y los dos datos más importantes; quita ejemplos de más, listas y repeticiones. Una sola idea.`;
          continue;
        }
        console.log(`  guion escrito con ${modelo} (${n} palabras)`);
        return json;
      } catch (e) {
        console.log(`  JSON inválido o cortado (${e.message}), reintento...`);
        await esperar(5000);
      }
    }
  }
  if (respaldo) {
    console.log(`AVISO: no se pudo acortar el guion; uso el último que salió (${respaldo.n} palabras). Revisa la duración antes de publicar.`);
    return respaldo.json;
  }
  return null;
}

// ---------- Limpieza y validacion ----------
const PAL = /^\s*[(\[]?\s*\d*[.)]?\s*(clip|toma|escena|visual|imagen|b-roll|secci[oó]n|section|parte|cap[ií]tulo|t[ií]tulo|nota)\s*\d*\s*:.*$/gim;
const MARCA_EN_LINEA = /[(\[]\s*(clip|toma|escena|visual|imagen|secci[oó]n|nota)\s*\d*\s*:[^)\]]*[)\]]/gi;
// Palabras de la estructura del guion que la IA a veces pone como texto en pantalla
const ESTRUCTURA_ETIQUETA = /\b(gancho|escena( cotidiana)?|mecanismo|consecuencia|remate|cierre|introducci[oó]n|desarrollo|estructura|hook|paso \d+|el dato|dato concreto|pregunta final)\b/i;
const PROHIBIDAS_BUSQUEDA = /subscri|thank|watching|intro|outro|end ?screen|youtube|like button|channel/i;

function limpiarGuion(g) {
  return g
    .replace(PAL, '')
    // "Gancho:", "Escena:", "Remate:"... al inicio de una frase son instrucciones, no narración
    .replace(/(^|[.!?]\s+|\n)\s*(gancho|escena( cotidiana)?|mecanismo|dato( concreto)?|consecuencia|remate|cierre|pregunta( final)?|introducci[oó]n|desarrollo)\s*\d*\s*:\s*/gi, '$1')
    .replace(MARCA_EN_LINEA, '')
    .replace(/[#*_\[\]]/g, '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function forzarGancho(g) {
  if (!GANCHO) return g;
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, '').trim();
  if (norm(g).startsWith(norm(GANCHO).slice(0, 25))) return g;
  console.log('AVISO: Gemini no respetó el gancho, lo pongo yo');
  const resto = g.replace(/^[^.?!]*[.?!]\s*/, '');
  const gancho = /[.?!]$/.test(GANCHO) ? GANCHO : GANCHO + '.';
  return `${gancho} ${resto}`.trim();
}

function normalizarPlan(plan) {
  const usados = new Set();
  let ultimaBusqueda = '';
  return plan
    .filter((t) => t && typeof t === 'object')
    .map((t, i) => {
      let clip = String(t.clip ?? `toma-${i + 1}`)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\.mp4$/, '')
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') || `toma-${i + 1}`;
      while (usados.has(clip)) clip += `-${i + 1}`;
      usados.add(clip);

      let buscar = String(t.buscar ?? '').trim();
      let relleno = false;
      if (!buscar || PROHIBIDAS_BUSQUEDA.test(buscar)) {
        buscar = ultimaBusqueda || TEMA_CORTO.split(' ').slice(0, 4).join(' ');
        relleno = true;
      } else ultimaBusqueda = buscar;

      let etiquetas = t.etiquetas;
      if (typeof etiquetas === 'string') etiquetas = [{texto: etiquetas}];
      if (!Array.isArray(etiquetas)) etiquetas = [];
      etiquetas = etiquetas
        .map((e) => (typeof e === 'string' ? {texto: e} : e))
        .filter((e) => e && typeof e.texto === 'string' && e.texto.trim())
        .filter((e) => {
          if (!ESTRUCTURA_ETIQUETA.test(e.texto)) return true;
          console.log(`  toma ${i + 1}: quito la etiqueta "${e.texto}" (es una palabra de la estructura, no un dato)`);
          return false;
        })
        .slice(0, 1)
        .map((e) => ({texto: e.texto.trim(), ...(e.cuando ? {cuando: String(e.cuando)} : {})}));

      // Plantilla animada (mito, lista o sí/no): si viene bien formada, se conserva tal cual
      const p = t.plantilla;
      const plantillaOk =
        p && typeof p === 'object' && typeof p.tipo === 'string' &&
        ((p.tipo === 'mito' && p.mito && p.verdad) || (p.tipo === 'lista' && Array.isArray(p.items) && p.items.length) || (p.tipo === 'sino' && (Array.isArray(p.si) || Array.isArray(p.no))) || (p.tipo === 'reto' && p.pregunta && Array.isArray(p.opciones) && p.opciones.length));
      if (p && !plantillaOk) console.log(`  toma ${i + 1}: la plantilla vino incompleta y no se usa`);

      return {desde: i === 0 ? '' : String(t.desde ?? ''), clip: `${clip}.mp4`, buscar, ...(relleno ? {relleno: true} : {}), etiquetas: plantillaOk ? [] : etiquetas, ...(plantillaOk ? {plantilla: p} : {})};
    });
}

// ---------- Ejecucion ----------
console.log(`Generando Short para: "${TEMA_CORTO}"`);
console.log(APERTURA_PEDIDA ? 'Escena: la pidió el productor en el tema' : `Escena: empieza con "${APERTURA}"`);

let notas = '';
if (INVESTIGAR) {
  notas = await investigar();
  if (notas) {
    console.log('\n----- NOTAS DE INVESTIGACIÓN -----\n' + notas + '\n----------------------------------\n');
  } else {
    console.log('AVISO: sin investigación, sigo solo con el tema');
  }
} else {
  console.log('Investigación desactivada: el tema ya trae la explicación (así se ahorra cupo de Gemini). Escribe INVESTIGAR en el tema si la necesitas.');
}

// Pausa corta para no chocar con el limite de solicitudes por minuto
if (notas) {
  console.log('Pausa de 20s antes de escribir el guion...');
  await esperar(20000);
}

const resultado = await generarGuion(notas);
if (!resultado) {
  console.error('No se pudo generar el guion después de varios intentos');
  process.exit(1);
}

let guion = RETO || MIENTRAS ? limpiarGuion(resultado.guion) : forzarGancho(limpiarGuion(resultado.guion));
let plan = normalizarPlan(resultado.plan);

// Modo RETO: se arma el guion completo (pregunta + opciones + cuenta + respuesta +
// explicacion + cierre) y se pone primero la toma con la plantilla animada.
if (RETO) {
  const explicacion = guion;
  guion = `${RETO_INTRO} ${explicacion} ${RETO_CIERRE}`;
  if (plan.length) plan[0].desde = explicacion.split(/\s+/).slice(0, 5).join(' ').replace(/[.,;:!?¡¿"]+/g, ' ').replace(/\s+/g, ' ').trim();
  const primera = plan[0] ?? {clip: 'reto.mp4', buscar: TEMA_CORTO.split(' ').slice(0, 4).join(' ')};
  plan = [
    {
      desde: '',
      clip: primera.clip,
      buscar: primera.buscar,
      etiquetas: [],
      plantilla: {
        tipo: 'reto',
        numero: RETO.numero ?? '',
        pregunta: /^¿/.test(RETO.pregunta) ? RETO.pregunta : `¿${RETO.pregunta.replace(/\?$/, '')}?`,
        opciones: RETO.opciones,
        correcta: LETRAS[RETO_IDX],
        cuandoCuenta: 'tres',
        cuandoRevela: `Es la ${LETRAS[RETO_IDX]}`,
      },
    },
    ...plan,
  ];
}

// Modo MIENTRAS: frase de inicio + consejo + regla, el cartel de arriba en la primera
// toma y una ultima toma con la regla en la plantilla SI/NO.
if (MIENTRAS) {
  guion = `${MIENTRAS_INICIO} ${guion} ${MIENTRAS_REGLA}`;
  if (plan.length) {
    plan[0].desde = '';
    plan[0].banner = 'Mientras ves esto';
  }
  const ultima = plan[plan.length - 1] ?? {clip: 'peligro.mp4', buscar: TEMA_CORTO.split(' ').slice(0, 4).join(' ')};
  const cinco = (t) => t.split(/\s+/).slice(0, 5).join(' ').replace(/[.,;:!?¡¿"]+/g, ' ').replace(/\s+/g, ' ').trim();
  plan.push({
    desde: cinco(`Así que nunca ${MIENTRAS.nunca}`),
    clip: ultima.clip,
    buscar: ultima.buscar,
    etiquetas: [],
    plantilla: {
      tipo: 'sino',
      titulo: 'Recuerda esto',
      tituloSi: 'HAZLO',
      tituloNo: 'NUNCA',
      si: [{texto: MIENTRAS.cartelHaz || mayuscula(MIENTRAS.haz), cuando: cinco(MIENTRAS.haz)}],
      no: [{texto: MIENTRAS.cartelNunca || mayuscula(MIENTRAS.nunca), cuando: cinco(`nunca ${MIENTRAS.nunca}`)}],
    },
  });
}

const palabras = guion.split(/\s+/).filter(Boolean).length;
const frases = guion.match(/[^.?!]+[.?!]+/g) ?? [guion];
console.log(`PRIMERA: ${frases[0].trim()}`);
console.log(`ULTIMA: ${frases[frases.length - 1].trim()}`);
const LARGO = RETO ? 95 : MIENTRAS ? 65 : 85;
console.log(`PALABRAS: ${palabras}${palabras > LARGO ? ' (AVISO: largo)' : ''}${palabras < (MIENTRAS ? 30 : RETO ? 36 : 55) ? ' (AVISO: corto)' : ''}`);
const ultima = frases[frases.length - 1].trim();
if (!RETO && !MIENTRAS && !/\?$/.test(ultima) && ultima.split(/\s+/).length < 6) console.log('AVISO: la última frase es muy corta, revisa que el cierre no haya quedado a medias');
if (!RETO && !MIENTRAS && /pregúntale al espectador|preguntale al espectador/i.test(TEMA) && !/\?$/.test(ultima)) console.log('AVISO: el tema pedía terminar con una pregunta al espectador y el guion no termina en pregunta');

// Busquedas especiales del productor (DIBUJAR: y PROPIA:): si la IA no las puso, se ponen aqui.
// Primero van a las tomas donde la IA dejo la busqueda vacia; si no, a la toma mas cercana
// segun el orden en que estan escritas en el tema.
{
  const lista = (TEMA.match(/B[uú]squedas de clips:\s*([\s\S]*)$/i)?.[1] ?? '')
    .split(',')
    .map((b) => b.trim().replace(/[.;]+$/, ''))
    .filter(Boolean);
  const especiales = lista.map((b, k) => ({b, k})).filter((x) => /^(DIBUJAR|PROPIA):/i.test(x.b));
  const sinPrefijo = (b) => b.replace(/^(DIBUJAR|PROPIA):\s*/i, '').toLowerCase();
  // Parecido entre dos busquedas: cuantas palabras importantes comparten
  const pal = (b) => new Set(sinPrefijo(b).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3));
  const parecido = (a, b) => {
    const A = pal(a);
    const B = pal(b);
    if (!A.size || !B.size) return 0;
    let comunes = 0;
    for (const w of A) if (B.has(w)) comunes++;
    return comunes / Math.min(A.size, B.size);
  };
  // Si la IA copio la descripcion sin el prefijo (o casi igual), se le devuelve el prefijo
  for (const x of especiales) {
    if (plan.some((t) => t.buscar.toLowerCase() === x.b.toLowerCase())) continue;
    const t = plan
      .filter((t) => !t.plantilla && !/^(DIBUJAR|PROPIA):/i.test(t.buscar))
      .map((t) => ({t, p: parecido(t.buscar, x.b)}))
      .filter((o) => o.p >= 0.6)
      .sort((a, b) => b.p - a.p)[0]?.t;
    if (t) {
      t.buscar = x.b;
      t.relleno = false;
    }
  }
  const faltan = especiales.filter((x) => !plan.some((t) => t.buscar.toLowerCase() === x.b.toLowerCase()));
  const libres = () => plan.map((t, i) => ({t, i})).filter(({t}) => !t.plantilla && !/^(DIBUJAR|PROPIA):/i.test(t.buscar));
  for (const x of faltan) {
    let opciones = libres();
    if (!opciones.length) break;
    const vacias = opciones.filter(({t}) => t.relleno);
    if (vacias.length) opciones = vacias;
    const ideal = lista.length > 1 ? (x.k / (lista.length - 1)) * (plan.length - 1) : 0;
    opciones.sort((a, b) => Math.abs(a.i - ideal) - Math.abs(b.i - ideal));
    const elegida = opciones[0].t;
    console.log(`  la IA no usó "${x.b.slice(0, 60)}": lo pongo en ${elegida.clip}`);
    elegida.buscar = x.b;
    elegida.relleno = false;
  }
  for (const t of plan) delete t.relleno;
}

await fs.writeFile('public/guion.txt', guion, 'utf8');
await fs.writeFile('public/plan.json', JSON.stringify(plan, null, 2), 'utf8');
console.log(`Plan: ${plan.length} tomas`);
plan.forEach((t, i) => console.log(`  ${i + 1}. ${t.clip} <- "${t.buscar}"${t.desde ? ` desde "${t.desde}"` : ''}${t.plantilla ? ` [PLANTILLA ${t.plantilla.tipo}]` : ''}`));
console.log(`DIBUJOS EN EL PLAN: ${plan.filter((t) => !t.plantilla && /^DIBUJAR:/i.test(t.buscar)).length} de ${plan.filter((t) => !t.plantilla).length} tomas`);
console.log('Listo.');
