# ABR1 Resident & Management — Матрица 100 смартфонов для проверки Safe Area

> **Важное методологическое примечание:**
> 1. Данный перечень является **тестовой матрицей совместимости Safe Area**, составленной на основе публичных данных Counterpoint Research о лидерах мировых продаж 2025–2026 гг. (линейки iPhone 16/17, Samsung Galaxy A/S, Redmi 14C) и актуальных/предшествующих линеек производителей (Apple, Samsung, Google Pixel, Xiaomi/Redmi/POCO, OPPO, vivo, realme, HONOR, Huawei, Motorola). Он **не выдаётся за официальный «рейтинг Top 100»**, поскольку открытый глобальный поштучный рейтинг Top 100 отсутствует.
> 2. Для устройств без подтверждённого точного CSS viewport в конкретной ревизии прошивки / пользовательского масштаба (`Display Size` / zoom) указано `Unknown (зависит от настроек DPI/Zoom)` вместо вымышленных чисел.
> 3. **Разграничение эмуляции и реальных устройств:** все автоматизированные проверки в текущей среде выполнены в **Chromium Playwright (эмуляция CSS viewport, симуляция `--abr1-preview-safe-*` / `visualViewport`, без нативного аппаратного выреза iOS/Android)**. Физические тесты на реальных телефонах (`Safari iOS`, `Chrome Android`, `Samsung Internet`, `Android WebView`) в headless-среде **не выполнялись** и подлежат финальной проверке вручную на реальных устройствах владельца/QA.

## Классификация 10 тестовых категорий

1. **Компактные телефоны** (`1–10`)
2. **Стандартные телефоны** (`11–20`)
3. **Большие телефоны** (`21–30`)
4. **Устройства с Dynamic Island или вырезом (Notch)** (`31–42`)
5. **Android punch-hole (фронтальная камера в экране)** (`43–56`)
6. **Android с трёхкнопочной навигацией** (`57–66`)
7. **Android с жестовой навигацией (Gesture Nav)** (`67–76`)
8. **Foldable (складные устройства)** (`77–84`)
9. **Landscape (горизонтальная ориентация с боковыми Safe Area)** (`85–92`)
10. **Старые устройства и версии браузеров / WebView** (`93–100`)

---

## Полная таблица (100 устройств)

| # | Класс | Модель | ОС | Диагональ | Разрешение (px) | CSS viewport W | CSS viewport H | Тип выреза | Тип навигации | Предполагаемый режим запуска | Статус в данной среде |
|---:|---|---|---|---|---|---:|---:|---|---|---|---|
| 1 | 1. Компактные | Apple iPhone SE (3rd gen) | iOS 16–18 | 4.7" | 750×1334 | 375 | 667 | Без выреза (классические рамки) | Кнопка Home (без Home Indicator) | Safari iOS / PWA | Эмулировано (375×667) |
| 2 | 1. Компактные | Apple iPhone 13 mini | iOS 15–18 | 5.4" | 1080×2340 | 375 | 812 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS / PWA | Эмулировано (375×812) |
| 3 | 1. Компактные | Apple iPhone 12 mini | iOS 14–18 | 5.4" | 1080×2340 | 375 | 812 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS | Эмулировано (375×812) |
| 4 | 1. Компактные | Apple iPhone SE (2nd gen) | iOS 13–18 | 4.7" | 750×1334 | 375 | 667 | Без выреза | Кнопка Home | Safari iOS | Эмулировано (375×667) |
| 5 | 1. Компактные | Samsung Galaxy S25 | Android 15 | 6.2" | 1080×2340 | 360 | 780 | Punch-hole (центр) | Жесты / 3 кнопки Android | Chrome / Samsung Internet | Эмулировано (360×780) |
| 6 | 1. Компактные | Samsung Galaxy S24 | Android 14–15 | 6.2" | 1080×2340 | 360 | 780 | Punch-hole (центр) | Жесты / 3 кнопки Android | Chrome / Samsung Internet | Эмулировано (360×780) |
| 7 | 1. Компактные | Google Pixel 9 | Android 14–16 | 6.3" | 1080×2424 | Unknown (~412) | Unknown | Punch-hole (центр) | Жесты / 3 кнопки Android | Chrome Android | Эмулировано по классу |
| 8 | 1. Компактные | Xiaomi 15 | Android 15 | 6.36" | 1200×2670 | Unknown (~393–400) | Unknown | Punch-hole (центр) | Жесты / 3 кнопки Android | Chrome / Mi Browser | Эмулировано по классу |
| 9 | 1. Компактные | Xiaomi 14 | Android 14–15 | 6.36" | 1200×2670 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки Android | Chrome / Mi Browser | Эмулировано по классу |
| 10 | 1. Компактные | Samsung Galaxy A06 *(Counterpoint top-seller)* | Android 14–15 | 6.7" | 720×1600 | 360 | 800 | U-вырез (капля) | 3 кнопки / Жесты Android | Chrome / WebView | Эмулировано (360×800) |
| 11 | 2. Стандартные | Apple iPhone 16 *(Counterpoint #1 2025)* | iOS 18 | 6.1" | 1179×2556 | 393 | 852 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (393×852) |
| 12 | 2. Стандартные | Apple iPhone 17 *(Counterpoint 2026 leader)* | iOS 19 / 26 | 6.3" | Unknown | ~402 | ~874 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (402×874) |
| 13 | 2. Стандартные | Apple iPhone 16e *(Counterpoint 2025/26 top-10)* | iOS 18 | 6.1" | 1170×2532 | 390 | 844 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS / PWA | Эмулировано (390×844) |
| 14 | 2. Стандартные | Apple iPhone 15 | iOS 17–18 | 6.1" | 1179×2556 | 393 | 852 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (393×852) |
| 15 | 2. Стандартные | Apple iPhone 14 | iOS 16–18 | 6.1" | 1170×2532 | 390 | 844 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS / PWA | Эмулировано (390×844) |
| 16 | 2. Стандартные | Samsung Galaxy A16 5G *(Counterpoint top Android 2025)* | Android 14–15 | 6.7" | 1080×2340 | 360 | 780 | U-вырез | 3 кнопки / Жесты | Chrome / Samsung Internet | Эмулировано (360×780) |
| 17 | 2. Стандартные | Samsung Galaxy A17 *(Counterpoint 2026 series)* | Android 15–16 | Unknown | Unknown | ~360–412 | Unknown | Punch-hole / U-вырез | 3 кнопки / Жесты | Chrome / Samsung Internet | Эмулировано (360–412) |
| 18 | 2. Стандартные | Google Pixel 9a | Android 15 | 6.3" | 1080×2424 | Unknown (~412) | Unknown | Punch-hole (центр) | Жесты Android | Chrome Android | Эмулировано по классу |
| 19 | 2. Стандартные | Redmi Note 14 | Android 14–15 | 6.67" | 1080×2400 | 393 | 873 | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано (393×873) |
| 20 | 2. Стандартные | HONOR 200 | Android 14–15 | 6.7" | 1200×2664 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 21 | 3. Большие | Apple iPhone 16 Pro Max *(Counterpoint top-3)* | iOS 18 | 6.9" | 1320×2868 | 440 | 956 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (440×956) |
| 22 | 3. Большие | Apple iPhone 17 Pro Max *(Counterpoint 2026)* | iOS 19 / 26 | ~6.9" | Unknown | ~440 | ~956 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (440×956) |
| 23 | 3. Большие | Apple iPhone 16 Plus | iOS 18 | 6.7" | 1290×2796 | 430 | 932 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (430×932) |
| 24 | 3. Большие | Apple iPhone 15 Pro Max | iOS 17–18 | 6.7" | 1290×2796 | 430 | 932 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (430×932) |
| 25 | 3. Большие | Samsung Galaxy S25 Ultra *(Counterpoint top-10)* | Android 15 | 6.9" | 1440×3120 | 384–412 (зависит от QHD+/FHD+) | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано по классу |
| 26 | 3. Большие | Samsung Galaxy S26 Ultra *(Counterpoint 2026)* | Android 16 | Unknown | Unknown | Unknown (~384–412) | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано по классу |
| 27 | 3. Большие | Samsung Galaxy S25+ | Android 15 | 6.7" | 1440×3120 | Unknown (~384–412) | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано по классу |
| 28 | 3. Большие | Google Pixel 9 Pro XL | Android 14–16 | 6.8" | 1344×2992 | Unknown (~448 / 412) | Unknown | Punch-hole (центр) | Жесты Android | Chrome Android | Эмулировано по классу |
| 29 | 3. Большие | Redmi 14C *(Counterpoint top-10)* | Android 14 | 6.88" | 720×1640 | 360 | 820 | Каплевидный вырез | 3 кнопки / Жесты | Chrome / WebView | Эмулировано (360×820) |
| 30 | 3. Большие | realme GT 7 Pro | Android 15 | 6.78" | 1264×2780 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 31 | 4. Dynamic Island / Notch | Apple iPhone 16 Pro *(Counterpoint top-4)* | iOS 18 | 6.3" | 1206×2622 | 402 | 874 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (402×874) |
| 32 | 4. Dynamic Island / Notch | Apple iPhone 17 Pro *(Counterpoint 2026)* | iOS 19 / 26 | ~6.3" | Unknown | ~402 | ~874 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (402×874) |
| 33 | 4. Dynamic Island / Notch | Apple iPhone 15 Pro | iOS 17–18 | 6.1" | 1179×2556 | 393 | 852 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (393×852) |
| 34 | 4. Dynamic Island / Notch | Apple iPhone 14 Pro | iOS 16–18 | 6.1" | 1179×2556 | 393 | 852 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (393×852) |
| 35 | 4. Dynamic Island / Notch | Apple iPhone 14 Pro Max | iOS 16–18 | 6.7" | 1290×2796 | 430 | 932 | Dynamic Island | iOS Home Indicator | Safari iOS / PWA | Эмулировано (430×932) |
| 36 | 4. Dynamic Island / Notch | Apple iPhone 14 Plus | iOS 16–18 | 6.7" | 1284×2778 | 428 | 926 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS | Эмулировано (428×926) |
| 37 | 4. Dynamic Island / Notch | Apple iPhone 13 | iOS 15–18 | 6.1" | 1170×2532 | 390 | 844 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS / PWA | Эмулировано (390×844) |
| 38 | 4. Dynamic Island / Notch | Apple iPhone 13 Pro | iOS 15–18 | 6.1" | 1170×2532 | 390 | 844 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS | Эмулировано (390×844) |
| 39 | 4. Dynamic Island / Notch | Apple iPhone 13 Pro Max | iOS 15–18 | 6.7" | 1284×2778 | 428 | 926 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS | Эмулировано (428×926) |
| 40 | 4. Dynamic Island / Notch | Apple iPhone 12 | iOS 14–18 | 6.1" | 1170×2532 | 390 | 844 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS | Эмулировано (390×844) |
| 41 | 4. Dynamic Island / Notch | Huawei Pura 70 Pro | HarmonyOS / EMUI | 6.8" | 1260×2844 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Huawei Browser | Эмулировано по классу |
| 42 | 4. Dynamic Island / Notch | HONOR Magic6 Pro | MagicOS (Android 14–15) | 6.8" | 1280×2800 | Unknown | Unknown | Пилюля-вырез | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 43 | 5. Android punch-hole | Samsung Galaxy A55 5G | Android 14–15 | 6.6" | 1080×2340 | 360 | 780 | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано (360×780) |
| 44 | 5. Android punch-hole | Samsung Galaxy A56 5G | Android 15 | 6.7" | 1080×2340 | Unknown (~360) | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано по классу |
| 45 | 5. Android punch-hole | Samsung Galaxy A35 5G | Android 14–15 | 6.6" | 1080×2340 | 360 | 780 | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано (360×780) |
| 46 | 5. Android punch-hole | Google Pixel 8 | Android 14–15 | 6.2" | 1080×2400 | 412 | 915 | Punch-hole (центр) | Жесты Android | Chrome Android | Эмулировано (412×915) |
| 47 | 5. Android punch-hole | Google Pixel 8 Pro | Android 14–15 | 6.7" | 1344×2992 | Unknown (~448) | Unknown | Punch-hole (центр) | Жесты Android | Chrome Android | Эмулировано по классу |
| 48 | 5. Android punch-hole | Google Pixel 9 Pro | Android 14–16 | 6.3" | 1280×2856 | Unknown | Unknown | Punch-hole (центр) | Жесты Android | Chrome Android | Эмулировано по классу |
| 49 | 5. Android punch-hole | Xiaomi 14T Pro | Android 14–15 | 6.67" | 1220×2712 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 50 | 5. Android punch-hole | POCO X7 Pro | Android 15 | 6.67" | 1220×2712 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 51 | 5. Android punch-hole | POCO F6 | Android 14–15 | 6.67" | 1220×2712 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 52 | 5. Android punch-hole | OPPO Reno 13 Pro | Android 15 | 6.83" | 1272×2800 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 53 | 5. Android punch-hole | OPPO Find X8 Pro | Android 15 | 6.78" | 1264×2780 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 54 | 5. Android punch-hole | vivo X200 Pro | Android 15 | 6.78" | 1260×2800 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 55 | 5. Android punch-hole | vivo V40 | Android 14–15 | 6.78" | 1260×2800 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 56 | 5. Android punch-hole | Motorola Edge 50 Pro | Android 14–15 | 6.7" | 1220×2712 | Unknown | Unknown | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / WebView | Эмулировано по классу |
| 57 | 6. Android 3 кнопки | Samsung Galaxy A15 | Android 14–15 | 6.5" | 1080×2340 | 360 | 780 | U-вырез | 3 кнопки Android | Chrome / Samsung Internet | Эмулировано (360×780 + 48px nav) |
| 58 | 6. Android 3 кнопки | Samsung Galaxy A25 5G | Android 14–15 | 6.5" | 1080×2340 | 360 | 780 | U-вырез | 3 кнопки Android | Chrome / Samsung Internet | Эмулировано (360×780 + 48px nav) |
| 59 | 6. Android 3 кнопки | Samsung Galaxy A05s | Android 13–14 | 6.7" | 1080×2400 | 360 | 800 | U-вырез | 3 кнопки Android | Chrome / WebView | Эмулировано (360×800 + 48px nav) |
| 60 | 6. Android 3 кнопки | Redmi Note 13 | Android 13–14 | 6.67" | 1080×2400 | 393 | 873 | Punch-hole (центр) | 3 кнопки Android | Chrome / WebView | Эмулировано (393×873 + 48px nav) |
| 61 | 6. Android 3 кнопки | Redmi 13C | Android 13–14 | 6.74" | 720×1600 | 360 | 800 | Каплевидный вырез | 3 кнопки Android | Chrome / WebView | Эмулировано (360×800 + 48px nav) |
| 62 | 6. Android 3 кнопки | realme C67 | Android 14 | 6.72" | 1080×2400 | 360 | 800 | Punch-hole (центр) | 3 кнопки Android | Chrome / WebView | Эмулировано (360×800 + 48px nav) |
| 63 | 6. Android 3 кнопки | Motorola Moto G54 | Android 13–14 | 6.5" | 1080×2400 | Unknown | Unknown | Punch-hole (центр) | 3 кнопки Android | Chrome / WebView | Эмулировано по классу |
| 64 | 6. Android 3 кнопки | HONOR X7c | Android 14 | 6.77" | 720×1610 | Unknown | Unknown | Punch-hole (центр) | 3 кнопки Android | Chrome / WebView | Эмулировано по классу |
| 65 | 6. Android 3 кнопки | OPPO A3 Pro | Android 14 | 6.67" | 720×1604 | Unknown | Unknown | Punch-hole (центр) | 3 кнопки Android | Chrome / WebView | Эмулировано по классу |
| 66 | 6. Android 3 кнопки | vivo Y28 | Android 14 | 6.68" | 720×1608 | Unknown | Unknown | Punch-hole (центр) | 3 кнопки Android | Chrome / WebView | Эмулировано по классу |
| 67 | 7. Android жесты | Samsung Galaxy S24 Ultra | Android 14–15 | 6.8" | 1440×3120 | Unknown (~384–412) | Unknown | Punch-hole (центр) | Жесты Android | Chrome / Samsung Internet | Эмулировано по классу |
| 68 | 7. Android жесты | Samsung Galaxy S25 Edge / FE (S24 FE) | Android 14–15 | 6.7" | 1080×2340 | 360 | 780 | Punch-hole (центр) | Жесты Android | Chrome / Samsung Internet | Эмулировано (360×780 + gesture inset) |
| 69 | 7. Android жесты | Google Pixel 7a | Android 13–15 | 6.1" | 1080×2400 | 412 | 915 | Punch-hole (центр) | Жесты Android | Chrome Android | Эмулировано (412×915 + gesture inset) |
| 70 | 7. Android жесты | Google Pixel 8a | Android 14–15 | 6.1" | 1080×2400 | 412 | 915 | Punch-hole (центр) | Жесты Android | Chrome Android | Эмулировано (412×915 + gesture inset) |
| 71 | 7. Android жесты | Xiaomi 15 Ultra | Android 15 | 6.73" | 1440×3200 | Unknown | Unknown | Punch-hole (центр) | Жесты Android | Chrome / WebView | Эмулировано по классу |
| 72 | 7. Android жесты | Redmi Note 14 Pro+ 5G | Android 14–15 | 6.67" | 1220×2712 | Unknown | Unknown | Punch-hole (центр) | Жесты Android | Chrome / WebView | Эмулировано по классу |
| 73 | 7. Android жесты | POCO X6 Pro | Android 14–15 | 6.67" | 1220×2712 | Unknown | Unknown | Punch-hole (центр) | Жесты Android | Chrome / WebView | Эмулировано по классу |
| 74 | 7. Android жесты | realme 14 Pro+ | Android 15 | 6.83" | 1272×2800 | Unknown | Unknown | Punch-hole (центр) | Жесты Android | Chrome / WebView | Эмулировано по классу |
| 75 | 7. Android жесты | HONOR Magic7 Pro | Android 15 | 6.8" | 1280×2800 | Unknown | Unknown | Пилюля-вырез | Жесты Android | Chrome / WebView | Эмулировано по классу |
| 76 | 7. Android жесты | Motorola Razr 50 Ultra (внешний/основной) | Android 14–15 | 6.9" | 1080×2640 | Unknown | Unknown | Punch-hole | Жесты Android | Chrome Android | Эмулировано по классу |
| 77 | 8. Foldable | Samsung Galaxy Z Fold6 (Cover) | Android 14–15 | 6.3" | 968×2376 | ~344 | ~844 | Punch-hole (cover) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано (344×882) |
| 78 | 8. Foldable | Samsung Galaxy Z Fold6 (Inner Unfolded) | Android 14–15 | 7.6" | 1856×2160 | ~717 | ~840 | UDC (без видимого выреза) | Taskbar / Жесты | Chrome / Samsung Internet | Эмулировано (717×840) |
| 79 | 8. Foldable | Samsung Galaxy Z Fold5 (Cover & Inner) | Android 13–15 | 6.2" / 7.6" | 904×2316 / 1812×2176 | ~344 / ~717 | ~882 / ~840 | Punch-hole / UDC | Taskbar / Жесты | Chrome / Samsung Internet | Эмулировано (344 / 717) |
| 80 | 8. Foldable | Samsung Galaxy Z Flip6 (Inner) | Android 14–15 | 6.7" | 1080×2640 | 360 | 880 | Punch-hole (центр) | Жесты / 3 кнопки | Chrome / Samsung Internet | Эмулировано (360×880) |
| 81 | 8. Foldable | Google Pixel 9 Pro Fold (Cover & Inner) | Android 14–16 | 6.3" / 8.0" | 1080×2424 / 2076×2152 | Unknown | Unknown | Punch-hole | Жесты / Taskbar | Chrome Android | Эмулировано по классу |
| 82 | 8. Foldable | HONOR Magic V3 (Cover & Inner) | Android 14–15 | 6.43" / 7.92" | 1060×2376 / 2156×2344 | Unknown | Unknown | Punch-hole | Жесты / Taskbar | Chrome Android | Эмулировано по классу |
| 83 | 8. Foldable | Huawei Mate X6 (Inner) | HarmonyOS / EMUI | 7.93" | 2240×2440 | Unknown | Unknown | Punch-hole | Жесты | Huawei Browser | Эмулировано по классу |
| 84 | 8. Foldable | OPPO Find N3 (Inner) | Android 13–14 | 7.82" | 2268×2440 | Unknown | Unknown | Punch-hole | Жесты / Taskbar | Chrome / WebView | Эмулировано по классу |
| 85 | 9. Landscape | Apple iPhone 16 (Landscape) | iOS 18 | 6.1" | 2556×1179 | 852 | 393 | Dynamic Island слева/справа | iOS Home Indicator | Safari iOS / PWA | Эмулировано (852×393 + side insets) |
| 86 | 9. Landscape | Apple iPhone 16 Pro Max (Landscape) | iOS 18 | 6.9" | 2868×1320 | 956 | 440 | Dynamic Island слева/справа | iOS Home Indicator | Safari iOS / PWA | Эмулировано (956×440 + side insets) |
| 87 | 9. Landscape | Apple iPhone 14 (Landscape) | iOS 16–18 | 6.1" | 2532×1170 | 844 | 390 | Notch слева/справа | iOS Home Indicator | Safari iOS / PWA | Эмулировано (844×390 + side insets) |
| 88 | 9. Landscape | Apple iPhone SE 3 (Landscape) | iOS 16–18 | 4.7" | 1334×750 | 667 | 375 | Без боковых вырезов | Кнопка Home | Safari iOS | Эмулировано (667×375) |
| 89 | 9. Landscape | Samsung Galaxy S25 (Landscape) | Android 15 | 6.2" | 2340×1080 | 780 | 360 | Punch-hole сбоку | Нав. панель сбоку / снизу | Chrome / Samsung Internet | Эмулировано (780×360 + side insets) |
| 90 | 9. Landscape | Google Pixel 8 (Landscape) | Android 14–15 | 6.2" | 2400×1080 | 915 | 412 | Punch-hole сбоку | Жесты / 3 кнопки | Chrome Android | Эмулировано (915×412 + side insets) |
| 91 | 9. Landscape | Apple iPhone 16 RTL FA (Landscape) | iOS 18 | 6.1" | 2556×1179 | 852 | 393 | Dynamic Island + RTL `dir=rtl` | iOS Home Indicator | Safari iOS (FA RTL) | Эмулировано (852×393 + RTL + side insets) |
| 92 | 9. Landscape | Android 320px Ultra-narrow (480×320 Landscape fallback) | Android 12–15 | Unknown | Unknown | 480 | 320 | Punch-hole / Без выреза | 3 кнопки / Жесты | Chrome / WebView | Эмулировано (480×320) |
| 93 | 10. Старые устройства | Apple iPhone 11 | iOS 13–18 | 6.1" | 828×1792 | 414 | 896 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS 15–18 | Эмулировано (414×896) |
| 94 | 10. Старые устройства | Apple iPhone XR | iOS 12–18 | 6.1" | 828×1792 | 414 | 896 | Верхний вырез (Notch) | iOS Home Indicator | Safari iOS | Эмулировано (414×896) |
| 95 | 10. Старые устройства | Apple iPhone 8 | iOS 11–16 | 4.7" | 750×1334 | 375 | 667 | Без выреза | Кнопка Home | Старый Safari iOS 16 (fallback `100vh`) | Эмулировано (375×667) |
| 96 | 10. Старые устройства | Apple iPhone SE (1st gen, ширина 320px) | iOS 9–15 | 4.0" | 640×1136 | 320 | 568 | Без выреза | Кнопка Home | Старый Safari iOS 15 (`100vh`) | Эмулировано (320×568) |
| 97 | 10. Старые устройства | Samsung Galaxy A12 | Android 10–13 | 6.5" | 720×1600 | 360 | 800 | V-вырез | 3 кнопки Android | Chrome / старый WebView | Эмулировано (360×800) |
| 98 | 10. Старые устройства | Xiaomi Redmi Note 10 | Android 11–12 | 6.43" | 1080×2400 | 393 | 873 | Punch-hole (центр) | 3 кнопки / Жесты | Chrome / Android WebView | Эмулировано (393×873) |
| 99 | 10. Старые устройства | Huawei P30 Lite | Android 9–10 (EMUI) | 6.15" | 1080×2312 | 360 | 771 | Каплевидный вырез | 3 кнопки / Жесты | Старый WebView / Chrome | Эмулировано по классу |
| 100 | 10. Старые устройства | Android Narrow 320px (бюджетный / режим крупного шрифта) | Android 10–15 | ~5.0"–6.5" | Unknown | 320 | 640 | Без выреза / капля | 3 кнопки Android | WebView / Chrome | Эмулировано (320×640) |
