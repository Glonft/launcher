// Wyciąga z kodu teksty, które może zobaczyć gracz. Używa tego test tłumaczeń (scripts/check.js).
// Wstawki (${…} w JS, {…} w Ruście) zamieniamy na „{}”.

/** Literały i szablony z kodu JS: [{ text, line }]. */
function jsTexts(src) {
  const out = [];
  let i = 0;
  const line = (at) => src.slice(0, at).split('\n').length;
  const esc = (s) => s.replace(/\\u([0-9a-f]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
  function template() {
    const start = i++;
    let s = '';
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') { s += src.slice(i, i + 2); i += 2; } else if (src.startsWith('${', i)) { i += 2; s += '{}'; code(true); i++; } else s += src[i++];
    }
    i++;
    out.push({ text: esc(s), line: line(start) });
  }
  function code(nested) {
    let depth = 0;
    let prev = ''; // ostatni znaczący fragment kodu: po nim poznajemy, czy „/” zaczyna wyrażenie regularne
    while (i < src.length) {
      const c = src[i];
      if (nested && c === '}' && !depth) return;
      if (c === '{') depth++;
      if (c === '}') depth--;
      if (/\s/.test(c)) { i++; continue; }
      if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (src.startsWith('/*', i)) { i = src.indexOf('*/', i) + 2; continue; }
      if (c === '`') { template(); prev = '`'; continue; }
      if (c === "'" || c === '"') {
        const start = i++;
        while (src[i] !== c) i += src[i] === '\\' ? 2 : 1;
        out.push({ text: esc(src.slice(start + 1, i++)), line: line(start) });
        prev = c;
        continue;
      }
      if (c === '/' && (!prev || /[(,=:[!&|?{};+>~]$/.test(prev) || /^(return|typeof|case)$/.test(prev))) {
        for (let set = false, first = true; first || set || src[i] !== '/'; first = false) {
          if (!first && src[i] === '[') set = true;
          if (!first && src[i] === ']') set = false;
          i += src[i] === '\\' ? 2 : 1;
        }
        i++;
        prev = '/';
        continue;
      }
      const word = /^[\w$]+/.exec(src.slice(i, i + 80));
      prev = word ? word[0] : c;
      i += prev.length;
    }
  }
  code(false);
  return out;
}

/** Literały z kodu Rust, bez testów na końcu pliku: [{ text, line, log }]; log = tekst trafia tylko do logu. */
function rustTexts(src) {
  const cut = src.search(/^#\[cfg\(test\)\]/m);
  const s = cut < 0 ? src : src.slice(0, cut);
  const out = [];
  const re = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|b?r(#*)"[\s\S]*?"\1|'(?:\\.[^']*|[^'\\])'|"((?:\\[\s\S]|[^"\\])*)"/g;
  for (let m; (m = re.exec(s));) {
    if (m[2] === undefined) continue;
    const text = m[2].replace(/\\\n\s*/g, '').replace(/\\n/g, '\n').replace(/\\(.)/g, '$1').replace(/\{\{/g, '\u0001').replace(/\}\}/g, '\u0002').replace(/\{[^{}]*\}/g, '{}').replace(/\u0001/g, '{').replace(/\u0002/g, '}');
    out.push({ text, line: s.slice(0, m.index).split('\n').length });
  }
  return out;
}

/** Teksty i podpowiedzi z HTML. */
function htmlTexts(html) {
  const h = html.replace(/<(script|style|svg|title)[\s\S]*?<\/\1>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  return [...h.matchAll(/>([^<>]+)</g), ...h.matchAll(/(?:placeholder|title|aria-label|data-tip)="([^"]+)"/g)].map((m) => m[1].trim()).filter(Boolean);
}

module.exports = { jsTexts, rustTexts, htmlTexts };
