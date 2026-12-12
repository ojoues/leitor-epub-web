(function (global) {
'use strict';
const { MOBI, isMOBI } = global.EbookMobi;

// Conversion of other ebook formats (MOBI/AZW/AZW3, TXT, HTML, FB2, CBZ)
// into a synthetic EPUB in the browser, so the existing epub.js pipeline
// (themes, TOC, annotations, search, progress) works for every format.
// KFX and DRM-encrypted files are not supported (see notes in convertKfx).

function userError(message) {
  const err = new Error(message);
  err.isUserError = true;
  return err;
}

function escapeXml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function baseNameNoExt(name) {
  return String(name || 'livro').replace(/\\/g, '/').split('/').pop().replace(/\.[^.]+$/, '') || 'livro';
}

function extOf(name) {
  const m = /\.([^.]+)$/.exec(String(name || '').toLowerCase());
  return m ? m[1] : '';
}

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function unzlib(buf) {
  if (typeof DecompressionStream === 'undefined') throw new Error('DecompressionStream indisponível');
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function sniffMime(bytes, declaredType) {
  if (declaredType && declaredType !== 'application/octet-stream') return declaredType;
  const b = new Uint8Array(bytes.slice ? bytes.slice(0, 16) : bytes);
  const starts = (arr) => arr.every((v, i) => b[i] === v);
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (starts([0x47, 0x49, 0x46])) return 'image/gif';
  if (starts([0x52, 0x49, 0x46, 0x46])) return 'image/webp';
  const head = new TextDecoder('utf-8', { fatal: false }).decode(b).trimStart();
  if (head.startsWith('<svg') || head.startsWith('<?xml')) return 'image/svg+xml';
  if (starts([0x77, 0x4f, 0x46, 0x32])) return 'font/woff2';
  if (starts([0x77, 0x4f, 0x46, 0x46])) return 'font/woff';
  if (starts([0x00, 0x01, 0x00, 0x00]) || starts([0x4f, 0x54, 0x54, 0x4f])) return 'font/ttf';
  return 'application/octet-stream';
}

function extForMime(mime) {
  return {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
    'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/tiff': 'tiff',
    'text/css': 'css', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf',
    'font/otf': 'otf', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a',
    'application/xhtml+xml': 'xhtml', 'text/html': 'html',
  }[mime] || 'bin';
}

/* ---------------- EPUB builder ---------------- */

function navListHtml(items) {
  if (!items?.length) return '';
  return ('<ol>' + items.map((it) =>
    `<li><a href="${escapeXml(it.href || '#')}">${escapeXml(it.label || '')}</a>${it.subitems?.length ? navListHtml(it.subitems) : ''}</li>`
  ).join('') + '</ol>');
}

function ncxPoints(items, depth = 1, counter = { n: 0 }) {
  let html = '';
  for (const it of items || []) {
    counter.n += 1;
    const order = counter.n;
    html += `<navPoint id="nav-${order}" playOrder="${order}">`
      + `<navLabel><text>${escapeXml(it.label || '')}</text></navLabel>`
      + `<content src="${escapeXml(it.href || '#')}"/>`;
    if (it.subitems?.length) html += ncxPoints(it.subitems, depth + 1, counter);
    html += '</navPoint>';
  }
  return html;
}

async function buildEpub({ title, creators = [], language = 'pt-BR', identifier, description = '', subjects = [], publisher = '', date = '', chapters, resources = [], toc = [], cover = null, spineLinear = null }) {
  const JSZipCtor = window.JSZip;
  if (!JSZipCtor) throw userError('A biblioteca JSZip não foi carregada.');
  const zip = new JSZipCtor();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);

  const manifestItems = [];
  const addManifest = (id, href, mime, extra = '') =>
    manifestItems.push(`<item id="${id}" href="${escapeXml(href)}" media-type="${mime}"${extra ? ' ' + extra : ''}/>`);
  addManifest('nav', 'nav.xhtml', 'application/xhtml+xml', 'properties="nav"');
  addManifest('ncx', 'toc.ncx', 'application/x-dtbncx+xml');
  chapters.forEach((ch, i) => addManifest(`ch-${i}`, `chapter-${i}.xhtml`, 'application/xhtml+xml'));
  resources.forEach((r, i) => addManifest(`res-${i}`, r.path, r.mime || 'application/octet-stream'));
  if (cover) addManifest('cover-img', cover.path, cover.mime, 'properties="cover-image"');

  const creatorsArr = (Array.isArray(creators) ? creators : [creators]).filter(Boolean);
  const subjectsArr = (Array.isArray(subjects) ? subjects : [subjects]).filter(Boolean);
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const metadata = [
    `<dc:identifier id="bookid">${escapeXml(identifier)}</dc:identifier>`,
    `<dc:title>${escapeXml(title || 'Sem título')}</dc:title>`,
    ...creatorsArr.map((c) => `<dc:creator>${escapeXml(c)}</dc:creator>`),
    `<dc:language>${escapeXml(language || 'pt-BR')}</dc:language>`,
    publisher ? `<dc:publisher>${escapeXml(publisher)}</dc:publisher>` : '',
    description ? `<dc:description>${escapeXml(description)}</dc:description>` : '',
    ...subjectsArr.map((s) => `<dc:subject>${escapeXml(s)}</dc:subject>`),
    date ? `<dc:date>${escapeXml(date)}</dc:date>` : '',
    `<meta property="dcterms:modified">${modified}</meta>`,
    cover ? '<meta name="cover" content="cover-img"/>' : '',
  ].filter(Boolean).join('');

  const spine = chapters.map((_, i) => {
    const linear = spineLinear?.[i] === false ? ' linear="no"' : '';
    return `<itemref idref="ch-${i}"${linear}/>`;
  }).join('');

  const opf = `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${escapeXml(language || 'pt-BR')}">`
    + `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${metadata}</metadata>`
    + `<manifest>${manifestItems.join('')}</manifest>`
    + `<spine toc="ncx">${spine}</spine>`
    + (cover ? `<guide><reference type="cover" title="Capa" href="${escapeXml(cover.path)}"/></guide>` : '')
    + '</package>';
  zip.file('OEBPS/content.opf', opf);

  const navItems = toc?.length ? toc : [{ label: title || 'Início', href: 'chapter-0.xhtml' }];
  zip.file('OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Sumário</title></head><body><nav epub:type="toc"><h1>Sumário</h1>${navListHtml(navItems)}</nav></body></html>`);
  zip.file('OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${escapeXml(identifier)}"/><meta name="dtb:depth" content="3"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${escapeXml(title || '')}</text></docTitle><navMap>${ncxPoints(navItems)}</navMap></ncx>`);

  chapters.forEach((ch, i) => zip.file(`OEBPS/chapter-${i}.xhtml`, ch));
  for (const r of resources) zip.file(`OEBPS/${r.path}`, r.bytes);
  if (cover) zip.file(`OEBPS/${cover.path}`, cover.bytes);

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
  return await blob.arrayBuffer();
}

function xhtmlDoc(title, bodyInner, extraHead = '') {
  return `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${escapeXml(title || '')}</title><meta charset="utf-8"/>${extraHead}</head><body>${bodyInner}</body></html>`;
}

function serializeChapterDoc(doc, fallbackTitle) {
  try { doc.querySelectorAll('script').forEach((n) => n.remove()); } catch { /* ignore */ }
  let xml = new XMLSerializer().serializeToString(doc);
  if (!/xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/.test(xml)) {
    xml = xml.replace(/<html(?=[\s>])/, '<html xmlns="http://www.w3.org/1999/xhtml"');
  }
  if (!xml.startsWith('<?xml')) xml = `<?xml version="1.0" encoding="utf-8"?>\n` + xml;
  return xml;
}

/* ---------------- TXT ---------------- */

function convertTxt(arrayBuffer, file) {
  let text = new TextDecoder('utf-8').decode(arrayBuffer);
  if ((text.match(/\uFFFD/g) || []).length > 4) {
    try { text = new TextDecoder('windows-1252').decode(arrayBuffer); } catch { /* keep */ }
  }
  const title = baseNameNoExt(file?.name);
  const paras = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chapters = [];
  let current = [], size = 0;
  const flush = () => {
    if (!current.length) return;
    chapters.push(xhtmlDoc(title, current.map((p) => `<p>${escapeXml(p).replace(/\n/g, '<br/>')}</p>`).join('')));
    current = []; size = 0;
  };
  for (const p of paras) {
    current.push(p); size += p.length;
    if (size > 9000) flush();
  }
  flush();
  if (!chapters.length) chapters.push(xhtmlDoc(title, '<p></p>'));
  return { title, chapters, toc: chapters.map((_, i) => ({ label: `${title} — parte ${i + 1}`, href: `chapter-${i}.xhtml` })) };
}

/* ---------------- HTML ---------------- */

function convertHtml(arrayBuffer, file) {
  const text = new TextDecoder('utf-8').decode(arrayBuffer);
  const doc = new DOMParser().parseFromString(text, 'text/html');
  doc.querySelectorAll('script').forEach((n) => n.remove());
  // Single-file HTML: external relative resources cannot be resolved; drop broken refs.
  doc.querySelectorAll('img[src], link[href], video[src], audio[src], source[src]').forEach((el) => {
    const attr = el.hasAttribute('src') ? 'src' : 'href';
    const v = el.getAttribute(attr) || '';
    if (/^(data:|https?:|blob:)/i.test(v)) return;
    el.removeAttribute(attr);
  });
  const title = (doc.title || '').trim() || baseNameNoExt(file?.name);
  const toc = [];
  doc.querySelectorAll('h1, h2').forEach((h, i) => {
    if (!h.id) h.id = `sec-${i}`;
    toc.push({ label: (h.textContent || '').trim() || `Seção ${i + 1}`, href: `chapter-0.xhtml#${h.id}` });
  });
  return { title, chapters: [serializeChapterDoc(doc, title)], toc: toc.length ? toc : [{ label: title, href: 'chapter-0.xhtml' }] };
}

/* ---------------- FB2 ---------------- */

function fb2Text(el) {
  return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
}

function convertFb2(arrayBuffer, file) {
  const text = new TextDecoder('utf-8').decode(arrayBuffer);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw userError('Não foi possível ler o arquivo FB2 (XML inválido).');
  const root = doc.documentElement;
  const titleInfo = root.querySelector(':scope > description > title-info');
  const title = fb2Text(titleInfo?.querySelector(':scope > book-title')) || baseNameNoExt(file?.name);
  const authorEls = Array.from(titleInfo?.querySelectorAll(':scope > author') || []);
  const creators = authorEls.map((a) => ['first-name', 'middle-name', 'last-name']
    .map((t) => fb2Text(a.querySelector(`:scope > ${t}`))).filter(Boolean).join(' ')).filter(Boolean);
  const lang = fb2Text(titleInfo?.querySelector(':scope > lang')) || 'pt-BR';
  const annotation = root.querySelector(':scope > description > title-info > annotation');
  const description = annotation ? Array.from(annotation.querySelectorAll(':scope > p')).map((p) => fb2Text(p)).join('\n') : '';

  // Binary images (cover + illustrations)
  const resources = [];
  const idToPath = new Map();
  let imgN = 0;
  let cover = null;
  for (const bin of Array.from(root.querySelectorAll(':scope > binary'))) {
    const id = bin.getAttribute('id');
    const mime = bin.getAttribute('content-type') || 'image/jpeg';
    const b64 = (bin.textContent || '').replace(/\s+/g, '');
    try {
      const raw = atob(b64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const path = `images/fb2-${imgN}.${extForMime(mime)}`;
      imgN += 1;
      resources.push({ path, bytes, mime });
      if (id) idToPath.set(id, path);
    } catch { /* ignore broken binary */ }
  }
  const coverHref = root.querySelector(':scope > description > title-info > coverpage image')?.getAttribute('l:href')
    || root.querySelector(':scope > description > title-info > coverpage image')?.getAttribute('href') || '';
  if (coverHref.startsWith('#') && idToPath.has(coverHref.slice(1))) {
    const path = idToPath.get(coverHref.slice(1));
    const res = resources.find((r) => r.path === path);
    if (res) cover = { path, bytes: res.bytes, mime: res.mime };
  }

  const imgHtml = (el) => {
    const href = el.getAttribute('l:href') || el.getAttribute('href') || '';
    const path = href.startsWith('#') ? idToPath.get(href.slice(1)) : null;
    return path ? `<div><img src="${escapeXml(path)}" alt=""/></div>` : '';
  };

  const walk = (node, out) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const t = (child.textContent || '').trim();
        if (t) out.push(`<p>${escapeXml(t)}</p>`);
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === 'empty-line') out.push('<br/>');
      else if (tag === 'image') out.push(imgHtml(child));
      else if (tag === 'subtitle') out.push(`<h2>${escapeXml(fb2Text(child))}</h2>`);
      else if (tag === 'section') walk(child, out);
      else if (tag === 'epigraph' || tag === 'cite' || tag === 'poem' || tag === 'blockquote') {
        const inner = [];
        walk(child, inner);
        out.push(`<blockquote>${inner.join('')}</blockquote>`);
      } else if (tag === 'table') {
        const rows = Array.from(child.querySelectorAll('tr')).map((tr) =>
          '<tr>' + Array.from(tr.querySelectorAll(':scope > td, :scope > th')).map((c) => `<td>${escapeXml(fb2Text(c))}</td>`).join('') + '</tr>').join('');
        if (rows) out.push(`<table>${rows}</table>`);
      } else if (tag === 'stanza') {
        const inner = [];
        walk(child, inner);
        out.push(`<blockquote>${inner.join('')}</blockquote>`);
      } else if (tag === 'v') out.push(`<p>${escapeXml((child.textContent || '').trim())}</p>`);
      else if (tag === 'p') out.push(`<p>${escapeXml((child.textContent || '').trim())}</p>`);
      else walk(child, out);
    }
  };

  const bodies = Array.from(root.querySelectorAll(':scope > body'));
  const chapters = [];
  const toc = [];
  const pushChapter = (secTitle, bodyHtml) => {
    const idx = chapters.length;
    chapters.push(xhtmlDoc(secTitle || title, bodyHtml || '<p></p>'));
    toc.push({ label: secTitle || title, href: `chapter-${idx}.xhtml` });
  };
  for (const body of bodies) {
    const sections = Array.from(body.querySelectorAll(':scope > section'));
    if (!sections.length) {
      const imageEl = body.querySelector(':scope > image');
      const out = [];
      walk(body, out);
      if (imageEl) out.unshift(imgHtml(imageEl));
      pushChapter(title, out.join(''));
    } else {
      sections.forEach((sec, si) => {
        const secTitle = fb2Text(sec.querySelector(':scope > title > subtitle')) || fb2Text(sec.querySelector(':scope > title')) || `${title} — seção ${si + 1}`;
        const out = [`<h1>${escapeXml(secTitle)}</h1>`];
        walk(sec, out);
        pushChapter(secTitle, out.join(''));
      });
    }
  }
  if (!chapters.length) chapters.push(xhtmlDoc(title, '<p></p>'));
  return { title, creators, language: lang, description, chapters, resources, toc, cover };
}

/* ---------------- CBZ ---------------- */

async function convertCbz(arrayBuffer, file) {
  const zip = await window.JSZip.loadAsync(arrayBuffer);
  const imageExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp']);
  const entries = Object.entries(zip.files)
    .filter(([name, f]) => !f.dir && imageExts.has(extOf(name)))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  if (!entries.length) throw userError('Nenhuma imagem encontrada neste CBZ/ZIP.');
  const title = baseNameNoExt(file?.name);
  const resources = [];
  const chapters = [];
  const toc = [];
  let cover = null;
  for (let i = 0; i < entries.length; i++) {
    const [name, entry] = entries[i];
    const bytes = new Uint8Array(await entry.async('uint8array'));
    const mime = sniffMime(bytes, '');
    const path = `images/page-${String(i + 1).padStart(4, '0')}.${extForMime(mime)}`;
    resources.push({ path, bytes, mime });
    if (i === 0) cover = { path, bytes, mime };
    chapters.push(xhtmlDoc(title, `<div><img src="${escapeXml(path)}" alt="Página ${i + 1}"/></div>`));
    toc.push({ label: `Página ${i + 1}`, href: `chapter-${i}.xhtml` });
  }
  return { title, chapters, resources, toc, cover };
}

/* ---------------- MOBI / AZW / AZW3 (KF8) ---------------- */

async function convertMobi(arrayBuffer, file) {
  const blob = new Blob([arrayBuffer]);
  let book;
  try {
    book = await new MOBI({ unzlib }).open(blob);
  } catch (err) {
    console.warn('MOBI open failed:', err);
    throw userError('Não foi possível ler este MOBI/AZW. O arquivo pode estar corrompido ou protegido (DRM).');
  }
  try {
    const encryption = book.mobi?.headers?.palmdoc?.encryption;
    if (encryption) throw userError('Este MOBI/AZW está criptografado (DRM) e não pode ser aberto no navegador.');

    // Load every section's document (resources already turned into blob: URLs by foliate-js)
    const docs = [];
    const spineLinear = [];
    for (let i = 0; i < book.sections.length; i++) {
      const section = book.sections[i];
      spineLinear[i] = !!section.load;
      if (!section.load) { docs[i] = null; continue; }
      const url = await section.load();
      const text = await (await fetch(url)).text();
      docs[i] = new DOMParser().parseFromString(text, 'text/html');
    }

    // --- resources: blob: URLs (and MOBI6 recindex: stylesheet links) -> files ---
    const resources = [];
    const blobToPath = new Map();
    let resCounter = 0;
    const registerBlobUrl = async (url) => {
      if (blobToPath.has(url)) return blobToPath.get(url);
      const res = await fetch(url);
      const blobObj = await res.blob();
      const bytes = new Uint8Array(await blobObj.arrayBuffer());
      const mime = sniffMime(bytes, blobObj.type);
      resCounter += 1;
      const folder = mime.startsWith('font/') ? 'fonts'
        : (mime === 'text/css' ? 'css' : (mime.startsWith('video/') || mime.startsWith('audio/') ? 'media' : 'images'));
      const path = `${folder}/res-${String(resCounter).padStart(3, '0')}.${extForMime(mime)}`;
      resources.push({ path, bytes, mime });
      blobToPath.set(url, path);
      if (mime === 'text/css') {
        let cssText = new TextDecoder('utf-8').decode(bytes);
        const inner = [...new Set(cssText.match(/blob:[^\s"'()\\]+/g) || [])];
        for (const innerUrl of inner) {
          const innerPath = await registerBlobUrl(innerUrl);
          cssText = cssText.split(innerUrl).join(`../${innerPath}`);
        }
        const rec = resources.find((r) => r.path === path);
        if (rec) rec.bytes = new TextEncoder().encode(cssText);
      }
      return path;
    };

    const collectUrls = async () => {
      const urls = new Set();
      for (const doc of docs) {
        if (!doc) continue;
        doc.querySelectorAll('[src], [href], [poster]').forEach((el) => {
          for (const attr of ['src', 'href', 'poster']) {
            const v = el.getAttribute?.(attr);
            if (v && v.startsWith('blob:')) urls.add(v);
          }
        });
        // MOBI6 stylesheets keep recindex: hrefs (not replaced by foliate-js)
        for (const link of doc.querySelectorAll('link[href^="recindex:"]')) {
          const n = Number((link.getAttribute('href') || '').slice('recindex:'.length));
          if (Number.isFinite(n) && book.loadRecindex) {
            try { urls.add(await book.loadRecindex(n)); } catch { /* ignore */ }
          }
        }
      }
      return urls;
    };
    for (const url of await collectUrls()) {
      try { await registerBlobUrl(url); } catch { /* ignore missing resource */ }
    }
    // Rewrite resource attributes to packaged paths
    for (const doc of docs) {
      if (!doc) continue;
      doc.querySelectorAll('[src], [href], [poster]').forEach((el) => {
        for (const attr of ['src', 'href', 'poster']) {
          const v = el.getAttribute?.(attr);
          if (v && blobToPath.has(v)) el.setAttribute(attr, blobToPath.get(v));
          else if (v && /^recindex:/i.test(v)) el.removeAttribute(attr);
        }
      });
    }

    // --- internal links: filepos: (MOBI6) and kindle:pos: (KF8) -> chapter files ---
    const posToHref = new Map();
    const resolvePosHref = (href) => {
      if (posToHref.has(href)) return posToHref.get(href);
      let out = null;
      try {
        const split = book.splitTOCHref(href);
        const index = Array.isArray(split) ? split[0] : split;
        const frag = Array.isArray(split) ? split[1] : null;
        if (typeof index === 'number' && index >= 0 && docs[index]) {
          let fragId = null;
          if (typeof frag === 'string') {
            fragId = frag; // MOBI6: anchor id "filepos<N>" already inserted by foliate-js
          } else if (frag && typeof frag === 'object') {
            try {
              const el = book.getTOCFragment(docs[index], frag);
              if (el) {
                fragId = el.id || el.getAttribute('name') || el.getAttribute('aid');
                if (!fragId) {
                  fragId = `pos-${String(frag.fid).replace(/[^A-Za-z0-9_-]/g, '')}-${String(frag.off).replace(/[^A-Za-z0-9_-]/g, '')}`;
                  el.id = fragId;
                }
              }
            } catch { /* fall back to chapter start */ }
          }
          out = `chapter-${index}.xhtml${fragId ? `#${fragId}` : ''}`;
        }
      } catch { /* ignore */ }
      posToHref.set(href, out);
      return out;
    };
    const convertInternalHref = (href) => {
      if (!href) return href;
      if (href.startsWith('filepos:') || href.startsWith('kindle:pos:')) return resolvePosHref(href) || '#';
      if (href.startsWith('kindle:')) return '#';
      return href;
    };
    for (const doc of docs) {
      if (!doc) continue;
      doc.querySelectorAll('a[href]').forEach((a) => {
        const href = a.getAttribute('href') || '';
        const converted = convertInternalHref(href);
        if (converted) a.setAttribute('href', converted);
      });
    }
    const convertToc = (items) => (items || []).map((it) => ({
      label: it.label || '',
      href: convertInternalHref(it.href || '') || 'chapter-0.xhtml',
      subitems: it.subitems?.length ? convertToc(it.subitems) : undefined,
    }));

    const metadata = book.metadata || {};
    const title = metadata.title || baseNameNoExt(file?.name);
    const chapters = docs.map((doc, i) => (doc ? serializeChapterDoc(doc, title) : xhtmlDoc(title, '<p></p>')));
    if (!chapters.length) chapters.push(xhtmlDoc(title, '<p></p>'));

    let cover = null;
    try {
      const coverBlob = await book.getCover?.();
      if (coverBlob) {
        const bytes = new Uint8Array(await coverBlob.arrayBuffer());
        const mime = sniffMime(bytes, coverBlob.type);
        cover = { path: `images/cover.${extForMime(mime)}`, bytes, mime };
      }
    } catch { /* ignore */ }

    const tocBase = Array.isArray(book.toc) && book.toc.length ? convertToc(book.toc) : [{ label: title, href: 'chapter-0.xhtml' }];
    const identifier = `urn:leitor-epub:mobi:${metadata.identifier || '0'}:${simpleHash(`${file?.name || ''}|${arrayBuffer.byteLength}`)}`;
    const epubBuffer = await buildEpub({
      title,
      creators: metadata.author || [],
      language: metadata.language || 'pt-BR',
      identifier,
      description: metadata.description || '',
      subjects: metadata.subject || [],
      publisher: metadata.publisher || '',
      date: metadata.published || '',
      chapters,
      resources,
      toc: tocBase,
      cover,
      spineLinear,
    });
    return { arrayBuffer: epubBuffer, fileName: `${baseNameNoExt(file?.name)}.epub` };
  } finally {
    try { book.destroy?.(); } catch { /* ignore */ }
  }
}

/* ---------------- detection + entry point ---------------- */

function bufferStartsWithAscii(arrayBuffer, offset, str) {
  try {
    const bytes = new Uint8Array(arrayBuffer.slice(offset, offset + str.length));
    return String.fromCharCode(...bytes) === str;
  } catch {
    return false;
  }
}

function decodeSampleText(arrayBuffer, maxBytes = 8192) {
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer.slice(0, maxBytes)));
  } catch {
    return '';
  }
}

async function convertToEpubIfNeeded(arrayBuffer, file) {
  const name = file?.name || '';
  const ext = extOf(name);

  // KFX (Kindle Format X) uses Amazon's compressed/encrypted container; there
  // is no practical pure-browser reader for it. Be explicit instead of failing obscurely.
  if (ext === 'kfx') {
    throw userError('O formato KFX da Amazon não é suportado no navegador (formato comprimido/protegido). Converta para AZW3 ou EPUB no Calibre e abra o arquivo convertido.');
  }
  if (ext === 'pdf') {
    throw userError('PDF não é suportado nesta versão do leitor.');
  }
  if (ext === 'epub') return null;

  const isMobi = bufferStartsWithAscii(arrayBuffer, 60, 'BOOKMOBI');
  if (isMobi || ['mobi', 'azw', 'azw3', 'prc'].includes(ext)) {
    return convertMobi(arrayBuffer, file);
  }

  const head = new Uint8Array(arrayBuffer.slice(0, 4));
  const isZip = head[0] === 0x50 && head[1] === 0x4B;
  if (isZip) {
    let hasContainer = false;
    let imageCount = 0;
    try {
      const z = await window.JSZip.loadAsync(arrayBuffer);
      hasContainer = !!z.files['META-INF/container.xml'];
      imageCount = Object.keys(z.files).filter((n) => ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(extOf(n))).length;
    } catch { /* fall through */ }
    if (hasContainer) return null; // already an EPUB (maybe without .epub extension)
    if (ext === 'cbz' || imageCount > 0) {
      const converted = await convertCbz(arrayBuffer, file);
      return finishConversion(converted, file);
    }
    throw userError('Este ZIP não parece um EPUB nem um CBZ válido.');
  }

  const sample = decodeSampleText(arrayBuffer);
  const isFb2 = /<FictionBook[\s>]/.test(sample);
  const isHtml = /<!doctype\s+html|<html[\s>]/i.test(sample);
  if (ext === 'fb2' || isFb2) return finishConversion(convertFb2(arrayBuffer, file), file);
  if (['html', 'htm'].includes(ext) || isHtml) return finishConversion(convertHtml(arrayBuffer, file), file);
  const printableRatio = sample.length
    ? sample.replace(/[^\x20-\x7E\t\n\rÀ-ÿ]/g, '').length / sample.length
    : 0;
  if (ext === 'txt' || ext === 'md' || (!sample.includes('\0') && printableRatio > 0.9)) {
    return finishConversion(convertTxt(arrayBuffer, file), file);
  }

  throw userError('Formato não suportado. Abra um arquivo EPUB, MOBI, AZW, AZW3, TXT, HTML, FB2 ou CBZ.');
}

async function finishConversion(converted, file) {
  const epubBuffer = await buildEpub({
    title: converted.title,
    creators: converted.creators || [],
    language: converted.language || 'pt-BR',
    identifier: `urn:leitor-epub:${simpleHash(`${converted.title}|${file?.name || ''}|${file?.size || ''}`)}`,
    description: converted.description || '',
    subjects: converted.subjects || [],
    publisher: converted.publisher || '',
    date: converted.date || '',
    chapters: converted.chapters,
    resources: converted.resources || [],
    toc: converted.toc || [],
    cover: converted.cover || null,
  });
  return { arrayBuffer: epubBuffer, fileName: `${baseNameNoExt(file?.name)}.epub` };
}

global.EbookFormats = { convertToEpubIfNeeded, isMOBI };
})(window);
