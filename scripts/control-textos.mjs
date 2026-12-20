import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const salida = join(aqui, "..", "out");
const { tecnologias, ofimatica } = JSON.parse(readFileSync(join(aqui, "terminos.json"), "utf8"));

const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patron = (lista) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${[...lista].sort((a, b) => b.length - a.length).map(escapar).join("|")})(?![\\p{L}\\p{N}_])`,
    "giu"
  );

const entidades = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const decodificar = (t) =>
  t
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, n) => entidades[n]);

function textos(html) {
  const estructurados = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const limpio = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, "");
  const buscadores = [];
  const atributos = [];
  for (const [etiqueta] of limpio.matchAll(/<[a-z][^>]*>/gi)) {
    const destino = /^<meta[^>]*name="(?:description|keywords)"/i.test(etiqueta) ? buscadores : atributos;
    for (const m of etiqueta.matchAll(/\s(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi)) destino.push(m[1]);
  }
  const cuerpo = limpio.replace(/<\/?(?:b|strong|em|i|a|span|tspan)\b[^>]*>/gi, "").replace(/<[^>]+>/g, "\n");
  return {
    visible: decodificar([cuerpo, ...atributos, ...estructurados].join("\n")),
    buscadores: decodificar(buscadores.join("\n")),
  };
}

export function revisarHtml(html) {
  const hallazgos = [];
  const { visible, buscadores } = textos(html);
  for (const [texto, lista] of [
    [visible, [...tecnologias, ...ofimatica]],
    [buscadores, tecnologias],
  ]) {
    for (const m of texto.matchAll(patron(lista))) {
      const contexto = texto.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, " ").trim();
      hallazgos.push({ termino: m[0], contexto });
    }
  }
  return hallazgos;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const archivos = readdirSync(salida, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(html|svg)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name));

  const hallazgos = archivos.flatMap((archivo) =>
    revisarHtml(readFileSync(archivo, "utf8")).map(
      (h) => `${relative(salida, archivo)}: "${h.termino}" en "${h.contexto}"`
    )
  );

  if (hallazgos.length) {
    console.error(`Control de textos: ${hallazgos.length} términos no permitidos\n${hallazgos.join("\n")}`);
    process.exit(1);
  }
  console.log(`Control de textos: ${archivos.length} archivos, 0 términos no permitidos`);
}
