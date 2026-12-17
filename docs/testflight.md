# ArtSoul Pulse в TestFlight

[English](#english) · [Apple TestFlight](https://developer.apple.com/testflight/)

**На iPhone** установите [TestFlight от Apple](https://apps.apple.com/app/testflight/id899247664), откройте приглашение Pulse на телефоне и нажмите **Принять → Установить**. Для этого достаточно приглашения и совместимой версии iOS. Ссылку для Pulse создаёт владелец после загрузки сборки в Apple. В этом документе приглашения нет.

## Первая загрузка с Mac

Этот путь оставляет ключи у владельца. GitHub Actions для него не требуется.

1. Нужна активная подписка [Apple Developer Program](https://developer.apple.com/programs/). Примите актуальные соглашения Apple. В [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) зарегистрируйте явный Bundle ID. В [App Store Connect](https://appstoreconnect.apple.com/) откройте **Apps → + → New App**, выберите iOS, укажите имя, основной язык, тот же Bundle ID и уникальный SKU. Если карточка уже есть, используйте её.
2. Откройте готовый проект `ios/Pulse.xcodeproj` из проверенного архива Xcode, сохранив рядом папки `ios` и `www`. Для сборки из репозитория установите Xcode 26 или новее с iOS SDK 26+ и [XcodeGen](https://github.com/yonaskolb/XcodeGen). Из корня репозитория выполните команды ниже.

   ```sh
   cd ios
   python3 check_localizations.py
   xcodegen generate
   open Pulse.xcodeproj
   ```

3. В Xcode добавьте Apple Account в **Settings → Accounts**. Выберите **Pulse → TARGETS → Pulse → Signing & Capabilities**, включите **Automatically manage signing**, выберите платную команду и зарегистрированный Bundle ID. В **General** проверьте Version и увеличьте Build относительно последней загрузки. Генерация проекта сбрасывает ручные изменения.
4. Выберите схему **Pulse** и **Any iOS Device (arm64)**. Выполните **Product → Archive**. В Organizer выберите архив и **Distribute App → App Store Connect → Upload**. Проверьте команду и версию перед подтверждением. Для внешних участников сохраняйте возможность внешнего тестирования при выборе способа распространения.

## Как получить приглашение

В App Store Connect откройте **Apps → Pulse → TestFlight**. Дождитесь обработки, проверьте замечания Apple и ответьте на вопросы об экспортном контроле с учётом шифрования в приложении.

- **Для себя** создайте группу **Internal Testing**, назначьте сборку и пригласите свой аккаунт App Store Connect с доступом к приложению.
- **Для пользователей** создайте внутреннюю группу, если её ещё нет, затем группу **External Testing**. Заполните сведения о бета-версии и контакты для проверки, добавьте сборку и отправьте на **TestFlight App Review**, если Apple запрашивает проверку. После допуска к тестированию включите **Public Link** в группе и скопируйте выданную Apple ссылку. Можно пригласить по почте. Для внешнего тестирования доступ к App Store Connect участникам не нужен.

Проверьте установку по приглашению на iPhone. Сборка доступна до 90 дней с загрузки. Для системного будильника нужен iPhone с iOS 26+.

## Дополнительно для владельца GitHub

[Pulse TestFlight](../.github/workflows/testflight.yml) предназначен для повторных сборок. Запуск вручную доступен владельцу `maysonkiller/ArtSoul-Pulse` из `main`. Автоматической рассылки приглашений в этом процессе нет.

1. Защитите `main` от непроверенных изменений. В **Settings → Environments** создайте `testflight`. В **Deployment branches and tags** разрешите только ветку `main` без тегов. Настройте проверку владельцем перед выдачей секретов. Проверяйте SHA, код сборки и workflow до подтверждения. Без такой защиты используйте Xcode.
2. Задайте переменные и секреты **только внутри окружения** по [таблице ниже](#testflight-environment). Для ручной подписи экспортируйте из Связки ключей **Apple Distribution** вместе с закрытым ключом в защищённый паролем файл P12. В Apple Developer создайте профиль **App Store Connect** для этого сертификата и точного Bundle ID. Только для отправки из Actions нужен отдельный командный ключ App Store Connect API с ролью **Developer**. Такой ключ действует на все приложения команды. Если это неприемлемо, загружайте через Xcode.
3. Откройте **Actions → Pulse TestFlight → Run workflow**, выберите `main` и новый номер сборки от 1 до 9999. Первый запуск с выключенным **Send the verified build** проверяет подпись и содержимое IPA без отправки. Для загрузки запустите ещё раз с тем же SHA и ещё не использованным в Apple номером, включив отправку. Версия в `ios/project.yml` должна совпадать с `package.json`. После загрузки проверьте TestFlight.

Для файлов Base64 используйте на доверенном Mac `base64 -i /путь/к/файлу | gh secret set ИМЯ_СЕКРЕТА --env testflight --repo maysonkiller/ArtSoul-Pulse` с настроенным GitHub CLI. Base64 обратим. Храните файлы вне репозитория. Не отправляйте ключи, пароли и коды в чат, в задачи или посторонним сервисам подписи.

## English

**On iPhone** install [Apple TestFlight](https://apps.apple.com/app/testflight/id899247664), open your Pulse invitation and tap **Accept → Install**. The owner generates the invitation after uploading a build. This guide contains no live invitation.

### First upload from a Mac

This route keeps keys with the owner and needs no GitHub setup.

1. Join the [Apple Developer Program](https://developer.apple.com/programs/), accept current Apple agreements and register an explicit [Bundle ID](https://developer.apple.com/account/resources/identifiers/list). In [App Store Connect](https://appstoreconnect.apple.com/) use **Apps → + → New App** and enter iOS, name, primary language, the same Bundle ID and a unique SKU. Reuse an existing record if available.
2. Use Xcode 26+ with the iOS 26+ SDK. Open `ios/Pulse.xcodeproj` from a trusted project archive with `ios` and `www` side by side. From source, install [XcodeGen](https://github.com/yonaskolb/XcodeGen) and run `cd ios && python3 check_localizations.py && xcodegen generate && open Pulse.xcodeproj` from the repository root.
3. Sign in under **Xcode → Settings → Accounts**. Under **Pulse → TARGETS → Pulse → Signing & Capabilities**, enable automatic signing and select your paid team and registered Bundle ID. Check **General → Version** and increment **Build** beyond previous uploads. Regenerating the project resets manual edits.
4. Select **Pulse → Any iOS Device (arm64) → Product → Archive**. In Organizer choose **Distribute App → App Store Connect → Upload**. Confirm the team and version. Keep external testing available if you want to share a public link.

### Invite testers

In **Apps → Pulse → TestFlight**, wait for processing, check Apple’s feedback and answer export compliance questions based on the app’s actual encryption.

- For yourself, create an **Internal Testing** group, add the build and invite your App Store Connect account with access to this app.
- For others, create an internal group first, then an **External Testing** group. Provide beta information and review contact details, add the build and submit for **TestFlight App Review** when required. Once cleared for testing, enable **Public Link** in that group and copy Apple’s link, or invite by email. External testers need no App Store Connect access.

Verify installation on an iPhone. Builds expire up to 90 days after upload. System alarms require iOS 26+.

### Optional GitHub owner setup

1. Protect `main` against unreviewed changes. In **Settings → Environments** create `testflight`. Limit deployment to the `main` branch with no tags. Require owner review before releasing secrets. Inspect the commit, build code and workflow before approval. Use Xcode if these protections are unavailable.
2. Set the environment values below. Export the **Apple Distribution** identity including the private key from Keychain Access as a password-protected P12. Create an **App Store Connect** provisioning profile for that certificate and exact Bundle ID. Upload from Actions also requires a dedicated App Store Connect **team** API key with the **Developer** role. Team keys cover every app in the team. Use Xcode if you cannot grant that scope.
3. As the owner of `maysonkiller/ArtSoul-Pulse`, open **Actions → Pulse TestFlight → Run workflow** on `main`. Choose a fresh build number from 1 to 9999. Leave **Send the verified build** off to sign, export and verify locally on the runner. To upload, start a new run at the same commit with the still-unused build number and enable sending. The version in `ios/project.yml` must match `package.json`. Check processing and invitations in TestFlight.

On a trusted Mac with GitHub CLI configured, use `base64 -i /path/to/file | gh secret set SECRET_NAME --env testflight --repo maysonkiller/ArtSoul-Pulse`. Base64 is reversible. Keep files outside the repository. Never share keys, passwords or codes in chat, issues or with outside signing services.

## testflight environment

| Имя / Name | Тип / Type | Значение / Value |
| --- | --- | --- |
| `APPLE_TEAM_ID` | Variable | ID команды Apple Developer / Apple Developer team ID |
| `IOS_BUNDLE_ID` | Variable | Зарегистрированный Bundle ID / Registered Bundle ID |
| `IOS_DISTRIBUTION_P12_BASE64` | Secret | Файл P12 в Base64 / Base64 P12 file |
| `IOS_DISTRIBUTION_PASSWORD` | Secret | Пароль P12 / P12 password |
| `IOS_APPSTORE_PROFILE_BASE64` | Secret | Профиль в Base64 / Base64 .mobileprovision file |
| `ASC_KEY_ID` | Secret | Только отправка / Upload only · API Key ID |
| `ASC_ISSUER_ID` | Secret | Только отправка / Upload only · Issuer ID |
| `ASC_PRIVATE_KEY_BASE64` | Secret | Только отправка / Upload only · Base64 .p8 file |
