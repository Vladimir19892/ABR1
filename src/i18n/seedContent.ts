import { LanguageCode } from '../types/abr1';

export interface SeedAnnouncementTranslation {
  title: string;
  summary: string;
  body: string;
  attachmentName?: string;
}

export interface SeedDocumentTranslation {
  title: string;
  summary: string;
  previewParagraphs: { heading: string; text: string }[];
}

export interface SeedRequestTranslation {
  title: string;
  description: string;
  completionComment?: string;
  messages?: Record<string, string>;
  internalNotes?: Record<string, string>;
}

interface SeedLocaleBundle {
  announcements: Record<string, SeedAnnouncementTranslation>;
  documents: Record<string, SeedDocumentTranslation>;
  requests: Record<string, SeedRequestTranslation>;
}

export const SEED_CONTENT: Partial<Record<LanguageCode, SeedLocaleBundle>> = {
  tr: {
    announcements: {
      'ANN-1': {
        title: 'A Blok asansörünün planlı bakımı',
        summary: 'A Blok asansörünün teknik kontrolü ve halat denetimi 28 Kasım 10:00–11:30 saatleri arasında yapılacaktır. Çıkış planlarınızı buna göre yapmanızı rica ederiz.',
        body: 'Sayın A Blok malikleri ve sakinleri! 28 Kasım 2026 Cuma günü 10:00–11:30 saatleri arasında yetkili servis tarafından A Blok asansörünün aylık teknik kontrolü ve taşıyıcı halat denetimi yapılacaktır.\n\nBelirtilen saat aralığında asansör geçici olarak durdurulacaktır. Evden çıkış ve dönüş planlarınızda bu durumu dikkate almanızı rica ederiz.',
        attachmentName: 'Bakim_Takvimi_Asansor_A.pdf',
      },
      'ANN-2': {
        title: 'Havuz kış bakım modu',
        summary: '1 Aralık itibarıyla filtrasyon kış programına geçmektedir; şezlong alanı depoya kaldırılmıştır.',
        body: '1 Aralık 2026 itibarıyla ana açık havuz kış koruma ve periyodik filtrasyon moduna geçirilmektedir. Şezlonglar ve şemsiyeler bahar sezonuna kadar kapalı depoya alınmıştır.',
      },
      'ANN-3': {
        title: 'Yıllık kat malikleri kurulu gündemi',
        summary: '2027 yılı bütçesinin ve aylık aidat tarifelerinin onaylanması.',
        body: 'ABR1 kat malikleri yıllık olağan toplantısının ön gündemi yayımlandı: 2026 yılı faaliyet raporunun, cephe bakım planının ve 2027 yılı işletme bütçesinin onaylanması.',
      },
      'ANN-4': {
        title: 'A Blok ana elektrik panosu kontrolü',
        summary: 'Planlı termal kamera kontrolü dairelerde kesinti yapılmadan tamamlandı.',
        body: 'A Blok ana dağıtım panosunun planlı termal kamera teşhisi normal şekilde tamamlandı; herhangi bir arıza veya sapma tespit edilmedi.',
      },
    },
    documents: {
      'DOC-1': {
        title: 'ABR1 Site Yaşam ve İç Düzen Kuralları',
        summary: 'Alanya Beach Resort 1 malikleri ve kiracıları için resmî yönetmelik: sessizlik saatleri, havuz, asansör ve otopark kullanım kuralları.',
        previewParagraphs: [
          { heading: '1. Genel Hükümler', text: 'Bu kurallar Alanya Beach Resort 1 (Mahmutlar, Alanya) sitesindeki tüm kat malikleri, aile bireyleri ve kiracılar için bağlayıcıdır.' },
          { heading: '2. Sessizlik Saatleri ve Tadilat Çalışmaları', text: 'Gürültülü tadilat işlerine hafta içi 09:00–18:00 saatleri arasında, 13:00–14:30 arası zorunlu öğle arası verilerek izin verilir. Pazar günleri çalışma yasaktır.' },
          { heading: '3. Havuz ve Ortak Alanlar', text: '12 yaşından küçük çocukların havuzu yalnızca yetişkin refakatinde kullanmalarına izin verilir.' },
        ],
      },
      'DOC-2': {
        title: 'Kat Malikleri Yıllık Toplantı Tutanağı',
        summary: 'Bütçe oylama sonuçlarını içeren ABR1 2026-03 sayılı genel kurul tutanağı.',
        previewParagraphs: [
          { heading: 'Yeter Sayı ve Kararlar', text: 'Toplantıya 40 malikten 31’i katılmıştır (%77,5). Kararlar oy çokluğuyla kabul edilmiştir.' },
        ],
      },
      'DOC-3': {
        title: 'Aidat Tarifesi Kararı (2.400 ₺)',
        summary: '2026 mali yılı için onaylanmış aylık bakım aidatı tarifesi.',
        previewParagraphs: [
          { heading: 'Aylık Aidat Tutarı', text: 'Nisan 2026’dan itibaren her daire için aylık aidat tutarının 2.400,00 TRY olarak belirlenmesine karar verilmiştir.' },
        ],
      },
      'DOC-4': {
        title: '2026 Q3 Mali Raporu',
        summary: '2026 yılı 3. çeyreğine ait aidat tahsilatları, bakım giderleri ve site hesap bakiyelerini içeren ayrıntılı rapor.',
        previewParagraphs: [
          { heading: '3. Çeyrek Özeti', text: '265.600 ₺ tahsil edildi; asansör, havuz, ortak alan elektriği ve güvenlik için 199.500 ₺ harcandı.' },
        ],
      },
      'DOC-5': {
        title: 'A Blok Su Tesisatı Kontrol Tutanağı',
        summary: 'A Blok kolonlarının basınç ve çekvalf kontrolüne ait teknik tutanak.',
        previewParagraphs: [
          { heading: 'Mühendis Değerlendirmesi', text: 'Basınç normal seviyede (4.2 bar); ana kolonlarda kaçak tespit edilmemiştir.' },
        ],
      },
      'DOC-6': {
        title: 'Misafir Giriş İzni Başvuru Formu',
        summary: 'ABR1 site alanına misafir ve kiracıların geçici giriş izni için başvuru şablonu.',
        previewParagraphs: [
          { heading: 'Başvuru Talimatı', text: 'Misafirlerin ad-soyad ve konaklama tarihlerini doldurarak yöneticiye iletin veya talebe ekleyin.' },
        ],
      },
      'DOC-7': {
        title: 'Bakım Hizmeti Sözleşmesi',
        summary: 'Asansör ve hidrofor dairesi teknik bakımına ilişkin iç yüklenici sözleşmesi.',
        previewParagraphs: [
          { heading: 'Yüklenici', text: 'Alanya Teknik Servis Ltd. Geçerlilik süresi: 31.12.2027 tarihine kadar.' },
        ],
      },
    },
    requests: {
      '#ABR1-00245': {
        title: 'Mutfak lavabosu altında sızıntı',
        description: 'Mutfak musluğu açıldığında lavabo altındaki sifon bağlantısından belirgin şekilde su damlıyor. Dolap tabanında küçük bir su birikintisi oluşuyor. Conta ve dişli bağlantının kontrol edilmesini rica ederim.',
        completionComment: 'Sifon contası değiştirildi, bağlantı basınç altında kontrol edildi — sızıntı yok.',
        messages: {
          'M-1': 'Talebiniz alındı. Tesisatçı yarın 14:00–16:00 saatleri arasında gelecek. Evde biri olacak mı?',
          'M-2': 'Evet, 13:30’dan sonra dairede olacağım. Diafon çalışıyor.',
        },
        internalNotes: {
          'IN-1': 'Depodan 40 mm conta gerekli, malzeme maliyeti ~120,00 ₺ (site bakımı kapsamında).',
        },
      },
      '#ABR1-00249': {
        title: 'Hol aydınlatması yanmıyor',
        description: 'B Blok 4. kat asansör önündeki tavan armatürü yanıp sönüyor ve sönüyor.',
      },
      '#ABR1-00247': {
        title: 'Otopark yaya kapısı',
        description: 'Otopark tarafındaki kapının manyetik kilidi çipli anahtara ilk dokunuşta açılmıyor.',
      },
      '#ABR1-00241': {
        title: 'B Blok asansör sensörü',
        description: 'B Blok asansör kapısı fotoseli kapanırken gecikmeli tepki veriyor.',
      },
      '#ABR1-00239': {
        title: 'Filtre temizliği',
        description: 'Havuzun kuzey bölümündeki skimmer sesinin kontrol edilmesi.',
      },
      '#ABR1-00232': {
        title: 'Antre aydınlatma sigortasının değişimi',
        description: 'Klima ve antre aydınlatması birlikte açıldığında sigorta atıyordu.',
        completionComment: 'Yeni Schneider 16A sigorta takıldı, yük testi yapıldı.',
      },
      '#ABR1-00210': {
        title: 'Giriş kapısı hidroliğinin ayarı',
        description: 'A Blok asansör holü çıkış kapısı çok sert kapanıyordu.',
      },
    },
  },
  en: {
    announcements: {
      'ANN-1': {
        title: 'Scheduled Elevator Maintenance in Block A',
        summary: 'Technical inspection and cable check for Block A elevator will take place on 28 November from 10:00 to 11:30. Please plan accordingly.',
        body: 'Dear Block A owners and residents! On Friday, 28 November 2026, from 10:00 to 11:30, a certified contractor will carry out the monthly technical inspection and hoist cable check for Block A’s elevator.\n\nThe elevator will be temporarily out of service during this window. Please keep this in mind when planning departures and returns.',
        attachmentName: 'Maintenance_Schedule_Elevator_A.pdf',
      },
      'ANN-2': {
        title: 'Winter Pool Maintenance Schedule',
        summary: 'Starting 1 December, filtration switches to the winter schedule and sunbeds have been moved to storage.',
        body: 'From 1 December 2026, the main outdoor pool transitions to winter preservation and periodic filtration mode. Sunbeds and umbrellas have been stored indoors until the spring season.',
      },
      'ANN-3': {
        title: 'Annual Homeowners Meeting Agenda',
        summary: 'Approval of the 2027 budget and monthly dues rates.',
        body: 'The preliminary agenda for the ABR1 annual homeowners meeting has been published: approval of the 2026 annual report, facade capital repair plan, and 2027 maintenance budget.',
      },
      'ANN-4': {
        title: 'Block A Main Electrical Panel Inspection',
        summary: 'Scheduled thermal imaging diagnostics completed without apartment power outages.',
        body: 'Scheduled thermal imaging diagnostics of Block A’s main distribution panel were completed normally, with no anomalies detected.',
      },
    },
    documents: {
      'DOC-1': {
        title: 'ABR1 House Rules & Internal Regulations',
        summary: 'Official regulations for Alanya Beach Resort 1 owners and tenants: quiet hours, pool, elevator, and parking rules.',
        previewParagraphs: [
          { heading: '1. General Provisions', text: 'These rules are mandatory for all owners, their family members, and tenants of Alanya Beach Resort 1 (Mahmutlar, Alanya).' },
          { heading: '2. Quiet Hours & Renovation Work', text: 'Noisy renovation work is permitted on weekdays from 09:00 to 18:00 with a mandatory break from 13:00 to 14:30. Work is prohibited on Sundays.' },
          { heading: '3. Pool & Common Areas', text: 'Children under 12 may use the swimming pool only when accompanied by an adult.' },
        ],
      },
      'DOC-2': {
        title: 'Minutes of Annual Homeowners Meeting',
        summary: 'Minutes of ABR1 General Meeting No. 2026-03 with budget voting results.',
        previewParagraphs: [
          { heading: 'Quorum & Resolutions', text: '31 out of 40 owners attended the meeting (77.5%). Resolutions were passed by majority vote.' },
        ],
      },
      'DOC-3': {
        title: 'Monthly Dues Tariff Resolution (₺2,400)',
        summary: 'Approved monthly maintenance dues tariff for the 2026 financial year.',
        previewParagraphs: [
          { heading: 'Monthly Contribution Amount', text: 'Set the monthly dues at 2,400.00 TRY per apartment starting from April 2026.' },
        ],
      },
      'DOC-4': {
        title: 'Q3 2026 Financial Report',
        summary: 'Detailed report on dues collections, maintenance expenses, and complex account balances for Q3 2026.',
        previewParagraphs: [
          { heading: 'Q3 Summary', text: 'Collected ₺265,600; spent ₺199,500 on elevators, pool, common-area electricity, and security.' },
        ],
      },
      'DOC-5': {
        title: 'Block A Water Supply Inspection Certificate',
        summary: 'Technical report on pressure and check-valve inspection of Block A risers.',
        previewParagraphs: [
          { heading: 'Engineer Conclusion', text: 'Pressure is normal (4.2 bar); no leaks detected on main risers.' },
        ],
      },
      'DOC-6': {
        title: 'Guest Pass Application Form',
        summary: 'Application template for arranging temporary access for guests and tenants to ABR1.',
        previewParagraphs: [
          { heading: 'Submission Instructions', text: 'Fill in guest full names and stay dates and hand it to the manager or attach it to a request.' },
        ],
      },
      'DOC-7': {
        title: 'Maintenance Service Agreement',
        summary: 'Internal contractor agreement for technical maintenance of elevators and pump station.',
        previewParagraphs: [
          { heading: 'Contractor', text: 'Alanya Teknik Servis Ltd. Valid until 31.12.2027.' },
        ],
      },
    },
    requests: {
      '#ABR1-00245': {
        title: 'Leak under the kitchen sink',
        description: 'When opening the kitchen tap, water visibly drips from the trap joint under the sink. A small puddle collects at the bottom of the cabinet. Please inspect the seal and threaded connection.',
        completionComment: 'Trap gasket replaced, connection pressure-tested — no leaks.',
        messages: {
          'M-1': 'Request accepted. The plumber will visit tomorrow between 14:00 and 16:00. Will someone be home?',
          'M-2': 'Yes, I will be in the apartment after 13:30. The intercom is working.',
        },
        internalNotes: {
          'IN-1': 'Need a 40mm gasket from storage, material cost ~₺120.00 (charged to complex maintenance).',
        },
      },
      '#ABR1-00249': {
        title: 'Hallway light not working',
        description: 'On the 4th floor of Block B, the ceiling light near the elevator flickers and goes out.',
      },
      '#ABR1-00247': {
        title: 'Parking pedestrian gate',
        description: 'The magnetic lock on the parking-side gate does not respond on the first tap with the key fob.',
      },
      '#ABR1-00241': {
        title: 'Elevator B door sensor',
        description: 'The Block B elevator door photocell responds with a delay when closing.',
      },
      '#ABR1-00239': {
        title: 'Filter cleaning',
        description: 'Check skimmer noise on the north side of the pool.',
      },
      '#ABR1-00232': {
        title: 'Hallway lighting breaker replacement',
        description: 'The circuit breaker tripped whenever the AC and hallway lighting were turned on.',
        completionComment: 'Installed a new Schneider 16A breaker, load tested.',
      },
      '#ABR1-00210': {
        title: 'Entrance door closer adjustment',
        description: 'The exit door of Block A’s elevator lobby was closing too abruptly.',
      },
    },
  },
  uk: {
    announcements: {
      'ANN-1': {
        title: 'Планове обслуговування ліфта у Блоці A',
        summary: 'Технічний огляд та перевірка тросів ліфта Блоку A відбудуться 28 листопада з 10:00 до 11:30. Просимо врахувати при плануванні виходу.',
        body: 'Шановні власники та мешканці Блоку A! У п’ятницю, 28 листопада 2026 року, з 10:00 до 11:30 сертифікований підрядник проведе щомісячний технічний огляд та перевірку несучих тросів ліфта Блоку A.\n\nУ зазначений інтервал ліфт буде тимчасово зупинено. Просимо врахувати це під час планування виходу з дому та повернення.',
        attachmentName: 'Grafik_TO_Lift_A.pdf',
      },
      'ANN-2': {
        title: 'Зимовий режим обслуговування басейну',
        summary: 'З 1 грудня фільтрація працює за зимовим графіком, зона шезлонгів прибрана на зберігання.',
        body: 'З 1 грудня 2026 року основний відкритий басейн переводиться у зимовий режим консервації та періодичної фільтрації. Шезлонги та парасольки прибрано в закрите приміщення до весняного сезону.',
      },
      'ANN-3': {
        title: 'Порядок денний річних зборів власників',
        summary: 'Затвердження кошторису на 2027 рік і тарифів щомісячного айдату.',
        body: 'Опубліковано попередній порядок денний річних зборів власників ABR1: затвердження річного звіту за 2026 рік, плану капітального ремонту фасаду та кошторису обслуговування на 2027 рік.',
      },
      'ANN-4': {
        title: 'Перевірка ввідного електрощита Блоку A',
        summary: 'Планову тепловізійну діагностику виконано без відключення квартир.',
        body: 'Планову тепловізійну діагностику ввідного розподільчого щита Блоку A завершено у штатному режимі, відхилень не виявлено.',
      },
    },
    documents: {
      'DOC-1': {
        title: 'Правила проживання та внутрішнього розпорядку ABR1',
        summary: 'Офіційний регламент для власників і орендарів Alanya Beach Resort 1: режим тиші, правила користування басейном, ліфтами та паркінгом.',
        previewParagraphs: [
          { heading: '1. Загальні положення', text: 'Ці правила є обов’язковими для всіх власників, членів їхніх родин і орендарів житлового комплексу Alanya Beach Resort 1 (Mahmutlar, Alanya).' },
          { heading: '2. Режим тиші та ремонтні роботи', text: 'Шумні ремонтні роботи дозволені в будні дні з 09:00 до 18:00 з обов’язковою перервою з 13:00 до 14:30. У неділю роботи заборонені.' },
          { heading: '3. Басейн і місця загального користування', text: 'Користування басейном дітьми до 12 років допускається лише у супроводі дорослих.' },
        ],
      },
      'DOC-2': {
        title: 'Протокол річних зборів власників',
        summary: 'Протокол загальних зборів власників ABR1 № 2026-03 із результатами голосування щодо бюджету.',
        previewParagraphs: [
          { heading: 'Кворум та рішення', text: 'На зборах були присутні 31 із 40 власників (77.5%). Рішення ухвалено більшістю голосів.' },
        ],
      },
      'DOC-3': {
        title: 'Рішення щодо тарифу айдату (2 400 ₺)',
        summary: 'Затверджений тариф щомісячного обслуговування на 2026 фінансовий рік.',
        previewParagraphs: [
          { heading: 'Розмір щомісячного внеску', text: 'Встановити щомісячний айдат у розмірі 2 400,00 TRY з кожної квартири починаючи з квітня 2026 року.' },
        ],
      },
      'DOC-4': {
        title: 'Фінансовий звіт за Q3 2026',
        summary: 'Детальний звіт про надходження айдату, витрати на обслуговування та залишки на рахунку комплексу за 3 квартал 2026 року.',
        previewParagraphs: [
          { heading: 'Зведення за III квартал', text: 'Зібрано 265 600 ₺, витрачено 199 500 ₺ на ліфти, басейн, електроенергію місць загального користування та охорону.' },
        ],
      },
      'DOC-5': {
        title: 'Акт огляду систем водопостачання Блоку A',
        summary: 'Технічний акт перевірки тиску та зворотних клапанів стояків Блоку A.',
        previewParagraphs: [
          { heading: 'Висновок інженера', text: 'Тиск у нормі (4.2 bar), витоків на магістральних стояках не виявлено.' },
        ],
      },
      'DOC-6': {
        title: 'Бланк заяви на перепустку гостей',
        summary: 'Шаблон заяви для оформлення тимчасового доступу гостей та орендарів на територію ABR1.',
        previewParagraphs: [
          { heading: 'Інструкція з подання', text: 'Заповніть ПІБ гостей, дати перебування та передайте управителю або прикріпіть до заявки.' },
        ],
      },
      'DOC-7': {
        title: 'Договір з обслуговуючою компанією',
        summary: 'Внутрішній підрядний договір щодо технічного обслуговування ліфтів та насосної станції.',
        previewParagraphs: [
          { heading: 'Контрагент', text: 'Alanya Teknik Servis Ltd. Строк дії: до 31.12.2027.' },
        ],
      },
    },
    requests: {
      '#ABR1-00245': {
        title: 'Протікання під кухонною мийкою',
        description: 'При відкритті крана на кухні помітно капає вода зі з’єднання сифона під мийкою. На дні шафи збирається невелика калюжа. Прошу перевірити ущільнювач і різьбове з’єднання.',
        completionComment: 'Замінено прокладку сифона, з’єднання перевірено під тиском — протікань немає.',
        messages: {
          'M-1': 'Заявку прийнято. Сантехнік підійде завтра в інтервалі з 14:00 до 16:00. Підкажіть, чи буде хтось вдома?',
          'M-2': 'Так, я буду у квартирі після 13:30. Домофон працює.',
        },
        internalNotes: {
          'IN-1': 'Потрібна прокладка 40мм зі складу, вартість матеріалів ~120,00 ₺ (за рахунок обслуговування комплексу).',
        },
      },
      '#ABR1-00249': {
        title: 'Не горить світло в холі',
        description: 'На 4 поверсі в холі Блоку B блимає і гасне стельовий світильник біля ліфта.',
      },
      '#ABR1-00247': {
        title: 'Хвіртка паркінгу',
        description: 'Магнітний замок хвіртки з боку паркінгу не спрацьовує з першого дотику чип-ключем.',
      },
      '#ABR1-00241': {
        title: 'Датчик ліфта B',
        description: 'Фотоелемент дверей ліфта Блоку B спрацьовує із затримкою під час зачинення.',
      },
      '#ABR1-00239': {
        title: 'Очищення фільтра',
        description: 'Перевірити шум скімера в північній частині басейну.',
      },
      '#ABR1-00232': {
        title: 'Заміна автомата освітлення в передпокої',
        description: 'Вибивав автомат під час увімкнення кондиціонера та освітлення передпокою.',
        completionComment: 'Встановлено новий автомат Schneider 16A, навантаження перевірено.',
      },
      '#ABR1-00210': {
        title: 'Регулювання доводчика вхідних дверей',
        description: 'Двері на виході з ліфтового холу Блоку A зачинялися занадто різко.',
      },
    },
  },
  fa: {
    announcements: {
      'ANN-1': {
        title: 'سرویس دوره‌ای آسانسور بلوک A',
        summary: 'بازدید فنی و بررسی کابل‌های آسانسور بلوک A در تاریخ ۲۸ نوامبر از ساعت ۱۰:۰۰ تا ۱۱:۳۰ انجام خواهد شد. لطفاً در برنامه‌ریزی تردد خود لحاظ فرمایید.',
        body: 'مالکان و ساکنان محترم بلوک A! در روز جمعه ۲۸ نوامبر ۲۰۲۶، از ساعت ۱۰:۰۰ تا ۱۱:۳۰، پیمانکار مجاز بازرسی فنی ماهانه و کنترل کابل‌های نگهدارنده آسانسور بلوک A را انجام خواهد داد.\n\nدر این بازه زمانی آسانسور موقتاً متوقف خواهد بود. لطفاً هنگام برنامه‌ریزی خروج و بازگشت به منزل این موضوع را مد نظر داشته باشید.',
        attachmentName: 'Barnamaye_Service_Asansor_A.pdf',
      },
      'ANN-2': {
        title: 'حالت نگهداری زمستانی استخر',
        summary: 'از ۱ دسامبر تصفیه استخر طبق برنامه زمستانی انجام می‌شود و تخت‌های آفتاب به انبار منتقل شده‌اند.',
        body: 'از ۱ دسامبر ۲۰۲۶ استخر روباز اصلی وارد حالت نگهداری زمستانی و تصفیه دوره‌ای می‌شود. تخت‌های آفتاب و چترها تا فصل بهار در انبار سرپوشیده نگهداری می‌شوند.',
      },
      'ANN-3': {
        title: 'دستور جلسه مجمع سالانه مالکان',
        summary: 'تصویب بودجه سال ۲۰۲۷ و تعرفه شارژ ماهانه.',
        body: 'دستور جلسه اولیه مجمع سالانه مالکان ABR1 منتشر شد: تصویب گزارش سالانه ۲۰۲۶، برنامه تعمیر اساسی نما و بودجه نگهداری سال ۲۰۲۷.',
      },
      'ANN-4': {
        title: 'بررسی تابلو برق اصلی بلوک A',
        summary: 'عیب‌یابی حرارتی برنامه‌ریزی‌شده بدون قطع برق واحدها انجام شد.',
        body: 'عیب‌یابی حرارتی برنامه‌ریزی‌شده تابلو توزیع اصلی بلوک A به‌صورت عادی تکمیل شد و هیچ‌گونه ایرادی مشاهده نگردید.',
      },
    },
    documents: {
      'DOC-1': {
        title: 'آیین‌نامه سکونت و مقررات داخلی ABR1',
        summary: 'مقررات رسمی برای مالکان و مستأجران Alanya Beach Resort 1: ساعات سکوت، قوانین استفاده از استخر، آسانسورها و پارکینگ.',
        previewParagraphs: [
          { heading: '۱. مقررات عمومی', text: 'رعایت این مقررات برای تمامی مالکان، اعضای خانواده و مستأجران مجتمع مسکونی Alanya Beach Resort 1 (محمودلار، آلانیا) الزامی است.' },
          { heading: '۲. ساعات سکوت و تعمیرات', text: 'کارهای تعمیراتی پرصدا در روزهای کاری از ساعت ۰۹:۰۰ تا ۱۸:۰۰ با وقفه اجباری از ۱۳:۰۰ تا ۱۴:۳۰ مجاز است. کار در روز یکشنبه ممنوع است.' },
          { heading: '۳. استخر و مشاعات', text: 'استفاده از استخر برای کودکان زیر ۱۲ سال تنها با همراهی بزرگسال مجاز است.' },
        ],
      },
      'DOC-2': {
        title: 'صورتجلسه مجمع سالانه مالکان',
        summary: 'صورتجلسه مجمع عمومی مالکان ABR1 شماره 2026-03 همراه با نتایج رأی‌گیری بودجه.',
        previewParagraphs: [
          { heading: 'حد نصاب و مصوبات', text: 'در جلسه ۳۱ نفر از ۴۰ مالک (۷۷.۵٪) حضور داشتند. مصوبات با اکثریت آرا تصویب شد.' },
        ],
      },
      'DOC-3': {
        title: 'مصوبه تعرفه شارژ ماهانه (۲٬۴۰۰ ₺)',
        summary: 'تعرفه مصوب نگهداری ماهانه برای سال مالی ۲۰۲۶.',
        previewParagraphs: [
          { heading: 'مبلغ شارژ ماهانه', text: 'شارژ ماهانه از آوریل ۲۰۲۶ برای هر واحد به مبلغ ۲٬۴۰۰٫۰۰ TRY تعیین می‌گردد.' },
        ],
      },
      'DOC-4': {
        title: 'گزارش مالی سه‌ماهه سوم ۲۰۲۶',
        summary: 'گزارش تفصیلی دریافتی‌های شارژ، هزینه‌های نگهداری و مانده حساب مجتمع در سه‌ماهه سوم ۲۰۲۶.',
        previewParagraphs: [
          { heading: 'خلاصه سه‌ماهه سوم', text: 'مبلغ ۲۶۵٬۶۰۰ ₺ جمع‌آوری و مبلغ ۱۹۹٬۵۰۰ ₺ بابت آسانسور، استخر، برق مشاعات و نگهبانی هزینه شده است.' },
        ],
      },
      'DOC-5': {
        title: 'گزارش بازرسی سامانه آبرسانی بلوک A',
        summary: 'صورتجلسه فنی بررسی فشار و شیرهای یک‌طرفه لوله‌های اصلی بلوک A.',
        previewParagraphs: [
          { heading: 'نظر مهندس ناظر', text: 'فشار در حد استاندارد (4.2 bar) است و هیچ نشتی در لوله‌های اصلی مشاهده نشد.' },
        ],
      },
      'DOC-6': {
        title: 'فرم درخواست مجوز تردد مهمان',
        summary: 'نمونه درخواست برای صدور دسترسی موقت مهمانان و مستأجران به محوطه ABR1.',
        previewParagraphs: [
          { heading: 'راهنمای ارسال', text: 'نام و نام خانوادگی مهمانان و تاریخ اقامت را تکمیل کرده و به مدیر تحویل دهید یا به درخواست پیوست کنید.' },
        ],
      },
      'DOC-7': {
        title: 'قرارداد شرکت خدمات نگهداری',
        summary: 'قرارداد پیمانکاری داخلی جهت سرویس فنی آسانسورها و پمپ‌خانه.',
        previewParagraphs: [
          { heading: 'طرف قرارداد', text: 'Alanya Teknik Servis Ltd. مدت اعتبار: تا ۳۱/۱۲/۲۰۲۷.' },
        ],
      },
    },
    requests: {
      '#ABR1-00245': {
        title: 'نشتی زیر سینک آشپزخانه',
        description: 'هنگام باز کردن شیر آشپزخانه، آب از اتصال سیفون زیر سینک چکه می‌کند و کف کابینت کمی آب جمع می‌شود. لطفاً واشر و اتصال رزوه‌ای بررسی شود.',
        completionComment: 'واشر سیفون تعویض شد و اتصال تحت فشار بررسی گردید — نشتی وجود ندارد.',
        messages: {
          'M-1': 'درخواست ثبت شد. لوله‌کش فردا بین ساعت ۱۴:۰۰ تا ۱۶:۰۰ مراجعه می‌کند. آیا کسی در منزل حضور دارد؟',
          'M-2': 'بله، بعد از ساعت ۱۳:۳۰ در واحد هستم. آیفون کار می‌کند.',
        },
        internalNotes: {
          'IN-1': 'واشر ۴۰ میلی‌متری از انبار لازم است، هزینه قطعات حدود ۱۲۰٫۰۰ ₺ (از محل نگهداری مجتمع).',
        },
      },
      '#ABR1-00249': {
        title: 'چراغ راهرو روشن نمی‌شود',
        description: 'در طبقه ۴ راهروی بلوک B چراغ سقفی کنار آسانسور چشمک می‌زند و خاموش می‌شود.',
      },
      '#ABR1-00247': {
        title: 'درب عابر پارکینگ',
        description: 'قفل مغناطیسی درب سمت پارکینگ با اولین تماس تگ کلیدی باز نمی‌شود.',
      },
      '#ABR1-00241': {
        title: 'سنسور آسانسور بلوک B',
        description: 'چشم الکترونیکی درب آسانسور بلوک B هنگام بسته شدن با تأخیر عمل می‌کند.',
      },
      '#ABR1-00239': {
        title: 'تمیزکاری فیلتر',
        description: 'بررسی صدای غیرعادی اسکیمر در بخش شمالی استخر.',
      },
      '#ABR1-00232': {
        title: 'تعویض فیوز روشنایی راهرو',
        description: 'هنگام روشن کردن کولر و روشنایی ورودی، فیوز قطع می‌شد.',
        completionComment: 'فیوز جدید Schneider 16A نصب و تحت بار آزمایش شد.',
      },
      '#ABR1-00210': {
        title: 'تنظیم آرام‌بند درب ورودی',
        description: 'درب خروجی لابی آسانسور بلوک A بیش از حد محکم بسته می‌شد.',
      },
    },
  },
  bs: {
    announcements: {
      'ANN-1': {
        title: 'Planirano održavanje lifta u Bloku A',
        summary: 'Tehnički pregled i provjera sajli lifta Bloka A održat će se 28. novembra od 10:00 do 11:30. Molimo da to uzmete u obzir pri planiranju izlaska.',
        body: 'Poštovani vlasnici i stanari Bloka A! U petak, 28. novembra 2026. godine, od 10:00 do 11:30 ovlašteni servis će izvršiti mjesečni tehnički pregled i provjeru nosivih sajli lifta Bloka A.\n\nU navedenom terminu lift će biti privremeno zaustavljen. Molimo da ovo uzmete u obzir pri planiranju izlaska i povratka kući.',
        attachmentName: 'Raspored_Odrzavanja_Lift_A.pdf',
      },
      'ANN-2': {
        title: 'Zimski režim održavanja bazena',
        summary: 'Od 1. decembra filtracija radi po zimskom rasporedu, a ležaljke su sklonjene u skladište.',
        body: 'Od 1. decembra 2026. godine glavni otvoreni bazen prelazi u zimski režim konzervacije i periodične filtracije. Ležaljke i suncobrani su sklonjeni u zatvoreni prostor do proljetne sezone.',
      },
      'ANN-3': {
        title: 'Dnevni red godišnje skupštine vlasnika',
        summary: 'Usvajanje budžeta za 2027. godinu i tarifa mjesečnog aidata.',
        body: 'Objavljen je preliminarni dnevni red godišnje skupštine vlasnika ABR1: usvajanje godišnjeg izvještaja za 2026. godinu, plana kapitalnog održavanja fasade i budžeta za 2027. godinu.',
      },
      'ANN-4': {
        title: 'Provjera glavnog elektro-ormara Bloka A',
        summary: 'Planirana termovizijska dijagnostika izvršena je bez isključenja stanova.',
        body: 'Planirana termovizijska dijagnostika glavnog razvodnog ormara Bloka A završena je u redovnom režimu, bez utvrđenih odstupanja.',
      },
    },
    documents: {
      'DOC-1': {
        title: 'Kućni red i pravila boravka ABR1',
        summary: 'Zvanični pravilnik za vlasnike i zakupce Alanya Beach Resort 1: vrijeme tišine, pravila korištenja bazena, liftova i parkinga.',
        previewParagraphs: [
          { heading: '1. Opće odredbe', text: 'Ova pravila su obavezna za sve vlasnike, članove njihovih porodica i zakupce stambenog kompleksa Alanya Beach Resort 1 (Mahmutlar, Alanya).' },
          { heading: '2. Vrijeme tišine i radovi', text: 'Bučni radovi su dozvoljeni radnim danima od 09:00 do 18:00 uz obaveznu pauzu od 13:00 do 14:30. Nedjeljom su radovi zabranjeni.' },
          { heading: '3. Bazen i zajedničke prostorije', text: 'Korištenje bazena djeci mlađoj od 12 godina dozvoljeno je isključivo uz pratnju odraslih.' },
        ],
      },
      'DOC-2': {
        title: 'Zapisnik godišnje skupštine vlasnika',
        summary: 'Zapisnik opće skupštine vlasnika ABR1 br. 2026-03 s rezultatima glasanja o budžetu.',
        previewParagraphs: [
          { heading: 'Kvorum i odluke', text: 'Skupštini je prisustvovalo 31 od 40 vlasnika (77,5%). Odluke su donesene većinom glasova.' },
        ],
      },
      'DOC-3': {
        title: 'Odluka o tarifi aidata (2.400 ₺)',
        summary: 'Usvojena tarifa mjesečnog održavanja za 2026. finansijsku godinu.',
        previewParagraphs: [
          { heading: 'Iznos mjesečne naknade', text: 'Utvrđuje se mjesečni aidat u iznosu od 2.400,00 TRY po stanu počevši od aprila 2026. godine.' },
        ],
      },
      'DOC-4': {
        title: 'Finansijski izvještaj za Q3 2026',
        summary: 'Detaljan izvještaj o prihodima od aidata, troškovima održavanja i stanju računa kompleksa za 3. kvartal 2026. godine.',
        previewParagraphs: [
          { heading: 'Sažetak za III kvartal', text: 'Prikupljeno je 265.600 ₺, utrošeno 199.500 ₺ na liftove, bazen, električnu energiju zajedničkih prostora i osiguranje.' },
        ],
      },
      'DOC-5': {
        title: 'Zapisnik o pregledu vodovoda Bloka A',
        summary: 'Tehnički zapisnik provjere pritiska i nepovratnih ventila vertikala Bloka A.',
        previewParagraphs: [
          { heading: 'Zaključak inženjera', text: 'Pritisak je uredan (4.2 bar), curenja na glavnim vertikalama nisu utvrđena.' },
        ],
      },
      'DOC-6': {
        title: 'Obrazac prijave za propusnicu gostiju',
        summary: 'Šablon zahtjeva za izdavanje privremenog pristupa gostima i zakupcima na teritoriju ABR1.',
        previewParagraphs: [
          { heading: 'Uputstvo za predaju', text: 'Popunite ime i prezime gostiju, datume boravka i predajte upravniku ili priložite uz zahtjev.' },
        ],
      },
      'DOC-7': {
        title: 'Ugovor s kompanijom za održavanje',
        summary: 'Interni ugovor za tehničko održavanje liftova i pumpne stanice.',
        previewParagraphs: [
          { heading: 'Izvođač', text: 'Alanya Teknik Servis Ltd. Rok važenja: do 31.12.2027.' },
        ],
      },
    },
    requests: {
      '#ABR1-00245': {
        title: 'Curenje ispod kuhinjskog sudopera',
        description: 'Kada se otvori slavina u kuhinji, primjetno kapa voda sa spoja sifona ispod sudopera. Na dnu ormarića skuplja se manja lokva. Molim provjeru zaptivke i navojnog spoja.',
        completionComment: 'Zamijenjena zaptivka sifona, spoj ispitan pod pritiskom — nema curenja.',
        messages: {
          'M-1': 'Zahtjev je zaprimljen. Vodoinstalater će doći sutra između 14:00 i 16:00. Hoće li neko biti kod kuće?',
          'M-2': 'Da, bit ću u stanu poslije 13:30. Interfon radi.',
        },
        internalNotes: {
          'IN-1': 'Potrebna zaptivka 40mm iz skladišta, trošak materijala ~120,00 ₺ (na teret održavanja kompleksa).',
        },
      },
      '#ABR1-00249': {
        title: 'Ne radi svjetlo u hodniku',
        description: 'Na 4. spratu u hodniku Bloka B treperi i gasi se plafonska rasvjeta kod lifta.',
      },
      '#ABR1-00247': {
        title: 'Pješačka kapija parkinga',
        description: 'Magnetna brava kapije sa strane parkinga ne reaguje na prvi dodir čip-ključem.',
      },
      '#ABR1-00241': {
        title: 'Senzor lifta B',
        description: 'Fotoćelija vrata lifta Bloka B reaguje sa zakašnjenjem pri zatvaranju.',
      },
      '#ABR1-00239': {
        title: 'Čišćenje filtera',
        description: 'Provjeriti buku skimera u sjevernom dijelu bazena.',
      },
      '#ABR1-00232': {
        title: 'Zamjena osigurača rasvjete u predsoblju',
        description: 'Osigurač je izbacivao pri uključivanju klima-uređaja i rasvjete predsoblja.',
        completionComment: 'Ugrađen novi osigurač Schneider 16A, opterećenje provjereno.',
      },
      '#ABR1-00210': {
        title: 'Podešavanje automata ulaznih vrata',
        description: 'Vrata na izlazu iz lift-hola Bloka A zatvarala su se previše naglo.',
      },
    },
  },
};
