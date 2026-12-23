import type { BenchMemory } from "./dataset.ts"

/**
 * What people really send to a coding agent: long pastes, short follow-ups,
 * German chit-chat, and languages the labelled dataset does not cover. Written
 * before the scoring was changed, and scored at the default threshold with the
 * same selection the message hook uses, with and without the model.
 */
export const FIELD_CORPUS: BenchMemory[] = [
	// --- Everyday German, full of the function words every German message has. ---
	{ id: "de-du", content: "Der Nutzer möchte geduzt werden und mag kurze Antworten ohne Floskeln", type: "preference", tags: ["stil"] },
	{ id: "de-freitag", content: "Am Freitag wird nicht mehr ausgerollt, das ist mit dem Team so abgesprochen", type: "decision", tags: ["deploy"] },
	{ id: "de-kunde", content: "Die Firma Nordlicht ist der größte Kunde und hat eine eigene Instanz mit eigener Datenbank", type: "fact", tags: ["kunden"] },
	{ id: "de-uebersetzung", content: "Übersetzungen werden von der Agentur geprüft, bevor sie in die App kommen", type: "fact", tags: ["texte"] },
	{ id: "de-urlaub", content: "Urlaubsanträge gehen über das Personalportal und nicht per Mail an die Leitung", type: "fact", tags: ["prozess"] },
	// --- Other languages. ---
	{ id: "fr-tva", content: "Les prix affichés dans la boutique incluent toujours la TVA", type: "decision", tags: ["boutique"] },
	{ id: "fr-recette", content: "La recette se fait sur le serveur de préproduction, jamais en production", type: "fact", tags: ["tests"] },
	{ id: "es-facturas", content: "Las facturas se generan en PDF y se envían por correo al cliente", type: "fact", tags: ["facturas"] },
	{ id: "es-ramas", content: "Las ramas nuevas siempre salen de develop y no de main", type: "decision", tags: ["git"] },
	{ id: "pt-senha", content: "As senhas expiram a cada noventa dias por exigência do cliente", type: "fact", tags: ["segurança"] },
	{ id: "it-lingua", content: "I commenti nel codice vanno scritti in italiano", type: "preference", tags: ["stile"] },
	{ id: "pl-testy", content: "Testy integracyjne uruchamiamy tylko w nocy, bo trwają ponad godzinę", type: "decision", tags: ["testy"] },
	{ id: "tr-para", content: "Para birimi her zaman kuruş cinsinden tam sayı olarak saklanır", type: "decision", tags: ["ödeme"] },
	{ id: "ru-otstup", content: "Пользователь предпочитает отступы в четыре пробела", type: "preference", tags: ["стиль"] },
	{ id: "ru-server", content: "Сервер базы данных находится во Франкфурте", type: "fact", tags: ["база"] },
	{ id: "uk-zvit", content: "Щомісячний звіт надсилаємо бухгалтерії першого числа", type: "todo", tags: ["звіт"] },
	{ id: "ja-review", content: "レビューは必ず二人の承認が必要です", type: "decision", tags: ["レビュー"] },
	{ id: "ja-log", content: "ログは九十日間保存してから削除する", type: "fact", tags: ["ログ"] },
	{ id: "zh-api", content: "接口文档放在 docs 目录，由前端团队维护", type: "fact", tags: ["文档"] },
	{ id: "zh-branch", content: "发布分支每周二创建，周四上线", type: "decision", tags: ["发布"] },
	{ id: "ko-deploy", content: "배포는 매주 화요일 오전에만 진행합니다", type: "decision", tags: ["배포"] },
]

export type FieldKind = "everyday" | "german" | "long" | "language"
export type FieldQuery = { q: string; kind: FieldKind; relevant: string[] }

const TRACE = `TypeError: Cannot read properties of undefined (reading 'map')
    at OrderTable (/app/packages/web/src/orders/OrderTable.tsx:41:23)
    at renderWithHooks (/app/node_modules/react-dom/cjs/react-dom.development.js:15486:18)
    at mountIndeterminateComponent (/app/node_modules/react-dom/cjs/react-dom.development.js:20103:13)
    at beginWork (/app/node_modules/react-dom/cjs/react-dom.development.js:21626:16)
    at performUnitOfWork (/app/node_modules/react-dom/cjs/react-dom.development.js:27426:12)
    at workLoopSync (/app/node_modules/react-dom/cjs/react-dom.development.js:27391:5)
    at renderRootSync (/app/node_modules/react-dom/cjs/react-dom.development.js:27358:7)
    at recoverFromConcurrentError (/app/node_modules/react-dom/cjs/react-dom.development.js:26718:20)
`

const INSTALL_LOG = `$ docker compose up --build
[+] Building 41.7s (14/14) FINISHED
 => [internal] load build definition from Dockerfile                     0.0s
 => [internal] load metadata for docker.io/library/debian:bookworm-slim  1.1s
 => [2/9] RUN apt-get update && apt-get install -y curl ca-certificates  9.4s
 => [3/9] WORKDIR /srv/app                                               0.1s
 => [4/9] COPY entrypoint.sh /usr/local/bin/                             0.1s
 => ERROR [5/9] RUN curl -fsSL https://example.org/tool.sh | sh          2.2s
------
 > [5/9] RUN curl -fsSL https://example.org/tool.sh | sh:
curl: (60) SSL certificate problem: unable to get local issuer certificate
More details here: https://curl.se/docs/sslcerts.html
curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it.
------
failed to solve: process "/bin/sh -c curl -fsSL https://example.org/tool.sh | sh" did not complete successfully: exit code: 60
`

const ARTICLE = `I read this in a newsletter and I would like you to turn it into five slides for our book club, one idea per slide, with a title and two short bullet points each. The author walks through a small coastal town over the course of a single summer. In the first part she describes the harbour, the people who mend nets there every morning, and how the light changes when the fog lifts. She keeps coming back to the question of who gets to stay in a place and who has to leave it, and she does not answer it directly. In the second part she follows two families who have run the bakery and the ferry for three generations. They disagree about almost everything, from the price of bread to the new bridge, but they need each other to get through the winter. The third part is about the storm in September. The author never saw it herself, so she collects what other people remember, and the memories do not match. One person says the roof went first, another that it was the pier, and both are sure. The last part is quiet. She packs, she returns the key, and she notices that she has started to say "we" when she talks about the town. Please keep the tone calm, avoid quotes longer than a few words, and do not add facts that are not in the text.`

const GERMAN_BRIEF = `Ich brauche einen Text für die Einladung zum Sommerfest, und zwar so, dass sich alle angesprochen fühlen, auch die, die sonst nicht zu so etwas kommen. Das Fest ist am See, es gibt etwas zu essen und zu trinken, und wer mag, kann mit dem Boot fahren. Die Kinder können den ganzen Tag im Wasser sein, wenn das Wetter mitspielt, und für den Fall, dass es regnet, haben wir ein Zelt. Bitte schreib nicht zu förmlich, aber auch nicht albern, und lass die üblichen Sätze weg, die in jeder Einladung stehen. Am Ende soll stehen, dass man sich bis zum Ersten melden soll, damit wir wissen, wie viele kommen, und dass man gerne einen Kuchen oder einen Salat mitbringen kann, wenn man möchte.`

const COMPONENT = `Can you look at this component? It renders twice and I do not see why.

export function Avatar({ name, src, size = 32 }: AvatarProps) {
  const [failed, setFailed] = useState(false)
  const initials = useMemo(() => name.split(" ").map((part) => part[0]).join("").slice(0, 2), [name])
  useEffect(() => { setFailed(false) }, [src])
  if (!src || failed) return <span className="avatar" style={{ width: size, height: size }}>{initials}</span>
  return <img className="avatar" src={src} alt={name} width={size} height={size} onError={() => setFailed(true)} />
}
`

const TASK = `We need an export for the order list.

The page has a button "Export" next to the filter. Clicking it opens a small dialog where people choose the columns and the time range, with the last thirty days as the default. The export contains exactly the rows the current filter shows, in the same order, and the header row uses the visible column names. Large exports are prepared in the background and the user gets a link when the file is ready. The link works for one day.

While you are at it, look at the dialog on small screens, because the column list is cut off there and cannot be scrolled. The labels must not wrap. The dialog closes with escape and gives the focus back to the button.

Write tests for the column selection and the time range, and one end-to-end test that clicks through the whole thing in a browser. Do not change the filter itself, that is being reworked by somebody else at the moment.

Start with a short plan and wait for my answer before you write any code.`

const RELEASE = `The release is nearly done, here is what is left from my list:

- the changelog has no entry for the new search yet, please add one
- go through the open branches and tell me which of them can be deleted
- the database migration for the address table has to run before the new version starts, check how that happens in this project and whether anything is missing
- the screenshots in the handbook still show the old colours, make a list of the pages that need new ones
- there is a warning about an outdated certificate in the staging logs, find out where it comes from and whether it matters for us
- the names of the two new settings do not match the ones in the design, use the ones from the design everywhere
- Mira asked whether the numbers in the weekly report include cancelled orders, look it up in the code and draft an answer for her

Thanks!`

export const FIELD_QUERIES: FieldQuery[] = [
	// --- Short messages of an ordinary session. Nothing stored helps with them. ---
	{ q: "yes, go ahead", kind: "everyday", relevant: [] },
	{ q: "that did not work, try again", kind: "everyday", relevant: [] },
	{ q: "rename the variable to something clearer", kind: "everyday", relevant: [] },
	{ q: "why is this function so long? split it up please", kind: "everyday", relevant: [] },
	{ q: "undo the last change", kind: "everyday", relevant: [] },
	{ q: "fix the typo in the heading", kind: "everyday", relevant: [] },
	{ q: "can you explain what this regular expression does", kind: "everyday", relevant: [] },
	{ q: "the button should be a bit larger and further to the right", kind: "everyday", relevant: [] },
	{ q: "write a function that returns the nth fibonacci number", kind: "everyday", relevant: [] },
	{ q: "ok thanks, that looks good now. what else is left to do here?", kind: "everyday", relevant: [] },
	{ q: "sort this list by last name and remove the empty lines", kind: "everyday", relevant: [] },
	{ q: "please add an avatar component with a fallback for missing pictures", kind: "everyday", relevant: [] },

	// --- The same in German, against German memories. ---
	{ q: "ja, mach das bitte so", kind: "german", relevant: [] },
	{ q: "das hat nicht funktioniert, kannst du das noch einmal versuchen", kind: "german", relevant: [] },
	{ q: "warum ist die Funktion so lang und wird sie überhaupt noch gebraucht", kind: "german", relevant: [] },
	{ q: "mach den Knopf etwas größer und schieb ihn weiter nach rechts", kind: "german", relevant: [] },
	{ q: "kannst du mir erklären, was dieser Ausdruck macht und warum er nicht passt", kind: "german", relevant: [] },
	{ q: "das ist mir zu kompliziert, geht das nicht auch einfacher und mit weniger Code", kind: "german", relevant: [] },
	{ q: "wie wird das Bild in der Mitte ausgerichtet, ohne dass der Text verrutscht", kind: "german", relevant: [] },
	{ q: "die Liste soll nach dem Nachnamen sortiert werden und nicht nach der Nummer", kind: "german", relevant: [] },
	{ q: "können wir das heute am Freitag noch live stellen", kind: "german", relevant: ["de-freitag"] },
	{ q: "wer prüft eigentlich die Übersetzungen für die App", kind: "german", relevant: ["de-uebersetzung"] },
	{ q: "wer ist unser größter Kunde", kind: "german", relevant: ["de-kunde"] },
	{ q: "wie beantrage ich Urlaub", kind: "german", relevant: ["de-urlaub"] },

	// --- Long messages. ---
	{ q: `${TRACE}\nwhat is going on here`, kind: "long", relevant: [] },
	{ q: `${INSTALL_LOG}\nwhy does this fail`, kind: "long", relevant: [] },
	{ q: ARTICLE, kind: "long", relevant: [] },
	{ q: GERMAN_BRIEF, kind: "long", relevant: [] },
	{ q: COMPONENT, kind: "long", relevant: [] },
	{ q: `${ARTICLE}\n\nWhen you are done, export the slides as an image and put them next to each other.`, kind: "long", relevant: [] },
	{ q: `${TRACE}${TRACE}${TRACE}\nThis is fixed. Now deploy it. Where does it go first, staging or production?`, kind: "long", relevant: ["deploy"] },
	{ q: `${INSTALL_LOG}\nThe image is fine now. Add the missing dependency, which package manager do we use here?`, kind: "long", relevant: ["pnpm"] },
	{ q: `${COMPONENT}\nPlease format it the way I like it: how do I indent, tabs or spaces?`, kind: "long", relevant: ["tabs"] },
	{ q: `${INSTALL_LOG}${TRACE}${TRACE}\nWe need to go back to the previous version in production. How do we roll back?`, kind: "long", relevant: ["rollback"] },
	{ q: `${GERMAN_BRIEF}\n\nUnd noch etwas anderes: Wer prüft die Übersetzungen, bevor sie in die App kommen?`, kind: "long", relevant: ["de-uebersetzung"] },

	{ q: TASK, kind: "long", relevant: ["playwright"] },
	{ q: RELEASE, kind: "long", relevant: ["migrations", "release-notes"] },

	// --- Other languages: a literal question, a paraphrase, and one nothing answers. ---
	{ q: "les prix de la boutique incluent la TVA ?", kind: "language", relevant: ["fr-tva"] },
	{ q: "où faut-il tester avant la mise en ligne", kind: "language", relevant: ["fr-recette"] },
	{ q: "¿cómo se envían las facturas al cliente?", kind: "language", relevant: ["es-facturas"] },
	{ q: "¿de qué rama saco una nueva?", kind: "language", relevant: ["es-ramas"] },
	{ q: "com que frequência as senhas expiram", kind: "language", relevant: ["pt-senha"] },
	{ q: "in che lingua scrivo i commenti nel codice", kind: "language", relevant: ["it-lingua"] },
	{ q: "kiedy uruchamiamy testy integracyjne", kind: "language", relevant: ["pl-testy"] },
	{ q: "para birimi nasıl saklanır", kind: "language", relevant: ["tr-para"] },
	{ q: "какие отступы предпочитает пользователь", kind: "language", relevant: ["ru-otstup"] },
	{ q: "где находится сервер базы данных", kind: "language", relevant: ["ru-server"] },
	{ q: "коли надсилаємо щомісячний звіт", kind: "language", relevant: ["uk-zvit"] },
	{ q: "レビューには何人の承認が必要ですか", kind: "language", relevant: ["ja-review"] },
	{ q: "ログはいつ削除しますか", kind: "language", relevant: ["ja-log"] },
	{ q: "接口文档在哪个目录", kind: "language", relevant: ["zh-api"] },
	{ q: "发布分支什么时候创建", kind: "language", relevant: ["zh-branch"] },
	{ q: "배포는 언제 진행하나요", kind: "language", relevant: ["ko-deploy"] },
	{ q: "quelle est la recette de la tarte aux pommes", kind: "language", relevant: [] },
	{ q: "¿qué tiempo hace hoy en la playa?", kind: "language", relevant: [] },
	{ q: "как приготовить борщ", kind: "language", relevant: [] },
	{ q: "今日の天気はどうですか", kind: "language", relevant: [] },
	{ q: "今天晚上吃什么", kind: "language", relevant: [] },
]
