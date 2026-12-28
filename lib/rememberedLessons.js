// The lesson links requested in this browser (0090). A student has no account
// and gives no email, so this is how they get back to a lesson they booked.
// Storage can be unavailable (private mode); everything degrades to nothing.
const KEY = "mt:lessons";

export function rememberedLessons() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list.filter((l) => /^[0-9a-f]{32}$/.test(l?.token) && typeof l.label === "string") : [];
  } catch {
    return [];
  }
}

function save(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 20)));
  } catch {
    /* ignore */
  }
}

export function rememberLessons(lessons) {
  save([...lessons, ...rememberedLessons().filter((l) => !lessons.some((n) => n.token === l.token))]);
}

export function forgetLesson(token) {
  save(rememberedLessons().filter((l) => l.token !== token));
}
