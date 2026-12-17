# Pulse · Формы

Дополнительное расширение WebExtensions MV3. Работает отдельно от приложения, не получает его ключи, PIN или журнал. Для заполнения используется только текущая вкладка. Расширение нужно установить отдельно. Интерфейс следует языку браузера. Для русского языка используется русский перевод, для остальных — английский. При упаковке сохраните каталог `_locales`.

## Pulse · Forms in English

The extension uses your browser language independently of Pulse. Install the entire `extension` directory, including `_locales`. In Chromium use **Load unpacked** on `chrome://extensions` in developer mode. In Firefox use **Load Temporary Add-on** under **This Firefox** on `about:debugging`. Mobile distribution requires separate signing.

1. Open a trusted HTTPS form and scroll until all intended fields and labels are visible. Choose **Pulse · Forms** from your browser extensions.
2. Paste the draft, for example `{"site":"https://example.org/form","fields":{"Name":"Anna","City":"Warsaw"}}`. Only plain, empty text fields with approved labels are supported.
3. Choose **Review fields**, check the exact address and each value, then select **Fill fields** within a minute or **Cancel**. Review the page before submitting it yourself.

**The site can read or save values as soon as the extension fills them.** Keep passwords, payment details, verification codes and confidential information out of drafts. The operating system clipboard is outside the Pulse vault.

## Как заполнить форму

1. Откройте доверенную HTTPS-страницу с анкетой. Прокрутите её так, чтобы нужные подписи и пустые поля были видны одновременно.
2. Скопируйте подготовленное в Pulse заявление. В меню браузера выберите «Pulse · Формы» и вставьте JSON. Адрес и подписи должны совпадать с настоящей страницей. Пример структуры для вымышленной формы

   ```json
   {"site":"https://example.org/form","fields":{"Имя":"Анна","Город":"Варшава"}}
   ```

3. Нажмите «Проверить поля». Сверьте полный адрес и каждое значение. В течение минуты выберите «Заполнить поля» или «Отмена». Перед отправкой проверьте форму на сайте.

**Сайт может прочитать, сохранить или отправить данные сразу после заполнения.** Расширение само не отправляет форму и не вызывает события ввода. Проверки выявляют только известные признаки защищённых форм. Не используйте расширение на страницах входа, оплаты, банков, для паспортных данных, кодов и любых секретов. Текст в системном буфере обмена остаётся вне защиты Pulse.

## Установка для разработки

- В настольном Chromium откройте `chrome://extensions`, включите режим разработчика и загрузите папку `extension` как распакованное расширение, если это разрешено политикой вашего браузера.
- В Firefox 140+ на компьютере используйте `about:debugging` → «Этот Firefox» → «Загрузить временное дополнение» → `extension/manifest.json`.
- Для Firefox Android 142+ манифест содержит `gecko_android`. Тестировать на своём устройстве можно из каталога `extension` командой `web-ext run --target=firefox-android --android-device=<идентификатор>` при настроенном ADB. Для обычной установки нужна подпись Mozilla. [Инструкция Mozilla](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/)
- Для Safari на Mac с Xcode упакуйте папку `extension` как Safari Web Extension с целью iOS, проверьте предупреждения совместимости, подпишите и установите приложение-контейнер. В настройках Safari разрешите расширение только на выбранной странице. Сверьте поддержку `activeTab`, `scripting.executeScript` и повторной проверки полей до использования. [Упаковка для Safari](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)

## Ограничения

Поддерживаются до 10 обычных текстовых полей с явными HTML-подписями `label` внутри одной формы. Значение до 300 знаков, без переносов строк и последовательностей из четырёх цифр. Для русского языка разрешены Имя, Фамилия, Город, Тема, Сообщение, Название, Организация. Английские, украинские и польские варианты перечислены в `allowed` внутри `popup.js`. Иные подписи, совпадения с несколькими полями, уже заполненные поля, iframe, адреса с параметрами и формы с отправкой на другой источник блокируются. Некоторые сайты с динамическими формами могут сбросить значение.

## Проверка

Нужны Node.js, пакет `playwright` и Chromium. Запустите `node test.cjs`. Если Chromium установлен в другом месте, задайте переменную `CHROMIUM` с путём к исполняемому файлу.

Тест использует реальный Chromium с локальными HTML-страницами и имитацией API вкладок и запуска скрипта. Проверяет предпросмотр, отмену, заполнение, отсутствие отправки, отказы при смене страницы или формы, скрытых и чувствительных полях. Загрузка самого расширения в данной среде запрещена политикой браузера. Подпись, установка и испытания на мобильных устройствах не выполнялись.
