// Phrase bank of the townspeople (Russian with some Belarusian) and a no-repeat picker.
// Entries are tagged: speaker kind (man/woman/granny/kid/police), time of day (morning/day/evening/night),
// weather (rain/snow/dry), season (summer/winter), addressee (him/her: the player's gender) and an emotion
// (see EMOTIONS in voice.js). phrase(cat, ped) draws from a per-category shuffle bag, skipping entries whose tags
// do not fit the speaker and the moment and anything said recently by anyone (history shared by all categories).
import { G } from './game.js';
import { EMOTIONS } from './voice.js';

// the original lines, verbatim (missions.js re-exports them as PED_LINES); all of them are in BANK below
export const LINES = {
  ambient: [
    'Вишня в этом году — огонь!', 'На фестиваль вишни пойдёшь?', 'На Кагальном сегодня клюёт.', 'Опять минский автобус опаздывает…',
    'Добры дзень!', 'Па чым сёння бульба на рынку?', 'Павел Сухой — наш зямляк, між іншым!', 'Пойду на Великое, искупаюсь.',
    'Слыхал? Барона Мюнхгаузена опять на ядре видели!', 'Где тут остановка на вокзал?', 'Зімой на Кагальным каток будзе.', 'Сгущёнку купил — самая вкусная в стране!',
    'Ну і спёка сёння…', 'В соборе вечером служба.', 'Внучку в музей сводила — понравилось.', 'Кто так паркуется?!', 'Дзякуй, усё добра.',
    'Ох и дороги у нас…', 'Глубокое — маленький Минск!', 'Вечером на набережную?', 'Бульба — гэта жыццё.', 'Кот опять на крышу залез…',
  ],
  hit: ['Ай!', 'Куды прэш?!', 'Вочы дзе?!', 'Міліцыя!!!', 'Ты што, з глузду з\u2019ехаў?', 'Ой, ратуйце!', 'Да ты что творишь?!'],
  punched: ['За што?!', 'Ах ты ж!', 'Ну, трымайся!', 'Ой-ой-ой!', 'Хулиган!', 'Сейчас милицию позову!'],
  fight: ['Ну ўсё, ты папаўся!', 'Иди сюда!', 'Сейчас получишь!'],
  dodge: ['Асцярожна!', 'Тармазі!', 'Ой!', 'Ну ты даёшь!', 'Глядзі куды едзеш!'],
  jacked: ['Мая машына!!!', 'Злодзей! Дапамажыце!', 'Ну ўсё, званю ў міліцыю!', 'Верни машину, ирод!'],
  honk: ['Ну чего сигналишь?', 'Иду я, иду!', 'Не бібікай!', 'Тише ты!'],
  shot: ['Ай! Страляюць!', 'Ратуйце!', 'Ой, мамачкі!', 'Міліцыя!!!', 'Ложысь!'],
};

const TAG_KEY = {};
for (const t of ['man', 'woman', 'granny', 'kid', 'police']) TAG_KEY[t] = 'k';
for (const t of ['morning', 'day', 'evening', 'night']) TAG_KEY[t] = 't';
for (const t of ['rain', 'snow', 'dry']) TAG_KEY[t] = 'w';
for (const t of ['summer', 'winter']) TAG_KEY[t] = 's';
for (const t of ['him', 'her']) TAG_KEY[t] = 'a';
// entries sharing the same tags
function L(tags, ...texts) {
  const e = { k: null, t: null, w: null, s: null, a: null, emo: null };
  for (const tag of tags.split(/\s+/).filter(Boolean)) {
    const key = TAG_KEY[tag];
    if (key) (e[key] || (e[key] = new Set())).add(tag);
    else if (EMOTIONS[tag]) e.emo = tag;
    else throw new Error('pedtalk: unknown tag "' + tag + '"');
  }
  return texts.map((text) => ({ text, ...e }));
}

export const BANK = {
  greet: [
    ...L('', 'Здравствуйте!', 'Прывітанне!', 'Вітаю!', 'Как дела? Всё хорошо?', 'Привет! Давно не виделись.'),
    ...L('morning', 'Доброе утро!', 'Добрай раніцы!', 'С утра пораньше — и уже на ногах?'),
    ...L('day', 'Добрый день!', 'Добры дзень!'),
    ...L('evening', 'Добрый вечер!', 'Добры вечар!', 'Вечер добрый, сосед.'),
    ...L('night calm', 'Доброй ночи… Чего не спится?', 'Ночь на дворе, а ты всё гуляешь?'),
    ...L('rain calm', 'Привет! Зонтик не забыл?', 'Мокро сегодня, да?'),
    ...L('snow calm', 'Привет! Скользко сегодня, осторожней.'),
    ...L('winter dry', 'С морозцем вас!'),
    ...L('man', 'Здарова!'),
    ...L('man joke', 'Наше вам с кисточкой!'),
    ...L('woman', 'Ой, приветик!', 'Здравствуйте! Хорошего дня!'),
    ...L('granny calm', 'Как жизнь молодая?'),
    ...L('granny him', 'Здравствуй, сынок.', 'Добрый день, молодой человек.', 'Ой, а я тебя помню — ты ж у Нюры внук?'),
    ...L('granny her', 'Здравствуй, дочка.', 'Добрый день, девушка.', 'Ой, а я тебя помню — ты ж у Нюры внучка?'),
    ...L('kid', 'Здрасьте!', 'Привет! А у тебя машина есть?'),
  ],
  ambient: [
    // the original chatter, now with fitting tags
    ...L('summer', 'Вишня в этом году — огонь!', 'На фестиваль вишни пойдёшь?', 'Зімой на Кагальным каток будзе.'),
    ...L('', 'На Кагальном сегодня клюёт.', 'Добры дзень!', 'Па чым сёння бульба на рынку?', 'Павел Сухой — наш зямляк, між іншым!',
      'Где тут остановка на вокзал?', 'Дзякуй, усё добра.', 'Кот опять на крышу залез…'),
    ...L('grumble', 'Опять минский автобус опаздывает…', 'Кто так паркуется?!', 'Ох и дороги у нас…'),
    ...L('summer dry', 'Пойду на Великое, искупаюсь.'),
    ...L('summer dry day grumble', 'Ну і спёка сёння…'),
    ...L('joke', 'Слыхал? Барона Мюнхгаузена опять на ядре видели!', 'Глубокое — маленький Минск!', 'Бульба — гэта жыццё.'),
    ...L('man happy', 'Сгущёнку купил — самая вкусная в стране!'),
    ...L('morning day', 'В соборе вечером служба.', 'Вечером на набережную?'),
    ...L('granny', 'Внучку в музей сводила — понравилось.'),
    // everyday talk
    ...L('', 'В магазин хлеб свежий завезли, ещё тёплый.', 'На молочном комбинате, говорят, новую линию запустили.',
      'Говорят, к нам туристы из Литвы зачастили.', 'Утки на Кагальном совсем ручные стали.', 'В «Евроопте» скидки на сосиски, бегу.',
      'По радио сказали, выходные будут хорошие.', 'Ці не ведаеце, калі аўтобус на Докшыцы?', 'Дачу у озера продают, недорого, говорят.',
      'В парке новые лавочки поставили.', 'Надо бы в библиотеку книжку вернуть.', 'Патроху жывём, не скардзімся.'),
    ...L('day evening', 'Сёння ў Доме культуры канцэрт.'),
    ...L('happy', 'В Глубоком всё рядом: пять минут — и ты на озере.'),
    // complaints
    ...L('grumble', 'Цены опять подняли, ну что ты будешь делать.', 'Опять свет на нашей улице отключали.', 'Речку Берёзовку бы почистить…'),
    ...L('morning day grumble', 'Сосед опять с утра дрель включил.'),
    ...L('granny grumble', 'Ох, ноги мои, ноги…'),
    ...L('granny sad', 'Молодёжь вся в Минск разъезжается…'),
    ...L('man grumble', 'Начальник опять премию зажал.'),
    ...L('man', 'Сосед новую машину взял. В кредит, конечно.', 'Хлопцы, хто заўтра на рыбалку?'),
    ...L('woman granny happy', 'Сын из Минска звонил, на выходные приедет.'),
    ...L('granny happy', 'Пенсию принесли — жить можно.'),
    ...L('woman granny morning day', 'Надо бы на рынок за творогом сходить.'),
    ...L('granny', 'Кто-нибудь видел моего кота? Рыжий такой.'),
    // jokes
    ...L('joke', 'Мой дед говорил: бульба без сала — что лето без солнца.', 'Знаешь, почему у нас нет пробок? Все на велосипедах!'),
    ...L('man joke', 'Шчыра кажучы, я б зараз паспаў.', 'Жена сказала — без хлеба не возвращайся.',
      'Жена говорит: или я, или рыбалка. Буду по ней скучать.', 'Купил лотерейный билет. Выиграл — ещё один билет.'),
    ...L('woman joke', 'Мой опять с рыбалки пустой придёт, зато довольный.'),
    ...L('granny joke', 'В аптеке очередь — как за колбасой в восьмидесятые.', 'Внук компьютер просит. А я ему — иди картошку копай!',
      'Врач сказал больше ходить. Хожу — в магазин и обратно.'),
    // time of day
    ...L('morning', 'Кофе бы сейчас… Аж глаза слипаются.', 'Рано встал — полдела сделал.'),
    ...L('summer dry morning', 'Утро, а уже жарко.'),
    ...L('evening dry', 'Вечер какой тихий.'),
    ...L('summer evening dry happy', 'Закат над Великим — как на открытке.'),
    ...L('summer evening grumble', 'Комары сегодня злые — к дождю.'),
    ...L('night dry', 'Ох и звёзды сегодня…'),
    ...L('night grumble', 'Ночь, а машины всё гоняют.'),
    ...L('night man', 'Засиделся я… Домой пора, жена заругает.'),
    ...L('night woman', 'Страшновато ночью одной ходить.'),
    // weather and season
    ...L('summer dry happy', 'Ой, як жа добра ў нас улетку!'),
    ...L('summer dry day', 'Мороженое бы сейчас…'),
    ...L('summer grumble', 'Колорадский жук опять всю бульбу ест!', 'Огород сам себя не прополет…'),
    ...L('summer sad', 'Кароткае лета ў нас, ой кароткае.'),
    ...L('summer rain grumble', 'Трэба бульбу акучваць, а тут дождж.'),
    ...L('summer rain happy', 'Грибов после дождя будет — море!'),
    ...L('rain woman granny grumble', 'Опять дождь… А я бельё повесила!'),
    ...L('rain man', 'Зонтик дома оставил — вот растяпа.'),
    ...L('rain', 'Ну и льёт! Как из ведра.'),
    ...L('rain joke', 'Лужы такія — хоць на лодцы плыві.', 'Прогноз обещал солнце. Видимо, не нам.'),
    ...L('snow surprised', 'Снегу-то навалило!'),
    ...L('winter granny grumble', 'Скользко, ой скользко…'),
    ...L('winter dry day happy', 'Мароз, а сонца — прыгажосць!'),
    ...L('winter', 'На Кагальном лёд уже крепкий, рыбаки сидят.'),
    ...L('winter grumble', 'Дворники опять дорожки не почистили.'),
    ...L('winter sad', 'Скорей бы весна…'),
    ...L('winter happy', 'Новый год скоро — ёлку надо ставить.'),
    ...L('winter man', 'Холодрыга! Нос отморозил.'),
    ...L('kid winter happy', 'Пошли на горку, пока снег не растаял!'),
    ...L('kid summer happy', 'А мне мама мороженое обещала!'),
    ...L('kid', 'Мяч никто не видел? Мы в футбол играли.'),
  ],
  // run over / knocked down
  hit: [
    ...L('', 'Ай!', 'Ой, ратуйце!', 'Ай, нога!', 'Ох, бок…', 'Ай-яй-яй!'),
    ...L('angry', 'Куды прэш?!', 'Вочы дзе?!', 'Да ты что творишь?!', 'Водитель, ты куда смотришь?!'),
    ...L('shout', 'Міліцыя!!!'),
    ...L('him angry', 'Ты што, з глузду з\u2019ехаў?'),
    ...L('her angry', 'Ты што, з глузду з\u2019ехала?'),
    ...L('granny', 'Ох, мои косточки…', 'Ратуйце, забілі!'),
    ...L('woman granny angry', 'Номер запомнила, так и знай!'),
    ...L('man angry', 'Да чтоб тебя!'),
  ],
  // somebody got hurt nearby: people run away
  panic: [
    ...L('', 'Ой, ратуйце!', 'Ой, что творится!', 'Бяжым адсюль!', 'Хавайцеся!', 'Помогите!', 'Мамочки!', 'Бегите!', 'Людзі, ратуйце!'),
    ...L('shout', 'Міліцыя!!!', 'Вызывайте скорую!', 'Тут бандит какой-то!'),
    ...L('angry', 'Да что ж это делается?!'),
  ],
  punched: [
    ...L('', 'За што?!', 'Ах ты ж!', 'Ну, трымайся!', 'Хулиган!', 'Сейчас милицию позову!', 'Ты что, больной?!', 'Руки убери!'),
    ...L('scared', 'Ой-ой-ой!'),
    ...L('man', 'Я тебе сейчас как дам!'),
    ...L('woman granny', 'Хам!'),
    ...L('granny scared', 'Ой, людзі добрыя, б\u2019юць!'),
  ],
  fight: [
    ...L('', 'Ну ўсё, ты папаўся!', 'Иди сюда!', 'Сейчас получишь!', 'Ну всё, держись!', 'Сам напросился!', 'Давай, подходи!'),
    ...L('shout', 'Сейчас я тебе покажу!'),
  ],
  // a car came at them
  dodge: [
    ...L('', 'Асцярожна!', 'Ой!', 'Ну ты даёшь!', 'Эй, куда летишь?!', 'Тут люди ходят!'),
    ...L('angry', 'Тармазі!', 'Глядзі куды едзеш!', 'Лихач!', 'Павольней!'),
    ...L('him angry', 'Чуть не задавил!', 'Ты что, слепой?!', 'Права купил, что ли?!'),
    ...L('her angry', 'Чуть не задавила!', 'Ты что, слепая?!', 'Права купила, что ли?!'),
  ],
  jacked: [
    ...L('', 'Мая машына!!!', 'Злодзей! Дапамажыце!', 'Ну ўсё, званю ў міліцыю!', 'Верни машину, ирод!', 'Отдай машину!', 'Стой! Это моё!'),
    ...L('shout', 'Караул! Угнали!'),
    ...L('man', 'Я ж её только помыл!'),
    ...L('woman granny', 'Куда?! У меня там рассада в багажнике!'),
  ],
  honk: [
    ...L('', 'Ну чего сигналишь?', 'Иду я, иду!', 'Не бібікай!', 'Тише ты!', 'Не нервничай, проезжай.', 'Тише, тише, не на пожар.', 'Ну и гудок у тебя…'),
    ...L('angry', 'Ну посигналь мне ещё!'),
    ...L('joke', 'Сам ты би-би!'),
    ...L('him surprised', 'Ой, напугал!'),
    ...L('her surprised', 'Ой, напугала!'),
  ],
  // the person got shot
  shot: [
    ...L('', 'Ай! Страляюць!', 'Ратуйце!', 'Ой, мамачкі!', 'Стреляют!', 'Ой, божачкі!', 'Не стреляйте!'),
    ...L('shout', 'Міліцыя!!!', 'Ложысь!', 'Ложись!', 'Бегите, стреляют!'),
  ],
  // the player pushed through them on foot
  bumped: [
    ...L('', 'Ой! Осторожнее!', 'Эй, полегче!', 'Смотри, куда идёшь!', 'Ну и толкаться!', 'Извините… А, это вы толкаетесь.',
      'Прабачце… А, гэта вы.', 'Аккуратней, тут люди!', 'Не пхайся!', 'Можно и обойти!'),
    ...L('man joke', 'Ого, как танк прёт.'),
    ...L('woman granny him', 'Молодой человек, места мало?'),
    ...L('woman granny her', 'Девушка, места мало?'),
  ],
  // the player shows a gun
  weapon: [
    ...L('', 'Убери ствол!', 'Не стреляй, прошу!', 'Мамачкі, зброя!', 'Только не в меня!', 'Тихо, тихо, я ухожу…'),
    ...L('calm', 'Спокойно, спокойно…'),
    ...L('angry', 'Эй, ты чего?! Опусти!'),
    ...L('whisper', 'Милицию бы позвать…'),
    ...L('him', 'Ой, у него оружие!'),
    ...L('her', 'Ой, у неё оружие!'),
    ...L('man', 'Я ничего не видел!'),
    ...L('woman granny', 'Я ничего не видела!'),
    ...L('granny him', 'Схавай гэта, хлопча!'),
    ...L('granny her', 'Схавай гэта, дачушка!'),
  ],
  // the player's car crashed nearby
  crash: [
    ...L('', 'Ого! Вот это бабах!', 'Ну всё, приехали…', 'Вот это прилетело!', 'Скорую вызывать?'),
    ...L('grumble', 'Кто ж так ездит?!', 'Хто ж так ездзіць?!', 'Ну, теперь только на металлолом.', 'Ремонт дорогой будет…'),
    ...L('him', 'Ой, живой там?'),
    ...L('her', 'Ой, живая там?'),
    ...L('him joke', 'Страховку хоть оформил?'),
    ...L('her joke', 'Страховку хоть оформила?'),
    ...L('man', 'Я всё видел, я свидетель!'),
    ...L('woman granny', 'Я всё видела, я свидетель!'),
  ],
  // the player sprints past close by
  sprint: [
    ...L('', 'Куда так несёшься?', 'Пожар, что ли?', 'Ого, как бежит!', 'На автобус опаздываешь?', 'Куды ляціш?!'),
    ...L('joke', 'Спортсмен, что ли?', 'Марафон тренируешь?'),
    ...L('granny', 'Не бегай так, упадёшь!', 'Мне б твою энергию…'),
    ...L('him angry', 'Чуть с ног не сбил!'),
    ...L('her angry', 'Чуть с ног не сбила!'),
  ],
  // police officers getting out of their car
  police: [
    ...L('', 'Стаяць! Міліцыя!', 'Руки за голову!', 'Стоять на месте!', 'Ни с места!', 'Милиция! Не двигаться!', 'Руки, чтобы я видел!', 'Лицом к машине!'),
    ...L('angry', 'Не дури, сдавайся!'),
    ...L('him', 'Гражданин, остановитесь!'),
    ...L('her', 'Гражданка, остановитесь!'),
  ],
};
// emotion of a line without its own tag
const DEFAULT_EMO = {
  greet: 'happy', ambient: 'calm', hit: 'scared', panic: 'scared', punched: 'angry', fight: 'angry', dodge: 'surprised', jacked: 'angry',
  honk: 'grumble', shot: 'scared', bumped: 'grumble', weapon: 'scared', crash: 'surprised', sprint: 'surprised', police: 'shout',
};

// the moment and the speaker, for tag matching
export function context(p) {
  const h = typeof G.time === 'number' ? G.time : 12;
  const tod = h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 17 ? 'day' : h >= 17 && h < 22 ? 'evening' : 'night';
  const w = G.sky && G.sky.weather;
  const weather = w === 'snow' ? 'snow' : w === 'rain' || G.rain > 0.4 ? 'rain' : 'dry';
  const a = G.player && G.player.appearance;
  const her = !!(a && (a.gender === 'female' || a.sex === 'f'));
  return { kind: p ? p.kind : null, tod, weather, season: G.winter ? 'winter' : 'summer', to: her ? 'her' : 'him' };
}
const fits = (e, c) => (!e.k || e.k.has(c.kind)) && (!e.t || e.t.has(c.tod)) && (!e.w || e.w.has(c.weather)) && (!e.s || e.s.has(c.season)) && (!e.a || e.a.has(c.to));

const RECENT = 40;
export const recent = [];   // texts said lately, by anyone, oldest first
const bags = {};
function shuffled(n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function use(e, cat) {
  const i = recent.indexOf(e.text);
  if (i >= 0) recent.splice(i, 1);
  recent.push(e.text);
  if (recent.length > RECENT) recent.shift();
  return { text: e.text, emo: e.emo || DEFAULT_EMO[cat] || 'calm', cat };
}
// a line of category `cat` for pedestrian `p` (or for the given context): { text, emo, cat } or null
export function phrase(cat, p, ctx) {
  const list = BANK[cat];
  if (!list || !list.length) return null;
  const c = ctx || context(p);
  const b = bags[cat] || (bags[cat] = { order: shuffled(list.length), pos: 0 });
  for (let pass = 0; pass < 2; pass++) {
    for (let i = b.pos; i < b.order.length; i++) {
      const e = list[b.order[i]];
      if (!fits(e, c) || recent.includes(e.text)) continue;
      const t = b.order[b.pos]; b.order[b.pos] = b.order[i]; b.order[i] = t; b.pos++;
      return use(e, cat);
    }
    // the bag has nothing usable left for this speaker and moment: a new round
    b.order = shuffled(list.length); b.pos = 0;
  }
  // every fitting line was said lately: the one said longest ago
  let best = null, bi = Infinity;
  for (const e of list) if (fits(e, c)) { const i = recent.indexOf(e.text); if (i < bi) { bi = i; best = e; } }
  return best ? use(best, cat) : null;
}
