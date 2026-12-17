# Pulse 0.6

**iPhone** · [Откройте Pulse в Safari](https://maysonkiller.github.io/ArtSoul-Pulse/?open=install). Нажмите «Поделиться» и «На экран Домой». Файл IPA для этого не нужен.

**Android** · [Connected с экспериментальным входом через ChatGPT](https://raw.githubusercontent.com/maysonkiller/ArtSoul-Pulse/e37859f2a252609289d704b14ee4af9b897b77ff/Pulse-0.6-Connected.apk) или [Offline без разрешения INTERNET](https://raw.githubusercontent.com/maysonkiller/ArtSoul-Pulse/e37859f2a252609289d704b14ee4af9b897b77ff/Pulse-0.6-Offline.apk). Выберите один APK и нажмите «Установить». В обоих вариантах проверено совпадение подписи.

[Инструкция к версии 0.6](https://github.com/maysonkiller/ArtSoul-Pulse/blob/main/docs/iphone-install.md) · [Для разработчиков iOS](https://github.com/maysonkiller/ArtSoul-Pulse/blob/main/docs/testflight.md)

Приложение iOS собрано без подписи. Для обычной установки через TestFlight понадобится приглашение разработчика. В этой версии приглашения пока нет. Сборку для симулятора нельзя установить на телефон.

---

## Архив · Pulse 0.5

**Тестовый выпуск с будильником на конкретную дату.** Голосовая или текстовая команда «Поставь будильник на 5 утра на завтра» сохраняет следующий местный календарный день. На экране видны дата, год и отсчёт времени до подъёма. Приложение поддерживает русский и английский.

### iPhone

- **Pulse-iOS-0.5-Xcode.zip** содержит проект для личной подписи с Mac. Откройте ios/Pulse.xcodeproj в Xcode 26 или новее.
- **Pulse-iOS-0.5-unsigned.ipa** собран для реального iPhone. Он не подписан. Перед установкой нужна личная подпись и профиль. Открытие файла в Safari не установит приложение. Приглашения в TestFlight в этом выпуске нет.
- **Pulse-iOS-0.5-Simulator.zip** предназначен для симулятора Xcode.
- В подписанной сборке на iOS 26+ AlarmKit запрашивает разрешение и ставит разовый будильник после проверки. В Safari для передачи времени в «Часы» можно настроить собственную быструю команду.

[Установка на iPhone](https://github.com/maysonkiller/ArtSoul-Pulse/blob/main/docs/iphone-install.md) · [Настройка Pulse Alarm](https://github.com/maysonkiller/ArtSoul-Pulse/blob/main/docs/iphone-alarm-shortcut.md)

### Android 11+

- **Offline** работает без разрешения INTERNET. Системные службы распознавания и приложения могут использовать свои сетевые соединения.
- **Connected** добавляет экспериментальный вход через ChatGPT и просмотр статей. Запрос модели после подтверждения может расходовать лимит или кредиты пользователя.

APK подписаны временными тестовыми ключами. Установка поверх версии с другим ключом невозможна. Удаление прежней версии стирает её локальные данные.

### Перед использованием

Проверяйте дату, время, звук, список будильников и разрешения на устройстве. Для первого испытания поставьте сигнал через пять минут и заблокируйте экран. Физический iPhone и звонок на телефоне владельца в этих проверках не участвовали. До собственной проверки сохраните резервный будильник.

**English.** Preview release with date-aware voice and chat alarms and a live sleep countdown. iPhone binaries require signing before installation. AlarmKit requires iOS 26 or newer. Simulator builds run only in Xcode. Android builds use disposable test keys. Verify the alarm on your own phone before relying on it.

### Сведения о сборке

IPA и симулятор собраны GitHub Actions с iphoneos26.5 из коммита `901fc19c80e26344b459b375ab03102824f73e93`. В первом архиве iOS показывает версию 1.0, сборку 1. В проекте Xcode исправлены номера версии и проверка WebKit. Файлы Swift приложения и www одинаковы в обоих коммитах.

В первом запуске прошли 15 из 16 тестов симулятора, включая пять тестов будильника с имитацией хранилища. Один тест WebKit некорректно получал результат асинхронного вызова. В исходниках проверка исправлена, результат повторного запуска ещё не получен.
