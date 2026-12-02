// Каталог классики: книга дня, авторы, поиск. Только расчёты над данными из catalog.json, без кнопок.

import { norm } from "./wish.js";   // строка для сравнения: без регистра, ё = е, без знаков

// номер дня от 1.1.1970 по местному времени — книга дня меняется в полночь
const dayNo = date => Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000);

// книга дня: по кругу по каталогу; книги с описанием — в приоритете (о них есть что сказать)
export function bookOfDay(books, date = new Date()) {
  const pool = books.filter(b => b.description);
  const list = pool.length >= 7 ? pool : books;
  return list.length ? list[dayNo(date) % list.length] : null;
}

// фамилия для кружка: «Николай Гоголь» → «Гоголь»
export const surname = name => (name || "").split(/\s+/).filter(Boolean).pop() || "";

// авторы по числу книг в каталоге: [{ name, short, letter, books }]
export function authorsOf(books) {
  const map = new Map();
  for (const b of books) {
    if (!b.author) continue;
    if (!map.has(b.author)) map.set(b.author, []);
    map.get(b.author).push(b);
  }
  return [...map].map(([name, list]) => ({
    name, short: surname(name), letter: surname(name).charAt(0).toUpperCase(),
    books: list.sort((a, b) => (a.year || 0) - (b.year || 0)),
  })).sort((a, b) => b.books.length - a.books.length || a.short.localeCompare(b.short, "ru"));
}

// поиск: все слова запроса должны найтись в названии, авторе или жанре
export function matchBooks(list, q, fields) {
  const words = norm(q).split(" ").filter(Boolean);
  if (!words.length) return [];
  return list.filter(item => {
    const hay = norm(fields(item).join(" "));
    return words.every(w => hay.includes(w));
  });
}

export const searchCatalog = (books, q) => matchBooks(books, q, b => [b.title, b.author, b.genre]);

// книги подборки по её списку id
export function collectionBooks(catalog, c) {
  const byId = new Map(catalog.books.map(b => [b.id, b]));
  return c.ids.map(id => byId.get(id)).filter(Boolean);
}

// «Час чтения» и т. п. — по числу букв (≈ 1000 знаков в минуту)
export function readTime(size) {
  if (!size) return "";
  const min = Math.round(size / 1000);
  if (min < 50) return `≈ ${Math.max(5, Math.round(min / 5) * 5)} мин чтения`;
  const h = Math.round(min / 60);
  return `≈ ${h} ч чтения`;
}

// сортировка списка книг для окна «Все»: "order" — как пришло (порядок цикла, подборки),
// "popular" — по числу оценок FantLab, "new" — сначала новые по году, "title" — по алфавиту
export function sortBooks(items, by) {
  const list = items.map((it, i) => ({ it, i }));
  const cmp = {
    popular: (a, b) => (b.it.votes || 0) - (a.it.votes || 0),
    new: (a, b) => (b.it.year || 0) - (a.it.year || 0),
    title: (a, b) => norm(a.it.title).localeCompare(norm(b.it.title), "ru"),
  }[by];
  return list.sort((a, b) => (cmp ? cmp(a, b) : 0) || a.i - b.i).map(x => x.it);
}

// какие сортировки имеют смысл для этого списка (нет оценок — нет «Популярных», нет годов — нет «Новых»)
export function sortOptions(items, { ordered = false } = {}) {
  const opts = [];
  if (ordered) opts.push({ id: "order", name: "По порядку" });
  if (items.some(x => x.votes)) opts.push({ id: "popular", name: "Популярные" });
  if (!ordered && !opts.length) opts.push({ id: "order", name: "Как в подборке" });
  if (items.filter(x => x.year).length > 1) opts.push({ id: "new", name: "Новые" });
  opts.push({ id: "title", name: "По названию" });
  return opts;
}
