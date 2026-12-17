# Pulse 0.5 на iPhone

[English](#english) · [Инструкция для Safari](iphone-alarm-shortcut.md) · [Сборка из кода](../ios/README.md)

Для настоящего системного будильника Pulse нужны **iOS 26 или новее**, подписанное приложение и разрешение на будильники. Проверьте версию в **Настройки → Основные → Об этом устройстве**. Поддержка остальных разделов начинается с iOS 17.

## Что скачать

Выберите файл ниже либо откройте [выпуск Pulse 0.5](https://github.com/maysonkiller/ArtSoul-Pulse/releases/tag/v0.5.0-preview). Для установки достаточно одного подходящего файла. У первой сборки IPA в iOS отображается версия 1.0 (1). На физическом iPhone звонок пока не проверен.

| Файл | Для чего нужен |
| --- | --- |
| [Pulse-iOS-0.5-Xcode.zip](https://raw.githubusercontent.com/maysonkiller/ArtSoul-Pulse/d590e4945a746cadf79fb6ab62820bd51256377a/Pulse-iOS-0.5-Xcode.zip) | Готовый проект для Mac. Можно выбрать свою команду разработчика и сразу собрать на устройстве. |
| [Pulse-iOS-0.5-unsigned.ipa](https://raw.githubusercontent.com/maysonkiller/ArtSoul-Pulse/d590e4945a746cadf79fb6ab62820bd51256377a/Pulse-iOS-0.5-unsigned.ipa) | Готовый исполняемый файл ARM64 для iPhone. Требует подписи с профилем, подходящим для вашего устройства. |
| [Pulse-iOS-0.5-Simulator.zip](https://raw.githubusercontent.com/maysonkiller/ArtSoul-Pulse/d590e4945a746cadf79fb6ab62820bd51256377a/Pulse-iOS-0.5-Simulator.zip) | Только для симулятора iOS в Xcode. |

Открытие IPA в Safari или «Файлах» не установит приложение. При отсутствии компьютера используйте [режим Safari с быстрой командой](iphone-alarm-shortcut.md). Домашний значок добавляется через «Поделиться» → «На экран Домой». Сам по себе он не даёт веб-странице доступ к AlarmKit.

## Mac и Xcode

1. Распакуйте Pulse-iOS-0.5-Xcode.zip. Сохраните рядом папки ios и www. Откройте **ios/Pulse.xcodeproj** в Xcode 26 или новее.
2. В **Xcode → Settings → Accounts** добавьте свой Apple Account. Выберите проект Pulse, цель Pulse и вкладку **Signing & Capabilities**. Включите автоматическую подпись, укажите свою Personal Team и уникальный Bundle Identifier.
3. Подключите iPhone и подтвердите доверие к своему Mac. Если устройство запрашивает [режим разработчика](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device), включите его на телефоне. Выберите iPhone в Xcode и нажмите **Run**.
4. Бесплатная [Personal Team](https://developer.apple.com/help/account/basics/about-your-developer-account/) выдаёт профиль на семь дней. Пересоберите приложение до истечения профиля. Для [TestFlight](https://developer.apple.com/testflight/) нужен отдельный процесс распространения через Apple Developer Program и App Store Connect. Этот релиз не содержит приглашения в TestFlight.

## Windows и личная подпись

Для компьютера с Windows возможен сторонний вариант через [AltStore Classic и AltServer](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows). Это отдельный продукт. Его совместимость с вашим устройством, версией iOS и Pulse здесь не проверялась. Изучите условия и требования, прежде чем предоставлять стороннему ПО доступ к учётной записи. Не передавайте пароли, двухфакторные коды и ключи в чат. Не загружайте приложение на неизвестные сайты для подписи.

Если вы уже используете AltStore Classic, сохраните IPA в «Файлы» на iPhone. Откройте [My Apps](https://faq.altstore.io/altstore-classic/your-altstore), выберите **+** и укажите файл. Нужен доступ к вашему AltServer для личной подписи и обновлений. Следите за сроком действия подписи. Если хотите использовать только инструменты Apple, выберите Xcode.

## Проверка, прежде чем доверить подъём

1. Разблокируйте устройство и откройте Pulse. Выберите микрофон или напишите «Разбуди меня через пять минут». В диалоге нажмите карточку проверки.
2. Сверьте дату, год и время. В нативной версии подтвердите создание и разрешите будильники. Проверьте, что запись появилась в «Будильниках Pulse». Такие будильники принадлежат Pulse и управляются отдельно от приложения «Часы».
3. Заблокируйте телефон и дождитесь звонка. До проверки используйте второй будильник в «Часах».
4. Для проверки даты произнесите «Поставь будильник на 5 утра на завтра». При местной дате 17 декабря 2026 года ожидается **18 декабря 2026 года, 05:00**. Если сейчас 21:30, на сон остаётся **07:30:00**. В 04:55 17 декабря до того же подъёма остаётся **24:05:00**. Открытие карточки после полуночи не переводит время на 19 декабря.

## English

Use a signed install on iOS 26 or newer for AlarmKit. Download the appropriate file from [Pulse 0.5](https://github.com/maysonkiller/ArtSoul-Pulse/releases/tag/v0.5.0-preview). The initial IPA displays 1.0 (1). A real iPhone ring test is still needed. On macOS, extract Pulse-iOS-0.5-Xcode.zip and open ios/Pulse.xcodeproj alongside www. Select a Personal Team in Signing & Capabilities, set a unique bundle identifier and run on the connected iPhone. A free personal profile requires renewal after seven days. The unsigned IPA needs a compatible signature and provisioning profile before it can run on a phone. The simulator archive is for Xcode only.

Test “Wake me up in five minutes”, review the timestamp, allow alarms and verify the entry under Pulse alarms. Lock the phone and check that it rings. Keep a separate backup until verified. In Safari, use the [one-time Clock shortcut setup](iphone-alarm-shortcut.md).
