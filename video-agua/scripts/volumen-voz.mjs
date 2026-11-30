// Mide que tan fuerte suena la voz en cada cuadro del video (30 por segundo)
// y lo guarda en public/volumen.json. Con eso el perrito abre y cierra la boca
// al ritmo de la voz. Si falla, el video sale igual, solo que sin el perrito hablando.
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

const FPS = 30;
const RATE = 16000;
const ENTRADA = process.argv[2] || 'public/voz.mp3';
const SALIDA = process.argv[3] || 'public/volumen.json';

const pcm = execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-i', ENTRADA, '-f', 's16le', '-ac', '1', '-ar', String(RATE), 'pipe:1'], {maxBuffer: 1 << 30});
const muestras = Math.floor(pcm.length / 2);
const porCuadro = RATE / FPS;
const cuadros = Math.ceil(muestras / porCuadro);

// Fuerza (RMS) de cada cuadro
const fuerza = new Array(cuadros).fill(0);
for (let c = 0; c < cuadros; c++) {
  const desde = Math.floor(c * porCuadro);
  const hasta = Math.min(muestras, Math.floor((c + 1) * porCuadro));
  let suma = 0;
  for (let i = desde; i < hasta; i++) {
    const v = pcm.readInt16LE(i * 2) / 32768;
    suma += v * v;
  }
  fuerza[c] = hasta > desde ? Math.sqrt(suma / (hasta - desde)) : 0;
}

// Se normaliza con el 95% mas alto, para que la voz normal llegue cerca de 1
const ordenadas = fuerza.filter((v) => v > 0.002).sort((a, b) => a - b);
const tope = ordenadas.length ? ordenadas[Math.floor(ordenadas.length * 0.95)] : 1;
const volumen = fuerza.map((v) => Math.round(Math.min(1, v / (tope || 1)) * 1000) / 1000);

await fs.writeFile(SALIDA, JSON.stringify(volumen));
const hablando = volumen.filter((v) => v > 0.15).length;
console.log(`Volumen de la voz: ${cuadros} cuadros (${(cuadros / FPS).toFixed(1)} s), con voz en ${Math.round((hablando / Math.max(1, cuadros)) * 100)}% del tiempo`);
