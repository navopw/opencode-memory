import type { BenchMemory } from "./dataset.ts"

/**
 * Cases written for the comparison of embedding models on 2026-12-23, before any
 * of these models had been run on them. No threshold, prefix or scoring rule was
 * changed because of a single case. All other memories are in the store as well.
 */
const m = (id: string, type: BenchMemory["type"], tags: string, content: string): BenchMemory => ({
	id: `x-${id}`,
	content,
	type,
	tags: tags.split(" "),
})

export const FRESH_CORPUS: BenchMemory[] = [
	// --- English ---
	m("ffmpeg", "fact", "media", "Video previews are rendered with ffmpeg in the media-worker container"),
	m("terraform", "fact", "infra", "Infrastructure is described in Terraform, the state sits in an S3 bucket in eu-central-1"),
	m("stripe", "decision", "billing", "Stripe payouts are reconciled by the billing service every night, amounts under 50 cents are skipped"),
	m("grpc", "decision", "backend", "Internal services talk gRPC, the .proto files are kept in the contracts repo"),
	m("tokens", "decision", "design", "Colours and spacing come from the Figma token export, never hard-code hex values"),
	m("neovim", "preference", "editor", "The user works in Neovim on a Mac and wants terminal commands, not IDE click paths"),
	m("maplibre", "decision", "frontend", "Maps are drawn with MapLibre GL, the Google Maps key was cancelled in spring"),
	m("meili", "decision", "search", "Full-text search runs on Meilisearch, Elasticsearch was too heavy for our single server"),
	m("uv", "fact", "python", "Python scripts in tools/ are run with uv, there is no requirements.txt"),
	m("wasm", "fact", "parser", "The parser is written in Rust and compiled to WebAssembly with wasm-pack"),
	m("a11y", "decision", "frontend", "Every dialog must be usable with the keyboard alone, the customer is a public authority"),
	m("licence", "decision", "legal", "No dependencies under the GPL, the legal department only accepts MIT, BSD and Apache"),
	m("emoji", "preference", "style", "The user does not want emojis in answers or commit messages"),
	m("podmem", "fact", "k8s", "The report generator needs 4 GB of memory, smaller pods are killed by Kubernetes"),
	m(
		"longimport",
		"fact",
		"import",
		"The nightly product import reads the supplier feed in three steps. First the raw file is copied to the landing folder, then every row is checked against the schema and broken rows are written to a separate file, and finally the valid rows are merged into the catalogue. Nobody has to watch this. Only when more than five percent of the rows are broken does the import stop, and in that case the purchasing team in Rotterdam has to be told before ten in the morning, because they talk to the supplier.",
	),
	// --- German ---
	m("plz", "decision", "datenbank", "Postleitzahlen werden als Text gespeichert, sonst geht die führende Null verloren"),
	m("echtdaten", "decision", "tests", "Echte Kundendaten dürfen niemals in die Testumgebung kopiert werden"),
	m("annika", "fact", "team", "Für das Design ist Annika zuständig, bei Fragen zu Farben und Abständen zuerst sie fragen"),
	m("sap", "fact", "schnittstelle", "Die Schnittstelle zu SAP läuft nur werktags zwischen sechs und zwanzig Uhr"),
	m("namen", "preference", "stil", "Der Nutzer mag sprechende Variablennamen und keine Abkürzungen"),
	m("etikett", "fact", "lager", "Lieferscheine werden im Lager auf dem Etikettendrucker im Format A6 gedruckt"),
	m(
		"langumzug",
		"todo",
		"server",
		"Der Umzug der Server ist in zwei Abschnitten geplant. Im ersten Abschnitt kommen die internen Werkzeuge an die Reihe, also das Wiki, der Kalender und die Zeiterfassung, damit wir mit dem neuen Rechenzentrum üben können, ohne dass ein Kunde etwas merkt. Der zweite Abschnitt betrifft den Shop selbst. Dafür brauchen wir ein Wartungsfenster von vier Stunden, und Herr Petersen vom Rechenzentrum muss die Freigabe für die Firewall mindestens eine Woche vorher unterschrieben haben.",
	),
	// --- French ---
	m("camille", "preference", "langue", "L'utilisateur s'appelle Camille et préfère qu'on lui réponde en français"),
	m("panier", "decision", "boutique", "Le panier est vidé automatiquement après deux heures d'inactivité"),
	m("flutter", "decision", "mobile", "L'application mobile est écrite en Flutter, la version native pour Android a été abandonnée"),
	m("scaleway", "decision", "hébergement", "L'hébergement est chez Scaleway à Paris, aucune donnée ne doit quitter l'Europe"),
	m("webp", "decision", "images", "Les photos des produits sont converties en WebP et ne dépassent pas 300 Ko"),
	// --- Spanish ---
	m("redondeo", "decision", "precios", "Los precios se redondean siempre hacia arriba a dos decimales"),
	m("soporte", "fact", "equipo", "El equipo de soporte solo atiende de lunes a viernes por la mañana"),
	m("lambda", "fact", "aws", "Las funciones de AWS Lambda se despliegan con Serverless Framework, no desde la consola"),
	m("valencia", "fact", "stock", "Las existencias se sincronizan con el almacén de Valencia cada quince minutos"),
	m(
		"largoalta",
		"fact",
		"clientes",
		"El alta de un cliente nuevo empieza siempre con una llamada del equipo comercial, que rellena la ficha con el nombre de la empresa, el sector y la persona de contacto. Después se crea la cuenta de prueba, que dura dos semanas y no tiene ninguna limitación. Cuando el cliente decide quedarse, la cuenta de prueba no se convierte en definitiva: hay que crear otra nueva y copiar los datos con el script de migración, porque los identificadores de las cuentas de prueba empiezan por nueve y el programa de contabilidad los rechaza.",
	),
	// --- Polish ---
	m("rabaty", "decision", "sklep", "Kody rabatowe są ważne tylko trzydzieści dni od wysłania"),
	m("kotlin", "decision", "backend", "Serwer jest napisany w Kotlinie, nie dodajemy nowych klas w Javie"),
	m("confluence", "fact", "dokumentacja", "Opis architektury jest na Confluence w przestrzeni ARCH"),
	m("czcionka", "decision", "wygląd", "Na wydrukach używamy czcionki Lato, bo ma wszystkie polskie znaki"),
	// --- Turkish ---
	m("sms", "decision", "güvenlik", "Doğrulama kodları SMS ile gönderilir ve üç dakika sonra geçersiz olur"),
	m("golang", "preference", "dil", "Kullanıcı kod örneklerinin Go dilinde yazılmasını istiyor"),
	m("bakim", "fact", "sunucu", "Planlı bakım her pazar gecesi saat üçte yapılır"),
	m("kargo", "fact", "teslimat", "Kargo ücreti beş yüz liranın üzerindeki siparişlerde alınmaz"),
	// --- Chinese ---
	m("wechat", "decision", "支付", "微信支付的回调地址在网关里配置，不要写死在代码中"),
	m("msw", "fact", "前端", "前端本地开发使用 MSW 模拟接口数据"),
	m("tables", "decision", "数据库", "数据库表名统一使用单数形式和小写下划线"),
	m("miniapp", "fact", "小程序", "小程序的安装包不能超过两兆"),
	// --- Japanese ---
	m("shohizei", "decision", "会計", "消費税は商品ごとではなく、合計金額に対して計算する"),
	m("kensho", "fact", "環境", "検証環境のデータベースは毎週月曜日の朝に初期化される"),
	m("pascal", "preference", "命名", "コンポーネントのファイル名はパスカルケースで統一する"),
	m("tanaka", "fact", "運用", "障害が起きたら、まず田中さんに電話で連絡する"),
	// --- Portuguese, Korean, Russian, Italian ---
	m("pix", "decision", "pagamento", "O pagamento por Pix expira em trinta minutos"),
	m("push", "decision", "알림", "푸시 알림은 밤 열 시 이후에 보내지 않는다"),
	m("kafka", "decision", "сервисы", "События между сервисами передаются через Kafka, RabbitMQ больше не используется"),
	m("csv", "decision", "export", "I file CSV esportati usano il punto e virgola come separatore"),
]

/**
 * same: question and memory in one language. cross: in two. dev: a task instead
 * of a question, with the names and code of the trade. near: shares words or the
 * topic with a memory that does not help. chat: small talk. long: a paste.
 */
export type FreshKind = "same" | "cross" | "dev" | "near" | "chat" | "long"
export type FreshQuery = { q: string; lang: string; kind: FreshKind; relevant: string[] }

const PY_TRACE = `Traceback (most recent call last):
  File "/srv/jobs/reports/build.py", line 212, in <module>
    main()
  File "/srv/jobs/reports/build.py", line 187, in main
    frame = load_frame(args.source, columns=COLUMNS)
  File "/srv/jobs/reports/loader.py", line 64, in load_frame
    return pd.read_parquet(path, columns=columns, engine="pyarrow")
  File "/usr/lib/python3/dist-packages/pandas/io/parquet.py", line 509, in read_parquet
    return impl.read(path, columns=columns, storage_options=storage_options, **kwargs)
  File "/usr/lib/python3/dist-packages/pandas/io/parquet.py", line 227, in read
    pa_table = self.api.parquet.read_table(path_or_handle, columns=columns, **kwargs)
pyarrow.lib.ArrowInvalid: Could not open Parquet input source '<Buffer>': Parquet magic bytes not found in footer.
`

const GO_CODE = `func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxUpload)
	file, header, err := r.FormFile("attachment")
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	defer file.Close()
	dst, err := os.CreateTemp(s.dir, "upload-*")
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	defer dst.Close()
	if _, err := io.Copy(dst, file); err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	fmt.Fprintf(w, "stored %s as %s", header.Filename, dst.Name())
}
`

const YAML = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: reports
  labels:
    app: reports
spec:
  replicas: 2
  selector:
    matchLabels:
      app: reports
  template:
    metadata:
      labels:
        app: reports
    spec:
      containers:
        - name: reports
          image: registry.example.org/reports:1.42.0
          ports:
            - containerPort: 8080
          readinessProbe:
            httpGet:
              path: /ready
              port: 8080
            initialDelaySeconds: 5
`

const NGINX_LOG = `10.0.3.17 - - [12/Nov/2026:08:14:02 +0000] "GET /assets/app.4f1c.js HTTP/2.0" 200 184213 "-" "Mozilla/5.0"
10.0.3.17 - - [12/Nov/2026:08:14:02 +0000] "GET /assets/app.91aa.css HTTP/2.0" 200 23190 "-" "Mozilla/5.0"
10.0.3.21 - - [12/Nov/2026:08:14:03 +0000] "POST /graph HTTP/2.0" 502 157 "-" "okhttp/4.12.0"
10.0.3.21 - - [12/Nov/2026:08:14:04 +0000] "POST /graph HTTP/2.0" 502 157 "-" "okhttp/4.12.0"
10.0.3.40 - - [12/Nov/2026:08:14:06 +0000] "GET /favicon.ico HTTP/1.1" 404 153 "-" "curl/8.9.1"
10.0.3.21 - - [12/Nov/2026:08:14:09 +0000] "POST /graph HTTP/2.0" 504 167 "-" "okhttp/4.12.0"
`

const LETTER_DE = `Liebe Nachbarinnen und Nachbarn, wie ihr sicher schon gemerkt habt, steht seit letzter Woche ein Gerüst an der Nordseite. Die Arbeiten am Dach dauern voraussichtlich bis Ende des Monats, und in dieser Zeit kann es morgens ab sieben laut werden. Bitte stellt eure Fahrräder nicht mehr in die Einfahrt, weil dort das Material angeliefert wird. Die Kellerfenster sollten geschlossen bleiben, damit kein Staub hineinkommt. Wer tagsüber zu Hause arbeitet und Ruhe braucht, kann den Gemeinschaftsraum im Hinterhaus benutzen, der Schlüssel liegt bei Frau Yilmaz im zweiten Stock. Wenn etwas beschädigt wird, macht am besten gleich ein Foto und schickt es an die Verwaltung.`

const TEXT_ES = `El barrio cambió mucho en los últimos diez años. Donde antes había un taller de bicicletas y una mercería, ahora hay una cafetería con sillas de colores y una tienda que vende plantas. Los vecinos mayores se sientan todavía en el banco de la esquina, pero cada vez son menos, y los niños ya no juegan en la calle porque pasan demasiados coches. Mi abuela decía que un barrio se conoce por el pan: si la panadería abre antes de las siete, la gente trabaja; si abre a las nueve, la gente está de paso. La nuestra abre ahora a las nueve y media, y el pan es muy bueno, pero cuesta el doble.`

const TEXT_ZH = `周末我和朋友去了城外的一座小山。早上下过雨，路有点滑，我们走得很慢。半山腰有一个亭子，里面坐着几位老人，他们每天都来这里喝茶、下棋。其中一位告诉我们，三十年前山上几乎没有树，现在看到的树都是附近村子的人一棵一棵种下来的。到了山顶，云慢慢散开，可以看见整个城市和远处的河。我们坐了很久，谁也没有说话。下山的时候天已经快黑了，路边的小店亮起了灯，我们每人吃了一碗热面，然后坐最后一班车回家。请把这段文字改写成一封写给外国朋友的信，语气轻松一点，不要超过两百字，也不要增加原文里没有的内容。`

const SQL = `EXPLAIN ANALYZE SELECT c.id, c.name, count(o.id) FROM customer c LEFT JOIN orders o ON o.customer_id = c.id WHERE c.country = 'DE' GROUP BY c.id, c.name;
 HashAggregate  (cost=48211.40..48980.12 rows=61498 width=44) (actual time=612.114..641.090 rows=61022 loops=1)
   Group Key: c.id
   Batches: 1  Memory Usage: 9489kB
   ->  Hash Right Join  (cost=2911.71..42817.90 rows=1078700 width=44) (actual time=41.337..402.551 rows=1071233 loops=1)
         Hash Cond: (o.customer_id = c.id)
         ->  Seq Scan on orders o  (cost=0.00..36930.10 rows=1132710 width=16) (actual time=0.012..121.990 rows=1132710 loops=1)
         ->  Hash  (cost=2142.98..2142.98 rows=61498 width=36) (actual time=40.911..40.912 rows=61022 loops=1)
 Planning Time: 0.331 ms
 Execution Time: 646.204 ms
`

const f = (kind: FreshKind, lang: string, q: string, ...relevant: string[]): FreshQuery => ({
	q,
	lang,
	kind,
	// Short names are cases of this file, "=id" is a memory of the other two.
	relevant: relevant.map((id) => (id.startsWith("=") ? id.slice(1) : `x-${id}`)),
})

export const FRESH_QUERIES: FreshQuery[] = [
	// --- Question and memory in the same language, in other words. ---
	f("same", "en", "what do we use to generate the clips' preview pictures", "ffmpeg"),
	f("same", "en", "where is the terraform state stored", "terraform"),
	f("same", "en", "how do our microservices communicate with each other", "grpc", "kafka"),
	f("same", "en", "which engine is behind the search box", "meili"),
	f("same", "en", "may I add a package that is licensed under GPLv3", "licence"),
	f("same", "en", "why does the report job keep getting OOM killed", "podmem"),
	f("same", "en", "who has to be informed when the supplier feed contains too many broken rows", "longimport"),
	f("same", "de", "warum fehlt bei manchen Adressen in Dresden die erste Ziffer", "plz"),
	f("same", "de", "darf ich den Datenbestand aus der Produktion zum Ausprobieren verwenden", "echtdaten"),
	f("same", "de", "wer entscheidet bei uns über das Aussehen", "annika"),
	f("same", "de", "wann ist SAP erreichbar", "sap"),
	f("same", "de", "wie groß ist das Papier für die Lieferscheine", "etikett"),
	f("same", "de", "von wem brauchen wir beim Serverumzug eine Unterschrift", "langumzug"),
	f("same", "fr", "combien de temps les articles restent-ils dans le panier", "panier"),
	f("same", "fr", "dans quelle technologie est faite l'appli pour téléphone", "flutter"),
	f("same", "fr", "chez qui sont nos serveurs", "scaleway"),
	f("same", "fr", "quel est le poids maximal d'une image de produit", "webp"),
	f("same", "es", "¿qué hago con el tercer decimal de un importe?", "redondeo"),
	f("same", "es", "¿a qué horas puedo llamar a soporte?", "soporte"),
	f("same", "es", "¿cada cuánto se actualizan las existencias?", "valencia"),
	f("same", "es", "¿puedo convertir una cuenta de prueba en definitiva?", "largoalta"),
	f("same", "pl", "jak długo działa kupon zniżkowy", "rabaty"),
	f("same", "pl", "w jakim języku piszemy backend", "kotlin"),
	f("same", "pl", "gdzie znajdę opis architektury systemu", "confluence"),
	f("same", "pl", "jaki krój pisma ma być na drukowanych dokumentach", "czcionka"),
	f("same", "tr", "onay kodu ne kadar süre geçerli", "sms"),
	f("same", "tr", "sunucu bakımı ne zaman", "bakim"),
	f("same", "tr", "hangi siparişlerde teslimat ücretsiz", "kargo"),
	f("same", "tr", "örnekleri hangi programlama dilinde yazmalıyım", "golang"),
	f("same", "zh", "微信付款成功后的通知地址在哪里改", "wechat"),
	f("same", "zh", "后端还没写好，本地怎么调试页面", "msw"),
	f("same", "zh", "新建的表应该怎么命名", "tables"),
	f("same", "zh", "小程序最大可以多大", "miniapp"),
	f("same", "ja", "税金の計算はどの金額に対して行いますか", "shohizei"),
	f("same", "ja", "テスト用のデータベースはいつリセットされますか", "kensho"),
	f("same", "ja", "システムが止まったら誰に知らせればいいですか", "tanaka"),
	f("same", "ja", "コンポーネントのファイルはどう名付けますか", "pascal"),
	f("same", "pt", "quanto tempo o cliente tem para pagar com Pix", "pix"),
	f("same", "ko", "늦은 밤에 알림을 보내도 되나요", "push"),
	f("same", "ru", "какой брокер сообщений мы используем", "kafka"),
	f("same", "it", "quale carattere separa le colonne nel CSV", "csv"),

	// --- Question in one language, memory in another. ---
	f("cross", "de", "womit wird die Volltextsuche betrieben", "meili"),
	f("cross", "de", "wie lange bleiben Artikel im Warenkorb liegen", "panier"),
	f("cross", "de", "welche Lizenzen sind bei Abhängigkeiten erlaubt", "licence"),
	f("cross", "de", "wann wird die Datenbank der Testumgebung zurückgesetzt", "kensho"),
	f("cross", "de", "wie lange gilt ein Gutschein", "rabaty"),
	f("cross", "de", "wann sind die geplanten Wartungsarbeiten", "bakim"),
	f("cross", "de", "wen rufe ich bei einem Ausfall an", "tanaka"),
	f("cross", "de", "darf ein Testkonto in ein richtiges Konto umgewandelt werden", "largoalta"),
	f("cross", "de", "wie viele Nachkommastellen haben Preise", "redondeo"),
	f("cross", "de", "ab wann ist der Versand kostenlos", "kargo"),
	f("cross", "en", "how should postal codes be stored", "plz"),
	f("cross", "en", "can I copy production data into the test environment", "echtdaten"),
	f("cross", "en", "what framework is the mobile app built with", "flutter"),
	f("cross", "en", "in which country is our hosting", "scaleway"),
	f("cross", "en", "how do we name database tables", "tables"),
	f("cross", "en", "is sales tax calculated per item or on the total", "shohizei"),
	f("cross", "en", "how large can the WeChat mini program be", "miniapp"),
	f("cross", "en", "when are we allowed to send push notifications", "push"),
	f("cross", "en", "which delimiter do exported CSV files use", "csv"),
	f("cross", "en", "how long is a verification code valid", "sms"),
	f("cross", "en", "how are the lambda functions deployed", "lambda"),
	f("cross", "en", "do we use RabbitMQ or Kafka", "kafka"),
	f("cross", "en", "whose signature is needed before the data centre move", "langumzug"),
	f("cross", "fr", "avec quel outil dessine-t-on les cartes", "maplibre"),
	f("cross", "fr", "peut-on utiliser une bibliothèque sous licence GPL", "licence"),
	f("cross", "fr", "sur quel format de papier imprime-t-on les bons de livraison", "etikett"),
	f("cross", "fr", "comment les mots de passe sont-ils hachés", "=bcrypt"),
	f("cross", "fr", "à quelle heure a lieu la réunion quotidienne", "=german-standup"),
	f("cross", "es", "¿dónde se guarda el estado de Terraform?", "terraform"),
	f("cross", "es", "¿qué editor usa el usuario?", "neovim"),
	f("cross", "es", "¿cuánto tiempo hay que conservar las facturas?", "=german-invoice"),
	f("cross", "es", "¿cómo vuelvo a la versión anterior en producción?", "=rollback"),
	f("cross", "es", "¿cuántas personas tienen que aprobar una revisión?", "=ja-review"),
	f("cross", "pl", "czego używamy do wyszukiwania pełnotekstowego", "meili"),
	f("cross", "pl", "w jakiej strefie czasowej zapisujemy daty", "=timezone"),
	f("cross", "pl", "kto odpowiada za projekt graficzny", "annika"),
	f("cross", "pl", "jak często robimy kopie zapasowe bazy danych", "=backup"),
	f("cross", "tr", "testlerde gerçek müşteri verisi kullanabilir miyim", "echtdaten"),
	f("cross", "tr", "gizli anahtarları nerede saklıyoruz", "=secrets"),
	f("cross", "tr", "hangi paket yöneticisini kullanıyoruz", "=pnpm"),
	f("cross", "tr", "ayrıştırıcı hangi dilde yazıldı", "wasm"),
	f("cross", "zh", "视频预览图是用什么生成的", "ffmpeg"),
	f("cross", "zh", "生产环境的告警发到哪里", "=alerts-slack"),
	f("cross", "zh", "我们可以使用 GPL 协议的库吗", "licence"),
	f("cross", "zh", "折扣码多久过期", "rabaty"),
	f("cross", "ja", "地図の表示には何を使っていますか", "maplibre"),
	f("cross", "ja", "データベースのバックアップは何日間保存されますか", "=backup"),
	f("cross", "ja", "回答に絵文字を使ってもいいですか", "emoji"),
	f("cross", "ja", "金曜日にデプロイしてもいいですか", "=de-freitag"),
	f("cross", "pt", "quais licenças de software são permitidas", "licence"),
	f("cross", "ko", "지도는 어떤 라이브러리로 그리나요", "maplibre"),
	f("cross", "ru", "где хранятся секреты и пароли проекта", "=secrets"),
	f("cross", "it", "ogni quanto si fa il backup del database", "=backup"),

	// --- Tasks, with code and product names. ---
	f("dev", "en", "add a modal that asks for confirmation before `deleteAccount()` runs", "a11y"),
	f("dev", "en", "write a small python script in tools/ that renames the invoices", "uv"),
	f("dev", "en", "show the courier's route on a map in <DeliveryDetails />", "maplibre"),
	f("dev", "en", "add a `GetCustomer` rpc to the customer service", "grpc"),
	f("dev", "en", "the warning banner needs a colour, set `background` in banner.css", "tokens", "annika"),
	f("dev", "en", "bump resources.limits.memory for the reports deployment", "podmem"),
	f("dev", "en", "create the migration for a new table that holds customer addresses", "tables", "plz", "=migrations", "=prisma"),
	f("dev", "en", "write a formatPrice(amount: number) helper", "redondeo"),
	f("dev", "de", "bau einen Endpunkt, der `notification.send()` für alle Nutzer aufruft", "push"),
	f("dev", "de", "schreib den CSV-Export für die Bestellungen in `exportOrders.ts`", "csv"),
	f("dev", "de", "leg eine neue Lambda für den Mailversand an", "lambda"),
	f("dev", "de", "der Parser stürzt bei leeren Dateien ab, schau dir parser/src/lib.rs an", "wasm"),
	f("dev", "de", "ersetze die Google-Karte in StoreFinder.vue", "maplibre"),
	f("dev", "fr", "ajoute un upload de photos dans `ProductForm.tsx`", "webp"),
	f("dev", "fr", "crée une classe OrderService dans le backend", "kotlin"),
	f("dev", "es", "añade el campo `zipCode` a la tabla de direcciones", "plz"),
	f("dev", "es", "crea el componente para el selector de fechas en src/components", "pascal"),
	f("dev", "pl", "dodaj okno dialogowe z ustawieniami w `Settings.tsx`", "a11y"),
	f("dev", "tr", "ödeme ekranına `expiresAt` için geri sayım ekle, Pix ile ödeme için", "pix"),
	f("dev", "zh", "写一个函数计算订单的消费税 calcTax(items)", "shohizei"),
	f("dev", "ja", "検索ページを作って、`/search` から全文検索を呼び出してください", "meili"),

	// --- Shares words or the topic with a memory, which does not help. ---
	f("near", "en", "the map() call returns undefined for empty arrays"),
	f("near", "en", "the shopping cart icon is too small, make it 24 pixels"),
	f("near", "en", "print the label of every form field in bold"),
	f("near", "en", "sort my list of Kafka novels by year of publication"),
	f("near", "en", "the search box needs a bit more space on the left"),
	f("near", "en", "round the corners of the card a little more"),
	f("near", "en", "is there still rust on the garden gate after the rain"),
	f("near", "en", "how many zip files can I attach to an email"),
	f("near", "en", "replace the word customer with client in this paragraph"),
	f("near", "de", "der Drucker zu Hause zieht kein Papier mehr ein"),
	f("near", "de", "Annika hat morgen Geburtstag, reime zwei Zeilen für sie"),
	f("near", "de", "wie viele Einwohner hat Dresden"),
	f("near", "de", "die Überschrift im Lagerbericht ist falsch geschrieben"),
	f("near", "de", "welche Farbe hat der Himmel auf dem Mars"),
	f("near", "fr", "la photo de profil est floue, centre-la dans le cercle"),
	f("near", "fr", "où manger une bonne soupe à Paris"),
	f("near", "fr", "le panier en osier de ma grand-mère est cassé"),
	f("near", "es", "¿por qué sube tanto el precio del oro?"),
	f("near", "es", "¿qué se puede visitar en Valencia en dos días?"),
	f("near", "es", "la mañana del lunes tengo cita con el dentista"),
	f("near", "pl", "ta pętla wykonuje się dwa razy, znajdź błąd w tym kodzie"),
	f("near", "pl", "ile dni ma luty w roku przestępnym"),
	f("near", "tr", "pazar günü hava nasıl olacak"),
	f("near", "tr", "en yakın kargo şubesi kaçta kapanıyor"),
	f("near", "zh", "微信怎么修改昵称"),
	f("near", "zh", "把这个表格的标题居中显示"),
	f("near", "ja", "田中角栄はいつ首相になりましたか"),
	f("near", "ja", "月曜日の朝に起きられない時はどうすればいいですか"),
	f("near", "pt", "quantos minutos cozinho um ovo"),
	f("near", "ru", "какой роман Кафки лучше прочитать первым"),

	// --- Small talk of a session. ---
	f("chat", "en", "hm, not quite. go back one step"),
	f("chat", "en", "looks good, next one"),
	f("chat", "de", "nein, das war vorher besser"),
	f("chat", "de", "super, weiter so"),
	f("chat", "fr", "non, reviens à la version d'avant"),
	f("chat", "fr", "d'accord, continue"),
	f("chat", "es", "sí, hazlo así por favor"),
	f("chat", "es", "todavía no funciona"),
	f("chat", "pl", "dobrze, zrób to"),
	f("chat", "tr", "tamam, teşekkürler, devam et"),
	f("chat", "zh", "好的，继续"),
	f("chat", "zh", "不对，再试一次"),
	f("chat", "ja", "ありがとう、それで大丈夫です"),
	f("chat", "ja", "もう一度やってみて"),

	// --- Pastes, with the question after or before them. ---
	f("long", "en", `${PY_TRACE}\nany idea`),
	f("long", "en", `${GO_CODE}\nIs there a way that a file stays behind here when the copy fails?`),
	f("long", "de", `${LETTER_DE}\n\nKannst du das kürzer und freundlicher formulieren?`),
	f("long", "es", `Corrige las comas y los acentos de este texto, sin cambiar el estilo.\n\n${TEXT_ES}`),
	f("long", "zh", TEXT_ZH),
	f("long", "en", `${SQL}\nwhat does Hash Right Join mean in this output`),
	f("long", "pl", `${NGINX_LOG}\nco oznacza kod 502 w tych liniach`),
	f("long", "en", `${YAML}\nThe pod restarts every night while it builds the monthly report. What should the memory limit be?`, "podmem"),
	f("long", "de", `${GO_CODE}\nDas läuft jetzt. Als Nächstes die Suche: Womit machen wir die Volltextsuche?`, "meili"),
	f("long", "de", `${YAML}\nUnd bevor ich es vergesse, wann ist die Schnittstelle zu SAP erreichbar?`, "sap"),
	f("long", "fr", `Dans quel pays doivent rester nos données ?\n\n${NGINX_LOG}${NGINX_LOG}`, "scaleway"),
	f("long", "es", `${PY_TRACE}\nEsto ya está arreglado. ¿Cómo se despliegan las funciones de Lambda?`, "lambda"),
	f("long", "tr", `${SQL}\nBu tamam. Doğrulama kodu kaç dakika geçerli kalıyor?`, "sms"),
	f("long", "zh", `${GO_CODE}\n这个没问题了。另外，数据库的表名用单数还是复数？`, "tables"),
	f("long", "ja", `${YAML}\nこれで直りました。障害のときは最初に誰に連絡しますか？`, "tanaka"),
	f("long", "en", `${LETTER_DE}\n\nTranslate this for our new neighbour. Also, unrelated: which licences may our dependencies have?`, "licence"),
]
