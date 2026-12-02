// FantLab (api.fantlab.ru): живой поиск произведений и подробности одного произведения.
// Ключ не нужен, браузер может спрашивать напрямую. Только витрина: описание, жанры, обложка — файлов нет.

const API = "https://api.fantlab.ru";
export const SITE = "https://fantlab.ru";

// убрать разметку FantLab ([autor=12]Имя[/autor], [b], [url=…]) и HTML, оставить чистый текст с абзацами
export function cleanText(s) {
  return (s || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\[\/?[a-z]+(?:=[^\]]*)?\]/gi, "")
    .replace(/&quot;/g, "\"").replace(/&laquo;/g, "«").replace(/&raquo;/g, "»")
    .replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function api(path, signal) {
  const r = await fetch(API + path, { signal });
  if (!r.ok) throw new Error("FantLab ответил " + r.status);
  return r.json();
}

// что считаем книгой (статьи, журналы, сценарии, отрывки, рецензии — не показываем)
const BOOK_TYPES = new Set(["novel", "story", "shortstory", "microstory", "collection", "anthology",
  "cycle", "poem", "short", "documental", "novelette", "comix", "piece", "epic"]);

// одно произведение FantLab → книга в формате home.json (общий вид для поиска, похожих, циклов, авторов)
function flWork({ workId, title, authors = [], year = null, type = "", cover = null, description = "", votes = 0 }) {
  return {
    id: "fl-w" + workId, workId, editionId: null,
    title: cleanText(title), authors: authors.filter(Boolean),
    year: +year || null, type: type ? type[0].toUpperCase() + type.slice(1) : "",
    publisher: "", series: "", date: "", description: cleanText(description), genres: [],
    cover: cover ? (/^https?:/.test(cover) ? cover : SITE + cover) : null,
    url: `${SITE}/work${workId}`, votes: +votes || 0,
  };
}

// поиск: до limit произведений-книг, в формате книг home.json
export async function searchWorks(q, { signal, limit = 12 } = {}) {
  const d = await api("/search-works?q=" + encodeURIComponent(q) + "&page=1", signal);
  return (d.matches || d || [])
    .filter(m => m && m.work_id && (m.rusname || m.name) && BOOK_TYPES.has(m.name_eng))
    .slice(0, limit)
    .map(m => {
      const authors = [1, 2, 3, 4, 5].map(i => m["autor" + i + "_rusname"]).filter(Boolean);
      const pic = m.pic_edition_id || m.pic_edition_id_auto;
      return flWork({
        workId: m.work_id, title: m.rusname || m.name,
        authors: authors.length ? authors : [m.all_autor_rusname],
        year: m.year, type: m.name_show_im || "", cover: pic ? `/images/editions/big/${pic}` : null,
        votes: m.markcount,
      });
    });
}

// жанры голосованием: верхние жанры и поджанры, за которые проголосовала хотя бы половина
function genreLabels(cls) {
  const group = (cls?.genre_group || []).find(g => g.genre_group_id === 1) || cls?.genre_group?.[0];
  const out = [];
  const walk = list => (list || []).forEach(g => {
    if ((g.percent ?? 1) >= 0.5 && g.label) out.push(g.label);
    walk(g.genre);
  });
  walk(group?.genre);
  return [...new Set(out)].slice(0, 5);
}

// подробности произведения: описание, жанры, обложка, год, вид, авторы (с номерами FantLab), цикл
export async function workDetails(workId, { signal } = {}) {
  const w = await api(`/work/${workId}/extended`, signal);
  const saga = (w.work_root_saga || [])[0];
  return {
    description: cleanText(w.work_description),
    genreLabels: genreLabels(w.classificatory),
    cover: w.image ? SITE + w.image : null,
    year: w.work_year || null,
    type: w.work_type || "",
    authors: (w.authors || []).filter(a => a.id && a.name && a.type === "autor").map(a => ({ id: a.id, name: a.name })),
    cycle: saga?.work_id ? { id: saga.work_id, name: cleanText(saga.work_name), kind: saga.work_type_in || saga.work_type || "цикл" } : null,
  };
}

// похожие произведения (их подбирает FantLab) — сразу с описанием и обложкой
export async function similarWorks(workId, { signal, limit = 15 } = {}) {
  const list = await api(`/work/${workId}/similars`, signal);
  return (Array.isArray(list) ? list : [])
    .filter(x => x && x.id && x.name && x.published !== 0)
    .slice(0, limit)
    .map(x => flWork({
      workId: x.id, title: x.name, authors: (x.creators?.authors || []).map(a => a.name),
      year: x.year, type: x.name_type, cover: x.image, description: x.description,
    }));
}

// книги цикла по порядку FantLab. Вложенные циклы раскрываем, а части книги (рассказы сборника,
// отрывки романа) пропускаем. order — место в цикле, kind — вид («роман»), чтобы считать «роман 2 из 7».
export async function cycleWorks(cycleId, { signal } = {}) {
  const c = await api(`/work/${cycleId}/extended`, signal);
  const out = [];
  let skipDeeper = Infinity;          // всё глубже этой ступени — части уже взятой книги
  for (const k of c.children || []) {
    if (k.deep > skipDeeper) continue;
    skipDeeper = Infinity;
    if (k.work_type_name === "cycle") continue;      // вложенный цикл: идём внутрь
    skipDeeper = k.deep;
    if (!k.work_name || k.work_published === 0 || !BOOK_TYPES.has(k.work_type_name)) continue;
    out.push({
      ...flWork({
        workId: k.work_id, title: k.work_name, authors: (k.authors || []).map(a => a.name),
        year: k.work_year, type: k.work_type, votes: k.val_voters,
      }),
      order: out.length + 1, kind: k.work_type_name,
    });
  }
  return { name: cleanText(c.work_name), books: out };
}

// книги автора (без статей, интервью, планов и неопубликованного), самые читаемые первыми
export async function authorWorks(autorId, { signal } = {}) {
  const a = await api(`/autor/${autorId}?biblio_blocks=true`, signal);
  const seen = new Set(), out = [];
  for (const block of Object.values(a.works_blocks || {})) {
    if (block.name === "autorplans" || block.name === "notpublish") continue;
    for (const k of block.list || []) {
      if (!k.work_name || seen.has(k.work_id) || k.work_published === 0 || k.work_type_name === "cycle"
        || !BOOK_TYPES.has(k.work_type_name)) continue;
      seen.add(k.work_id);
      out.push(flWork({
        workId: k.work_id, title: k.work_name, authors: (k.authors || []).map(x => x.name),
        year: k.work_year, type: k.work_type, votes: k.val_voters,
      }));
    }
  }
  return { name: cleanText(a.name), books: out.sort((x, y) => y.votes - x.votes) };
}
