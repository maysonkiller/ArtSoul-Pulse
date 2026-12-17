# Будильник из Safari на iPhone · Clock handoff from Safari

## Русский

**Если будильник нужен сейчас**, попросите Siri «Установи будильник на завтра на пять утра». Откройте **Часы → Будильники**, проверьте 05:00, включённый переключатель, отсутствие повтора и звук. В Pulse можно отдельно посмотреть остаток времени на сон.

Чтобы запускать системный будильник из веб-версии Pulse, один раз создайте быструю команду на своём iPhone. Ссылка запускает уже сохранённую команду и передаёт только местное время в формате `HH:mm`. Браузер не видит, создали ли вы будильник.

### Настройка

1. В приложении **Быстрые команды** нажмите **+** и назовите команду **Pulse Alarm** латиницей с одним пробелом. Если такое имя уже есть, сначала проверьте действия существующей команды.
2. Добавьте **Показать оповещение**. Напишите «Создать будильник на …?» и вместо многоточия вставьте переменную **Входные данные команды**. Для выбора переменной нажмите и удерживайте поле. Оставьте кнопку отмены включённой. Запустить команду по имени могут и другие приложения.
3. Ниже добавьте действие приложения **Часы** для создания будильника (*Create Alarm*, в некоторых переводах «Добавить будильник»). В поле времени выберите ту же переменную **Входные данные команды**. Назовите будильник Pulse. Оставьте повтор выключенным.
4. Если ваша версия iOS не принимает текст в поле времени, выберите **Спрашивать каждый раз** и укажите показанное время вручную. Не сохраняйте постоянное время в команде.

### Проверка

В Safari откройте Pulse и скажите «Разбуди меня через пять минут». Проверьте дату и отсчёт. Запустите **Pulse Alarm** из Pulse и сначала нажмите «Отмена» в оповещении. Убедитесь, что в «Часах» ничего не появилось. Затем повторите с новым временем, подтвердите один раз, сверьте будильник в «Часах» и дождитесь звонка с заблокированным экраном. До реальной проверки оставьте резервный будильник. При ошибке сначала проверьте список, чтобы избежать дублей.

**Как учитывается завтра.** В 21:30 17 декабря 2026 года фраза «Поставь будильник на 5 утра на завтра» означает 05:00 18 декабря. Если местное время не переводится, на сон остаётся 7 часов 30 минут. В 04:00 17 декабря ближайшие 05:00 наступят ещё 17 декабря. Для подъёма 18 декабря дождитесь, пока пройдут сегодняшние 05:00, и заново откройте расчёт. Обычная передача в «Часы» не передаёт календарную дату. При смене часового пояса, переводе часов или задержке подтверждения пересчитайте время. Не подтверждайте просроченную команду.

[Инструкция Apple по будильникам](https://support.apple.com/ru-ru/guide/iphone/iph2909d3a74/ios) · [Переменные](https://support.apple.com/ru-ru/guide/shortcuts/apdd2b316022/ios) · [Оповещение](https://support.apple.com/ru-ru/guide/shortcuts/apdb9661c761/ios) · [Запуск из URL](https://support.apple.com/ru-ru/guide/shortcuts/apd624386f42/ios)

## English

**Need the alarm right away?** Ask Siri to set an alarm for 5 AM tomorrow. Check the time, AM/PM, enabled switch, repeat setting and sound in **Clock → Alarms**. Pulse can show the sleep countdown separately.

### One-time setup

1. In **Shortcuts**, tap **+** and name the shortcut **Pulse Alarm** with one space. If it already exists, inspect its actions first.
2. Add **Show Alert** with “Create an alarm for …?” Replace the ellipsis with the **Shortcut Input** variable by touching and holding the field. Keep the Cancel button enabled. Other apps can invoke the same shortcut.
3. Add **Clock → Create Alarm** below the alert. Touch and hold the time field to select **Shortcut Input** again. Label the alarm Pulse and leave Repeat off. If your iOS version cannot interpret the text, use **Ask Each Time** and enter the displayed time manually. Avoid a fixed time in the shortcut.

### Verify on your phone

In Safari, ask Pulse “Wake me up in five minutes”. Check the date and countdown. Launch **Pulse Alarm** from Pulse and cancel the first alert. Check Clock for unintended changes. Repeat with a fresh time, approve once, verify the alarm in Clock and wait for it to ring with the phone locked. Keep a backup until tested. Check for an existing alarm before retrying.

The link runs a saved shortcut. The only input is local 24-hour time, such as `05:00`. Safari cannot verify the result. At 9:30 PM on December 17, 2026, the next 5 AM falls on December 18, seven and a half hours later without a clock change. At 4 AM on December 17 the next 5 AM still falls on December 17. To set tomorrow’s 5 AM in Clock in that case, wait until today’s 5 AM has passed and recalculate. Review the date again after travel, a clock change or any delay.

### Example URL

```text
shortcuts://run-shortcut?name=Pulse%20Alarm&input=text&text=05%3A00
```

[Apple Clock](https://support.apple.com/guide/iphone/iph2909d3a74/ios) · [Shortcut Input](https://support.apple.com/guide/shortcuts/apdd2b316022/ios) · [Show Alert](https://support.apple.com/guide/shortcuts/apdb9661c761/ios) · [URL scheme](https://support.apple.com/guide/shortcuts/apd624386f42/ios)
